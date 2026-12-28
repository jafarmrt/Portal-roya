import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '../server/db/index';
import { employees } from '../server/db/schema';
import { toJalali } from '../shared/jalali';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const SALES = 'فروش';
const inDays = (days: number) => toJalali(new Date(Date.now() + days * 86_400_000));
const mission = (from: number, to: number, extra: object = {}) => ({
  form: 'mission',
  destination: 'شیراز',
  purpose: 'بازدید از نمایندگی',
  fromDate: inDays(from),
  toDate: inDays(to),
  costs: [{ title: 'هزینهٔ اقامت', basis: '', amount: 20_000_000, note: '' }],
  ...extra,
});

describe('«مأموریت در تقویم»', () => {
  let admin: Agent;
  let head: Person;
  let lead: Person;
  let hrManager: Person;
  let finance: Person;
  let seller: Person;
  let colleague: Person;
  let id: string;

  const setState = (key: string, state: string) => admin.put(`/api/settings/features/${key}`).send({ state }).expect(200);
  const trips = async (p: Person) => (await p.agent.get('/api/calendar_events').expect(200)).body.filter((e: { type: string }) => e.type === 'mission');
  const approve = (p: Person, request: string) => p.agent.post(`/api/hr/requests/${request}/decision`).send({ decision: 'approve' }).expect(200);

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    head = await createEmployee(admin, { username: 'trip.head' });
    lead = await createEmployee(admin, { username: 'trip.lead' });
    hrManager = await createEmployee(admin, { username: 'trip.hr', department: 'd' });
    finance = await createEmployee(admin, { username: 'trip.finance', department: 'd' });
    seller = await createEmployee(admin, { username: 'trip.seller' });
    colleague = await createEmployee(admin, { username: 'trip.colleague' });
    await admin.put(`/api/department_pages/${encodeURIComponent(SALES)}`).send({ headId: head.id, about: '' }).expect(200);
    await setState('hrServices', 'on');
    const { hr } = (await admin.get('/api/hr/settings').expect(200)).body;
    await admin
      .put('/api/hr/settings')
      .send({ org: { deputies: [], hrManagerIds: [hrManager.id], financeManagerIds: [finance.id], paymentIds: [finance.id], ceoIds: [] }, hr })
      .expect(200);
  });
  afterAll(() => pool.end());

  it('stays off the calendar until its switch is on', async () => {
    id = (await seller.agent.post('/api/hr/requests').send(mission(10, 12)).expect(201)).body.id;
    await approve(head, id);
    await approve(hrManager, id);
    await setState('missionCalendar', 'on');
    // Finance has not approved the advance yet, so the trip is not certain.
    expect(await trips(seller)).toEqual([]);
    await approve(finance, id);
    await setState('missionCalendar', 'off');
    expect(await trips(seller)).toEqual([]);
  });

  it('shows an approved mission to the traveller and their manager only, without its costs', async () => {
    await setState('missionCalendar', 'on');
    const [own] = await trips(seller);
    expect(own).toMatchObject({ id: `mission:${id}`, title: 'مأموریت شیراز', date: inDays(10), endDate: inDays(12), missionId: id, forMe: false });
    expect(JSON.stringify(own)).not.toContain('20000000');
    expect(JSON.stringify(own)).not.toContain('بازدید');
    const [managers] = await trips(head);
    expect(managers.title).toBe('همکار trip.seller: مأموریت شیراز');
    expect(managers).not.toHaveProperty('missionId');
    for (const other of [colleague, lead, hrManager, finance]) expect(await trips(other)).toEqual([]);
  });

  it('goes to the direct manager when one is set, else to the head of the unit', async () => {
    await db.update(employees).set({ directManagerId: lead.id }).where(eq(employees.id, seller.id));
    expect(await trips(lead)).toHaveLength(1);
    expect(await trips(head)).toEqual([]);
    await db.update(employees).set({ directManagerId: null }).where(eq(employees.id, seller.id));
  });

  it('keeps it through the payment and the report, and drops it when it is cancelled or its part is hidden', async () => {
    await finance.agent.post(`/api/hr/requests/${id}/paid`).send({ reference: '۴۵۶' }).expect(200);
    expect(await trips(seller)).toHaveLength(1);
    // Without an advance the way ends at HR: the next step is the report after the trip.
    const second = (await seller.agent.post('/api/hr/requests').send(mission(20, 20, { costs: [] })).expect(201)).body.id;
    await approve(head, second);
    expect(await trips(seller)).toHaveLength(1);
    await approve(hrManager, second);
    expect((await trips(seller)).map((t: { id: string }) => t.id)).toContain(`mission:${second}`);
    await seller.agent.post(`/api/hr/requests/${second}/cancel`).send({ comment: 'سفر لغو شد' }).expect(200);
    expect(await trips(seller)).toHaveLength(1);
    await setState('hrServices', 'off');
    expect(await trips(seller)).toEqual([]);
  });
});
