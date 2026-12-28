import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { db, pool } from '../server/db/index';
import { hrBatches, hrEvents, hrRequests } from '../server/db/schema';
import { toJalali } from '../shared/jalali';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

type Person = Awaited<ReturnType<typeof createEmployee>>;
const TODAY = toJalali(new Date());
const MONTH = toJalali(new Date(), 'jYYYY/jMM');

describe('a request’s state and its history are written together', () => {
  let hrManager: Person;
  let finance: Person;
  let payer: Person;
  let one: Person;
  let two: Person;

  /** Runs `act` while no line of history can be written; everything must stay as it was. */
  async function withoutHistory(act: () => PromiseLike<{ status: number }>) {
    const state = async () => ({ requests: await db.select().from(hrRequests).orderBy(hrRequests.id), batches: await db.select().from(hrBatches), events: await db.$count(hrEvents) });
    const before = await state();
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    await db.execute(sql`create trigger hr_events_refuse before insert on hr_events for each statement execute function refuse_event()`);
    try {
      expect((await act()).status).toBe(500);
    } finally {
      await db.execute(sql`drop trigger hr_events_refuse on hr_events`);
      quiet.mockRestore();
    }
    expect(await state()).toEqual(before);
  }
  const advance = (p: Person) => p.agent.post('/api/hr/requests').send({ form: 'advance', amount: 10_000_000, month: MONTH, deductMonth: MONTH, note: '' });

  beforeAll(async () => {
    await resetDatabase();
    await db.execute(sql`create or replace function refuse_event() returns trigger language plpgsql as $$ begin raise exception 'no history'; end $$`);
    const admin = await setupAdmin();
    hrManager = await createEmployee(admin, { username: 'tx.hr', department: 'd' });
    finance = await createEmployee(admin, { username: 'tx.finance', department: 'd' });
    payer = await createEmployee(admin, { username: 'tx.payer', department: 'd' });
    one = await createEmployee(admin, { username: 'tx.one' });
    two = await createEmployee(admin, { username: 'tx.two' });
    await admin.put('/api/settings/features/hrServices').send({ state: 'on' }).expect(200);
    await admin.put('/api/hr/settings').send({ org: { hrManagerIds: [hrManager.id], financeManagerIds: [finance.id], paymentIds: [payer.id] }, hr: { probationMonths: 0 } }).expect(200);
  });
  afterAll(async () => {
    await db.execute(sql`drop function if exists refuse_event() cascade`);
    await pool.end();
  });

  it('sending, returning, cancelling and approving', async () => {
    await withoutHistory(() => advance(one));
    const id = (await advance(one).expect(201)).body.id;
    const url = `/api/hr/requests/${id}`;
    await withoutHistory(() => hrManager.agent.post(`${url}/decision`).send({ decision: 'return', comment: 'x' }));
    await withoutHistory(() => one.agent.post(`${url}/cancel`).send({ comment: 'x' }));
    await withoutHistory(() => hrManager.agent.post(`${url}/decision`).send({ decision: 'approve', amount: 5_000_000 }));
    await hrManager.agent.post(`${url}/decision`).send({ decision: 'approve' }).expect(200);
  });

  it('closing, approving, paying and correcting a list', async () => {
    const other = (await advance(two).expect(201)).body.id;
    await hrManager.agent.post(`/api/hr/requests/${other}/decision`).send({ decision: 'approve' }).expect(200);
    await withoutHistory(() => hrManager.agent.post('/api/hr/batches').send({}));
    const list = (await hrManager.agent.post('/api/hr/batches').send({}).expect(201)).body;
    // A failed attempt left no number behind.
    expect(list.number).toBe(`${MONTH}-1`);
    const url = `/api/hr/batches/${list.id}`;
    await withoutHistory(() => finance.agent.post(`${url}/approve`).send({ removed: [{ id: other, comment: 'x' }] }));
    await finance.agent.post(`${url}/approve`).send({}).expect(200);
    await withoutHistory(() => payer.agent.post(`${url}/paid`).send({ date: TODAY }));
    await payer.agent.post(`${url}/paid`).send({ date: TODAY }).expect(200);
    await withoutHistory(() => payer.agent.post(`${url}/unpaid`).send({ ids: [other], comment: 'x' }));
    await withoutHistory(() => payer.agent.put(`${url}/payment`).send({ ids: [other], date: TODAY, reference: '9', comment: 'x' }));
    expect((await db.select().from(hrRequests).where(eq(hrRequests.id, other)))[0].status).toBe('done');
  });

  it('two requests sent at the same moment take two numbers', async () => {
    const mission = (p: Person) => p.agent.post('/api/hr/requests').send({ form: 'mission', destination: 'یزد', purpose: 'x', fromDate: TODAY, toDate: TODAY, costs: [] });
    const sent = await Promise.all([mission(one), mission(two), mission(one)]);
    expect(sent.map((r) => r.status)).toEqual([201, 201, 201]);
    expect(new Set(sent.map((r) => r.body.number)).size).toBe(3);
  });
});
