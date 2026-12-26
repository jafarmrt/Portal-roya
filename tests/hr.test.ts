import { and, asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '../server/db/index';
import { employees, hrEvents, hrRequests, notifications } from '../server/db/schema';
import { processHrReminders } from '../server/routes/hr';
import { toJalali } from '../shared/jalali';
import { hrSettings, inProbation, isListDay, missionTotal, nextListDay, numberToWords, orgStructure, rialWords } from '../shared/hrServices';
import { createEmployee, pathFor, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const SALES = 'فروش';
const DESIGN = 'طراحی';
const MONTH = toJalali(new Date(), 'jYYYY/jMM');
/** A day counted from today, so that a trip that is still ahead stays ahead whenever the tests run. */
const inDays = (days: number) => toJalali(new Date(Date.now() + days * 86_400_000));

const advance = (amount: number, extra: Record<string, unknown> = {}) => ({ form: 'advance', amount, month: MONTH, deductMonth: MONTH, note: '', ...extra });
const mission = (extra: Record<string, unknown> = {}) => ({
  form: 'mission',
  destination: 'شیراز',
  purpose: 'بازدید از نمایندگی',
  fromDate: inDays(10),
  toDate: inDays(12),
  costs: [
    { title: 'هزینهٔ ایاب و ذهاب', basis: 'بلیت هواپیما', amount: 40_000_000, note: '' },
    { title: 'هزینهٔ اقامت', basis: '', amount: 20_000_000, note: '' },
  ],
  ...extra,
});

const historyOf = async (id: string) =>
  (await db.select().from(hrEvents).where(eq(hrEvents.recordId, id)).orderBy(asc(hrEvents.id))).map((e) => `${e.action}${e.step ? `:${e.step}` : ''}`);
const hrNotifications = (userId: string) =>
  db.select().from(notifications).where(and(eq(notifications.userId, userId), eq(notifications.type, 'hr'))).orderBy(asc(notifications.id));

describe('«اداری و منابع انسانی»: the rules (shared)', () => {
  it('writes amounts in words, so a missing zero is noticed', () => {
    expect(numberToWords(20_000_000)).toBe('بیست میلیون');
    expect(numberToWords(1_250_000)).toBe('یک میلیون و دویست و پنجاه هزار');
    expect(numberToWords(315)).toBe('سیصد و پانزده');
    expect(rialWords(0)).toBe('صفر ریال');
  });
  it('finds the next list day, this month or the next', () => {
    expect(nextListDay([15, 25], '1405/09/10')).toBe('1405/09/15');
    expect(nextListDay([15, 25], '1405/09/15')).toBe('1405/09/15');
    expect(nextListDay([15, 25], '1405/09/20')).toBe('1405/09/25');
    expect(nextListDay([15, 25], '1405/09/26')).toBe('1405/10/15');
    expect(nextListDay([15, 25], '1405/12/26')).toBe('1406/01/15');
    expect(isListDay([15, 25], '1405/09/25')).toBe(true);
  });
  it('keeps the first months after the hire date as probation', () => {
    expect(inProbation('1405/07/10', '1405/09/01', 3)).toBe(true);
    expect(inProbation('1405/07/10', '1405/10/10', 3)).toBe(false);
    expect(inProbation('1405/11/10', '1406/01/09', 3)).toBe(true);
    expect(inProbation('', '1405/09/01', 3)).toBe(false);
    expect(inProbation('1405/09/01', '1405/09/02', 0)).toBe(false);
  });
  it('builds the chains: the unit head only when there is one, the deputy only under a deputyship', () => {
    const org = orgStructure({ deputies: [{ id: 's', title: 'معاونت فروش', personId: 'p', departments: [SALES] }], hrManagerIds: ['h'], financeManagerIds: ['h'], paymentIds: ['h'] });
    const chain = (form: 'advance' | 'mission', department: string) => pathFor(form, org, department, { [SALES]: 'head' });
    expect(chain('advance', SALES)).toEqual(['hr']);
    expect(chain('mission', SALES)).toEqual(['unitHead', 'deputy', 'hr', 'finance', 'payment', 'receipt', 'report', 'reportHead', 'reportHr', 'settle']);
    expect(chain('mission', DESIGN)).toEqual(['hr', 'finance', 'payment', 'receipt', 'report', 'reportHr', 'settle']);
    expect(missionTotal([{ amount: 5 }, { amount: 7 }])).toBe(12);
  });
  it('takes the structure from the recruitment settings until it is saved here, and fills in defaults', () => {
    expect(orgStructure({}, { hrApproverIds: ['h'], finalApproverIds: ['c'] })).toMatchObject({ hrManagerIds: ['h'], ceoIds: ['c'], financeManagerIds: [], paymentIds: [] });
    expect(orgStructure({ hrManagerIds: ['x'] }, { hrApproverIds: ['h'] }).hrManagerIds).toEqual(['x']);
    expect(hrSettings({ listDays: [30, 25, 15, 15] })).toMatchObject({ listDays: [15, 25], maxPerMonth: 2, probationMonths: 3, attendanceUrl: '' });
  });
});

describe('«اداری و منابع انسانی»: the forms and their chains', () => {
  let admin: Agent;
  let hrExpert: Person;
  let hrManager: Person;
  let finance: Person;
  let payer: Person;
  let salesHead: Person;
  let deputy: Person;
  let seller: Person;
  let seller2: Person;
  let designer: Person;
  let newcomer: Person;

  const orgBody = () => ({
    org: {
      deputies: [{ id: 'sales', title: 'معاونت فروش', personId: deputy.id, departments: [SALES] }],
      hrManagerIds: [hrManager.id],
      financeManagerIds: [finance.id],
      paymentIds: [payer.id],
      ceoIds: [],
    },
    hr: { attendanceUrl: 'https://kara.example.local', listDays: [15, 25], maxPerMonth: 2, probationMonths: 3 },
  });

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    const role = (await admin.post('/api/roles').send({ name: 'کارشناس اداری', description: '', permissions: ['hr.manage'] }).expect(201)).body;
    hrExpert = await createEmployee(admin, { username: 'hr.expert', department: 'd', role: role.id });
    hrManager = await createEmployee(admin, { username: 'hr.manager', department: 'd' });
    finance = await createEmployee(admin, { username: 'hr.finance', department: 'd' });
    payer = await createEmployee(admin, { username: 'hr.payer', department: 'd' });
    salesHead = await createEmployee(admin, { username: 'hr.saleshead', department: SALES });
    deputy = await createEmployee(admin, { username: 'hr.deputy', department: SALES });
    seller = await createEmployee(admin, { username: 'hr.seller', department: SALES });
    seller2 = await createEmployee(admin, { username: 'hr.seller2', department: SALES });
    designer = await createEmployee(admin, { username: 'hr.designer', department: DESIGN });
    newcomer = await createEmployee(admin, { username: 'hr.newcomer', department: DESIGN });
    await db.update(employees).set({ hireDate: toJalali(new Date()) }).where(eq(employees.id, newcomer.id));
    await db.update(employees).set({ hireDate: '1400/01/01', employeeCode: '1234' }).where(eq(employees.id, seller.id));
    await admin.put(`/api/department_pages/${encodeURIComponent(SALES)}`).send({ headId: salesHead.id, about: '' }).expect(200);
  });
  afterAll(() => pool.end());

  it('starts in preview: hidden from colleagues outside the pilot group, its settings reachable by its manager', async () => {
    expect((await seller.agent.get('/api/hr/summary').expect(200)).body.hidden).toBe(true);
    await seller.agent.post('/api/hr/requests').send(advance(10_000_000)).expect(404);
    await hrExpert.agent.put('/api/hr/settings').send(orgBody()).expect(200);
    await seller.agent.put('/api/hr/settings').send(orgBody()).expect(404);
    const everyone = [hrExpert, hrManager, finance, payer, salesHead, deputy, seller, seller2, designer, newcomer].map((p) => p.id);
    await admin.put('/api/settings/pilot').send({ roles: [], userIds: everyone }).expect(200);
    await seller.agent.put('/api/hr/settings').send(orgBody()).expect(403);
  });

  it('shares the structure with recruitment: its settings show the deputy and the HR manager set here', async () => {
    const rec = (await admin.get('/api/recruitment/settings').expect(200)).body.settings;
    expect(rec.deputies[0].personId).toBe(deputy.id);
    expect(rec.hrApproverIds).toEqual([hrManager.id]);
    const settings = (await hrExpert.agent.get('/api/hr/settings').expect(200)).body;
    expect(settings.org.financeManagerIds).toEqual([finance.id]);
    expect(settings.hr.attendanceUrl).toBe('https://kara.example.local');
    // Saving the recruitment settings writes the shared roles back.
    await admin.put('/api/recruitment/settings').send({ ...rec, hrApproverIds: [hrManager.id, hrExpert.id], finalApproverIds: [] }).expect(200);
    expect((await hrExpert.agent.get('/api/hr/settings').expect(200)).body.org.hrManagerIds).toEqual([hrManager.id, hrExpert.id]);
    await hrExpert.agent.put('/api/hr/settings').send(orgBody()).expect(200);
  });

  it('shows the chain with names before a form is sent', async () => {
    const preview = (await seller.agent.get('/api/hr/preview?form=mission').expect(200)).body.steps;
    expect(preview.map((s: { step: string }) => s.step)).toEqual(['unitHead', 'deputy', 'hr', 'finance', 'payment', 'receipt', 'report', 'reportHead', 'reportHr', 'settle']);
    expect(preview[0].approvers[0].id).toBe(salesHead.id);
  });

  let advanceId: string;
  it('an advance goes to HR only, and nobody else reads it (not even the unit head)', async () => {
    const created = (await seller.agent.post('/api/hr/requests').send(advance(30_000_000, { note: 'هزینهٔ درمان' })).expect(201)).body;
    advanceId = created.id;
    expect(created).toMatchObject({ status: 'pending', currentStep: 'hr', amount: 30_000_000, mine: true });
    expect(created.subject.code).toBe('1234');
    const row = (await db.select().from(hrRequests).where(eq(hrRequests.id, advanceId)))[0];
    expect(row.steps).toEqual(['hr']);
    expect(row.formCode).toBe('F-FI-006');
    await salesHead.agent.get(`/api/hr/requests/${advanceId}`).expect(404);
    await seller2.agent.get(`/api/hr/requests/${advanceId}`).expect(404);
    expect((await hrManager.agent.get('/api/hr/summary').expect(200)).body.waiting).toBe(1);
    expect((await hrNotifications(hrManager.id)).at(-1)?.title).toContain('منتظر تأیید شما');
  });

  it('one advance waits for the list at a time; a newcomer in probation gets none', async () => {
    const again = await seller.agent.post('/api/hr/requests').send(advance(5_000_000)).expect(400);
    expect(again.body.error).toContain('هنوز به فهرست مساعده نرفته');
    const blocked = await newcomer.agent.post('/api/hr/requests').send(advance(5_000_000)).expect(400);
    expect(blocked.body.error).toContain('دورهٔ آزمایشی');
    expect((await newcomer.agent.get('/api/hr/summary').expect(200)).body.forms.advance.blocked).toContain('دورهٔ آزمایشی');
    // The form card says why before the colleague fills it in, and the dashboard shows where the first one is.
    const summary = (await seller.agent.get('/api/hr/summary').expect(200)).body;
    expect(summary.forms.advance.blocked).toContain('هنوز به فهرست مساعده نرفته');
    expect(summary.mine.map((r: { id: string }) => r.id)).toEqual([advanceId]);
  });

  it('HR approves with a smaller amount; the advance waits for the next list', async () => {
    await seller.agent.post(`/api/hr/requests/${advanceId}/decision`).send({ decision: 'approve' }).expect(403);
    const approved = (await hrManager.agent.post(`/api/hr/requests/${advanceId}/decision`).send({ decision: 'approve', amount: 25_000_000, comment: 'تا نصف حقوق' }).expect(200)).body;
    expect(approved).toMatchObject({ status: 'approved', amount: 25_000_000, batch: null });
    expect(approved.nextListDate).toMatch(/^\d{4}\/\d{2}\/(15|25)$/);
    expect(await historyOf(advanceId)).toEqual(['submitted', 'approved:hr']);
    expect((await hrNotifications(seller.id)).at(-1)?.title).toContain('تأیید شد');
  });

  it('approves several advances at once from the inbox', async () => {
    const a = (await designer.agent.post('/api/hr/requests').send(advance(8_000_000)).expect(201)).body;
    const b = (await seller2.agent.post('/api/hr/requests').send(advance(9_000_000)).expect(201)).body;
    const result = (await hrManager.agent.post('/api/hr/decisions').send({ ids: [a.id, b.id, advanceId] }).expect(200)).body;
    expect(result).toEqual({ approved: 2, failed: [advanceId] });
  });

  let batchId: string;
  it('HR closes the list; the finance manager takes a row out and approves the rest; finance records the payment', async () => {
    await seller.agent.get('/api/hr/advances').expect(404);
    const list = (await hrManager.agent.get('/api/hr/advances').expect(200)).body;
    expect(list.pool).toHaveLength(3);
    await finance.agent.post('/api/hr/batches').send({}).expect(403);
    const batch = (await hrManager.agent.post('/api/hr/batches').send({}).expect(201)).body;
    batchId = batch.id;
    expect(batch).toMatchObject({ status: 'finance', count: 3, total: 25_000_000 + 8_000_000 + 9_000_000 });
    expect((await hrNotifications(finance.id)).at(-1)?.title).toContain('فهرست مساعده منتظر تأیید شما');
    // Finance now reads the advances in the list.
    await finance.agent.get(`/api/hr/requests/${advanceId}`).expect(200);
    const seller2Row = batch.items.find((r: { subject: { id: string } }) => r.subject.id === seller2.id);
    await payer.agent.post(`/api/hr/batches/${batchId}/approve`).send({}).expect(403);
    const approved = (await finance.agent.post(`/api/hr/batches/${batchId}/approve`).send({ removed: [{ id: seller2Row.id, comment: 'کسر اقساط وام' }] }).expect(200)).body;
    expect(approved).toMatchObject({ status: 'payment', count: 2, total: 33_000_000 });
    expect((await seller2.agent.get(`/api/hr/requests/${seller2Row.id}`).expect(200)).body.status).toBe('rejected');
    const paid = (await payer.agent.post(`/api/hr/batches/${batchId}/paid`).send({ date: toJalali(new Date()), reference: 'س-۱۲۳' }).expect(200)).body;
    expect(paid.status).toBe('paid');
    const mine = (await seller.agent.get(`/api/hr/requests/${advanceId}`).expect(200)).body;
    expect(mine).toMatchObject({ status: 'done', paymentRef: 'س-۱۲۳' });
    expect(await historyOf(advanceId)).toEqual(['submitted', 'approved:hr', 'listed', 'list_approved:finance', 'list_paid:payment']);
    expect((await hrNotifications(seller.id)).at(-1)?.title).toBe('مساعدهٔ شما واریز شد');
  });

  it('counts the advances against the month: at most twice from one month\'s salary', async () => {
    const second = (await seller.agent.post('/api/hr/requests').send(advance(1_000_000)).expect(201)).body;
    await hrManager.agent.post(`/api/hr/requests/${second.id}/decision`).send({ decision: 'approve' }).expect(200);
    await hrManager.agent.post('/api/hr/batches').send({ ids: [second.id] }).expect(201);
    const third = await seller.agent.post('/api/hr/requests').send(advance(1_000_000)).expect(400);
    expect(third.body.error).toContain('حداکثر');
  });

  let missionId: string;
  it('a mission goes past the unit head, the deputy and HR, each may change the amount', async () => {
    const created = (await seller.agent.post('/api/hr/requests').send(mission()).expect(201)).body;
    missionId = created.id;
    expect(created).toMatchObject({ status: 'pending', currentStep: 'unitHead', amount: 60_000_000, requestedAmount: 60_000_000 });
    // The deputy reads it only once it reaches them.
    await deputy.agent.post(`/api/hr/requests/${missionId}/decision`).send({ decision: 'approve' }).expect(404);
    await salesHead.agent.post(`/api/hr/requests/${missionId}/decision`).send({ decision: 'approve', amount: 50_000_000 }).expect(200);
    await deputy.agent.post(`/api/hr/requests/${missionId}/decision`).send({ decision: 'approve' }).expect(200);
    const atHr = (await hrManager.agent.post(`/api/hr/requests/${missionId}/decision`).send({ decision: 'approve', amount: 45_000_000 }).expect(200)).body;
    expect(atHr).toMatchObject({ currentStep: 'finance', amount: 45_000_000 });
    // The finance manager only orders the payment; the amount is HR's.
    await finance.agent.post(`/api/hr/requests/${missionId}/decision`).send({ decision: 'approve', amount: 1 }).expect(403);
    await finance.agent.post(`/api/hr/requests/${missionId}/decision`).send({ decision: 'approve' }).expect(200);
    await seller.agent.post(`/api/hr/requests/${missionId}/paid`).send({ reference: 'x' }).expect(403);
    const paid = (await payer.agent.post(`/api/hr/requests/${missionId}/paid`).send({ reference: '۴۵۶' }).expect(200)).body;
    expect(paid).toMatchObject({ currentStep: 'receipt', paymentRef: '۴۵۶' });
    expect((await hrNotifications(seller.id)).at(-1)?.title).toBe('مساعدهٔ مأموریت پرداخت شد');
    const received = (await seller.agent.post(`/api/hr/requests/${missionId}/received`).send({}).expect(200)).body;
    // Received: now the trip, and after it the settlement report.
    expect(received).toMatchObject({ status: 'pending', currentStep: 'report', waitingOnMe: true, advancePaid: 45_000_000, balance: null });
    expect(await historyOf(missionId)).toEqual(['submitted', 'approved:unitHead', 'approved:deputy', 'approved:hr', 'approved:finance', 'paid:payment', 'received:receipt']);
    const events = await db.select().from(hrEvents).where(eq(hrEvents.recordId, missionId)).orderBy(asc(hrEvents.id));
    expect(events.map((e) => e.amount)).toEqual([60_000_000, 50_000_000, null, 45_000_000, null, 45_000_000, 45_000_000]);
    // The list's tracker says who did each finished step and on which day; the step ahead has neither.
    const listed = (await seller.agent.get('/api/hr/requests').expect(200)).body.requests.find((r: { id: string }) => r.id === missionId);
    const stepOf = (step: string) => listed.steps.find((s: { step: string }) => s.step === step);
    expect(stepOf('unitHead')).toMatchObject({ state: 'done', doneBy: events[1].actorName, doneAt: toJalali(events[1].createdAt) });
    expect(stepOf('receipt')).toMatchObject({ state: 'done', doneBy: events[6].actorName });
    expect(stepOf('report').doneBy).toBeUndefined();
    // The trip is still ahead, so the report waits on nobody yet: no badge, no notice.
    const summary = (await seller.agent.get('/api/hr/summary').expect(200)).body;
    expect(summary.items.some((i: { id: string }) => i.id === missionId)).toBe(false);
    expect((await hrNotifications(seller.id)).at(-1)?.title).toBe('مساعدهٔ مأموریت پرداخت شد');
  });

  it('after the trip: the colleague reports the costs, the unit head and HR approve them, finance settles the difference', async () => {
    // Paid out, so it is settled rather than cancelled.
    const detail = (await seller.agent.get(`/api/hr/requests/${missionId}`).expect(200)).body;
    expect(detail.can).toMatchObject({ report: true, cancel: false, decide: false });
    await seller.agent.post(`/api/hr/requests/${missionId}/cancel`).send({ comment: 'x' }).expect(403);
    await salesHead.agent.post(`/api/hr/requests/${missionId}/report`).send({ costs: [] }).expect(403);
    const reported = (
      await seller.agent
        .post(`/api/hr/requests/${missionId}/report`)
        .send({
          costs: [
            { title: 'هزینهٔ ایاب و ذهاب', basis: 'بلیت رفت و برگشت', amount: 38_000_000, note: '' },
            { title: 'هزینهٔ اقامت', basis: 'فاکتور هتل', amount: 14_000_000, note: 'دو شب' },
          ],
          note: 'یک روز زودتر برگشتم',
        })
        .expect(200)
    ).body;
    expect(reported).toMatchObject({ currentStep: 'reportHead', balance: 7_000_000, data: { settlement: { reportedTotal: 52_000_000, approvedTotal: 52_000_000 } } });
    expect((await hrNotifications(salesHead.id)).at(-1)?.title).toContain('تسویهٔ');
    // A settlement is lowered or sent back, never rejected; and not raised above what was reported.
    await salesHead.agent.post(`/api/hr/requests/${missionId}/decision`).send({ decision: 'reject', comment: 'نه' }).expect(400);
    await salesHead.agent.post(`/api/hr/requests/${missionId}/decision`).send({ decision: 'approve', amount: 60_000_000 }).expect(400);
    const lowered = (await salesHead.agent.post(`/api/hr/requests/${missionId}/decision`).send({ decision: 'approve', amount: 50_000_000, comment: 'سقف اقامت' }).expect(200)).body;
    expect(lowered).toMatchObject({ currentStep: 'reportHr', balance: 5_000_000, data: { settlement: { reportedTotal: 52_000_000, approvedTotal: 50_000_000 } } });
    // HR sends it back for a voucher; the colleague corrects it and it starts the settlement again.
    const back = (await hrManager.agent.post(`/api/hr/requests/${missionId}/decision`).send({ decision: 'return', comment: 'شمارهٔ فاکتور هتل را بنویسید' }).expect(200)).body;
    expect(back).toMatchObject({ status: 'pending', currentStep: 'report' });
    expect((await hrNotifications(seller.id)).at(-1)?.title).toBe('گزارش تسویهٔ مأموریت برای اصلاح برگشت');
    await seller.agent
      .post(`/api/hr/requests/${missionId}/report`)
      .send({
        costs: [
          { title: 'هزینهٔ ایاب و ذهاب', basis: 'بلیت رفت و برگشت', amount: 38_000_000, note: '' },
          { title: 'هزینهٔ اقامت', basis: 'فاکتور هتل ۹۱۲', amount: 12_000_000, note: '' },
        ],
      })
      .expect(200);
    await salesHead.agent.post(`/api/hr/requests/${missionId}/decision`).send({ decision: 'approve' }).expect(200);
    const approved = (await hrManager.agent.post(`/api/hr/requests/${missionId}/decision`).send({ decision: 'approve' }).expect(200)).body;
    expect(approved).toMatchObject({ currentStep: 'settle', balance: 5_000_000, waitingOn: [{ id: payer.id }] });
    expect((await hrNotifications(payer.id)).at(-1)?.title).toContain('منتظر تسویه');
    await seller.agent.post(`/api/hr/requests/${missionId}/settled`).send({ reference: 'x' }).expect(403);
    const settled = (await payer.agent.post(`/api/hr/requests/${missionId}/settled`).send({ reference: '۸۸۰' }).expect(200)).body;
    expect(settled).toMatchObject({ status: 'done', data: { settlement: { reference: '۸۸۰', approvedTotal: 50_000_000 } } });
    expect((await hrNotifications(seller.id)).at(-1)?.title).toBe('مأموریت برون‌شهری تسویه شد');
    expect(await historyOf(missionId)).toEqual([
      'submitted',
      'approved:unitHead',
      'approved:deputy',
      'approved:hr',
      'approved:finance',
      'paid:payment',
      'received:receipt',
      'reported:report',
      'approved:reportHead',
      'returned:reportHr',
      'reported:report',
      'approved:reportHead',
      'approved:reportHr',
      'settled:settle',
    ]);
  });

  it('the unit head sends a mission for a colleague of the unit; their own step passes, others cannot send for someone else', async () => {
    const created = (await salesHead.agent.post('/api/hr/requests').send(mission({ subjectId: seller2.id, costs: [] })).expect(201)).body;
    expect(created).toMatchObject({ currentStep: 'deputy', amount: 0, subject: { id: seller2.id } });
    expect(await historyOf(created.id)).toEqual(['submitted', 'auto_approved:unitHead']);
    // Without an advance there is nothing for finance before the trip: after HR it waits for the report.
    await deputy.agent.post(`/api/hr/requests/${created.id}/decision`).send({ decision: 'approve' }).expect(200);
    const atReport = (await hrManager.agent.post(`/api/hr/requests/${created.id}/decision`).send({ decision: 'approve' }).expect(200)).body;
    expect(atReport).toMatchObject({ status: 'pending', currentStep: 'report', waitingOn: [{ id: seller2.id }] });
    // No costs: the unit head (who sent it, but did not report it) still checks it; nothing is left to settle.
    await seller2.agent.post(`/api/hr/requests/${created.id}/report`).send({ costs: [] }).expect(200);
    await salesHead.agent.post(`/api/hr/requests/${created.id}/decision`).send({ decision: 'approve' }).expect(200);
    const done = (await hrManager.agent.post(`/api/hr/requests/${created.id}/decision`).send({ decision: 'approve' }).expect(200)).body;
    expect(done).toMatchObject({ status: 'done', balance: 0 });
    expect(done.steps.find((s: { step: string }) => s.step === 'settle').state).toBe('skipped');
    await seller.agent.post('/api/hr/requests').send(mission({ subjectId: seller2.id })).expect(403);
    await salesHead.agent.post('/api/hr/requests').send(mission({ subjectId: designer.id })).expect(403);
  });

  it('a colleague without a portal account: whoever sent the mission for them confirms the receipt', async () => {
    const worker = (await admin.post('/api/employees').send({ hasAccount: false, firstName: 'رضا', lastName: 'نوری', position: 'نصاب', department: SALES }).expect(201)).body;
    const workerId = worker.employee?.id ?? worker.id;
    const created = (await salesHead.agent.post('/api/hr/requests').send(mission({ subjectId: workerId })).expect(201)).body;
    await deputy.agent.post(`/api/hr/requests/${created.id}/decision`).send({ decision: 'approve' }).expect(200);
    await hrManager.agent.post(`/api/hr/requests/${created.id}/decision`).send({ decision: 'approve' }).expect(200);
    await finance.agent.post(`/api/hr/requests/${created.id}/decision`).send({ decision: 'approve' }).expect(200);
    const paid = (await payer.agent.post(`/api/hr/requests/${created.id}/paid`).send({ reference: '77' }).expect(200)).body;
    expect(paid).toMatchObject({ currentStep: 'receipt', waitingOn: [{ id: salesHead.id }] });
    const received = (await salesHead.agent.post(`/api/hr/requests/${created.id}/received`).send({}).expect(200)).body;
    expect(received).toMatchObject({ currentStep: 'report', waitingOn: [{ id: salesHead.id }] });
    // The sender reports the costs too, so their own settlement check passes on to HR.
    const reported = (await salesHead.agent.post(`/api/hr/requests/${created.id}/report`).send({ costs: [{ title: 'هزینهٔ غذا', amount: 2_000_000 }] }).expect(200)).body;
    expect(reported).toMatchObject({ currentStep: 'reportHr', balance: 2_000_000 - 60_000_000 });
    expect((await historyOf(created.id)).slice(-2)).toEqual(['reported:report', 'auto_approved:reportHead']);
  });

  it('asks for the settlement report once the trip is over, and counts it as waiting then', async () => {
    const created = (await designer.agent.post('/api/hr/requests').send(mission({ fromDate: '1405/01/10', toDate: '1405/01/12', costs: [] })).expect(201)).body;
    const atReport = (await hrManager.agent.post(`/api/hr/requests/${created.id}/decision`).send({ decision: 'approve' }).expect(200)).body;
    expect(atReport.currentStep).toBe('report');
    expect((await hrNotifications(designer.id)).at(-1)?.title).toBe('گزارش تسویهٔ مأموریت را بفرستید');
    const summary = (await designer.agent.get('/api/hr/summary').expect(200)).body;
    expect(summary.items.find((i: { id: string }) => i.id === created.id)).toMatchObject({ detail: 'گزارش تسویهٔ مأموریت' });
    // Not paid out, so a trip that did not happen can still be cancelled.
    expect((await designer.agent.get(`/api/hr/requests/${created.id}`).expect(200)).body.can.cancel).toBe(true);
    await designer.agent.post(`/api/hr/requests/${created.id}/cancel`).send({ comment: 'سفر انجام نشد' }).expect(200);
  });

  it('a unit outside any deputyship and without a head goes straight to HR', async () => {
    const created = (await designer.agent.post('/api/hr/requests').send(mission()).expect(201)).body;
    expect(created.currentStep).toBe('hr');
    // Returned for correction, corrected and sent again.
    await hrManager.agent.post(`/api/hr/requests/${created.id}/decision`).send({ decision: 'return' }).expect(400);
    await hrManager.agent.post(`/api/hr/requests/${created.id}/decision`).send({ decision: 'return', comment: 'تاریخ‌ها را اصلاح کنید' }).expect(200);
    const back = (await designer.agent.get(`/api/hr/requests/${created.id}`).expect(200)).body;
    expect(back).toMatchObject({ status: 'returned', waitingOnMe: true, can: { edit: true } });
    await designer.agent.put(`/api/hr/requests/${created.id}`).send(mission({ toDate: inDays(9) })).expect(400);
    const again = (await designer.agent.put(`/api/hr/requests/${created.id}`).send({ ...mission({ toDate: inDays(13) }), comment: 'اصلاح شد' }).expect(200)).body;
    expect(again).toMatchObject({ status: 'pending', currentStep: 'hr' });
    await hrManager.agent.post(`/api/hr/requests/${created.id}/decision`).send({ decision: 'reject', comment: 'بودجه ندارد' }).expect(200);
    expect((await designer.agent.get(`/api/hr/requests/${created.id}`).expect(200)).body.status).toBe('rejected');
    expect(await historyOf(created.id)).toEqual(['submitted', 'returned:hr', 'resubmitted', 'rejected:hr']);
  });

  it('the requester cancels a request still in its chain, not one already approved past it', async () => {
    const created = (await designer.agent.post('/api/hr/requests').send(mission({ costs: [] })).expect(201)).body;
    await seller.agent.post(`/api/hr/requests/${created.id}/cancel`).send({ comment: 'x' }).expect(404);
    await designer.agent.post(`/api/hr/requests/${created.id}/cancel`).send({ comment: '' }).expect(400);
    const cancelled = (await designer.agent.post(`/api/hr/requests/${created.id}/cancel`).send({ comment: 'سفر لغو شد' }).expect(200)).body;
    expect(cancelled.status).toBe('cancelled');
    await seller.agent.post(`/api/hr/requests/${missionId}/cancel`).send({ comment: 'x' }).expect(403);
  });

  it('a form is not sent while a step it needs has nobody', async () => {
    await hrExpert.agent.put('/api/hr/settings').send({ ...orgBody(), org: { ...orgBody().org, paymentIds: [] } }).expect(200);
    const res = await designer.agent.post('/api/hr/requests').send(advance(1_000_000, { month: '1405/01', deductMonth: '1405/01' })).expect(400);
    expect(res.body.error).toContain('ثبت پرداخت');
    await hrExpert.agent.put('/api/hr/settings').send(orgBody()).expect(200);
  });

  it('lists only what each person may read: their own, their inbox, and everything for HR', async () => {
    const mine = (await seller.agent.get('/api/hr/requests').expect(200)).body.requests;
    expect(mine.every((r: { mine: boolean }) => r.mine)).toBe(true);
    const head = (await salesHead.agent.get('/api/hr/requests').expect(200)).body.requests;
    expect(head.every((r: { form: string }) => r.form === 'mission')).toBe(true);
    const all = (await hrExpert.agent.get('/api/hr/requests').expect(200)).body.requests;
    expect(all.length).toBeGreaterThan(head.length);
  });

  it('a substitute acts for an away approver: in their inbox, signing «به جانشینی از …», until it is cancelled', async () => {
    const sub = await createEmployee(admin, { username: 'hr.substitute', department: 'd' });
    const everyone = [hrExpert, hrManager, finance, payer, salesHead, deputy, seller, seller2, designer, newcomer, sub].map((p) => p.id);
    await admin.put('/api/settings/pilot').send({ roles: [], userIds: everyone }).expect(200);
    const today = toJalali(new Date());
    // Only HR names someone else's substitute; nobody is their own; the days are checked.
    await seller.agent.post('/api/hr/delegations').send({ personId: hrManager.id, substituteId: sub.id, from: today, to: today }).expect(403);
    await hrManager.agent.post('/api/hr/delegations').send({ substituteId: hrManager.id, from: today, to: today }).expect(400);
    await hrManager.agent.post('/api/hr/delegations').send({ substituteId: sub.id, from: '1400/01/01', to: '1400/01/02' }).expect(400);
    await hrManager.agent.post('/api/hr/delegations').send({ substituteId: sub.id, from: '1405/01/01', to: '1405/12/29' }).expect(400);
    const made = (await hrManager.agent.post('/api/hr/delegations').send({ substituteId: sub.id, from: today, to: today, note: 'مرخصی' }).expect(201)).body;
    expect(made).toMatchObject({ active: true, mine: true, substitute: { id: sub.id } });
    expect((await hrNotifications(sub.id)).at(-1)?.title).toContain('جانشین');
    // Saving the settings keeps it.
    await hrExpert.agent.put('/api/hr/settings').send(orgBody()).expect(200);
    expect((await sub.agent.get('/api/hr/delegations').expect(200)).body.delegations).toMatchObject([{ id: made.id, standing: true, canCancel: false }]);

    const created = (await designer.agent.post('/api/hr/requests').send(mission({ costs: [] })).expect(201)).body;
    expect(created.waitingOn).toEqual(expect.arrayContaining([expect.objectContaining({ id: hrManager.id }), expect.objectContaining({ id: sub.id, for: expect.any(String) })]));
    const summary = (await sub.agent.get('/api/hr/summary').expect(200)).body;
    expect(summary).toMatchObject({ approver: true });
    expect(summary.items.some((i: { id: string }) => i.id === created.id)).toBe(true);
    await sub.agent.post(`/api/hr/requests/${created.id}/decision`).send({ decision: 'approve', comment: 'مدارک کامل است' }).expect(200);
    const [signed] = await db.select().from(hrEvents).where(and(eq(hrEvents.recordId, created.id), eq(hrEvents.step, 'hr')));
    expect(signed).toMatchObject({ action: 'approved', actorId: sub.id });
    expect(signed.comment).toMatch(/^به جانشینی از .+ · مدارک کامل است$/);

    // The substitute does not cancel it; the person (or HR) does, and the substitute's part ends.
    await sub.agent.delete(`/api/hr/delegations/${made.id}`).expect(403);
    await hrManager.agent.delete(`/api/hr/delegations/${made.id}`).expect(200);
    const next = (await designer.agent.post('/api/hr/requests').send(mission({ costs: [] })).expect(201)).body;
    expect(next.waitingOn.map((p: { id: string }) => p.id)).toEqual([hrManager.id]);
    await sub.agent.get(`/api/hr/requests/${next.id}`).expect(404);
    await designer.agent.post(`/api/hr/requests/${next.id}/cancel`).send({ comment: 'آزمون' }).expect(200);
  });

  it('reminds approvers after two working days, once', async () => {
    const created = (await designer.agent.post('/api/hr/requests').send(mission({ costs: [] })).expect(201)).body;
    const later = new Date(Date.now() + 6 * 86_400_000);
    later.setHours(10, 0, 0, 0);
    const before = (await hrNotifications(hrManager.id)).length;
    // A Friday or a holiday sends nothing; try the next days until a working one.
    let sent = 0;
    for (let i = 0; i < 4 && sent === 0; i++) {
      sent = await processHrReminders(new Date(later.getTime() + i * 86_400_000));
    }
    expect(sent).toBeGreaterThan(0);
    const after = await hrNotifications(hrManager.id);
    expect(after.length).toBeGreaterThan(before);
    expect(after.some((n) => n.linkId === created.id && n.title.startsWith('یادآوری'))).toBe(true);
  });
});
