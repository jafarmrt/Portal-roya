import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '../server/db/index';
import { employees, hrCases, rahkaranPeople } from '../server/db/schema';
import { type LeavingFile, leavingLeft } from '../shared/leaving';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const SALES = 'فروش';
const setState = (admin: Agent, key: string, state: string) => admin.put(`/api/settings/features/${key}`).send({ state });

describe('«پروندهٔ خروج»', () => {
  let admin: Agent;
  let hr: Person;
  let head: Person;
  let staff: Person;
  let specialist: Person;
  let leaver: Person;
  let gone: Person;
  let member: Person;

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    const role = async (name: string, permission: string) => (await admin.post('/api/roles').send({ name, description: '', permissions: [permission] }).expect(201)).body.id;
    hr = await createEmployee(admin, { username: 'l.hr', department: 'd' });
    member = await createEmployee(admin, { username: 'l.member', department: 'd' });
    head = await createEmployee(admin, { username: 'l.head', department: SALES });
    leaver = await createEmployee(admin, { username: 'l.leaver', department: SALES });
    gone = await createEmployee(admin, { username: 'l.gone', department: SALES });
    staff = await createEmployee(admin, { username: 'l.staff', department: 'd', role: await role('کارکنان', 'users.manage') });
    specialist = await createEmployee(admin, { username: 'l.spec', department: 'd', role: await role('کارشناس', 'hr.prepare') });
    await setState(admin, 'hrServices', 'on').expect(200);
    await admin
      .put('/api/hr/settings')
      .send({
        org: { deputies: [], hrManagerIds: [hr.id], financeManagerIds: [member.id], paymentIds: [member.id], ceoIds: [hr.id] },
        hr: { attendanceUrl: '', listDays: [15, 25], maxPerMonth: 2, probationMonths: 3 },
      })
      .expect(200);
    await admin.put(`/api/department_pages/${encodeURIComponent(SALES)}`).send({ headId: head.id, about: '' }).expect(200);
    const one = [member.id];
    await admin.put('/api/hr/cases/settings').send({ treasuryIds: one, warehouseIds: one, itIds: one, assetsIds: one, psychologistIds: [], committeeIds: one }).expect(200);
  });
  afterAll(() => pool.end());

  const list = async (by: Person): Promise<LeavingFile[]> => (await by.agent.get('/api/hr/leaving').expect(200)).body.files;
  const read = async (by: Person, id: string) => (await by.agent.get(`/api/hr/leaving/${id}`).expect(200)).body;
  const exit = (subject: Person) => hr.agent.post('/api/hr/cases').send({ form: 'exit', subjectId: subject.id, data: { jobTitle: 'کارشناس', lastDay: '1405/12/01' } });

  it('stays out of reach until its switch is on, and then opens for HR and staff management only', async () => {
    await hr.agent.get('/api/hr/leaving').expect(404);
    await setState(admin, 'leavingFile', 'on').expect(200);
    for (const p of [hr, specialist, staff]) expect(await list(p)).toEqual([]);
    for (const p of [head, member, leaver]) await p.agent.get('/api/hr/leaving').expect(404);
    await hr.agent.get(`/api/hr/leaving/${leaver.id}`).expect(404);
  });

  it('a clearance opens a file, with who each part waits on', async () => {
    await exit(leaver).expect(201);
    const [f] = await list(specialist);
    expect(f).toMatchObject({ id: leaver.id, active: true, lastDay: '1405/12/01', handover: null, rahkaran: 'unlinked', closed: null });
    expect(f.clearance).toMatchObject({ state: 'going', returned: false, daysWaiting: 0 });
    expect(f.clearance!.waitingOn.length).toBeGreaterThan(0);
    const { body } = await head.agent.post('/api/hr/cases').send({ form: 'handover', subjectId: leaver.id, data: { receiverId: head.id } });
    expect(body.error).toBeUndefined();
    const file = await read(hr, leaver.id);
    expect(file.handover).toMatchObject({ state: 'going', waitingOn: ['همکار l.leaver'] });
    expect(leavingLeft(file).map((s) => s.key)).toEqual(['clearance', 'handover', 'account']);
    expect(file.can).toEqual({ close: true, start: true, read: true });
    expect((await read(staff, leaver.id)).can).toEqual({ close: false, start: false, read: false });
  });

  it('whoever Rahkaran no longer lists has one too, and their clearance can still be sent once the account is closed', async () => {
    await db.insert(rahkaranPeople).values({ partyId: 1, employeeCode: '1', firstName: 'x', lastName: 'y' } as typeof rahkaranPeople.$inferInsert);
    await db.update(employees).set({ rahkaranPartyId: 1 }).where(eq(employees.id, leaver.id));
    await db.update(employees).set({ rahkaranPartyId: 2, isActive: false, rahkaranMissingSince: new Date(), rahkaranDeactivatedAt: new Date() }).where(eq(employees.id, gone.id));
    const files = await list(hr);
    expect(files.find((f) => f.id === leaver.id)!.rahkaran).toBeNull();
    expect(files.find((f) => f.id === gone.id)).toMatchObject({ active: false, clearance: null, rahkaran: { outlook: 'deactivated' } });
    await exit(gone).expect(201);
    expect((await read(hr, gone.id)).clearance.state).toBe('going');
    // Other forms still need a colleague at work.
    await hr.agent.post('/api/hr/cases').send({ form: 'handover', subjectId: gone.id, data: { receiverId: head.id } }).expect(400);
    // Kept active by a manager: not a leaver.
    await db.update(employees).set({ rahkaranPartyId: 3, rahkaranKeepActive: true }).where(eq(employees.id, member.id));
    expect((await list(hr)).map((f) => f.id)).not.toContain(member.id);
  });

  it('is closed by HR, with a reason while something is left, and opens again', async () => {
    const close = (by: Person, body = {}) => by.agent.post(`/api/hr/leaving/${gone.id}/close`).send(body);
    await close(staff, { note: 'x' }).expect(403);
    await close(hr).expect(400);
    expect((await close(specialist, { note: 'پیش از پرتال رفته بود' }).expect(200)).body.closed).toMatchObject({ note: 'پیش از پرتال رفته بود', by: 'همکار l.spec' });
    await close(hr, { note: 'x' }).expect(403);
    await gone.agent.get('/api/hr/leaving').expect(401);
    expect((await hr.agent.post(`/api/hr/leaving/${gone.id}/reopen`).send({}).expect(200)).body.closed).toBeNull();
    // Nothing left: no reason is asked for.
    await db.update(hrCases).set({ status: 'done' });
    await db.insert(hrCases).values({ ...(await db.select().from(hrCases).where(eq(hrCases.form, 'handover')))[0], id: 'handover-gone', number: '1405/99', subjectId: gone.id });
    await close(hr).expect(200);
    // A clearance sent after that is for leaving once more.
    await db.update(hrCases).set({ createdAt: new Date(Date.now() + 60_000) }).where(eq(hrCases.subjectId, gone.id));
    expect((await read(hr, gone.id)).closed).toBeNull();
  });

  it('a cancelled clearance takes the file away', async () => {
    await db.update(hrCases).set({ status: 'cancelled' }).where(eq(hrCases.subjectId, leaver.id));
    expect((await list(hr)).map((f) => f.id)).toEqual([gone.id]);
  });
});
