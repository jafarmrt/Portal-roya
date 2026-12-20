import { and, eq, like } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '../server/db/index';
import { employees, meetingActionEvents, meetingActionOwners, notifications } from '../server/db/schema';
import { processMeetingReminders } from '../server/meetings';
import { addJalaliDays } from '../shared/todos';
import { toJalali } from '../shared/jalali';
import { createEmployee, resetDatabase, setupAdmin, remindOnHolidays } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const day = (offset: number) => toJalali(new Date(Date.now() + offset * 24 * 60 * 60 * 1000));
const TODAY = day(0);
const atHour = (hour: number, offset = 0) => {
  const d = new Date(Date.now() + offset * 24 * 60 * 60 * 1000);
  d.setHours(hour, 0, 0, 0);
  return d;
};

describe('«صورت‌جلسات»: approval after a correction, dates at finalize, extensions and handing actions on', () => {
  let admin: Agent;
  let sec: Person;
  let chair: Person;
  let ali: Person;
  let sara: Person;
  let leaver: Person;

  const notes = async (who: Person, text: string) =>
    (await db.select().from(notifications).where(and(eq(notifications.userId, who.id), like(notifications.title, `%${text}%`)))).length;

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    await remindOnHolidays(admin);
    sec = await createEmployee(admin, { username: 'ap.sec' });
    chair = await createEmployee(admin, { username: 'ap.chair' });
    ali = await createEmployee(admin, { username: 'ap.ali' });
    sara = await createEmployee(admin, { username: 'ap.sara' });
    leaver = await createEmployee(admin, { username: 'ap.leaver' });
    await admin.put('/api/settings/pilot').send({ roles: [], userIds: [sec.id, chair.id, ali.id, sara.id, leaver.id] }).expect(200);
    const current = (await admin.get('/api/meetings/settings').expect(200)).body.settings;
    await admin.put('/api/meetings/settings').send({ ...current, freeExtensions: 0, lateFinalizeDays: 5, extensionEscalateDays: 2 }).expect(200);
  });
  afterAll(() => pool.end());

  const minutes = (extra: Record<string, unknown> = {}) => ({
    kind: 'internal',
    title: 'جلسهٔ هماهنگی فروش',
    date: day(-10),
    chairId: chair.id,
    people: [
      { employeeId: sec.id, attendance: 'present' },
      { employeeId: chair.id, attendance: 'present' },
      { employeeId: ali.id, attendance: 'present' },
    ],
    items: [
      {
        title: 'فروش',
        discussion: 'گزارش فروش فصل خوانده شد.',
        decisions: [
          { text: 'تهیهٔ گزارش فروش شعبه‌ها', followUp: true, owners: [{ kind: 'person', employeeId: ali.id, dueDate: day(-3) }] },
          { text: 'تمدید قرارداد انبار', followUp: true, owners: [{ kind: 'person', employeeId: sec.id, dueDate: day(20) }] },
          { text: 'پیگیری مطالبات مشتری', followUp: true, owners: [{ kind: 'person', employeeId: leaver.id, dueDate: day(20) }] },
        ],
      },
    ],
    ...extra,
  });

  let meetingId: string;

  it('asks the attendees again when the minutes change after they approved', async () => {
    meetingId = (await sec.agent.post('/api/meetings').send(minutes()).expect(201)).body.id;
    await sec.agent.post(`/api/meetings/${meetingId}/send`).expect(200);
    await ali.agent.post(`/api/meetings/${meetingId}/approve`).send({ approve: true }).expect(200);
    await chair.agent.post(`/api/meetings/${meetingId}/approve`).send({ approve: true }).expect(200);

    // A small fix the secretary marks as such keeps the approvals.
    const typo = minutes({ title: 'جلسهٔ هماهنگی فروش فصل', keepApprovals: true });
    let seen = (await sec.agent.put(`/api/meetings/${meetingId}`).send(typo).expect(200)).body;
    expect(seen.people.find((p: { employeeId: string }) => p.employeeId === ali.id).approval).toBe('approved');

    // A real change asks everyone again.
    const before = await notes(ali, 'دوباره تأیید کنید');
    seen = (await sec.agent.put(`/api/meetings/${meetingId}`).send(minutes({ title: 'جلسهٔ هماهنگی فروش فصل', agenda: 'دستور تازه' })).expect(200)).body;
    expect(seen.status).toBe('review');
    expect(seen.people.find((p: { employeeId: string }) => p.employeeId === ali.id).approval).toBe('pending');
    expect(seen.people.find((p: { employeeId: string }) => p.employeeId === chair.id).approval).toBe('pending');
    expect(await notes(ali, 'دوباره تأیید کنید')).toBe(before + 1);
    // Saving the same minutes again changes nothing and asks nobody.
    await ali.agent.post(`/api/meetings/${meetingId}/approve`).send({ approve: true }).expect(200);
    seen = (await sec.agent.put(`/api/meetings/${meetingId}`).send(minutes({ title: 'جلسهٔ هماهنگی فروش فصل', agenda: 'دستور تازه' })).expect(200)).body;
    expect(seen.people.find((p: { employeeId: string }) => p.employeeId === ali.id).approval).toBe('approved');
    await chair.agent.post(`/api/meetings/${meetingId}/approve`).send({ approve: true }).expect(200);
  });

  it('gives an action already past its date a fresh date when the minutes become final, and finalizes once', async () => {
    const [a, b] = await Promise.all([sec.agent.post(`/api/meetings/${meetingId}/finalize`), sec.agent.post(`/api/meetings/${meetingId}/finalize`)]);
    expect([a.status, b.status].filter((st) => st === 200)).toHaveLength(1);
    expect([403, 409]).toContain([a.status, b.status].find((st) => st !== 200));
    const [owner] = await db.select().from(meetingActionOwners).where(eq(meetingActionOwners.responderId, ali.id));
    expect(owner.dueDate).toBe(addJalaliDays(TODAY, 5));
    expect(owner.originalDue).toBe(day(-3));
    const events = await db.select().from(meetingActionEvents).where(eq(meetingActionEvents.ownerId, owner.id));
    expect(events.find((e) => e.kind === 'changed')).toMatchObject({ oldDue: day(-3), newDue: addJalaliDays(TODAY, 5) });
    // Not late on its first day.
    const mine = (await ali.agent.get('/api/meetings/actions/mine').expect(200)).body;
    expect(mine[0].lateDays).toBe(0);
  });

  it('sends the secretary’s own extension to the chair, and reminds and escalates a waiting one', async () => {
    const own = (await sec.agent.get('/api/meetings/actions/mine').expect(200)).body[0];
    await sec.agent.post(`/api/meetings/actions/${own.id}/answer`).send({ done: false, reason: 'قیمت تازه هنوز نرسیده', newDue: day(30) }).expect(200);
    expect(await notes(chair, 'درخواست تمدید')).toBe(1);
    expect((await chair.agent.get('/api/meetings/summary').expect(200)).body.extensionsToDecide).toBe(1);
    expect((await sec.agent.get('/api/meetings/summary').expect(200)).body.extensionsToDecide).toBe(0);
    // The secretary cannot approve their own new date.
    await sec.agent.post(`/api/meetings/actions/${own.id}/extension`).send({ approve: true }).expect(403);
    const listed = (await chair.agent.get('/api/meetings/actions?status=extension').expect(200)).body;
    expect(listed.find((r: { id: string }) => r.id === own.id).can.decide).toBe(true);

    // Waiting since yesterday: the chair (who decides here) is reminded once a day.
    await db.update(meetingActionEvents).set({ createdAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000) }).where(and(eq(meetingActionEvents.ownerId, own.id), eq(meetingActionEvents.kind, 'extension_requested')));
    await processMeetingReminders(atHour(10));
    await processMeetingReminders(atHour(11));
    expect(await notes(chair, 'منتظر تصمیم شماست')).toBe(1);
    await processMeetingReminders(atHour(10, 1));
    expect(await notes(chair, 'منتظر تصمیم شماست')).toBe(2);

    // Two deciders at once settle it only once.
    const [x, y] = await Promise.all([
      chair.agent.post(`/api/meetings/actions/${own.id}/extension`).send({ approve: true }),
      chair.agent.post(`/api/meetings/actions/${own.id}/extension`).send({ approve: true }),
    ]);
    // The second finds it settled: taken by the claim (409) or, when it reads after the first, nothing waiting (400).
    expect([x.status, y.status].filter((st) => st === 200)).toHaveLength(1);
    expect([400, 409]).toContain([x.status, y.status].find((st) => st !== 200));
    const [after] = await db.select().from(meetingActionOwners).where(eq(meetingActionOwners.id, own.id));
    expect(after).toMatchObject({ status: 'open', dueDate: day(30), extensions: 1 });
  });

  it('escalates to the chair an extension the secretary leaves waiting', async () => {
    const action = (await ali.agent.get('/api/meetings/actions/mine').expect(200)).body[0];
    await ali.agent.post(`/api/meetings/actions/${action.id}/answer`).send({ done: false, reason: 'داده‌ها کامل نیست', newDue: day(15) }).expect(200);
    expect(await notes(sec, 'درخواست تمدید')).toBe(1);
    await db.update(meetingActionEvents).set({ createdAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000) }).where(and(eq(meetingActionEvents.ownerId, action.id), eq(meetingActionEvents.kind, 'extension_requested')));
    const chairBefore = await notes(chair, 'بی‌پاسخ مانده');
    await processMeetingReminders(atHour(10, 2));
    await processMeetingReminders(atHour(10, 3));
    expect(await notes(sec, 'منتظر تصمیم شماست')).toBe(2);
    expect(await notes(chair, 'بی‌پاسخ مانده')).toBe(chairBefore + 1);
    // Turned off, the daily reminder stops.
    const current = (await admin.get('/api/meetings/settings').expect(200)).body.settings;
    await admin.put('/api/meetings/settings').send({ ...current, extensionReminders: false }).expect(200);
    await processMeetingReminders(atHour(10, 4));
    expect(await notes(sec, 'منتظر تصمیم شماست')).toBe(2);
    await sec.agent.post(`/api/meetings/actions/${action.id}/extension`).send({ approve: false, reason: 'همان موعد بماند' }).expect(200);
  });

  it('marks an answer the secretary records for someone else, and tells them', async () => {
    const action = (await ali.agent.get('/api/meetings/actions/mine').expect(200)).body[0];
    const listed = (await sec.agent.get('/api/meetings/actions').expect(200)).body.find((r: { id: string }) => r.id === action.id);
    expect(listed.can).toMatchObject({ answer: true, onBehalf: true });
    expect((await ali.agent.get('/api/meetings/actions/mine').expect(200)).body[0].can.onBehalf).toBe(false);
    await sec.agent.post(`/api/meetings/actions/${action.id}/answer`).send({ done: true, note: 'گزارش را تلفنی داد' }).expect(200);
    expect(await notes(ali, 'از طرف شما')).toBe(1);
    const done = (await ali.agent.get('/api/meetings/actions/mine').expect(200)).body.find((r: { id: string }) => r.id === action.id);
    expect(done.history.find((h: { kind: string }) => h.kind === 'done').onBehalf).toBe(true);
    expect(done.history.find((h: { kind: string }) => h.kind === 'not_done' || h.kind === 'extension_requested').onBehalf).toBe(false);
  });

  it('changes only open actions and opens a finished one again with its earlier answer kept in the history', async () => {
    const action = (await ali.agent.get('/api/meetings/actions/mine').expect(200)).body[0];
    await sec.agent.post(`/api/meetings/actions/${action.id}/manage`).send({ action: 'change', dueDate: day(40), reason: 'تغییر موعد' }).expect(400);
    await sec.agent.post(`/api/meetings/actions/${action.id}/manage`).send({ action: 'reopen', dueDate: day(9), reason: 'گزارش ناقص بود' }).expect(200);
    const [row] = await db.select().from(meetingActionOwners).where(eq(meetingActionOwners.id, action.id));
    expect(row).toMatchObject({ status: 'open', result: '', doneAt: null, doneOnTime: null, dueDate: day(9) });
    const reopened = (await db.select().from(meetingActionEvents).where(eq(meetingActionEvents.ownerId, action.id))).find((e) => e.kind === 'reopened');
    expect(reopened?.reason).toContain('گزارش را تلفنی داد');
    // Changing only who answers leaves the date as it was.
    await sec.agent.post(`/api/meetings/actions/${action.id}/manage`).send({ action: 'change', dueDate: day(9), responderId: sara.id, reason: 'علی به مأموریت رفت' }).expect(200);
    const changed = (await db.select().from(meetingActionEvents).where(eq(meetingActionEvents.ownerId, action.id))).filter((e) => e.kind === 'changed').pop();
    expect(changed).toMatchObject({ newDue: null });
    expect(changed?.reason).toContain('←');
  });

  it('keeps someone who left on the minutes and hands their open actions on at once', async () => {
    await db.update(employees).set({ isActive: false }).where(eq(employees.id, leaver.id));
    const rows = (await sec.agent.get('/api/meetings/actions').expect(200)).body as { id: string; responderId: string; responderInactive: boolean }[];
    expect(rows.find((r) => r.responderId === leaver.id)?.responderInactive).toBe(true);
    expect(rows.find((r) => r.responderId === sara.id)?.responderInactive).toBe(false);
    // A correction that keeps the action as it was is not refused for the one who left.
    const current = (await sec.agent.get(`/api/meetings/${meetingId}`).expect(200)).body;
    const body = {
      ...minutes({ title: current.title, agenda: current.agenda, reason: 'اصلاح شرح' }),
      items: current.items.map((i: { id: string; title: string; decisions: { id: string; text: string; followUp: boolean; owners: { id: string; kind: string; employeeId: string; responderId: string; dueDate: string }[] }[] }) => ({
        id: i.id,
        title: i.title,
        discussion: 'گزارش فروش فصل خوانده و تأیید شد.',
        decisions: i.decisions.map((d) => ({ id: d.id, text: d.text, followUp: d.followUp, owners: d.owners.map((o) => ({ id: o.id, kind: o.kind, employeeId: o.employeeId, dueDate: o.dueDate })) })),
      })),
    };
    body.people = current.people.filter((p: { employeeId: string }) => p.employeeId).map((p: { employeeId: string }) => ({ employeeId: p.employeeId, attendance: 'present' }));
    await sec.agent.put(`/api/meetings/${meetingId}`).send(body).expect(200);
    // A new action for them is refused.
    const extra = structuredClone(body);
    extra.items[0].decisions.push({ text: 'کار تازه', followUp: true, owners: [{ kind: 'person', employeeId: leaver.id, dueDate: day(20) }] });
    await sec.agent.put(`/api/meetings/${meetingId}`).send(extra).expect(400);

    await ali.agent.post('/api/meetings/actions/reassign').send({ fromId: leaver.id, toId: sara.id, reason: 'از شرکت رفت' }).expect(400);
    await sec.agent.post('/api/meetings/actions/reassign').send({ fromId: leaver.id, toId: leaver.id, reason: 'از شرکت رفت' }).expect(400);
    const moved = (await sec.agent.post('/api/meetings/actions/reassign').send({ fromId: leaver.id, toId: sara.id, reason: 'از شرکت رفت' }).expect(200)).body;
    expect(moved.moved).toBe(1);
    expect(await notes(sara, 'به شما سپرده شد')).toBe(1);
    const saras = (await sara.agent.get('/api/meetings/actions/mine').expect(200)).body as { decision: string; label: string }[];
    expect(saras.map((r) => r.decision)).toContain('پیگیری مطالبات مشتری');
    expect(saras.find((r) => r.decision === 'پیگیری مطالبات مشتری')?.label).not.toBe('');
  });

  it('takes progress notes only on final minutes', async () => {
    const draft = (await sec.agent.post('/api/meetings').send(minutes({ date: TODAY, items: [{ title: 'x', discussion: '', decisions: [{ text: 'کار پیش‌نویس', followUp: true, owners: [{ kind: 'person', employeeId: ali.id, dueDate: day(5) }] }] }] })).expect(201)).body;
    const ownerId = draft.items[0].decisions[0].owners[0].id;
    await sec.agent.post(`/api/meetings/actions/${ownerId}/note`).send({ text: 'یادداشت پیش از نهایی' }).expect(400);
  });
});
