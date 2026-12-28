import { and, asc, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '../server/db/index';
import { hrCases, hrEvents, notifications } from '../server/db/schema';
import { checkValues, CASE_FORMS, formFields, salaryTotal, scoreTotal, valueProblems } from '../shared/hrCases';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const SALES = 'فروش';
const DESIGN = 'طراحی';
const IT = 'فناوری اطلاعات';

const historyOf = async (id: string) =>
  (await db.select().from(hrEvents).where(and(eq(hrEvents.recordType, 'case'), eq(hrEvents.recordId, id))).orderBy(asc(hrEvents.id))).map(
    (e) => `${e.action}${e.step ? `:${e.step}` : ''}`,
  );
const lastNote = async (userId: string) =>
  (await db.select().from(notifications).where(and(eq(notifications.userId, userId), eq(notifications.type, 'hr'))).orderBy(asc(notifications.id))).at(-1);

const ctx = { departments: [SALES, DESIGN], hasPerson: (id: string) => id === 'p1' };

describe('«ویژهٔ مدیران»: the form descriptions (shared)', () => {
  it('lists every problem with the path of its field, by the rows as they are on the page', () => {
    const ctx = { departments: ['فروش'], hasPerson: () => true };
    const fields = formFields(CASE_FORMS.training);
    const paths = (data: Record<string, unknown>) => valueProblems(fields, data, ctx).map((p) => p.path);
    expect(paths({})).toEqual(expect.arrayContaining(['department', 'items']));
    // The empty first row is dropped when saving, but the second one keeps its own place.
    expect(paths({ department: 'فروش', items: [{}, { title: 'اکسل' }] })).toEqual(['items.1.reason']);
    const good = { department: 'فروش', items: [{ title: 'اکسل', reason: 'نیاز' }] };
    expect(paths(good)).toEqual([]);
    expect(checkValues(fields, good, ctx)).toHaveProperty('values');
  });

  it('checks the fields: required ones, rows, scores, units and people', () => {
    const training = formFields(CASE_FORMS.training);
    expect(checkValues(training, { department: SALES, items: [] }, ctx)).toEqual({ error: 'دست‌کم یک ردیف در «آموزش‌ها» بنویسید.' });
    const ok = checkValues(training, { department: SALES, items: [{ title: ' اکسل پیشرفته ', reason: 'گزارش‌ها', people: '' }, { title: '', reason: '' }], extra: 1 }, ctx);
    expect(ok).toEqual({ values: { department: SALES, items: [{ title: 'اکسل پیشرفته', reason: 'گزارش‌ها', people: '' }] } });
    expect(checkValues(training, { department: 'نامعلوم', items: [{ title: 'a', reason: 'b' }] }, ctx)).toHaveProperty('error');
    expect('error' in checkValues(training, { department: SALES, items: [{ title: 'a' }] }, ctx)).toBe(true);
    const transfer = formFields(CASE_FORMS.transfer);
    const base = { currentTitle: 'کارشناس', toDepartment: DESIGN, newTitle: 'طراح', reason: 'درخواست شاغل' };
    expect(checkValues(transfer, { ...base, curGeneral: 11 }, ctx)).toEqual({ error: '«دانش عمومی» حداکثر ۱۰ است.' });
    expect(checkValues(transfer, { ...base, curGeneral: '۷' }, ctx)).toMatchObject({ values: { curGeneral: 7, newSkill: null } });
    expect(checkValues(transfer, { ...base, reason: 'هوس' }, ctx)).toHaveProperty('error');
    expect(checkValues(formFields(CASE_FORMS.handover), { receiverId: 'p2' }, ctx)).toHaveProperty('error');
  });
  it('adds up the salary boxes and the scores of F-HR-037', () => {
    expect(salaryTotal({ base: 100, attraction: 20, commute: 5, children: null, other: 1 })).toBe(126);
    expect(scoreTotal({ sEducation: 10, sAge: 5, group: '3', base: 1000 })).toBe(15);
  });
  it('keeps every form tied to its official code', () => {
    expect(Object.values(CASE_FORMS).map((f) => `${f.code}/${f.revision}`)).toEqual(['F-HR-018/01', 'F-HR-012/01', 'F-HR-037/01', 'F-HR-008/02', 'F-HR-050/00']);
  });
});

describe('«ویژهٔ مدیران»: training and transfer', () => {
  let admin: Agent;
  let hrManager: Person;
  let ceo: Person;
  let salesHead: Person;
  let deputy: Person;
  let designHead: Person;
  let seller: Person;
  let designer: Person;
  let psychologist: Person;
  let member: Person;

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    hrManager = await createEmployee(admin, { username: 'c.hr', department: 'd' });
    ceo = await createEmployee(admin, { username: 'c.ceo', department: 'd' });
    salesHead = await createEmployee(admin, { username: 'c.saleshead', department: SALES });
    deputy = await createEmployee(admin, { username: 'c.deputy', department: SALES });
    designHead = await createEmployee(admin, { username: 'c.designhead', department: DESIGN });
    seller = await createEmployee(admin, { username: 'c.seller', department: SALES });
    designer = await createEmployee(admin, { username: 'c.designer', department: DESIGN });
    psychologist = await createEmployee(admin, { username: 'c.psy', department: 'd' });
    member = await createEmployee(admin, { username: 'c.member', department: IT });
    const everyone = [hrManager, ceo, salesHead, deputy, designHead, seller, designer, psychologist, member].map((p) => p.id);
    await admin.put('/api/settings/pilot').send({ roles: [], userIds: everyone }).expect(200);
    await admin
      .put('/api/hr/settings')
      .send({
        org: {
          deputies: [{ id: 'sales', title: 'معاونت فروش', personId: deputy.id, departments: [SALES] }],
          hrManagerIds: [hrManager.id],
          financeManagerIds: [],
          paymentIds: [],
          ceoIds: [ceo.id],
        },
        hr: { attendanceUrl: '', listDays: [15, 25], maxPerMonth: 2, probationMonths: 3 },
      })
      .expect(200);
    await admin.put(`/api/department_pages/${encodeURIComponent(SALES)}`).send({ headId: salesHead.id, about: '' }).expect(200);
    await admin.put(`/api/department_pages/${encodeURIComponent(DESIGN)}`).send({ headId: designHead.id, about: '' }).expect(200);
  });
  afterAll(() => pool.end());

  it('only managers and HR start these forms, each for their own units', async () => {
    expect((await seller.agent.get('/api/hr/cases/summary').expect(200)).body).toMatchObject({ canStart: false, units: [] });
    expect((await deputy.agent.get('/api/hr/cases/summary').expect(200)).body.units).toEqual([SALES]);
    expect((await hrManager.agent.get('/api/hr/cases/summary').expect(200)).body.units.length).toBeGreaterThan(2);
    const training = { form: 'training', data: { department: DESIGN, items: [{ title: 'فتوشاپ', reason: 'کار تازه' }] } };
    await seller.agent.post('/api/hr/cases').send(training).expect(403);
    await salesHead.agent.post('/api/hr/cases').send(training).expect(403);
    await salesHead.agent.post('/api/hr/cases').send({ form: 'nothing', data: {} }).expect(400);
  });

  let trainingId: string;
  it('a unit head sends a training: their own step is signed by sending, HR approves', async () => {
    const preview = (await salesHead.agent.post('/api/hr/cases/preview').send({ form: 'training', data: { department: SALES } }).expect(200)).body.steps;
    expect(preview.map((s: { step: string; passes: string | null }) => `${s.step}:${s.passes}`)).toEqual(['head:self', 'hr:null']);
    const created = (
      await salesHead.agent
        .post('/api/hr/cases')
        .send({ form: 'training', data: { department: SALES, items: [{ title: 'مذاکرهٔ فروش', reason: 'افت قرارداد', people: 'کارشناسان فروش' }] } })
        .expect(201)
    ).body;
    trainingId = created.id;
    expect(created).toMatchObject({ status: 'pending', currentStep: 'hr', subject: null, department: SALES, formCode: 'F-HR-018' });
    expect(created.number).toMatch(/^\d{4}\/001$/);
    expect(await historyOf(trainingId)).toEqual(['submitted', 'auto_approved:head']);
    expect((await lastNote(hrManager.id))?.linkId).toBe(`case-${trainingId}`);
    // The waiting form counts in the section's badge.
    const summary = (await hrManager.agent.get('/api/hr/summary').expect(200)).body;
    expect(summary.waiting).toBe(1);
    expect(summary.items[0]).toMatchObject({ id: `case-${trainingId}`, kind: 'case' });
    // Nobody outside its way reads it.
    await seller.agent.get(`/api/hr/cases/${trainingId}`).expect(404);
    await designHead.agent.get(`/api/hr/cases/${trainingId}`).expect(404);
    expect((await deputy.agent.get(`/api/hr/cases/${trainingId}`).expect(200)).body.can.decide).toBe(false);
  });

  it('HR returns it, the head corrects it, HR approves it', async () => {
    await hrManager.agent.post(`/api/hr/cases/${trainingId}/decision`).send({ decision: 'return' }).expect(400);
    const back = (await hrManager.agent.post(`/api/hr/cases/${trainingId}/decision`).send({ decision: 'return', comment: 'مدت دوره را بنویسید' }).expect(200)).body;
    expect(back).toMatchObject({ status: 'returned', waitingOnMe: false });
    expect((await lastNote(salesHead.id))?.title).toContain('برای اصلاح برگشت');
    await deputy.agent.put(`/api/hr/cases/${trainingId}`).send({ form: 'training', data: { department: SALES, items: [{ title: 'x', reason: 'y' }] } }).expect(403);
    const again = (
      await salesHead.agent
        .put(`/api/hr/cases/${trainingId}`)
        .send({ form: 'training', data: { department: SALES, items: [{ title: 'مذاکرهٔ فروش (۱۶ ساعت)', reason: 'افت قرارداد' }] }, comment: 'اصلاح شد' })
        .expect(200)
    ).body;
    expect(again).toMatchObject({ status: 'pending', currentStep: 'hr' });
    const done = (await hrManager.agent.post(`/api/hr/cases/${trainingId}/decision`).send({ decision: 'approve' }).expect(200)).body;
    expect(done.status).toBe('done');
    expect(await historyOf(trainingId)).toEqual(['submitted', 'auto_approved:head', 'returned:hr', 'resubmitted', 'auto_approved:head', 'approved:hr']);
    expect((await lastNote(salesHead.id))?.title).toContain('تأیید شد');
  });

  it('HR sets the committee and the other roles of these forms', async () => {
    await deputy.agent.put('/api/hr/cases/settings').send({}).expect(403);
    await deputy.agent.get('/api/hr/cases/settings').expect(404);
    const bad = await admin.put('/api/hr/cases/settings').send({ treasuryIds: ['nobody'], warehouseIds: [], itIds: [], assetsIds: [], psychologistIds: [], committeeIds: [] }).expect(400);
    expect(bad.body.error).toContain('خزانه‌داری');
    await admin
      .put('/api/hr/cases/settings')
      .send({ treasuryIds: [], warehouseIds: [], itIds: [], assetsIds: [], psychologistIds: [], committeeIds: [member.id] })
      .expect(200);
    expect((await hrManager.agent.get('/api/hr/cases/settings').expect(200)).body.roles.committeeIds).toEqual([member.id]);
  });

  let transferId: string;
  it('a transfer goes past both units, the committee and the CEO; the psychologist step goes when nobody holds it', async () => {
    await deputy.agent.post('/api/hr/cases').send({ form: 'transfer', subjectId: seller.id, data: { currentTitle: 'ک', toDepartment: SALES, newTitle: 'ط', reason: 'سایر' } }).expect(400);
    await deputy.agent.post('/api/hr/cases').send({ form: 'transfer', subjectId: deputy.id, data: { currentTitle: 'ک', toDepartment: DESIGN, newTitle: 'ط', reason: 'سایر' } }).expect(400);
    const created = (
      await deputy.agent
        .post('/api/hr/cases')
        .send({ form: 'transfer', subjectId: seller.id, data: { currentTitle: 'کارشناس فروش', curGeneral: 6, toDepartment: DESIGN, newTitle: 'طراح', newSkill: 8, reason: 'درخواست شاغل' } })
        .expect(201)
    ).body;
    transferId = created.id;
    // The deputy signs the origin unit by sending it; the destination's head is next.
    expect(created).toMatchObject({ currentStep: 'toHead', subject: { id: seller.id } });
    expect(created.waitingOn.map((p: { id: string }) => p.id)).toEqual([designHead.id]);
    // The colleague does not read a transfer about them while it is decided.
    await seller.agent.get(`/api/hr/cases/${transferId}`).expect(404);
    await designHead.agent.post(`/api/hr/cases/${transferId}/decision`).send({ decision: 'approve', comment: 'موافقم' }).expect(200);
    const atCommittee = (await member.agent.get(`/api/hr/cases/${transferId}`).expect(200)).body;
    expect(atCommittee).toMatchObject({ currentStep: 'committee', waitingOnMe: true });
    expect(atCommittee.waitingOn.map((p: { id: string }) => p.id).sort()).toEqual([hrManager.id, member.id].sort());
    await member.agent.post(`/api/hr/cases/${transferId}/decision`).send({ decision: 'approve', comment: 'کمیته موافق است' }).expect(200);
    await designHead.agent.post(`/api/hr/cases/${transferId}/decision`).send({ decision: 'approve' }).expect(403);
    const rejected = (await ceo.agent.post(`/api/hr/cases/${transferId}/decision`).send({ decision: 'reject', comment: 'فعلاً نه' }).expect(200)).body;
    expect(rejected.status).toBe('rejected');
    expect(await historyOf(transferId)).toEqual(['submitted', 'auto_approved:fromHead', 'approved:toHead', 'auto_approved:psychologist', 'approved:committee', 'rejected:ceo']);
    expect((await lastNote(deputy.id))?.title).toContain('رد شد');
  });

  it('the destination head may propose a transfer too, and a psychologist, once set, signs it', async () => {
    await admin
      .put('/api/hr/cases/settings')
      .send({ treasuryIds: [], warehouseIds: [], itIds: [], assetsIds: [], psychologistIds: [psychologist.id], committeeIds: [member.id] })
      .expect(200);
    const created = (
      await designHead.agent
        .post('/api/hr/cases')
        .send({ form: 'transfer', subjectId: seller.id, data: { currentTitle: 'کارشناس فروش', toDepartment: DESIGN, newTitle: 'طراح', reason: 'نیاز واحد گیرنده' } })
        .expect(201)
    ).body;
    expect(created.currentStep).toBe('fromHead');
    expect(created.waitingOn.map((p: { id: string }) => p.id).sort()).toEqual([salesHead.id, deputy.id].sort());
    await deputy.agent.post(`/api/hr/cases/${created.id}/decision`).send({ decision: 'approve' }).expect(200);
    const atPsy = (await psychologist.agent.get(`/api/hr/cases/${created.id}`).expect(200)).body;
    expect(atPsy.currentStep).toBe('psychologist');
    // The sender cancels it; the waiting psychologist is told.
    await designHead.agent.post(`/api/hr/cases/${created.id}/cancel`).send({ comment: 'منصرف شدیم' }).expect(200);
    expect((await lastNote(psychologist.id))?.title).toContain('لغو شد');
    const row = (await db.select().from(hrCases).where(eq(hrCases.id, created.id)))[0];
    expect(row.status).toBe('cancelled');
  });

  it('lists what each person may read', async () => {
    const mine = (await deputy.agent.get('/api/hr/cases').expect(200)).body.cases.map((c: { id: string }) => c.id);
    expect(mine).toContain(transferId);
    expect(mine).toContain(trainingId);
    expect((await seller.agent.get('/api/hr/cases').expect(200)).body.cases).toEqual([]);
    expect((await hrManager.agent.get('/api/hr/cases').expect(200)).body.cases).toHaveLength(3);
  });

  const training = (title: string, comment = '') => ({ form: 'training', comment, data: { department: SALES, items: [{ title, reason: 'نیاز' }] } });

  it('keeps the state of a form and its history together: neither is written without the other', async () => {
    await db.execute(sql`create function no_boom() returns trigger language plpgsql as $$ begin if new.comment = 'boom' then raise exception 'boom'; end if; return new; end $$`);
    await db.execute(sql`create trigger no_boom before insert on hr_events for each row execute function no_boom()`);
    try {
      const before = await db.$count(hrCases);
      await salesHead.agent.post('/api/hr/cases').send(training('الف', 'boom')).expect(500);
      expect(await db.$count(hrCases)).toBe(before);
      const { id } = (await salesHead.agent.post('/api/hr/cases').send(training('ب')).expect(201)).body;
      for (const decision of ['approve', 'return', 'reject']) await hrManager.agent.post(`/api/hr/cases/${id}/decision`).send({ decision, comment: 'boom' }).expect(500);
      await salesHead.agent.post(`/api/hr/cases/${id}/cancel`).send({ comment: 'boom' }).expect(500);
      expect((await hrManager.agent.get(`/api/hr/cases/${id}`).expect(200)).body).toMatchObject({ status: 'pending', currentStep: 'hr', waitingOnMe: true });
      expect(await historyOf(id)).toEqual(['submitted', 'auto_approved:head']);
    } finally {
      await db.execute(sql`drop function no_boom() cascade`);
    }
  });

  it('gives forms sent at the same moment a number each', async () => {
    const sent = await Promise.all(['۱', '۲', '۳'].map((t) => salesHead.agent.post('/api/hr/cases').send(training(t)).expect(201)));
    expect(new Set(sent.map((r) => r.body.number)).size).toBe(3);
  });

  it('lists every form, past the first thousand', async () => {
    const [row] = await db.select().from(hrCases).where(eq(hrCases.id, trainingId));
    const before = await db.$count(hrCases);
    await db.insert(hrCases).values(Array.from({ length: 1100 }, (_, i) => ({ ...row, id: `many-${i}`, number: `1300/${i}` })));
    expect((await hrManager.agent.get('/api/hr/cases').expect(200)).body.cases).toHaveLength(before + 1100);
  });
});
