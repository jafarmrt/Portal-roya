import { readFileSync } from 'fs';
import { and, asc, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '../server/db/index';
import { auditLog, employees, hrCases, hrEvents, notifications, processFormVersions } from '../server/db/schema';
import { processCaseReminders } from '../server/routes/hrCases';
import { courseFrom, courseLink, readCourseLink } from '../src/components/training/courseFromRequest';
import { CASE_FORMS, type CaseFormDef, FORM_EXECUTION, withExecution } from '../shared/hrCases';
import { toJalali } from '../shared/jalali';
import { blankForm, formProblems } from '../shared/processForms';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const SALES = 'فروش';
const DESIGN = 'طراحی';
const FORMS = ['training', 'transfer', 'salary', 'exit'] as const;
const dayAt = (days: number) => toJalali(new Date(Date.now() + days * 86_400_000));

const historyOf = async (id: string) =>
  (await db.select().from(hrEvents).where(and(eq(hrEvents.recordType, 'case'), eq(hrEvents.recordId, id))).orderBy(asc(hrEvents.id))).map((e) => `${e.action}${e.step ? `:${e.step}` : ''}`);
const titles = async (userId: string) => (await db.select().from(notifications).where(and(eq(notifications.userId, userId), eq(notifications.type, 'hr'))).orderBy(asc(notifications.id))).map((n) => n.title);
const forget = () => db.delete(notifications);

describe('«اجرا» in a form (shared)', () => {
  const at = { roles: [], departments: [SALES] };
  const paths = (def: CaseFormDef) => formProblems(def, at).map((p) => p.at);

  it('goes at the end of each of the four forms, ready to publish, with what its end now means', () => {
    for (const id of FORMS) {
      const def = withExecution(CASE_FORMS[id]);
      expect(formProblems(def, at), id).toEqual([]);
      expect(def.steps.at(-1)).toEqual(FORM_EXECUTION[id]!.step);
      expect(def.doneText).toBe(FORM_EXECUTION[id]!.doneText);
    }
    expect(withExecution({ ...CASE_FORMS.training, doneText: 'متن خودمان' }).doneText).toBe('متن خودمان');
  });

  it('comes after an approval, is one person’s, and starts on a date the form always has', () => {
    const base = blankForm('form-x', 'نمونه');
    const run = { ...withExecution(base).steps.at(-1)!, who: ['hr' as const] };
    expect(paths({ ...base, steps: [...base.steps, run] })).toEqual([]);
    expect(paths(withExecution(base))).toEqual(['step:execute']);
    expect(paths({ ...base, steps: [run] })).toEqual(['path']);
    expect(paths({ ...base, steps: [base.steps[0], run, { ...base.steps[0], key: 'late' }] })).toEqual(['path']);
    expect(paths({ ...base, steps: [...base.steps, { ...run, everyone: true }] })).toEqual(['step:execute']);
    expect(paths({ ...base, steps: [...base.steps, { ...run, from: 'gone' }] })).toEqual(['step:execute']);
  });

  it('a course starts with what the request says', () => {
    expect(readCourseLink(courseLink('case-1-2', 3))).toEqual({ caseId: 'case-1-2', row: 3 });
    expect(readCourseLink('tr-1')).toBeNull();
    const data = { department: SALES, items: [{ title: 'اکسل', reason: 'گزارش‌ها', people: 'کارشناسان' }] };
    expect(courseFrom(data, 0)).toEqual({ title: 'اکسل', description: 'گزارش‌ها\nمشمولان: کارشناسان\nدرخواست واحد فروش' });
    expect(courseFrom(data, 5)).toBeNull();
  });
});

describe('«اجرا» after the last approval', () => {
  let admin: Agent;
  let hr: Person;
  let ceo: Person;
  let payer: Person;
  let head: Person;
  let designHead: Person;
  let seller: Person;
  let member: Person;

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    hr = await createEmployee(admin, { username: 'r.hr', department: 'd' });
    ceo = await createEmployee(admin, { username: 'r.ceo', department: 'd' });
    payer = await createEmployee(admin, { username: 'r.payer', department: 'd' });
    head = await createEmployee(admin, { username: 'r.head', department: SALES });
    designHead = await createEmployee(admin, { username: 'r.design', department: DESIGN });
    seller = await createEmployee(admin, { username: 'r.seller', department: SALES });
    member = await createEmployee(admin, { username: 'r.member', department: 'd' });
    await admin.put('/api/settings/pilot').send({ roles: [], userIds: [hr, ceo, payer, head, designHead, seller, member].map((p) => p.id) }).expect(200);
    await admin
      .put('/api/hr/settings')
      .send({
        org: { deputies: [], hrManagerIds: [hr.id], financeManagerIds: [payer.id], paymentIds: [payer.id], ceoIds: [ceo.id] },
        hr: { attendanceUrl: '', listDays: [15, 25], maxPerMonth: 2, probationMonths: 3 },
      })
      .expect(200);
    for (const [unit, headId] of [[SALES, head.id], [DESIGN, designHead.id]]) await admin.put(`/api/department_pages/${encodeURIComponent(unit)}`).send({ headId, about: '' }).expect(200);
    const one = [member.id];
    await admin.put('/api/hr/cases/settings').send({ treasuryIds: one, warehouseIds: one, itIds: one, assetsIds: one, psychologistIds: [], committeeIds: one }).expect(200);
  });
  afterAll(() => pool.end());

  const send = (by: Person, form: string, data: Record<string, unknown>, subjectId?: string) => by.agent.post('/api/hr/cases').send({ form, data, subjectId });
  const approve = (by: Person | { agent: Agent }, id: string, body: Record<string, unknown> = {}) => by.agent.post(`/api/hr/cases/${id}/decision`).send({ decision: 'approve', ...body });
  const read = async (by: Person | { agent: Agent }, id: string) => (await by.agent.get(`/api/hr/cases/${id}`).expect(200)).body;
  const waiting = async (p: Person) => (await p.agent.get('/api/hr/summary').expect(200)).body.items.map((i: { id: string }) => i.id);
  const training = { department: SALES, items: [{ title: 'اکسل', reason: 'گزارش‌ها', people: 'کارشناسان' }] };

  let before: string;
  it('an update puts it in a draft of each form and changes nothing until that draft is published', async () => {
    before = (await send(head, 'training', training).expect(201)).body.id;
    const [mine] = await db.insert(processFormVersions).values({ formId: 'salary', version: 2, definition: { ...CASE_FORMS.salary, label: 'پیش‌نویس خودمان' } }).returning();
    const migrate = async () => db.execute(sql.raw(readFileSync('drizzle/0102_form_execution.sql', 'utf8')));
    await migrate();
    await migrate();
    const drafts = await db.select().from(processFormVersions).where(eq(processFormVersions.status, 'draft'));
    expect(drafts.map((d) => `${d.formId}@${d.version}`).sort()).toEqual(['exit@2', 'salary@2', 'training@2', 'transfer@2']);
    for (const d of drafts) expect(d.definition).toEqual(d.formId === 'salary' ? mine.definition : withExecution(CASE_FORMS[d.formId as 'exit']));
    // Still the version of before, for everyone.
    expect((await send(head, 'training', training).expect(201)).body.formVersion).toBe(1);
    // The builder keeps the step as it is, and publishes it.
    const { def, draftAt } = (await hr.agent.get('/api/hr/forms/salary').expect(200)).body;
    await hr.agent.put('/api/hr/forms/salary/draft').send({ def: withExecution({ ...def, label: CASE_FORMS.salary.label }), draftAt }).expect(200);
    for (const f of FORMS) await hr.agent.post(`/api/hr/forms/${f}/publish`).send({ to: 'everyone', version: 2 }).expect(200);
    const [salary] = await db.select().from(processFormVersions).where(and(eq(processFormVersions.formId, 'salary'), eq(processFormVersions.version, 2)));
    expect(salary.definition.steps.at(-1)).toEqual(FORM_EXECUTION.salary!.step);
    // One on its way ends as it began.
    expect((await approve(hr, before).expect(200)).body.status).toBe('done');
  });

  it('a training waits with HR until it is planned; then its sender is told', async () => {
    await forget();
    const { id } = (await send(head, 'training', training).expect(201)).body;
    const approved = (await approve(hr, id).expect(200)).body;
    expect(approved).toMatchObject({ status: 'pending', currentStep: 'execute', executing: true, waitingOnMe: true, stuck: false });
    expect(await titles(head.id)).toEqual(['آموزش واحدی تأیید شد']);
    expect(await waiting(hr)).toContain(`case-${id}`);
    // Approved by everyone: its sender no longer takes it back; HR can, when it cannot be done.
    await head.agent.post(`/api/hr/cases/${id}/cancel`).send({ comment: 'نه' }).expect(403);
    expect((await read(hr, id)).can.cancel).toBe(true);
    await hr.agent.post(`/api/hr/cases/${id}/decision`).send({ decision: 'reject', comment: 'x' }).expect(400);
    await approve(head, id).expect(403);
    const done = (await approve(hr, id, { comment: 'دی‌ماه' }).expect(200)).body;
    expect(done).toMatchObject({ status: 'done', executing: false });
    expect((await titles(head.id)).at(-1)).toBe('آموزش واحدی اجرا شد');
    expect(await waiting(hr)).not.toContain(`case-${id}`);
    expect(await historyOf(id)).toEqual(['submitted', 'auto_approved:head', 'approved:hr', 'executed:execute']);
  });

  it('sending a request does not carry it out, even when its sender is the one who will', async () => {
    const { id, currentStep } = (await send(hr, 'training', training).expect(201)).body;
    expect(currentStep).toBe('head');
    expect((await approve(head, id).expect(200)).body).toMatchObject({ currentStep: 'execute', waitingOnMe: false });
    expect(await waiting(hr)).toContain(`case-${id}`);
  });

  const move = { currentTitle: 'کارشناس فروش', toDepartment: DESIGN, newTitle: 'طراح ارشد', reason: 'درخواست شاغل' };
  const placeOf = async (id: string) => (await db.select({ department: employees.department, position: employees.position }).from(employees).where(eq(employees.id, id)))[0];
  const approvedTransfer = async (subject: Person) => {
    const { id } = (await send(head, 'transfer', move, subject.id).expect(201)).body;
    for (const p of [designHead, member, ceo]) await approve(p, id).expect(200);
    return id as string;
  };

  it('a transfer changes the unit and the title only when its button is pressed, with a line in the history', async () => {
    const was = await placeOf(seller.id);
    const { id } = (await send(head, 'transfer', move, seller.id).expect(201)).body;
    // Not while it is still being approved.
    await approve(designHead, id, { move: true }).expect(400);
    for (const p of [designHead, member, ceo]) await approve(p, id).expect(200);
    expect(await placeOf(seller.id)).toEqual(was);
    // HR holds no «مدیریت کارکنان» here; what they set is only what was approved.
    await hr.agent.patch(`/api/employees/${seller.id}`).send({ department: DESIGN }).expect(403);
    expect((await read(hr, id)).execution).toMatchObject({ subject: { department: SALES, active: true }, move: { department: DESIGN, position: 'طراح ارشد' } });
    expect((await read(head, id)).execution).toBeNull();
    await approve(head, id, { move: true }).expect(403);
    expect((await approve(hr, id, { move: true }).expect(200)).body.status).toBe('done');
    expect(await placeOf(seller.id)).toEqual({ department: DESIGN, position: 'طراح ارشد' });
    const [line] = await db.select().from(auditLog).where(and(eq(auditLog.entityId, seller.id), sql`${auditLog.detail} like '%طراح ارشد%'`));
    expect(line.detail).toContain('جابه‌جایی');
    await admin.patch(`/api/employees/${seller.id}`).send(was).expect(200);
  });

  it('a transfer done elsewhere is only recorded; one of an admin is left to an admin', async () => {
    const id = await approvedTransfer(seller);
    const was = await placeOf(seller.id);
    expect((await approve(hr, id).expect(200)).body.status).toBe('done');
    expect(await placeOf(seller.id)).toEqual(was);
    const other = await approvedTransfer(seller);
    await admin.patch(`/api/employees/${seller.id}`).send({ role: 'admin' }).expect(200);
    await approve(hr, other, { move: true }).expect(403);
    expect((await read(hr, other)).status).toBe('pending');
    await admin.patch(`/api/employees/${seller.id}`).send({ role: 'employee' }).expect(200);
  });

  it('a salary change waits with whoever records payments; the colleague never sees it', async () => {
    const { id } = (await send(head, 'salary', { jobTitle: 'ک', managerNote: 'خوب' }, seller.id).expect(201)).body;
    await payer.agent.get(`/api/hr/cases/${id}`).expect(404);
    await approve(hr, id, { fields: { effectiveMonth: '1405/11', result: 'گروه ۵' } }).expect(200);
    await forget();
    expect((await approve(member, id).expect(200)).body.waitingOn.map((p: { id: string }) => p.id)).toEqual([payer.id]);
    // One message for the one who acts, not two.
    expect(await titles(payer.id)).toHaveLength(1);
    expect(await waiting(payer)).toContain(`case-${id}`);
    await seller.agent.get(`/api/hr/cases/${id}`).expect(404);
    expect((await approve(payer, id).expect(200)).body.status).toBe('done');
  });

  const clearance = async (lastDay: string) => {
    const { id } = (await send(head, 'exit', { jobTitle: 'ک', lastDay }, seller.id).expect(201)).body;
    for (const p of [hr, ceo, head, member]) await approve(p, id).expect(200);
    await approve(hr, id, { fields: { fromDate: '1404/01/01', toDate: '1405/10/01' } }).expect(200);
    await approve(payer, id, { fields: { settlement: 100 } }).expect(200);
    return { id: id as string, row: (await approve(ceo, id, { fields: { payAmount: 100 } }).expect(200)).body };
  };

  it('a clearance asks for the account to be closed on the last day, not before', async () => {
    const last = dayAt(5);
    await forget();
    const { id, row } = await clearance(last);
    expect(row).toMatchObject({ currentStep: 'execute', startsLater: last, waitingOn: [], stuck: false, daysWaiting: 0 });
    expect(await waiting(hr)).not.toContain(`case-${id}`);
    expect((await titles(hr.id)).filter((t) => t.startsWith('منتظر شما'))).toHaveLength(2);
    expect((await titles(head.id)).at(-1)).toBe('تسویه‌حساب تأیید شد');
    // They may do it ahead of time all the same.
    expect((await read(hr, id)).can.decide).toBe(true);
    const morning = (days: number) => new Date(new Date().setHours(10, 0, 0, 0) + days * 86_400_000);
    await forget();
    await processCaseReminders(morning(4));
    expect((await titles(hr.id)).filter((t) => t.includes('تسویه‌حساب'))).toEqual([]);
    await processCaseReminders(morning(5));
    await processCaseReminders(morning(5));
    expect((await titles(hr.id)).filter((t) => t.includes('منتظر شما: تسویه‌حساب'))).toHaveLength(1);
    // On the day it is among what waits on them.
    await db.update(hrCases).set({ data: sql`jsonb_set(data, '{lastDay}', to_jsonb(${dayAt(0)}::text))` }).where(eq(hrCases.id, id));
    expect(await waiting(hr)).toContain(`case-${id}`);
    await admin.patch(`/api/employees/${seller.id}`).send({ isActive: false, handoverTo: null }).expect(200);
    expect((await read(hr, id)).execution.subject).toMatchObject({ active: false, account: false });
    expect((await approve(hr, id).expect(200)).body.status).toBe('done');
  });

  it('nobody for it: the form is not sent, so nothing is approved with no one to carry it out', async () => {
    await admin
      .put('/api/hr/settings')
      .send({ org: { deputies: [], hrManagerIds: [hr.id], financeManagerIds: [payer.id], paymentIds: [], ceoIds: [ceo.id] }, hr: { attendanceUrl: '', listDays: [15, 25], maxPerMonth: 2, probationMonths: 3 } })
      .expect(200);
    expect((await send(head, 'salary', { jobTitle: 'ک', managerNote: 'خوب' }, member.id)).body.error).toBeTruthy();
    const res = await send(hr, 'salary', { jobTitle: 'ک', managerNote: 'خوب' }, designHead.id).expect(400);
    expect(res.body.error).toContain('مسئول پرداخت');
  });
});
