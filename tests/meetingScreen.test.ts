import { eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '../server/db/index';
import { meetingActionOwners } from '../server/db/schema';
import { toJalali } from '../shared/jalali';
import { meetingSeriesKey, screenPage } from '../shared/meetings';
import { app, createEmployee, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const day = (offset: number) => toJalali(new Date(Date.now() + offset * 24 * 60 * 60 * 1000));

describe('the big screen of the meeting room: helpers', () => {
  it('ties the meetings of one series by their title', () => {
    expect(meetingSeriesKey('جلسهٔ هفتگی فروش ۱۲')).toBe(meetingSeriesKey('جلسه هفتگي فروش - 13'));
    expect(meetingSeriesKey('جلسه‌ی هفتگی فروش شماره 4')).toBe(meetingSeriesKey('جلسه ی هفتگی فروش'));
    expect(meetingSeriesKey('جلسهٔ هفتگی فروش')).not.toBe(meetingSeriesKey('جلسهٔ هفتگی تولید'));
    expect(meetingSeriesKey('۱۴۰۵/۰۱/۰۲')).toBe('');
  });

  it('turns the pages of a long list in turn', () => {
    expect(screenPage(0, 7, 100, 20)).toEqual({ page: 0, pages: 1 });
    expect(screenPage(15, 7, 0, 20)).toEqual({ page: 0, pages: 3 });
    expect(screenPage(15, 7, 41, 20)).toEqual({ page: 2, pages: 3 });
    expect(screenPage(15, 7, 61, 20)).toEqual({ page: 0, pages: 3 });
  });
});

describe('the big screen of the meeting room', () => {
  let admin: Agent;
  let sec: Person;
  let ali: Person;
  let lastWeek: string;
  let today: string;
  let secretTopic: string;

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    sec = await createEmployee(admin, { username: 'ms.sec' });
    ali = await createEmployee(admin, { username: 'ms.ali' });
    await admin.put('/api/settings/pilot').send({ roles: [], userIds: [sec.id, ali.id] }).expect(200);
    const meeting = (title: string, decision: string, extra: Record<string, unknown> = {}) => ({
      kind: 'internal',
      title,
      date: day(0),
      people: [{ employeeId: sec.id, attendance: 'present' }],
      items: [{ title: 'فروش', discussion: 'بحث شد.', decisions: [{ text: decision, followUp: true, owners: [{ kind: 'person', employeeId: ali.id, dueDate: day(5) }] }] }],
      ...extra,
    });
    // Last week's meeting of the series, final, with an action now three days late.
    lastWeek = (await sec.agent.post('/api/meetings').send(meeting('جلسهٔ هفتگی فروش ۱', 'گزارش آبان آماده شود')).expect(201)).body.id;
    await sec.agent.post(`/api/meetings/${lastWeek}/finalize`).expect(200);
    await db.update(meetingActionOwners).set({ dueDate: day(-3) }).where(eq(meetingActionOwners.meetingId, lastWeek));
    // A confidential meeting of the same series never shows on another meeting's screen.
    const secret = (await sec.agent.post('/api/meetings').send(meeting('جلسهٔ هفتگی فروش ۱', 'موضوع محرمانه', { confidential: true })).expect(201)).body.id;
    await sec.agent.post(`/api/meetings/${secret}/finalize`).expect(200);
    secretTopic = 'موضوع محرمانه';
    // Today's meeting, still a draft while it is held.
    const created = (
      await sec.agent
        .post('/api/meetings')
        .send(meeting('جلسه هفتگی فروش ۲', 'نمایشگاه برنامه‌ریزی شود', { agenda: 'مرور اقدام‌ها', people: [{ employeeId: sec.id }, { employeeId: ali.id }, { guestName: 'مهمان' }] }))
        .expect(201)
    ).body;
    today = created.id;
    expect(created.can.screen).toBe(true);
    expect(created.screen).toEqual({ state: { scene: 'agenda', itemId: null, version: 0 }, connected: 0 });
  });
  afterAll(() => pool.end());

  it('pairs with a code from the meeting; only the secretary (or chair) may', async () => {
    const tv = request.agent(app);
    const hello = (await tv.post('/api/event_screen/hello').expect(200)).body;
    expect(hello).toMatchObject({ paired: false, uses: { meetings: true } });
    // Ali is on the list but runs nothing.
    await sec.agent.post(`/api/meetings/${today}/send`).expect(200);
    const seen = (await ali.agent.get(`/api/meetings/${today}`).expect(200)).body;
    expect(seen.can.screen).toBe(false);
    expect(seen.screen).toBeNull();
    await ali.agent.post(`/api/meetings/${today}/screens/pair`).send({ code: hello.code }).expect(403);
    await sec.agent.post(`/api/meetings/${today}/screens/pair`).send({ code: 'abcd' }).expect(400);
    const paired = (await sec.agent.post(`/api/meetings/${today}/screens/pair`).send({ code: hello.code }).expect(200)).body;
    expect(paired.connected).toBe(1);
    await sec.agent.post(`/api/meetings/${today}/screens/pair`).send({ code: hello.code }).expect(400);

    const state = (await tv.get('/api/event_screen/state').expect(200)).body;
    expect(state).toMatchObject({ paired: true, kind: 'meeting', screen: { scene: 'agenda' }, meeting: { title: 'جلسه هفتگی فروش ۲', agenda: 'مرور اقدام‌ها' } });
    expect(state.items[0].decisions[0].owners[0]).toMatchObject({ label: expect.any(String), lateDays: 0 });
    expect(state.attendees.map((p: { name: string }) => p.name)).toContain('مهمان');
    // Earlier meetings of the series: the open, late action, and nothing of the confidential one.
    expect(state.followUps).toHaveLength(1);
    expect(state.followUps[0]).toMatchObject({ decision: 'گزارش آبان آماده شود', lateDays: 3 });
    expect(JSON.stringify(state)).not.toContain(secretTopic);
    // A screen cannot change anything, and has no files.
    await tv.put(`/api/meetings/${today}/screen`).send({ scene: 'actions' }).expect(401);
    await tv.get('/api/event_screen/file/x.png').expect(401);

    // The secretary moves the screen to a topic.
    const itemId = state.items[0].id;
    await sec.agent.put(`/api/meetings/${today}/screen`).send({ scene: 'topic', itemId: 'nope' }).expect(400);
    const moved = (await sec.agent.put(`/api/meetings/${today}/screen`).send({ scene: 'topic', itemId }).expect(200)).body;
    expect(moved).toMatchObject({ state: { scene: 'topic', itemId, version: 1 }, connected: 1 });
    expect((await tv.get('/api/event_screen/state').expect(200)).body.screen).toMatchObject({ scene: 'topic', itemId });

    // Settings: no names, and the open actions of the people present instead of the series.
    const current = (await admin.get('/api/meetings/settings').expect(200)).body.settings;
    await admin.put('/api/meetings/settings').send({ ...current, screenShowOwners: false, screenFollowUp: 'attendees', screenRotateSeconds: 4 }).expect(400);
    await admin.put('/api/meetings/settings').send({ ...current, screenShowOwners: false, screenFollowUp: 'attendees', screenRotateSeconds: 30 }).expect(200);
    const after = (await tv.get('/api/event_screen/state').expect(200)).body;
    expect(after.settings).toMatchObject({ rotateSeconds: 30, showOwners: false, followUp: 'attendees' });
    expect(after.followUps[0].label).toBe('');
    expect(after.followUps).toHaveLength(1);

    // Disconnecting sends the TV back to a new code.
    await sec.agent.post(`/api/meetings/${today}/screens/disconnect`).expect(200);
    await tv.get('/api/event_screen/state').expect(401);
    const again = (await tv.post('/api/event_screen/hello').expect(200)).body;
    expect(again.paired).toBe(false);
  });
});
