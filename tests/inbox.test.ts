import { and, eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '../server/db/index';
import { assignedTasks, inboxState, notifications } from '../server/db/schema';
import { processInboxDigest } from '../server/routes/inbox';
import { type Inbox, inboxGroup, sortInbox, type UnitWork, workSettings } from '../shared/inbox';
import { toJalali } from '../shared/jalali';
import { app, createEmployee, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const SALES = 'فروش';
const day = (offset: number) => toJalali(new Date(Date.now() + offset * 24 * 60 * 60 * 1000));
/** A Saturday that is no holiday, at 9 in the morning. */
const WORKDAY = new Date(2026, 11, 26, 9, 0, 0);

describe('the order of «کار من»', () => {
  const today = '1405/10/02';
  it('puts each date under its heading', () => {
    expect(inboxGroup('1405/10/01', today)).toBe('overdue');
    expect(inboxGroup(today, today)).toBe('today');
    expect(inboxGroup('1405/10/09', today)).toBe('week');
    expect(inboxGroup('1405/10/10', today)).toBe('later');
    expect(inboxGroup(null, today)).toBe('none');
  });
  it('sorts late first, then by date, then what has no date by how long it has waited', () => {
    const row = (key: string, due: string | null, since = '2026-12-20') => ({ key, due, since });
    const sorted = sortInbox([row('new', null, '2026-12-22'), row('old', null, '2026-12-01'), row('week', '1405/10/05'), row('late', '1405/09/20'), row('now', today)], today);
    expect(sorted.map((r) => r.key)).toEqual(['late', 'now', 'week', 'old', 'new']);
  });
  it('fills in the settings of the summary', () => {
    expect(workSettings(null)).toEqual({ digest: true, digestHour: 8, unitView: true, unitTasks: true });
    expect(workSettings({ digest: false, digestHour: 99, unitTasks: false })).toEqual({ digest: false, digestHour: 8, unitView: true, unitTasks: false });
  });
});

describe('«کار من»', () => {
  let admin: Agent;
  let head: Person;
  let hr: Person;
  let standIn: Person;
  let seller: Person;
  let outsider: Person;

  const inboxOf = async (p: Person | { agent: Agent }) => (await p.agent.get('/api/inbox').expect(200)).body as Inbox;
  /** Presses a button of a row, exactly as the page does. */
  const answer = async (p: Person, key: string, id: string) => {
    const item = (await inboxOf(p)).waiting.find((i) => i.key === key);
    const action = item?.actions.find((a) => a.id === id);
    if (!action) throw new Error(`no ${id} on ${key}`);
    await p.agent.post(`/api${action.call.path}`).send(action.call.body ?? {}).expect(200);
    return action;
  };
  const keys = (i: Inbox) => i.waiting.map((x) => x.key);

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    head = await createEmployee(admin, { username: 'ib.head', department: SALES });
    hr = await createEmployee(admin, { username: 'ib.hr', department: 'd' });
    standIn = await createEmployee(admin, { username: 'ib.standin', department: 'd' });
    seller = await createEmployee(admin, { username: 'ib.seller', department: SALES });
    outsider = await createEmployee(admin, { username: 'ib.outsider', department: SALES });
    await admin.put('/api/settings/pilot').send({ roles: [], userIds: [head.id, hr.id, standIn.id, seller.id] }).expect(200);
    await admin.put(`/api/department_pages/${encodeURIComponent(SALES)}`).send({ headId: head.id, about: '' }).expect(200);
    await admin
      .put('/api/hr/settings')
      .send({ org: { deputies: [], hrManagerIds: [hr.id], financeManagerIds: [hr.id], paymentIds: [hr.id], ceoIds: [] }, hr: { attendanceUrl: '', listDays: [25], maxPerMonth: 2, probationMonths: 0 } })
      .expect(200);
  });
  afterAll(() => pool.end());

  it('is the signed-in person’s own, and empty while it is not switched on for them', async () => {
    await request(app).get('/api/inbox').expect(401);
    expect(await inboxOf(outsider)).toEqual({ waiting: [], given: [], requests: [], missing: [], units: [] });
    expect(await inboxOf(seller)).toEqual({ waiting: [], given: [], requests: [], missing: [], units: [] });
  });

  it('lists a task for the one it was given to and for the one who gave it, and is answered in the row', async () => {
    const [task] = (await head.agent.post('/api/tasks').send({ title: 'ارسال نمونه', dueDate: day(2), assigneeIds: [seller.id] }).expect(201)).body;
    const key = `task:${task.id}`;
    const [row] = (await inboxOf(seller)).waiting;
    expect(row).toMatchObject({ key, module: 'tasks', title: 'ارسال نمونه', due: day(2), from: 'همکار ib.head', link: { tab: 'tasks', id: task.groupId } });
    expect(row.actions.map((a) => a.id)).toEqual(['accept', 'done']);
    expect((await inboxOf(head)).given).toMatchObject([{ key: `task:${task.groupId}`, to: 'همکار ib.seller', status: 'منتظر پاسخ', due: day(2) }]);

    await answer(seller, key, 'accept');
    expect((await inboxOf(head)).given[0].status).toBe('در دست انجام');
    const done = await answer(seller, key, 'done');
    expect((await inboxOf(seller)).waiting).toEqual([]);
    expect((await inboxOf(head)).given).toEqual([]);
    // «برگرداندن» puts it back as it was.
    await seller.agent.post(`/api${done.undo!.path}`).send(done.undo!.body).expect(200);
    expect((await inboxOf(seller)).waiting[0].kind).toBe('کار ارجاعی');
    await db.update(assignedTasks).set({ dueDate: day(-3) }).where(eq(assignedTasks.id, task.id));
    expect((await inboxOf(head)).given[0]).toMatchObject({ status: 'عقب‌افتاده', tone: 'late' });
    await answer(seller, key, 'done');
  });

  it('clears the notifications of what was done, and leaves the news that came of it', async () => {
    const unread = async (p: Person) => db.select().from(notifications).where(and(eq(notifications.userId, p.id), eq(notifications.isRead, false), eq(notifications.type, 'task')));
    await inboxOf(seller);
    expect(await unread(seller)).toEqual([]);
    // The giver's «انجام شد» is news of its own.
    expect((await unread(head)).length).toBeGreaterThan(0);

    const [task] = (await head.agent.post('/api/tasks').send({ title: 'پیگیری', dueDate: day(1), assigneeIds: [seller.id] }).expect(201)).body;
    await inboxOf(seller);
    expect(await unread(seller)).toHaveLength(1);
    await answer(seller, `task:${task.id}`, 'done');
    await inboxOf(seller);
    expect(await unread(seller)).toEqual([]);
  });

  it('asks for circulars and documents to be read, only of the people they are for', async () => {
    const news = (
      await admin
        .post('/api/news')
        .send({ title: 'بخشنامهٔ دی', summary: 'خلاصه', content: 'متن', category: 'بخشنامه', image: '', isPinned: false, isUrgent: false, requiresAck: true, tags: [], targetDepartments: [SALES] })
        .expect(201)
    ).body;
    expect(keys(await inboxOf(seller))).toEqual([`circular:${news.id}`]);
    expect(keys(await inboxOf(hr))).toEqual([]);
    // The one who wrote it, a manager of the news who sees every item, is not asked to read it.
    expect(keys(await inboxOf({ agent: admin }))).not.toContain(`circular:${news.id}`);
    await answer(seller, `circular:${news.id}`, 'read');
    expect(keys(await inboxOf(seller))).toEqual([]);
    await answer(head, `circular:${news.id}`, 'read');
  });

  it('puts an action of a meeting with its responder and shows the secretary where it is', async () => {
    const m = (
      await head.agent
        .post('/api/meetings')
        .send({
          kind: 'internal',
          title: 'جلسهٔ فروش',
          date: day(0),
          people: [{ employeeId: head.id }, { employeeId: seller.id, attendance: 'present' }],
          items: [{ title: 'مشتریان', discussion: '', decisions: [{ text: 'تهیهٔ فهرست مشتریان', followUp: true, owners: [{ kind: 'person', employeeId: seller.id, dueDate: day(3) }] }] }],
        })
        .expect(201)
    ).body;
    await head.agent.post(`/api/meetings/${m.id}/send`).expect(200);
    const [minutes] = (await inboxOf(seller)).waiting;
    expect(minutes).toMatchObject({ key: `minutes:${m.id}`, kind: 'تأیید صورت‌جلسه', actions: [] });
    await seller.agent.post(`/api/meetings/${m.id}/approve`).send({ approve: true }).expect(200);
    if (keys(await inboxOf(head)).includes(`ready:${m.id}`)) await head.agent.post(`/api/meetings/${m.id}/finalize`).expect(200);
    const [action] = (await inboxOf(seller)).waiting;
    expect(action).toMatchObject({ kind: 'مصوبهٔ جلسه', title: 'تهیهٔ فهرست مشتریان', due: day(3) });
    expect((await inboxOf(head)).given).toMatchObject([{ key: action.key, to: 'همکار ib.seller', status: 'در دست انجام' }]);
    await answer(seller, action.key, 'done');
    expect((await inboxOf(seller)).waiting).toEqual([]);
    expect((await inboxOf(head)).given).toEqual([]);
  });

  it('approves in the row only what has no amount, and tells the sender who has it', async () => {
    const trip = (costs: unknown[]) => ({ form: 'mission', destination: 'اصفهان', purpose: 'بازدید', fromDate: day(5), toDate: day(6), costs });
    const free = (await seller.agent.post('/api/hr/requests').send(trip([])).expect(201)).body;
    const paid = (await seller.agent.post('/api/hr/requests').send(trip([{ title: 'بلیت', basis: '', amount: 5_000_000, note: '' }])).expect(201)).body;
    const waiting = (await inboxOf(head)).waiting.filter((i) => i.module === 'hr');
    expect(waiting.find((i) => i.key.endsWith(free.id))!.actions.map((a) => a.id)).toEqual(['approve']);
    expect(waiting.find((i) => i.key.endsWith(free.id))!.detail).toContain('اصفهان');
    expect(waiting.find((i) => i.key.endsWith(paid.id))!.actions).toEqual([]);
    const mine = (await inboxOf(seller)).requests;
    expect(mine).toHaveLength(2);
    expect(mine.every((r) => r.with === 'همکار ib.head' && !r.stuck)).toBe(true);
    await answer(head, `hr:request:${free.id}`, 'approve');
    expect((await inboxOf(seller)).requests.find((r) => r.key.endsWith(free.id))!.with).toBe('همکار ib.hr');
    await seller.agent.post(`/api/hr/requests/${free.id}/cancel`).send({ comment: 'لغو شد' }).expect(200);
    await seller.agent.post(`/api/hr/requests/${paid.id}/cancel`).send({ comment: 'لغو شد' }).expect(200);
    expect((await inboxOf(seller)).requests).toEqual([]);
    expect((await inboxOf(head)).waiting.filter((i) => i.module === 'hr')).toEqual([]);
  });

  it('gives a substitute the work with the name of the one it belongs to', async () => {
    const today = day(0);
    const sent = (await head.agent.post('/api/hr/requests').send({ form: 'mission', destination: 'قم', purpose: 'بازدید', fromDate: day(5), toDate: day(5), costs: [] }).expect(201)).body;
    await hr.agent.post('/api/hr/delegations').send({ substituteId: standIn.id, from: today, to: today }).expect(201);
    expect((await inboxOf(hr)).waiting[0]).not.toHaveProperty('standingFor');
    expect((await inboxOf(standIn)).waiting).toMatchObject([{ key: `hr:request:${sent.id}`, standingFor: 'همکار ib.hr' }]);
    await answer(standIn, `hr:request:${sent.id}`, 'approve');
    expect((await inboxOf(standIn)).waiting).toEqual([]);
    expect((await inboxOf(hr)).waiting).toEqual([]);
  });

  it('shows the head how their unit stands, and nobody else', async () => {
    const unitOf = async (p: Person, unit = SALES) => (await p.agent.get('/api/inbox/unit').query({ unit }).expect(200)).body as UnitWork;
    expect((await inboxOf(head)).units).toEqual([SALES]);
    expect((await inboxOf(seller)).units).toEqual([]);
    await seller.agent.get('/api/inbox/unit').query({ unit: SALES }).expect(403);
    await hr.agent.get('/api/inbox/unit').query({ unit: SALES }).expect(403);
    await head.agent.get('/api/inbox/unit').query({ unit: 'd' }).expect(403);

    // A task from outside the unit: its title and state, never the note; and it does not open for the head.
    await hr.agent.post('/api/tasks').send({ title: 'تکمیل مدارک', note: 'توضیح محرمانه', dueDate: day(3), assigneeIds: [seller.id] }).expect(201);
    await seller.agent.post('/api/todos').send({ title: 'یادداشت شخصی', dueDate: day(1) }).expect(201);
    const trip = (await seller.agent.post('/api/hr/requests').send({ form: 'mission', destination: 'یزد', purpose: 'بازدید', fromDate: day(0), toDate: day(1), costs: [] }).expect(201)).body;
    let work = await unitOf(head);
    expect(work.people).toBe(2);
    expect(work.parts.tasks).toMatchObject([{ title: 'تکمیل مدارک', who: 'همکار ib.seller', status: 'منتظر پاسخ', detail: 'از همکار ib.hr' }]);
    expect(work.parts.tasks![0]).not.toHaveProperty('link');
    expect(work.parts.requests).toMatchObject([{ key: `hr:request:${trip.id}`, who: 'همکار ib.seller', status: 'منتظر شما' }]);
    expect(work.parts.away).toEqual([]);
    expect(JSON.stringify(work)).not.toMatch(/توضیح محرمانه|یادداشت شخصی/);

    // Approved all the way: the colleague is on the trip today.
    await answer(head, `hr:request:${trip.id}`, 'approve');
    await answer(hr, `hr:request:${trip.id}`, 'approve');
    work = await unitOf(head);
    expect(work.parts.away).toMatchObject([{ who: 'همکار ib.seller', title: expect.stringContaining('یزد') }]);

    const set = (s: object) => admin.put('/api/inbox/settings').send({ digest: true, digestHour: 8, unitView: true, unitTasks: true, ...s }).expect(200);
    const told = async () => (await seller.agent.get('/api/settings').expect(200)).body.unitSeesTasks;
    expect(await told()).toBe(true);
    await set({ unitTasks: false });
    expect((await unitOf(head)).parts).not.toHaveProperty('tasks');
    expect(await told()).toBe(false);
    await set({ unitView: false });
    await head.agent.get('/api/inbox/unit').query({ unit: SALES }).expect(403);
    expect((await inboxOf(head)).units).toEqual([]);
    await set({});
    for (const i of (await inboxOf(seller)).waiting.filter((x) => x.module === 'tasks')) await answer(seller, i.key, 'done');
  });

  it('keeps up to five pages at the top of the dashboard', async () => {
    const put = (p: Person, pages: string[]) => p.agent.put('/api/settings/pinned-pages').send({ pages });
    expect((await put(seller, ['documents', 'documents', 'dashboard', 'nonsense', 'tasks']).expect(200)).body.pinnedPages).toEqual(['documents', 'tasks']);
    expect((await seller.agent.get('/api/settings').expect(200)).body.pinnedPages).toEqual(['documents', 'tasks']);
    await put(seller, ['documents', 'tasks', 'news', 'polls', 'calendar', 'todos']).expect(400);
    await put(outsider, ['documents']).expect(404);
    expect((await put(seller, []).expect(200)).body.pinnedPages).toEqual([]);
  });

  it('leaves out the parts that are switched off', async () => {
    await head.agent.post('/api/tasks').send({ title: 'کار تازه', dueDate: day(1), assigneeIds: [seller.id] }).expect(201);
    await admin.put('/api/settings/features/tasks').send({ state: 'off' }).expect(200);
    expect((await inboxOf(seller)).waiting).toEqual([]);
    await admin.put('/api/settings/features/tasks').send({ state: 'preview' }).expect(200);
    expect((await inboxOf(seller)).waiting).toHaveLength(1);
  });

  it('sends one morning summary with the list’s own number, and only to those it is on for', async () => {
    const digests = (id: string) => db.select().from(notifications).where(and(eq(notifications.userId, id), eq(notifications.type, 'work')));
    expect(await processInboxDigest(new Date(2026, 11, 26, 7, 0, 0))).toBe(0);
    await processInboxDigest(WORKDAY);
    const [d] = await digests(seller.id);
    expect(d).toMatchObject({ linkTab: 'work', title: 'امروز ۱ مورد منتظر شماست' });
    expect(d.message).toContain('کار تازه');
    expect(await digests(outsider.id)).toEqual([]);
    expect(await digests(standIn.id)).toEqual([]);
    expect(await processInboxDigest(WORKDAY)).toBe(0);
    // The next one takes the place of an unread one.
    await db.update(inboxState).set({ digestDay: '1405/01/01' }).where(eq(inboxState.userId, seller.id));
    await processInboxDigest(WORKDAY);
    expect(await digests(seller.id)).toHaveLength(1);

    await seller.agent.get('/api/inbox/settings').expect(403);
    await admin.put('/api/inbox/settings').send({ digest: false, digestHour: 8, unitView: true, unitTasks: true }).expect(200);
    await db.update(inboxState).set({ digestDay: '1405/01/01' });
    expect(await processInboxDigest(WORKDAY)).toBe(0);
    expect((await admin.get('/api/settings').expect(200)).body).not.toHaveProperty('myWork');
  });
});
