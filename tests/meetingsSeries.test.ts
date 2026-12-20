import { and, asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '../server/db/index';
import { notifications } from '../server/db/schema';
import { processMeetingInviteReminders } from '../server/meetings';
import { toJalali } from '../shared/jalali';
import { nextSeriesDate } from '../shared/meetings';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const day = (offset: number) => toJalali(new Date(Date.now() + offset * 24 * 60 * 60 * 1000));
const TODAY = day(0);
const atHour = (hour: number) => {
  const d = new Date();
  d.setHours(hour, 0, 0, 0);
  return d;
};

const meetingNotes = (userId: string) =>
  db.select().from(notifications).where(and(eq(notifications.userId, userId), eq(notifications.type, 'meeting'))).orderBy(asc(notifications.id));

describe('the next date of a series', () => {
  it('adds a week, two weeks or a Jalali month', () => {
    expect(nextSeriesDate('1405/09/20', 'weekly')).toBe('1405/09/27');
    expect(nextSeriesDate('1405/09/28', 'biweekly')).toBe('1405/10/12');
    expect(nextSeriesDate('1405/06/31', 'monthly')).toBe('1405/07/30');
    expect(nextSeriesDate('1405/12/10', 'monthly')).toBe('1406/01/10');
    expect(nextSeriesDate('1405/12/10', 'none')).toBeNull();
  });
});

describe('«صورت‌جلسات»: series, invitations, the calendar and «رونوشت»', () => {
  let admin: Agent;
  let sec: Person;
  let ali: Person;
  let sara: Person;
  let outsider: Person;
  let seriesId: string;
  let invitedId: string;
  let firstId: string;
  let aliAction: string;

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    sec = await createEmployee(admin, { username: 'ms.sec' });
    ali = await createEmployee(admin, { username: 'ms.ali' });
    sara = await createEmployee(admin, { username: 'ms.sara' });
    outsider = await createEmployee(admin, { username: 'ms.outsider' });
    await admin.put('/api/settings/pilot').send({ roles: [], userIds: [sec.id, ali.id, sara.id, outsider.id] }).expect(200);
  });
  afterAll(() => pool.end());

  const meeting = (extra: Record<string, unknown> = {}) => ({
    kind: 'internal',
    title: 'کمیتهٔ مدیریت',
    date: TODAY,
    startTime: '10:00',
    endTime: '11:30',
    place: 'اتاق جلسات',
    agenda: 'گزارش فروش هفته',
    seriesId,
    people: [
      { employeeId: sec.id, role: 'attendee' },
      { employeeId: ali.id, role: 'attendee' },
      { employeeId: sara.id, role: 'informed' },
    ],
    items: [],
    ...extra,
  });

  it('keeps a series with its members, visible to them and not to others', async () => {
    const created = (
      await sec.agent
        .post('/api/meetings/series')
        .send({ title: 'کمیتهٔ مدیریت هفتگی', recurrence: 'weekly', startTime: '10:00', members: [{ employeeId: ali.id, role: 'attendee' }, { employeeId: sara.id, role: 'informed' }], agendaTemplate: 'مرور مصوبات قبل' })
        .expect(201)
    ).body;
    seriesId = created.id;
    expect(created).toMatchObject({ secretary: { id: sec.id }, canEdit: true, meetingCount: 0 });
    expect((await ali.agent.get('/api/meetings/series').expect(200)).body).toMatchObject([{ id: seriesId, canEdit: false }]);
    expect((await outsider.agent.get('/api/meetings/series').expect(200)).body).toEqual([]);
    await ali.agent.put(`/api/meetings/series/${seriesId}`).send({ title: 'تغییر' }).expect(403);
  });

  it('invites the attendees; the meeting goes on their calendars and they answer', async () => {
    const draft = (await sec.agent.post('/api/meetings').send(meeting({ date: day(1), title: 'جلسهٔ فردا' })).expect(201)).body;
    invitedId = draft.id;
    expect(draft.can.invite).toBe(true);
    // Before the invitation the draft is the secretary's alone.
    await ali.agent.get(`/api/meetings/${invitedId}`).expect(404);
    expect((await ali.agent.get('/api/calendar_events').expect(200)).body.some((e: { meetingId?: string }) => e.meetingId === invitedId)).toBe(false);

    await sec.agent.post(`/api/meetings/${invitedId}/invite`).expect(200);
    expect((await meetingNotes(ali.id)).at(-1)?.title).toContain('دعوت به جلسه');
    // «رونوشت» is not invited to the meeting itself.
    expect(await meetingNotes(sara.id)).toHaveLength(0);

    const seen = (await ali.agent.get(`/api/meetings/${invitedId}`).expect(200)).body;
    expect(seen).toMatchObject({ invitation: true, agenda: 'گزارش فروش هفته', items: [], can: { rsvp: true, edit: false }, myRsvp: 'none' });
    expect((await ali.agent.get('/api/meetings/summary').expect(200)).body.invitations).toBe(1);
    const calendar = (await ali.agent.get('/api/calendar_events').expect(200)).body as { id: string; meetingId?: string; time?: string; type: string }[];
    expect(calendar.find((e) => e.meetingId === invitedId)).toMatchObject({ id: `meeting:${invitedId}`, type: 'meeting', time: '10:00' });
    expect((await outsider.agent.get('/api/calendar_events').expect(200)).body.some((e: { meetingId?: string }) => e.meetingId)).toBe(false);

    const ics = await ali.agent.get(`/api/meetings/${invitedId}/ics`).expect(200);
    expect(ics.text).toContain('BEGIN:VEVENT');
    expect(ics.text).toContain('DTSTART;TZID=Asia/Tehran');
    await outsider.agent.get(`/api/meetings/${invitedId}/ics`).expect(404);

    await ali.agent.post(`/api/meetings/${invitedId}/rsvp`).send({ attending: false }).expect(200);
    expect((await meetingNotes(sec.id)).at(-1)?.title).toContain('شرکت نمی‌کند');
    await ali.agent.post(`/api/meetings/${invitedId}/rsvp`).send({ attending: true }).expect(200);
    const after = (await sec.agent.get(`/api/meetings/${invitedId}`).expect(200)).body;
    expect(after.people.find((p: { employeeId: string }) => p.employeeId === ali.id).rsvp).toBe('yes');
    await sara.agent.post(`/api/meetings/${invitedId}/rsvp`).send({ attending: true }).expect(403);
  });

  it('reminds the attendees the day before, once', async () => {
    expect(await processMeetingInviteReminders(atHour(5))).toBe(0);
    expect(await processMeetingInviteReminders(atHour(9))).toBe(1);
    expect((await meetingNotes(ali.id)).at(-1)?.title).toContain('فرداست');
    expect(await processMeetingInviteReminders(atHour(10))).toBe(0);
  });

  it('asks «رونوشت» to read the final minutes and records it', async () => {
    const first = (
      await sec.agent
        .post('/api/meetings')
        .send(meeting({ items: [{ title: 'فروش', decisions: [{ text: 'گزارش فروش آماده شود', followUp: true, owners: [{ kind: 'person', employeeId: ali.id, dueDate: day(5) }] }] }] }))
        .expect(201)
    ).body;
    firstId = first.id;
    await sec.agent.post(`/api/meetings/${firstId}/send`).expect(200);
    await ali.agent.post(`/api/meetings/${firstId}/approve`).send({ approve: true }).expect(200);
    await sara.agent.post(`/api/meetings/${firstId}/read`).expect(400);
    await sec.agent.post(`/api/meetings/${firstId}/finalize`).expect(200);
    expect((await meetingNotes(sara.id)).at(-1)?.title).toContain('رونوشت');
    expect((await sara.agent.get('/api/meetings/summary').expect(200)).body.toRead).toBe(1);
    expect((await sara.agent.get('/api/meetings').expect(200)).body.find((m: { id: string }) => m.id === firstId)).toMatchObject({ toRead: true, myRole: 'informed' });
    await ali.agent.post(`/api/meetings/${firstId}/read`).expect(403);
    const read = (await sara.agent.post(`/api/meetings/${firstId}/read`).expect(200)).body;
    expect(read.myReadAt).toBeTruthy();
    expect((await sara.agent.get('/api/meetings/summary').expect(200)).body.toRead).toBe(0);
    const bySec = (await sec.agent.get(`/api/meetings/${firstId}`).expect(200)).body;
    expect(bySec.people.find((p: { employeeId: string }) => p.employeeId === sara.id).readAt).toBeTruthy();
    expect(bySec.nextDate).toBe(day(7));
    aliAction = (await ali.agent.get('/api/meetings/actions/mine').expect(200)).body[0].id;
  });

  it('brings the open actions of the last meetings into the next one of the series', async () => {
    const next = (await sec.agent.post('/api/meetings').send(meeting({ date: day(7), title: 'جلسهٔ بعدی' })).expect(201)).body;
    expect(next.carryOver).toHaveLength(1);
    expect(next.carryOver[0]).toMatchObject({ id: aliAction, decision: 'گزارش فروش آماده شود', status: 'open', meeting: { id: firstId } });
    // A meeting outside the series has nothing to follow up.
    const other = (await sec.agent.post('/api/meetings').send(meeting({ seriesId: null, title: 'جدا' })).expect(201)).body;
    expect(other.carryOver).toEqual([]);
    // Done since the last meeting: still shown, so the meeting hears it was done.
    await ali.agent.post(`/api/meetings/actions/${aliAction}/answer`).send({ done: true }).expect(200);
    const again = (await sec.agent.get(`/api/meetings/${next.id}`).expect(200)).body;
    expect(again.carryOver[0]).toMatchObject({ id: aliAction, status: 'done' });
    expect((await sec.agent.get('/api/meetings/series').expect(200)).body[0]).toMatchObject({ meetingCount: 3, lastDate: day(7) });
  });

  it('keeps the new settings in range', async () => {
    const current = (await admin.get('/api/meetings/settings').expect(200)).body.settings;
    expect(current).toMatchObject({ meetingReminderDays: 1, carryOverMeetings: 0 });
    const saved = (await admin.put('/api/meetings/settings').send({ ...current, meetingReminderDays: 2, carryOverMeetings: 3 }).expect(200)).body.settings;
    expect(saved).toMatchObject({ meetingReminderDays: 2, carryOverMeetings: 3 });
  });
});
