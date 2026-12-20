import { and, eq, like } from 'drizzle-orm';
import moment from 'moment-jalaali';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { claimPhoneBookEntry } from '../server/claim';
import { isDayOff } from '../server/dayWeek';
import { db, pool } from '../server/db/index';
import { customHolidays, employees, meetingFileTexts, meetingPeople, meetingSeries, meetings, notifications } from '../server/db/schema';
import { processMeetingReminders } from '../server/meetings';
import { requeueStaleReadings } from '../server/meetingsOcr';
import { toJalali } from '../shared/jalali';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const DAY = 24 * 60 * 60 * 1000;
const day = (offset: number) => toJalali(new Date(Date.now() + offset * DAY));
const atHour = (hour: number, offset = 0) => {
  const d = new Date(Date.now() + offset * DAY);
  d.setHours(hour, 0, 0, 0);
  return d;
};

describe('«صورت‌جلسات»: speed and the rest of the portal', () => {
  let admin: Agent;
  let sec: Person;
  let ali: Person;
  let outsider: Person;
  let meetingId: string;

  const notes = async (who: Person, text: string) =>
    (await db.select().from(notifications).where(and(eq(notifications.userId, who.id), like(notifications.title, `%${text}%`)))).length;

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    sec = await createEmployee(admin, { username: 'in.sec' });
    ali = await createEmployee(admin, { username: 'in.ali' });
    outsider = await createEmployee(admin, { username: 'in.out' });
    await admin.put('/api/settings/pilot').send({ roles: [], userIds: [sec.id, ali.id, outsider.id] }).expect(200);
    const m = (
      await sec.agent
        .post('/api/meetings')
        .send({
          kind: 'internal',
          title: 'جلسهٔ انبارداری',
          date: day(-1),
          people: [{ employeeId: sec.id }],
          items: [{ title: 'انبار', discussion: 'شمارش انبار مرکزی', decisions: [{ text: 'گزارش موجودی قفسه‌ها', followUp: true, owners: [{ kind: 'person', employeeId: ali.id, dueDate: day(30) }] }] }],
        })
        .expect(201)
    ).body;
    meetingId = m.id;
    await sec.agent.post(`/api/meetings/${m.id}/send`).expect(200);
  });
  afterAll(() => pool.end());

  it('lists a page at a time without the stored versions or the search text', async () => {
    for (const title of ['جلسهٔ دوم', 'جلسهٔ سوم']) await sec.agent.post('/api/meetings').send({ kind: 'internal', title, date: day(0), people: [{ employeeId: sec.id }], items: [] }).expect(201);
    const all = (await sec.agent.get('/api/meetings').expect(200)).body;
    expect(all).toHaveLength(3);
    expect(all[0]).not.toHaveProperty('revisions');
    expect(all[0]).not.toHaveProperty('searchText');
    expect((await sec.agent.get('/api/meetings?limit=2').expect(200)).body).toHaveLength(2);
    // The snippet still comes, cut in the database.
    const found = (await sec.agent.get(`/api/meetings?q=${encodeURIComponent('قفسه')}`).expect(200)).body;
    expect(found).toHaveLength(1);
    expect(found[0].snippet).toContain('قفسه');
  });

  it('finds meetings and one’s own actions from the portal search box, by the module’s rules', async () => {
    const byAli = (await ali.agent.get(`/api/search?q=${encodeURIComponent('موجودی')}`).expect(200)).body;
    expect(byAli.actions.map((a: { decision: string }) => a.decision)).toEqual(['گزارش موجودی قفسه‌ها']);
    expect(byAli.meetings.map((m: { id: string }) => m.id)).toEqual([meetingId]);
    expect((await sec.agent.get(`/api/search?q=${encodeURIComponent('شمارش')}`).expect(200)).body.meetings).toHaveLength(1);
    const byOutsider = (await outsider.agent.get(`/api/search?q=${encodeURIComponent('موجودی')}`).expect(200)).body;
    expect(byOutsider).toMatchObject({ meetings: [], actions: [] });
  });

  it('holds reminders on a holiday and sends them on the next working day', async () => {
    // A working day k whose next day is a working day too; k is then made the organisation's holiday.
    let k = 3;
    while ((await isDayOff(atHour(12, k))) || (await isDayOff(atHour(12, k + 1)))) k++;
    const m = moment(atHour(12, k));
    const key = `${m.jYear()}-${String(m.jMonth() + 1).padStart(2, '0')}-${String(m.jDate()).padStart(2, '0')}`;
    await db.insert(customHolidays).values({ date: key, title: 'تعطیلی شرکت', isHoliday: true });
    const action = (await ali.agent.get('/api/meetings/actions/mine').expect(200)).body[0];
    await sec.agent.post(`/api/meetings/actions/${action.id}/manage`).send({ action: 'change', dueDate: day(k), reason: 'موعد روز تعطیل' }).expect(200);
    const before = await notes(ali, 'موعد');
    expect(await processMeetingReminders(atHour(10, k))).toBe(0);
    expect(await notes(ali, 'موعد')).toBe(before);
    await processMeetingReminders(atHour(10, k + 1));
    // One notification for what the holiday held back, not one per step.
    expect(await notes(ali, 'موعد')).toBe(before + 1);
    await processMeetingReminders(atHour(11, k + 1));
    expect(await notes(ali, 'موعد')).toBe(before + 1);
    await db.delete(customHolidays);
  });

  it('moves the ids kept inside JSON when a phone-book entry takes over an account', async () => {
    const [account] = await db.select().from(employees).where(eq(employees.id, outsider.id));
    const entry = (await admin.post('/api/employees').send({ firstName: 'دفتر', lastName: 'تلفن', position: 'کارشناس', department: 'فروش', hasAccount: false }).expect(201)).body.employee;
    const [person] = await db.select().from(employees).where(eq(employees.id, entry.id));
    const [series] = await db.insert(meetingSeries).values({ id: 'ms_claim', title: 'کمیتهٔ فروش', members: [{ employeeId: account.id, role: 'attendee' }] }).returning();
    await db.update(meetings).set({ revisions: [{ at: new Date().toISOString(), byId: account.id, reason: 'اصلاح', snapshot: { people: [account.id] } }] }).where(eq(meetings.id, meetingId));
    // Both on one meeting's list: the entry's own row stays, the account's goes (a colleague is listed once).
    await db.insert(meetingPeople).values([
      { id: 'mp_claim_a', meetingId, employeeId: account.id, role: 'informed' },
      { id: 'mp_claim_p', meetingId, employeeId: person.id, role: 'informed' },
    ]);
    await claimPhoneBookEntry(account, person, {});
    const [moved] = await db.select().from(meetingSeries).where(eq(meetingSeries.id, series.id));
    expect(moved.members).toEqual([{ employeeId: person.id, role: 'attendee' }]);
    const [m] = await db.select().from(meetings).where(eq(meetings.id, meetingId));
    expect(m.revisions[0].byId).toBe(person.id);
    expect(JSON.stringify(m.revisions)).not.toContain(account.id);
    const listed = await db.select().from(meetingPeople).where(and(eq(meetingPeople.meetingId, meetingId), eq(meetingPeople.employeeId, person.id)));
    expect(listed.map((p) => p.id)).toEqual(['mp_claim_p']);
  });

  it('puts back in the queue only readings nobody has touched for a long time', async () => {
    const old = new Date(Date.now() - 10 * 60 * 60 * 1000);
    await db.insert(meetingFileTexts).values([
      { id: 'ft_stale', meetingId, fileUrl: '/api/meetings/files/a.pdf', status: 'running', updatedAt: old },
      { id: 'ft_busy', meetingId, fileUrl: '/api/meetings/files/b.pdf', status: 'running' },
    ]);
    expect(await requeueStaleReadings()).toBe(1);
    const rows = await db.select().from(meetingFileTexts).where(eq(meetingFileTexts.meetingId, meetingId));
    expect(Object.fromEntries(rows.map((r) => [r.id, r.status]))).toMatchObject({ ft_stale: 'pending', ft_busy: 'running' });
  });
});
