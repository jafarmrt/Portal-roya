import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { db, pool } from '../server/db/index';
import { assignedTasks, inboxState, morningReminders, notifications, pushSubscriptions } from '../server/db/schema';
import { registerJobs, runJobs } from '../server/jobs';
import { processMorning } from '../server/morning';
import { createNotifications, type NotificationInput } from '../server/notify';
import { setPushSender } from '../server/push';
import { asReminders } from '../server/reminders';
import { processInboxDigest } from '../server/routes/inbox';
import { processTaskReminders } from '../server/routes/tasks';
import { toJalali } from '../shared/jalali';
import { morningBody, type MorningItem, morningHour, morningOpen } from '../shared/morning';
import { pushKinds } from '../shared/push';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

/** The days around a Saturday that is no holiday. */
const at = (hour: number, day = 26) => new Date(2026, 11, day, hour, 0, 0);

describe('when the morning message goes', () => {
  it('from the chosen hour, never before the reminders are gathered, and not in the evening', () => {
    expect(morningHour(6)).toBe(8);
    expect(morningHour(10)).toBe(10);
    expect([7, 8, 17, 18, 23].map((h) => morningOpen(h, 8))).toEqual([false, true, true, false, false]);
    expect([9, 10].map((h) => morningOpen(h, 10))).toEqual([false, true]);
    // An evening hour still leaves an hour to send in.
    expect([19, 20, 21].map((h) => morningOpen(h, 20))).toEqual([false, true, false]);
  });
  it('is of the kinds of its reminders on a phone', () => {
    const items = [{ type: 'hr' }, { type: 'task' }];
    expect(pushKinds({ type: 'poll' }).map((k) => k.type)).toEqual(['poll']);
    expect(pushKinds({ type: 'morning' }, items).map((k) => k.type)).toEqual(['hr', 'task']);
    expect(pushKinds({ type: 'morning', linkTab: 'work' }, items).map((k) => k.type)).toEqual(['morning', 'hr', 'task']);
    expect(morningBody('یک مورد عقب‌افتاده.', [{ title: 'الف' }, { title: 'ب' }])).toBe('یک مورد عقب‌افتاده.\n• الف\n• ب');
  });
});

describe('«یک پیام صبح»', () => {
  let admin: Agent;
  let pilot: Person;
  let other: Person;

  const remind = (ids: string[], title: string, over: Partial<NotificationInput> = {}, email = false) =>
    asReminders(() => createNotifications(ids, { title, message: `متن ${title}`, type: 'hr', linkTab: 'hr', linkId: title, ...over }, { email }));
  const rowsOf = (p: Person) => db.select().from(notifications).where(eq(notifications.userId, p.id)).orderBy(notifications.id);
  const queued = async () => (await db.select().from(morningReminders)).length;
  const seen = async (p: Person) => (await p.agent.get('/api/notifications').expect(200)).body as { id: string; title: string; type: string; linkTab?: string; isRead: boolean; items?: MorningItem[] }[];
  const state = (key: string, value: string) => admin.put(`/api/settings/features/${key}`).send({ state: value }).expect(200);

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    pilot = await createEmployee(admin, { username: 'pilot', department: 'فروش' });
    other = await createEmployee(admin, { username: 'other', department: 'فروش' });
    await admin.put('/api/settings/pilot').send({ roles: [], userIds: [pilot.id] }).expect(200);
    await state('hrServices', 'on');
    await state('tasks', 'on');
    await state('myWork', 'off');
    await state('oneMorning', 'preview');
    await db.delete(notifications);
  });
  afterEach(async () => {
    setPushSender(null);
    await db.delete(notifications);
    await db.delete(morningReminders);
    await db.delete(inboxState);
  });
  afterAll(async () => {
    registerJobs([]);
    await pool.end();
  });

  it('gathers the reminders of whoever has it, and tells the others one by one as before', async () => {
    await remind([pilot.id, other.id], 'مساعده');
    await remind([pilot.id, other.id], 'کار', { type: 'task', linkTab: 'tasks', linkId: 'g1' });
    expect(await rowsOf(pilot)).toEqual([]);
    expect((await rowsOf(other)).map((n) => n.title)).toEqual(['مساعده', 'کار']);

    expect(await processMorning(at(7))).toBe(0);
    expect(await processMorning(at(8))).toBe(1);
    const [message, ...more] = await seen(pilot);
    expect(more).toEqual([]);
    expect(message).toMatchObject({ type: 'morning', title: '۲ یادآوری برای امروز', isRead: false });
    expect(message.linkTab).toBeUndefined();
    expect(message.items).toMatchObject([
      { title: 'مساعده', message: 'متن مساعده', type: 'hr', linkTab: 'hr', linkId: 'مساعده' },
      { title: 'کار', type: 'task', linkTab: 'tasks', linkId: 'g1' },
    ]);
    expect(await queued()).toBe(0);
    expect(await processMorning(at(8))).toBe(0);
    expect(await rowsOf(other)).toHaveLength(2);
  });

  it('tells new work at once, and a single reminder as it always was', async () => {
    await createNotifications([pilot.id], { title: 'درخواست تازه', message: 'منتظر تأیید شما', type: 'hr', linkTab: 'hr', linkId: 'r1' });
    expect((await rowsOf(pilot)).map((n) => n.title)).toEqual(['درخواست تازه']);
    await remind([pilot.id], 'فقط یکی');
    await processMorning(at(8));
    expect((await rowsOf(pilot)).map((n) => [n.title, n.type, n.items])).toEqual([['درخواست تازه', 'hr', null], ['فقط یکی', 'hr', null]]);
  });

  it('adds what comes up later in the day to the unread message, and keeps the evening’s for the morning', async () => {
    await remind([pilot.id], 'یک');
    await remind([pilot.id], 'دو');
    await processMorning(at(8));
    await remind([pilot.id], 'سه');
    await processMorning(at(11));
    const [first, ...none] = await rowsOf(pilot);
    expect(none).toEqual([]);
    expect(first.title).toBe('۳ یادآوری برای امروز');
    expect(first.items?.map((i) => i.title)).toEqual(['یک', 'دو', 'سه']);
    expect(first.createdAt).toEqual(at(11));

    // Read by now: the next one is told on its own.
    await pilot.agent.post(`/api/notifications/${first.id}/read`).expect(200);
    await remind([pilot.id], 'چهار');
    await processMorning(at(15));
    expect((await rowsOf(pilot)).map((n) => n.title)).toEqual(['۳ یادآوری برای امروز', 'چهار']);

    await remind([pilot.id], 'پنج');
    expect(await processMorning(at(20))).toBe(0);
    await remind([pilot.id], 'شش');
    // The unread message of another day is left as it is.
    await processMorning(at(8, 27));
    expect((await rowsOf(pilot)).map((n) => n.title)).toEqual(['۳ یادآوری برای امروز', 'چهار', '۲ یادآوری برای امروز']);
  });

  it('carries the summary of «کار من», which then does not come on its own', async () => {
    await state('myWork', 'preview');
    await admin.post('/api/tasks').send({ title: 'فاکتور مهر', dueDate: toJalali(new Date(Date.now() + 86_400_000)), assigneeIds: [pilot.id] }).expect(201);
    await db.update(assignedTasks).set({ dueDate: toJalali(at(9)) });
    await db.delete(notifications);
    expect(await processInboxDigest(at(9))).toBe(0);
    await asReminders(() => processTaskReminders(at(9)));
    await remind([pilot.id], 'مساعده');
    await processMorning(at(9));
    const [message, ...none] = await seen(pilot);
    expect(none).toEqual([]);
    expect(message).toMatchObject({ type: 'morning', title: 'امروز ۱ مورد منتظر شماست', message: '۱ مورد برای امروز.', linkTab: 'work' });
    expect(message.items?.map((i) => i.title)).toEqual(['موعد کار ارجاعی امروز است: فاکتور مهر', 'مساعده']);

    // Switched on for them after the reminders had gone, it heads the message that is still unread.
    await db.delete(notifications);
    await remind([pilot.id], 'یک');
    await remind([pilot.id], 'دو');
    await processMorning(at(9));
    await db.update(inboxState).set({ digestDay: '1405/01/01' });
    await processMorning(at(10));
    expect((await rowsOf(pilot)).map((n) => [n.type, n.title, n.linkTab, n.items?.length])).toEqual([['morning', 'امروز ۱ مورد منتظر شماست', 'work', 2]]);

    // On a day with nothing to remind of, the summary is the message it always was.
    await db.delete(notifications);
    await db.update(inboxState).set({ digestDay: '1405/01/01' });
    await processMorning(at(9));
    expect((await rowsOf(pilot)).map((n) => [n.type, n.title, n.items])).toEqual([['work', 'امروز ۱ مورد منتظر شماست', null]]);
    // And a reminder that comes up while it is unread joins it.
    await remind([pilot.id], 'بخشنامه', { type: 'announcement', linkTab: 'news', linkId: 'n1' });
    await processMorning(at(10));
    expect((await rowsOf(pilot)).map((n) => [n.type, n.title, n.items?.length])).toEqual([['morning', 'امروز ۱ مورد منتظر شماست', 1]]);
  });

  it('ticks a reminder once its work is done, and keeps the parts a person may not see to itself', async () => {
    await pilot.agent.get('/api/inbox').expect(200);
    const link = (await pilot.agent.get('/api/inbox').expect(200)).body.waiting[0].link as { tab: string; id: string };
    await state('myWork', 'off');
    await remind([pilot.id], 'کار', { type: 'task', linkTab: link.tab, linkId: link.id });
    await remind([pilot.id], 'مساعده');
    await processMorning(at(8, 27));
    await db.update(notifications).set({ createdAt: new Date() });
    await state('myWork', 'preview');
    await pilot.agent.get('/api/inbox').expect(200);
    expect((await seen(pilot))[0].items?.map((i) => Boolean(i.done))).toEqual([false, false]);
    const task = (await pilot.agent.get('/api/inbox').expect(200)).body.waiting[0];
    const done = task.actions.find((a: { id: string }) => a.id === 'done');
    await pilot.agent.post(`/api${done.call.path}`).send(done.call.body ?? {}).expect(200);
    await pilot.agent.get('/api/inbox').expect(200);
    expect((await seen(pilot))[0]).toMatchObject({ isRead: false, items: [{ title: 'کار', done: true }, { title: 'مساعده' }] });

    await state('hrServices', 'off');
    expect((await seen(pilot))[0].items?.map((i) => i.title)).toEqual(['کار']);
    await state('tasks', 'off');
    expect(await seen(pilot)).toEqual([]);
    await state('hrServices', 'on');
    await state('tasks', 'on');
    await state('myWork', 'off');
  });

  it('is one notification on a phone, unless every kind in it is muted', async () => {
    const sent: { title: string; body: string; url: string; tag: string }[] = [];
    setPushSender(async (_target, payload) => {
      sent.push(JSON.parse(payload));
      return 201;
    });
    await db.insert(pushSubscriptions).values({ endpoint: 'https://push.example/pilot', userId: pilot.id, p256dh: 'p', auth: 'a', device: 'x' });
    const message = async (hour: number) => {
      await remind([pilot.id], 'مساعده');
      await remind([pilot.id], 'کار', { type: 'task', linkTab: 'tasks', linkId: 'g1' });
      await processMorning(at(hour));
      await new Promise((r) => setTimeout(r, 150));
    };
    await pilot.agent.put('/api/push/me').send({ muted: ['hr'] }).expect(200);
    await message(8);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ title: '۲ یادآوری برای امروز', body: '• مساعده\n• کار', url: '/#notifications' });
    await db.delete(notifications);
    await pilot.agent.put('/api/push/me').send({ muted: ['hr', 'tasks'] }).expect(200);
    await message(9);
    expect(sent).toHaveLength(1);
    await db.delete(pushSubscriptions);
  });

  it('tells each on its own when it is switched off in between', async () => {
    await remind([pilot.id], 'یک');
    await remind([pilot.id], 'دو');
    await state('oneMorning', 'off');
    await processMorning(at(8));
    expect((await rowsOf(pilot)).map((n) => n.title)).toEqual(['یک', 'دو']);
    await state('oneMorning', 'preview');
  });

  it('leaves after the reminder jobs of the same minute, and only those jobs gather', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const tell = (title: string) => createNotifications([pilot.id], { title, message: '', type: 'system' });
    registerJobs([
      { id: 'morning', label: 'پیام صبح', when: '', run: () => processMorning(at(8)), afterReminders: true },
      { id: 'slow', label: 'یادآوری', when: '', reminds: true, run: () => new Promise((r) => setTimeout(r, 60)).then(() => tell('یادآوری یک')) },
      { id: 'bad', label: 'خراب', when: '', reminds: true, run: async () => { throw new Error('نشد'); } },
      { id: 'other', label: 'یادآوری', when: '', reminds: true, run: () => tell('یادآوری دو') },
      { id: 'news', label: 'خبر', when: '', run: () => tell('خبر تازه') },
    ]);
    await runJobs();
    const rows = await rowsOf(pilot);
    expect(rows.map((n) => n.title).sort()).toEqual(['خبر تازه', '۲ یادآوری برای امروز'].sort());
    quiet.mockRestore();
  });
});
