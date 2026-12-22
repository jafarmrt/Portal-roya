import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '../server/db/index';
import { employees, hrEvents, hrRequests, staffingRequests } from '../server/db/schema';
import { processRecruitmentReminders } from '../server/routes/recruitment';
import { CODED_FORMS, codedForm } from '../shared/codedForms';
import type { CaseFormDef, CaseStepDef } from '../shared/hrCases';
import { toJalali } from '../shared/jalali';
import { formProblems } from '../shared/processForms';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const SALES = 'فروش';
const DESIGN = 'طراحی';
const today = toJalali(new Date(), 'jYYYY/jMM/jDD');

// Made-up numbers whose check digits hold; no real person's.
const family = (nationalId: string) => ({ fatherName: 'علی', nationalId, issuePlace: 'تهران', idNumber: '123', birthDate: '1365/04/20', plan: 'طرح ۱' });
const insurance = (spouse = false) => ({
  form: 'insurance',
  ...family('0012345679'),
  accountNumber: '123456789',
  sheba: 'IR062960000000100324200001',
  dependents: spouse ? [{ name: 'همسر نمونه', relation: 'همسر', ...family('0023456787') }] : [],
  consent: true,
});
const staff = (department: string, extra: Record<string, unknown> = {}) => ({ department, jobTitle: 'کارشناس', headcount: 1, jobNotes: '', reason: 'حجم کار', proposedGrade: 2, ...extra });
const step = (key: string, who: CaseStepDef['who'], more: Partial<CaseStepDef> = {}): CaseStepDef => ({ key, label: `تأیید ${key}`, signer: key, who, decisions: ['approve', 'reject', 'return'], ...more });

describe('the paths of the forms in code (shared)', () => {
  const at = { roles: [], departments: [SALES] };
  const wrong = (def: CaseFormDef) => formProblems(def, at).map((p) => p.at);

  it('the paths they came with may be published', () => {
    for (const def of Object.values(CODED_FORMS)) expect(formProblems(def, at), def.id).toEqual([]);
  });

  it('keeps what the code owns, whatever is sent', () => {
    const own = CODED_FORMS.mission;
    const sent = codedForm('mission', { ...own, label: 'نام دیگر', fields: [], steps: own.steps.map((s) => (s.key === 'payment' ? { ...s, who: ['hr'], label: 'x' } : { ...s, task: 'pay' as const })) } as CaseFormDef);
    expect(sent.label).toBe(own.label);
    expect(sent.fields).toEqual(own.fields);
    expect(sent.steps.find((s) => s.key === 'payment')).toEqual(own.steps.find((s) => s.key === 'payment'));
    expect(sent.steps.filter((s) => s.task).map((s) => s.key)).toEqual(['payment', 'receipt', 'report', 'settle']);
  });

  it('someone always approves, and the money steps keep their place', () => {
    const mission = CODED_FORMS.mission;
    expect(wrong({ ...CODED_FORMS.insurance, steps: [step('hr', ['hr'], { when: { field: 'people', op: 'gt', value: 0 } })] })).toEqual(['path']);
    expect(wrong({ ...mission, steps: mission.steps.filter((s) => s.key !== 'settle') })).toEqual(['path']);
    expect(wrong({ ...mission, steps: [...mission.steps, step('after', ['ceo'])] })).toContain('path');
    expect(wrong({ ...mission, steps: mission.steps.map((s) => (s.key === 'reportHr' ? { ...s, decisions: ['approve', 'reject'] } : s)) })).toContain('step:reportHr');
    expect(wrong({ ...CODED_FORMS.staffing, steps: CODED_FORMS.staffing.steps.map((s) => (s.key === 'hr' ? { ...s, everyone: true } : s)) })).toEqual(['step:hr']);
  });
});

describe('insurance and the staffing request on the process engine', () => {
  let admin: Agent;
  let hr: Person;
  let seller: Person;
  let salesHead: Person;
  let designHead: Person;
  let deputy: Person;
  let ceo: Person;
  let finance: Person;
  let standIn: Person;

  const publish = async (id: string, change: (def: CaseFormDef) => CaseFormDef) => {
    const { def, draftAt } = (await admin.get(`/api/hr/forms/${id}`).expect(200)).body;
    const { version } = (await admin.put(`/api/hr/forms/${id}/draft`).send({ def: change(def), draftAt }).expect(200)).body;
    await admin.post(`/api/hr/forms/${id}/publish`).send({ to: 'everyone', version }).expect(200);
    return version as number;
  };
  const decide = (p: Person, part: string, id: string, body: Record<string, unknown> = {}) => p.agent.post(`/api/${part}/requests/${id}/decision`).send({ decision: 'approve', ...body });
  const keys = (r: { steps: { step: string }[] }) => r.steps.map((s) => s.step);

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    hr = await createEmployee(admin, { username: 'cf.hr', department: 'd' });
    seller = await createEmployee(admin, { username: 'cf.seller', department: SALES });
    salesHead = await createEmployee(admin, { username: 'cf.saleshead', department: SALES });
    designHead = await createEmployee(admin, { username: 'cf.designhead', department: DESIGN });
    deputy = await createEmployee(admin, { username: 'cf.deputy', department: SALES });
    ceo = await createEmployee(admin, { username: 'cf.ceo', department: 'd' });
    finance = await createEmployee(admin, { username: 'cf.finance', department: 'd' });
    standIn = await createEmployee(admin, { username: 'cf.standin', department: 'd' });
    for (const [unit, head] of [[SALES, salesHead], [DESIGN, designHead]] as const)
      await admin.put(`/api/department_pages/${encodeURIComponent(unit)}`).send({ headId: head.id, about: '' }).expect(200);
    await admin
      .put('/api/hr/settings')
      .send({
        org: { deputies: [{ id: 'sales', title: 'معاونت فروش', personId: deputy.id, departments: [SALES] }], hrManagerIds: [hr.id], financeManagerIds: [finance.id], paymentIds: [], ceoIds: [ceo.id] },
        hr: { attendanceUrl: '', listDays: [15, 25], maxPerMonth: 2, probationMonths: 3, insurancePlans: ['طرح ۱'] },
      })
      .expect(200);
    for (const feature of ['hrServices', 'recruitment']) await admin.put(`/api/settings/features/${feature}`).send({ state: 'on' }).expect(200);
  });
  afterAll(() => pool.end());

  it('new requests start on version 1, along the path they had before', async () => {
    const mine = (await seller.agent.post('/api/hr/requests').send(insurance()).expect(201)).body;
    expect(mine).toMatchObject({ formCode: 'F-HR-032', currentStep: 'hr' });
    expect((await db.select().from(hrRequests).where(eq(hrRequests.id, mine.id)))[0].formVersion).toBe(1);
    expect((await decide(hr, 'hr', mine.id).expect(200)).body.status).toBe('done');

    const post = (await salesHead.agent.post('/api/recruitment/requests').send(staff(SALES)).expect(201)).body;
    expect(keys(post)).toEqual(['deputy', 'hr', 'final']);
    expect((await db.select().from(staffingRequests).where(eq(staffingRequests.id, post.id)))[0].formVersion).toBe(1);
  });

  it('a request sent before the engine finishes the way it began, whatever is published since', async () => {
    const old = (await seller.agent.post('/api/hr/requests').send(insurance()).expect(201)).body.id;
    const oldPost = (await designHead.agent.post('/api/recruitment/requests').send(staff(DESIGN)).expect(201)).body.id;
    await db.update(hrRequests).set({ formVersion: null }).where(eq(hrRequests.id, old));
    await db.update(staffingRequests).set({ formVersion: null }).where(eq(staffingRequests.id, oldPost));

    // From now on: insurance with a family also goes to the finance manager, and nothing goes back.
    expect(
      await publish('insurance', (def) => ({
        ...def,
        revision: '07',
        steps: [{ ...def.steps[0], decisions: ['approve', 'reject'], approveLabel: 'ثبت شد' }, step('cost', ['finance'], { when: { field: 'people', op: 'gt', value: 0 } })],
      })),
    ).toBe(2);
    // The staffing request: finance and HR side by side after the grade, for more than one person.
    await publish('staffing', (def) => ({
      ...def,
      remindAfter: 1,
      steps: [
        def.steps[0],
        def.steps[1],
        step('budget', [], { decisions: ['approve'], when: { field: 'headcount', op: 'gt', value: 1 }, parts: [{ key: 'money', label: 'مالی', who: ['finance'] }, { key: 'unit', label: 'واحد', who: ['hr'] }] }),
        def.steps[2],
      ],
    }));

    const seen = (await hr.agent.get(`/api/hr/requests/${old}`).expect(200)).body;
    expect(keys(seen)).toEqual(['hr']);
    expect(seen.can.decisions).toEqual(['approve', 'reject', 'return']);
    expect((await decide(hr, 'hr', old).expect(200)).body.status).toBe('done');
    await decide(hr, 'recruitment', oldPost, { grade: 1 }).expect(200);
    expect((await decide(ceo, 'recruitment', oldPost).expect(200)).body).toMatchObject({ status: 'approved', grade: 1 });
  });

  it('insurance follows its new path, its condition included', async () => {
    const alone = (await seller.agent.post('/api/hr/requests').send(insurance()).expect(201)).body;
    expect(alone.formRevision).toBe('07');
    const seen = (await hr.agent.get(`/api/hr/requests/${alone.id}`).expect(200)).body;
    expect(seen.can.decisions).toEqual(['approve', 'reject']);
    expect(seen.steps[0]).toMatchObject({ approveLabel: 'ثبت شد', task: null });
    expect((await decide(hr, 'hr', alone.id, { decision: 'return', comment: 'ناقص' }).expect(400)).body.error).toContain('این تصمیم');
    // The finance manager has no part in a request without a family.
    await finance.agent.get(`/api/hr/requests/${alone.id}`).expect(404);
    expect((await decide(hr, 'hr', alone.id).expect(200)).body.status).toBe('done');
    await finance.agent.get(`/api/hr/requests/${alone.id}`).expect(404);

    const both = (await seller.agent.post('/api/hr/requests').send(insurance(true)).expect(201)).body.id;
    expect((await decide(hr, 'hr', both).expect(200)).body).toMatchObject({ status: 'pending', currentStep: 'cost', waitingOn: [{ id: finance.id }] });
    expect((await finance.agent.get('/api/hr/summary').expect(200)).body.waiting).toBeGreaterThan(0);
    expect((await decide(finance, 'hr', both).expect(200)).body.status).toBe('done');
    const events = (await finance.agent.get(`/api/hr/requests/${both}`).expect(200)).body.events;
    expect(events.map((e: { signer: string | null }) => e.signer).filter(Boolean)).toEqual([CODED_FORMS.insurance.steps[0].signer, 'cost']);
    expect((await db.select().from(hrEvents).where(eq(hrEvents.recordId, both))).map((e) => e.step)).toContain('cost');
  });

  it('the staffing request follows its new path; someone new to it reads it when it reaches them', async () => {
    const path = async (headcount: number) => (await designHead.agent.get('/api/recruitment/preview').query({ department: DESIGN, headcount, grade: 2 }).expect(200)).body.steps.map((s: { step: string }) => s.step);
    expect(await path(1)).toEqual(['hr', 'final']);
    expect(await path(2)).toEqual(['hr', 'budget', 'final']);

    const one = (await designHead.agent.post('/api/recruitment/requests').send(staff(DESIGN)).expect(201)).body.id;
    expect((await decide(hr, 'recruitment', one).expect(200)).body).toMatchObject({ currentStep: 'final' });
    await finance.agent.get(`/api/recruitment/requests/${one}`).expect(404);

    const two = (await designHead.agent.post('/api/recruitment/requests').send(staff(DESIGN, { headcount: 2 })).expect(201)).body.id;
    await decide(hr, 'recruitment', two).expect(200);
    expect((await finance.agent.get('/api/recruitment/summary').expect(200)).body).toMatchObject({ canSee: true, waiting: 1 });
    // Both sign, in any order; it moves on after the second.
    expect((await decide(finance, 'recruitment', two).expect(200)).body).toMatchObject({ currentStep: 'budget', waitingOn: [{ id: hr.id }] });
    await decide(finance, 'recruitment', two).expect(403);
    expect((await decide(hr, 'recruitment', two).expect(200)).body).toMatchObject({ currentStep: 'final', waitingOn: [{ id: ceo.id }] });
    expect((await decide(ceo, 'recruitment', two).expect(200)).body).toMatchObject({ status: 'approved', grade: 2 });
  });

  it('an away approver’s substitute signs a staffing request, and the history says for whom', async () => {
    const post = (await designHead.agent.post('/api/recruitment/requests').send(staff(DESIGN)).expect(201)).body.id;
    await standIn.agent.get(`/api/recruitment/requests/${post}`).expect(404);
    await hr.agent.post('/api/hr/delegations').send({ substituteId: standIn.id, from: today, to: today }).expect(201);
    const seen = (await standIn.agent.get(`/api/recruitment/requests/${post}`).expect(200)).body;
    expect(seen).toMatchObject({ waitingOnMe: true, can: { decide: true, setGrade: true } });
    expect(seen.waitingOn.find((p: { id: string }) => p.id === standIn.id).for).toEqual(expect.any(String));
    const signed = (await decide(standIn, 'recruitment', post, { comment: 'موافقم' }).expect(200)).body;
    expect(signed.currentStep).toBe('final');
    const last = (await designHead.agent.get(`/api/recruitment/requests/${post}`).expect(200)).body.events.at(-1);
    expect(last.comment).toMatch(/^به جانشینی از .*: موافقم$/);
  });

  it('reminds after the days its form says', async () => {
    const [row] = await db.select().from(staffingRequests).where(eq(staffingRequests.status, 'pending'));
    await db.update(staffingRequests).set({ stepSince: new Date('2027-05-01T06:00:00Z') });
    // Saturday to Sunday: one working day, enough for the new version and not for the first.
    expect(row).toBeDefined();
    const open = (await db.select().from(staffingRequests).where(eq(staffingRequests.status, 'pending'))).filter((r) => (r.formVersion ?? 0) > 1).length;
    expect(open).toBeGreaterThan(0);
    expect(await processRecruitmentReminders(new Date('2027-05-02T06:30:00Z'))).toBe(open);
  });

  it('switched off, they take no new request, and those on their way go on', async () => {
    const waiting = (await designHead.agent.post('/api/recruitment/requests').send(staff(DESIGN)).expect(201)).body.id;
    for (const id of ['insurance', 'staffing']) await admin.put(`/api/hr/forms/${id}/state`).send({ state: 'off' }).expect(200);
    expect((await seller.agent.get('/api/hr/summary').expect(200)).body.forms.insurance.blocked).toContain('خاموش');
    await seller.agent.post('/api/hr/requests').send(insurance()).expect(400);
    expect((await designHead.agent.get('/api/recruitment/summary').expect(200)).body.canCreate).toBe(false);
    await designHead.agent.post('/api/recruitment/requests').send(staff(DESIGN)).expect(400);
    await decide(hr, 'recruitment', waiting, { decision: 'return', comment: 'علت؟' }).expect(200);
    expect((await designHead.agent.put(`/api/recruitment/requests/${waiting}`).send(staff(DESIGN)).expect(200)).body).toMatchObject({ status: 'pending', currentStep: 'hr' });
  });

  it('the builder changes only their path, counts their requests and does not copy them', async () => {
    const list = (await admin.get('/api/hr/forms').expect(200)).body.forms;
    expect(list.find((f: { id: string }) => f.id === 'staffing').open).toBeGreaterThan(0);
    expect((await admin.post('/api/hr/forms').send({ label: 'کپی', copyOf: 'staffing' }).expect(400)).body.error).toContain('کپی');
    const { def, draftAt } = (await admin.get('/api/hr/forms/insurance').expect(200)).body;
    await admin.put('/api/hr/forms/insurance/draft').send({ def: { ...def, label: 'چیز دیگر', starters: { who: 'managers' } }, draftAt }).expect(200);
    expect((await admin.get('/api/hr/forms/insurance').expect(200)).body.def).toMatchObject({ label: CODED_FORMS.insurance.label, starters: { who: 'everyone' } });
    const trial = (await admin.post('/api/hr/forms/trial').send({ def: CODED_FORMS.staffing, form: 'staffing', requesterId: salesHead.id }).expect(200)).body.steps;
    expect(trial.map((s: { step: string }) => s.step)).toEqual(['deputy', 'hr', 'final']);
  });

  it('the advance and the mission: a new path for new requests, the old one for those on their way', async () => {
    const mission = (costs: number[], extra: Record<string, unknown> = {}) => ({ form: 'mission', destination: 'اصفهان', purpose: 'بازدید', fromDate: '1405/11/01', toDate: '1405/11/04', costs: costs.map((amount) => ({ title: 'هتل', amount })), ...extra });
    const org = (await admin.get('/api/hr/settings').expect(200)).body;
    await admin.put('/api/hr/settings').send({ org: { ...org.org, paymentIds: [finance.id] }, hr: org.hr }).expect(200);
    const old = (await designHead.agent.post('/api/hr/requests').send(mission([5000])).expect(201)).body;
    expect(old).toMatchObject({ currentStep: 'hr', formCode: 'F-HR-009' });
    await db.update(hrRequests).set({ formVersion: null }).where(eq(hrRequests.id, old.id));

    // New: long missions also go to the CEO, and the unit's head no longer changes the amount.
    const version = await publish('mission', (def) => {
      const i = def.steps.findIndex((s) => s.key === 'hr');
      return { ...def, steps: [{ ...def.steps[0], sets: undefined }, ...def.steps.slice(1, i + 1), step('long', ['ceo'], { when: { field: 'days', op: 'gt', value: 3 } }), ...def.steps.slice(i + 1)] };
    });
    expect((await decide(hr, 'hr', old.id).expect(200)).body.currentStep).toBe('finance');

    const long = (await seller.agent.post('/api/hr/requests').send(mission([5000])).expect(201)).body;
    expect((await db.select().from(hrRequests).where(eq(hrRequests.id, long.id)))[0].formVersion).toBe(version);
    expect((await salesHead.agent.get(`/api/hr/requests/${long.id}`).expect(200)).body.can).toMatchObject({ decide: true, setAmount: false });
    await decide(salesHead, 'hr', long.id, { amount: 1 }).expect(403);
    await decide(salesHead, 'hr', long.id).expect(200);
    await decide(deputy, 'hr', long.id).expect(200);
    // HR lowers the advance to nothing: the money steps are passed over, the CEO's is not.
    expect((await decide(hr, 'hr', long.id, { amount: 0, comment: 'بدون مساعده' }).expect(200)).body).toMatchObject({ currentStep: 'long', amount: 0 });
    expect((await decide(ceo, 'hr', long.id).expect(200)).body.currentStep).toBe('report');

    const short = (await designHead.agent.post('/api/hr/requests').send(mission([], { toDate: '1405/11/02' })).expect(201)).body.id;
    expect((await decide(hr, 'hr', short).expect(200)).body.currentStep).toBe('report');

    // The advance: a second signature before it waits for finance's list.
    await publish('advance', (def) => ({ ...def, steps: [...def.steps, step('ok', ['finance'])] }));
    const month = toJalali(new Date(), 'jYYYY/jMM');
    await db.update(employees).set({ hireDate: '1400/01/01' }).where(eq(employees.id, designHead.id));
    const advance = (await designHead.agent.post('/api/hr/requests').send({ form: 'advance', amount: 1_000_000, month, deductMonth: month, note: '' }).expect(201)).body.id;
    expect((await decide(hr, 'hr', advance, { amount: 900_000 }).expect(200)).body).toMatchObject({ status: 'pending', currentStep: 'ok', amount: 900_000 });
    expect((await decide(finance, 'hr', advance).expect(200)).body.status).toBe('approved');
  });
});
