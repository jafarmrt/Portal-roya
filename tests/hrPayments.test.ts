import { and, asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '../server/db/index';
import { employees, hrBatches, hrEvents, hrRequests, notifications } from '../server/db/schema';
import { toJalali } from '../shared/jalali';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

type Person = Awaited<ReturnType<typeof createEmployee>>;
interface Item {
  id: string;
  status: string;
  paymentRef: string;
  paidDate: string;
  unpaidReason: string | null;
  canUndo: boolean;
  subject: { id: string };
}

const MONTH = toJalali(new Date(), 'jYYYY/jMM');
const TODAY = toJalali(new Date());
const inDays = (days: number) => toJalali(new Date(Date.now() + days * 86_400_000));
const YESTERDAY = inDays(-1);

const eventsOf = async (id: string) => (await db.select().from(hrEvents).where(eq(hrEvents.recordId, id)).orderBy(asc(hrEvents.id))).map((e) => e.action);
const lastNotice = async (userId: string) =>
  (await db.select().from(notifications).where(and(eq(notifications.userId, userId), eq(notifications.type, 'hr'))).orderBy(asc(notifications.id))).at(-1);

describe('correcting a recorded payment', () => {
  let hrManager: Person;
  let finance: Person;
  let payer: Person;
  let payer2: Person;
  let head: Person;
  let staff: Person[];
  let batchId: string;

  const itemOf = (batch: { items: Item[] }, p: Person) => batch.items.find((r) => r.subject.id === p.id)!;
  const batchAs = async (p: Person) => (await p.agent.get(`/api/hr/batches/${batchId}`).expect(200)).body;

  beforeAll(async () => {
    await resetDatabase();
    const admin = await setupAdmin();
    hrManager = await createEmployee(admin, { username: 'pay.hr', department: 'd' });
    finance = await createEmployee(admin, { username: 'pay.finance', department: 'd' });
    payer = await createEmployee(admin, { username: 'pay.payer', department: 'd' });
    payer2 = await createEmployee(admin, { username: 'pay.payer2', department: 'd' });
    head = await createEmployee(admin, { username: 'pay.head', department: 'فروش' });
    staff = [];
    for (const n of [1, 2, 3]) staff.push(await createEmployee(admin, { username: `pay.staff${n}`, department: 'فروش' }));
    await db.update(employees).set({ hireDate: '1400/01/01' });
    await admin.put('/api/settings/features/hrServices').send({ state: 'on' }).expect(200);
    await admin.put('/api/hr/settings').send({ org: { hrManagerIds: [hrManager.id], financeManagerIds: [finance.id], paymentIds: [payer.id, payer2.id] } }).expect(200);
    await admin.put(`/api/department_pages/${encodeURIComponent('فروش')}`).send({ headId: head.id, about: '' }).expect(200);

    for (const [i, p] of staff.entries()) {
      const r = (await p.agent.post('/api/hr/requests').send({ form: 'advance', amount: (i + 1) * 10_000_000, month: MONTH, deductMonth: MONTH, note: '' }).expect(201)).body;
      await hrManager.agent.post(`/api/hr/requests/${r.id}/decision`).send({ decision: 'approve' }).expect(200);
    }
    batchId = (await hrManager.agent.post('/api/hr/batches').send({}).expect(201)).body.id;
    await finance.agent.post(`/api/hr/batches/${batchId}/approve`).send({}).expect(200);
  });
  afterAll(() => pool.end());

  it('a row that did not go through is set apart when the payment is recorded, and stays for the payer', async () => {
    const failed = itemOf(await batchAs(payer), staff[0]);
    await payer.agent.post(`/api/hr/batches/${batchId}/paid`).send({ date: TODAY, reference: '۱۰۰', failed: [{ id: failed.id, comment: ' ' }] }).expect(400);
    await payer.agent.post(`/api/hr/batches/${batchId}/paid`).send({ date: TODAY, reference: '۱۰۰', failed: [{ id: 'other', comment: 'x' }] }).expect(400);
    const after = (await payer.agent.post(`/api/hr/batches/${batchId}/paid`).send({ date: TODAY, reference: '۱۰۰', failed: [{ id: failed.id, comment: 'حساب بسته است' }] }).expect(200)).body;
    expect(after).toMatchObject({ status: 'payment', count: 3, unpaid: 1, waitingOnMe: true, paidDate: TODAY, paymentRef: '۱۰۰' });
    expect(itemOf(after, staff[0])).toMatchObject({ status: 'approved', unpaidReason: 'حساب بسته است', paymentRef: '' });
    expect(itemOf(after, staff[1])).toMatchObject({ status: 'done', paymentRef: '۱۰۰', paidDate: TODAY, canUndo: true });
    expect(await lastNotice(staff[0].id)).toMatchObject({ title: 'واریز مساعدهٔ شما انجام نشد' });
    expect((await lastNotice(staff[1].id))?.title).toBe('مساعدهٔ شما واریز شد');
    expect((await lastNotice(finance.id))?.title).toContain('۱ ردیف واریز نشد');
    expect((await payer.agent.get('/api/hr/summary').expect(200)).body.items).toMatchObject([{ id: batchId, detail: 'منتظر واریز' }]);
  });

  it('the row is paid later, on its own day and document, and the list is then paid', async () => {
    const after = (await payer2.agent.post(`/api/hr/batches/${batchId}/paid`).send({ date: TODAY, reference: '۱۰۱' }).expect(200)).body;
    expect(after).toMatchObject({ status: 'paid', unpaid: 0 });
    expect(after.payments.map((p: { reference: string; ids: string[]; canFix: boolean }) => [p.reference, p.ids.length, p.canFix]).sort()).toEqual([['۱۰۰', 2, false], ['۱۰۱', 1, true]]);
    expect(itemOf(after, staff[0])).toMatchObject({ status: 'done', paymentRef: '۱۰۱', unpaidReason: null });
    expect(await eventsOf(itemOf(after, staff[0]).id)).toEqual(['submitted', 'approved', 'listed', 'list_approved', 'pay_failed', 'list_paid']);
  });

  it('whoever recorded it corrects the day and the document with a reason; the finance manager is told', async () => {
    const batch = await batchAs(payer);
    const ids = batch.payments.find((p: { reference: string }) => p.reference === '۱۰۰').ids;
    const fix = { ids, date: YESTERDAY, reference: '۱۱۰', comment: 'شمارهٔ سند جابه‌جا شده بود' };
    await payer.agent.put(`/api/hr/batches/${batchId}/payment`).send({ ...fix, comment: '' }).expect(400);
    await payer.agent.put(`/api/hr/batches/${batchId}/payment`).send({ ...fix, date: TODAY, reference: '۱۰۰' }).expect(400);
    await payer2.agent.put(`/api/hr/batches/${batchId}/payment`).send(fix).expect(403);
    await hrManager.agent.put(`/api/hr/batches/${batchId}/payment`).send(fix).expect(403);
    await staff[0].agent.put(`/api/hr/batches/${batchId}/payment`).send(fix).expect(404);
    const after = (await payer.agent.put(`/api/hr/batches/${batchId}/payment`).send(fix).expect(200)).body;
    expect(after).toMatchObject({ status: 'paid', paidDate: TODAY });
    expect(itemOf(after, staff[1])).toMatchObject({ paymentRef: '۱۱۰', paidDate: YESTERDAY });
    expect(itemOf(after, staff[0])).toMatchObject({ paymentRef: '۱۰۱', paidDate: TODAY });
    const event = (await db.select().from(hrEvents).where(eq(hrEvents.recordId, ids[0])).orderBy(asc(hrEvents.id))).at(-1)!;
    expect(event).toMatchObject({ action: 'payment_corrected', actorId: payer.id });
    expect(event.comment).toContain('«۱۰۰» به «۱۱۰»');
    expect(event.comment).toContain('جابه‌جا شده بود');
    const told = await lastNotice(finance.id);
    expect(told?.title).toContain('اصلاح شد');
    expect(told?.message).toContain('جابه‌جا شده بود');
  });

  it('a paid row the bank sent back waits for payment again; the finance manager may say so too', async () => {
    const row = itemOf(await batchAs(finance), staff[1]);
    await payer2.agent.post(`/api/hr/batches/${batchId}/unpaid`).send({ ids: [row.id], comment: 'x', failed: true }).expect(403);
    const after = (await finance.agent.post(`/api/hr/batches/${batchId}/unpaid`).send({ ids: [row.id], comment: 'شبا اشتباه بود', failed: true }).expect(200)).body;
    expect(after).toMatchObject({ status: 'payment', unpaid: 1 });
    expect(itemOf(after, staff[1])).toMatchObject({ status: 'approved', unpaidReason: 'شبا اشتباه بود', paymentRef: '', paidDate: '' });
    expect((await db.select().from(hrRequests).where(eq(hrRequests.id, row.id)))[0].paidAt).toBeNull();
    expect((await lastNotice(staff[1].id))?.title).toBe('واریز مساعدهٔ شما انجام نشد');
    expect((await lastNotice(payer.id))?.title).toContain('دوباره منتظر واریز');
    // Said twice, the second finds nothing to take back.
    await finance.agent.post(`/api/hr/batches/${batchId}/unpaid`).send({ ids: [row.id], comment: 'x' }).expect(409);
    // The colleague still sees it on its way, and cannot cancel what is with finance.
    expect((await staff[1].agent.get(`/api/hr/requests/${row.id}`).expect(200)).body).toMatchObject({ status: 'approved', can: { cancel: false } });
  });

  it('only the finance manager takes an unpaid row out; the rest of the list is then paid', async () => {
    const row = itemOf(await batchAs(payer), staff[1]);
    await payer.agent.post(`/api/hr/batches/${batchId}/remove`).send({ id: row.id, comment: 'x' }).expect(403);
    const after = (await finance.agent.post(`/api/hr/batches/${batchId}/remove`).send({ id: row.id, comment: 'خودش منصرف شد' }).expect(200)).body;
    expect(after).toMatchObject({ status: 'paid', count: 2, unpaid: 0 });
    expect(itemOf(after, staff[1]).status).toBe('rejected');
  });

  it('a whole payment recorded by mistake goes back', async () => {
    const batch = await batchAs(finance);
    const ids = batch.payments.flatMap((p: { ids: string[] }) => p.ids);
    const after = (await finance.agent.post(`/api/hr/batches/${batchId}/unpaid`).send({ ids, comment: 'فهرست دیگری بود' }).expect(200)).body;
    expect(after).toMatchObject({ status: 'payment', unpaid: 2, paidDate: '', paymentRef: '', payments: [] });
    const [b] = await db.select().from(hrBatches).where(eq(hrBatches.id, batchId));
    expect(b.status).toBe('payment');
    expect((await eventsOf(batchId)).at(-1)).toBe('payment_undone');
  });

  it('a mission: the payment goes back until the colleague confirms it; then only the document is corrected; so does the settlement', async () => {
    const costs = [{ title: 'اقامت', basis: '', amount: 20_000_000, note: '' }];
    const id = (await staff[0].agent.post('/api/hr/requests').send({ form: 'mission', destination: 'یزد', purpose: 'بازدید', fromDate: inDays(-3), toDate: YESTERDAY, costs }).expect(201)).body.id;
    for (const p of [head, hrManager, finance]) await p.agent.post(`/api/hr/requests/${id}/decision`).send({ decision: 'approve' }).expect(200);
    const url = `/api/hr/requests/${id}`;
    await payer.agent.post(`${url}/unpaid`).send({ comment: 'x' }).expect(400);
    await payer.agent.post(`${url}/paid`).send({ date: YESTERDAY, reference: '۲۰۰' }).expect(200);
    expect((await payer.agent.get(url).expect(200)).body).toMatchObject({ paidDate: YESTERDAY, can: { fix: { payment: { correct: true, undo: true }, settlement: { correct: false } } } });
    expect((await staff[0].agent.get(url).expect(200)).body.can.fix.payment).toEqual({ correct: false, undo: false });
    await staff[0].agent.post(`${url}/unpaid`).send({ comment: 'x' }).expect(403);
    const back = (await payer.agent.post(`${url}/unpaid`).send({ comment: 'حواله برگشت خورد' }).expect(200)).body;
    expect(back).toMatchObject({ status: 'pending', currentStep: 'payment', paymentRef: '', paidDate: '', paidAt: null, advancePaid: 0, waitingOnMe: true });
    expect((await lastNotice(staff[0].id))?.title).toContain('برگشت');

    await payer.agent.post(`${url}/paid`).send({ reference: '۲۰۱' }).expect(200);
    await staff[0].agent.post(`${url}/received`).send({}).expect(200);
    await payer.agent.post(`${url}/unpaid`).send({ comment: 'x' }).expect(400);
    await payer2.agent.put(`${url}/payment`).send({ date: TODAY, reference: '۲۰۲', comment: 'x' }).expect(403);
    const fixed = (await payer.agent.put(`${url}/payment`).send({ date: TODAY, reference: '۲۰۲', comment: 'رقم آخر' }).expect(200)).body;
    expect(fixed).toMatchObject({ paymentRef: '۲۰۲', currentStep: 'report' });

    await staff[0].agent.post(`${url}/report`).send({ costs: [{ ...costs[0], amount: 25_000_000 }] }).expect(200);
    for (const p of [head, hrManager]) await p.agent.post(`${url}/decision`).send({ decision: 'approve' }).expect(200);
    await payer.agent.post(`${url}/settled`).send({ date: YESTERDAY, reference: '۳۰۰' }).expect(200);
    const settled = (await finance.agent.put(`${url}/payment`).send({ of: 'settlement', date: TODAY, reference: '۳۰۱', comment: 'سند جدید' }).expect(200)).body;
    expect(settled).toMatchObject({ status: 'done', paymentRef: '۲۰۲', data: { settlement: { reference: '۳۰۱', settledDate: TODAY } } });
    const open = (await payer.agent.post(`${url}/unpaid`).send({ of: 'settlement', comment: 'واریز نشده بود' }).expect(200)).body;
    expect(open).toMatchObject({ status: 'pending', currentStep: 'settle', balance: 5_000_000 });
    expect(open.data.settlement.settledAt).toBeUndefined();
    expect((await payer.agent.post(`${url}/settled`).send({ reference: '۳۰۲' }).expect(200)).body.status).toBe('done');
  });

  it('«پرداخت‌ها»: the lists and the missions of finance in one list, open and paid, for finance only', async () => {
    const costs = [{ title: 'اقامت', basis: '', amount: 7_000_000, note: '' }];
    const id = (await staff[2].agent.post('/api/hr/requests').send({ form: 'mission', destination: 'کرمان', purpose: 'بازدید', fromDate: inDays(3), toDate: inDays(4), costs }).expect(201)).body.id;
    for (const p of [head, hrManager]) await p.agent.post(`/api/hr/requests/${id}/decision`).send({ decision: 'approve' }).expect(200);
    for (const p of [hrManager, staff[0]]) await p.agent.get('/api/hr/payments').expect(404);
    const manager = (await finance.agent.get('/api/hr/payments').expect(200)).body;
    expect(manager.open).toMatchObject([
      { kind: 'mission', id, task: 'approve', amount: 7_000_000, waitingOnMe: true },
      { kind: 'list', id: batchId, task: 'pay', waitingOnMe: false },
    ]);
    const mine = (await payer.agent.get('/api/hr/payments').expect(200)).body;
    expect(mine.open.map((p: { id: string; waitingOnMe: boolean }) => [p.id, p.waitingOnMe])).toEqual([[batchId, true], [id, false]]);
    expect(mine.open[0].amount).toBe(40_000_000);
    // The mission of the test before this one: its advance, and its settlement.
    expect(mine.paid.map((p: { reference: string; amount: number }) => [p.reference, p.amount]).sort()).toEqual([['۲۰۲', 20_000_000], ['۳۰۲', 5_000_000]]);
    expect(mine.paidCount).toBe(2);
    const found = (await payer.agent.get(`/api/hr/payments?q=${encodeURIComponent('302')}&limit=1`).expect(200)).body;
    expect(found.paid.map((p: { reference: string }) => p.reference)).toEqual(['۳۰۲']);
    expect((await payer.agent.get('/api/hr/summary').expect(200)).body).toMatchObject({ finance: true, paymentsWaiting: 1, waiting: 1 });
    expect((await finance.agent.get('/api/hr/summary').expect(200)).body).toMatchObject({ finance: true, paymentsWaiting: 1 });
    expect((await hrManager.agent.get('/api/hr/summary').expect(200)).body).toMatchObject({ finance: false, paymentsWaiting: 0 });
  });
});
