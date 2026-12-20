import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '../server/db/index';
import { eventMatches, notifications } from '../server/db/schema';
import { toJalali } from '../shared/jalali';
import { addJalaliDays } from '../shared/todos';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const day = (offset: number) => addJalaliDays(toJalali(new Date()), offset);

interface Entry {
  id: string;
  name: string;
  captainId: string;
  status: string;
  members: string[];
}
interface View {
  event: { id: string } | null;
  competitions: { id: string; title: string; entries: Entry[] }[];
  warnings: string[];
  log: { action: string; detail: string }[];
}

const PANTOMIME = { title: 'پانتومیم', kind: 'team', teamMin: 3, teamMax: 3, capacity: 2, scoring: 'winner', tieRule: 'organizer', stagePolicy: 'none', dayPlace: 'سالن', dayStart: '09:00' };
const DARTS = { title: 'دارت', kind: 'individual', capacity: 2, scoring: 'winner', tieRule: 'organizer', stagePolicy: 'none', dayPlace: 'لابی', dayStart: '09:00' };

describe('an organizer changes the entries at every stage', () => {
  let admin: Agent;
  let organizer: Person;
  let p: Person[];
  let eventId: string;
  let panto: string;
  let darts: string;

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    organizer = await createEmployee(admin, { username: 'edit.organizer' });
    p = [];
    for (let i = 0; i < 14; i++) p.push(await createEmployee(admin, { username: `edit.p${i}` }));
    const created = (await admin.post('/api/special_events').send({ title: 'یلدای ویرایش', programDate: day(3), programTime: '15:00', signupEnd: day(2) }).expect(201)).body as View;
    eventId = created.event!.id;
    await admin.patch(`/api/special_events/${eventId}`).send({ organizerIds: [organizer.id] }).expect(200);
    await organizer.agent.post(`/api/special_events/${eventId}/competitions`).send(PANTOMIME).expect(201);
    const view = (await organizer.agent.post(`/api/special_events/${eventId}/competitions`).send(DARTS).expect(201)).body as View;
    panto = view.competitions.find((c) => c.title === 'پانتومیم')!.id;
    darts = view.competitions.find((c) => c.title === 'دارت')!.id;
    await admin.post(`/api/special_events/${eventId}/activate`).send({ force: true }).expect(200);
  });
  afterAll(() => pool.end());

  const view = async () => (await organizer.agent.get('/api/special_events/current').expect(200)).body as View;
  const entriesOf = async (competitionId: string) => (await view()).competitions.find((c) => c.id === competitionId)!.entries;
  const team = (name: string, members: Person[]) =>
    organizer.agent.post(`/api/event_competitions/${panto}/entries`).send({ name, forOthers: true, memberIds: members.map((m) => m.id) }).expect(201);

  it('lets an organizer add a colleague to a team that lost a member after the draw', async () => {
    await team('انارها', [p[0], p[1], p[2]]);
    await team('هندوانه‌ها', [p[3], p[4], p[5]]);
    await team('سیب‌ها', [p[6], p[7], p[8]]);
    await organizer.agent.post(`/api/event_competitions/${panto}/draw`).expect(200);
    const anar = (await entriesOf(panto)).find((e) => e.name === 'انارها')!;

    // A member cannot leave on their own after the draw, and the captain cannot change the team.
    await p[1].agent.post(`/api/event_entries/${anar.id}/leave`).expect(400);
    await p[0].agent.patch(`/api/event_entries/${anar.id}`).send({ memberIds: [p[2].id] }).expect(400);

    // The organizer takes the one who left out: the team is short, and the desk says so.
    let res = (await organizer.agent.patch(`/api/event_entries/${anar.id}`).send({ forOthers: true, memberIds: [p[0].id, p[2].id] }).expect(200)).body as View;
    expect(res.warnings.some((w) => w.includes('انارها') && w.includes('۱ نفر کم دارد'))).toBe(true);
    const leftNote = await db.select().from(notifications).where(eq(notifications.userId, p[1].id));
    expect(leftNote.some((n) => n.title.includes('برداشته شدید'))).toBe(true);

    // A new colleague joins; the team keeps its place in the bracket.
    const before = await db.select().from(eventMatches).where(eq(eventMatches.competitionId, panto));
    res = (await organizer.agent.patch(`/api/event_entries/${anar.id}`).send({ forOthers: true, memberIds: [p[0].id, p[2].id, p[9].id] }).expect(200)).body as View;
    const after = await db.select().from(eventMatches).where(eq(eventMatches.competitionId, panto));
    expect(after.map((m) => [m.id, m.entryA, m.entryB])).toEqual(before.map((m) => [m.id, m.entryA, m.entryB]));
    expect(res.warnings.some((w) => w.includes('انارها'))).toBe(false);
    expect(res.competitions.find((c) => c.id === panto)!.entries.find((e) => e.id === anar.id)!.members).toEqual([p[0].id, p[2].id, p[9].id]);
    expect(res.log.some((l) => l.action === 'تیم ویرایش شد' && l.detail.includes('edit.p9'))).toBe(true);
    const joined = await db.select().from(notifications).where(and(eq(notifications.userId, p[9].id)));
    expect(joined.some((n) => n.title.includes('انارها'))).toBe(true);
    const teammates = await db.select().from(notifications).where(eq(notifications.userId, p[0].id));
    expect(teammates.some((n) => n.title.includes('تغییر کرد'))).toBe(true);
  });

  it('lets an organizer choose who leads the team', async () => {
    const anar = (await entriesOf(panto)).find((e) => e.name === 'انارها')!;
    await organizer.agent.patch(`/api/event_entries/${anar.id}`).send({ forOthers: true, memberIds: [p[2].id, p[0].id, p[9].id] }).expect(200);
    expect((await entriesOf(panto)).find((e) => e.id === anar.id)!.captainId).toBe(p[2].id);
  });

  it('asks the organizer for an exception to «one competition per person»', async () => {
    await organizer.agent.post(`/api/event_competitions/${darts}/entries`).send({ memberIds: [p[10].id] }).expect(201);
    const anar = (await entriesOf(panto)).find((e) => e.name === 'انارها')!;
    const refused = await organizer.agent.patch(`/api/event_entries/${anar.id}`).send({ forOthers: true, memberIds: [p[2].id, p[0].id, p[10].id] }).expect(400);
    expect(refused.body.error).toContain('همکار edit.p10 در «دارت» ثبت‌نام کرده است');
    await organizer.agent.patch(`/api/event_entries/${anar.id}`).send({ forOthers: true, overLimit: true, memberIds: [p[2].id, p[0].id, p[10].id] }).expect(200);
    // A captain cannot make that exception.
    await p[2].agent.patch(`/api/event_entries/${anar.id}`).send({ overLimit: true, memberIds: [p[11].id] }).expect(400);
  });

  it('gives the place of a team that cannot come to the first on the waiting list', async () => {
    const entries = await entriesOf(panto);
    const melon = entries.find((e) => e.name === 'هندوانه‌ها')!;
    const apple = entries.find((e) => e.name === 'سیب‌ها')!;
    expect(apple.status).toBe('waitlist');
    await p[3].agent.post(`/api/event_entries/${melon.id}/replace`).send({ byEntryId: apple.id }).expect(403);
    const res = (await organizer.agent.post(`/api/event_entries/${melon.id}/replace`).send({ byEntryId: apple.id }).expect(200)).body as View;
    const now = res.competitions.find((c) => c.id === panto)!.entries;
    expect(now.find((e) => e.id === apple.id)).toBeUndefined();
    const slot = now.find((e) => e.id === melon.id)!;
    expect(slot.name).toBe('سیب‌ها');
    expect(slot.status).toBe('in');
    expect(slot.members).toEqual([p[6].id, p[7].id, p[8].id]);
    const matches = await db.select().from(eventMatches).where(eq(eventMatches.competitionId, panto));
    expect(matches.some((m) => m.entryA === melon.id || m.entryB === melon.id)).toBe(true);
    const out = await db.select().from(notifications).where(eq(notifications.userId, p[3].id));
    expect(out.some((n) => n.title.includes('فهرست انتظار'))).toBe(true);
    // The people of the team that left may sign up elsewhere again.
    expect(now.flatMap((e) => e.members)).not.toContain(p[3].id);
  });

  it('replaces a player of an individual competition, keeping the bracket', async () => {
    await organizer.agent.post(`/api/event_competitions/${darts}/entries`).send({ memberIds: [p[12].id] }).expect(201);
    await organizer.agent.post(`/api/event_competitions/${darts}/draw`).expect(200);
    const entry = (await entriesOf(darts)).find((e) => e.members.includes(p[12].id))!;
    await p[12].agent.patch(`/api/event_entries/${entry.id}`).send({ memberIds: [p[13].id] }).expect(400);
    await organizer.agent.patch(`/api/event_entries/${entry.id}`).send({ memberIds: [p[13].id, p[11].id] }).expect(400);
    const res = (await organizer.agent.patch(`/api/event_entries/${entry.id}`).send({ memberIds: [p[13].id] }).expect(200)).body as View;
    const changed = res.competitions.find((c) => c.id === darts)!.entries.find((e) => e.id === entry.id)!;
    expect(changed.members).toEqual([p[13].id]);
    expect(changed.captainId).toBe(p[13].id);
    expect(res.log.some((l) => l.action === 'شرکت‌کننده جایگزین شد')).toBe(true);
    const told = await db.select().from(notifications).where(eq(notifications.userId, p[12].id));
    expect(told.some((n) => n.title.includes('همکار دیگری'))).toBe(true);
  });
});
