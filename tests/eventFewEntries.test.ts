import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '../server/db/index';
import { eventCompetitions, eventMatches, notifications } from '../server/db/schema';
import { processSpecialEvents } from '../server/routes/specialEvents';
import { jalaliToDate, toJalali } from '../shared/jalali';
import { byesFor } from '../shared/specialEvents';
import { addJalaliDays } from '../shared/todos';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const day = (offset: number) => addJalaliDays(toJalali(new Date()), offset);

interface View {
  event: { id: string } | null;
  competitions: { id: string; title: string; autoDraw: boolean }[];
  warnings: string[];
}

const GAME = { kind: 'individual', capacity: 4, scoring: 'winner', tieRule: 'organizer', stagePolicy: 'none', dayPlace: 'لابی', dayStart: '09:00' };

describe('competitions with fewer entries than places', () => {
  let admin: Agent;
  let organizer: Person;
  let players: Person[];

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    organizer = await createEmployee(admin, { username: 'few.organizer' });
    players = [];
    for (const name of ['a', 'b', 'c', 'd', 'e']) players.push(await createEmployee(admin, { username: `few.${name}` }));
  });
  afterAll(() => pool.end());

  const makeEvent = async (title: string, signupEnd: string, programDate: string, games: string[]) => {
    const created = (await admin.post('/api/special_events').send({ title, programDate, programTime: '15:00', signupEnd }).expect(201)).body as View;
    const id = created.event!.id;
    await admin.patch(`/api/special_events/${id}`).send({ organizerIds: [organizer.id], signupEnd }).expect(200);
    let view = created;
    for (const game of games) view = (await organizer.agent.post(`/api/special_events/${id}/competitions`).send({ ...GAME, title: game }).expect(201)).body as View;
    await admin.post(`/api/special_events/${id}/activate`).send({ force: true }).expect(200);
    return { id, ids: Object.fromEntries(view.competitions.map((c) => [c.title, c.id])) as Record<string, string> };
  };
  const signUp = (competitionId: string, p: Person) => organizer.agent.post(`/api/event_competitions/${competitionId}/entries`).send({ memberIds: [p.id] }).expect(201);
  // The page shows the soonest event not over: each test's own.
  const viewOf = async (id: string) => {
    const view = (await organizer.agent.get('/api/special_events/current').expect(200)).body as View;
    expect(view.event?.id).toBe(id);
    return view;
  };
  const matchesOf = (competitionId: string) => db.select().from(eventMatches).where(eq(eventMatches.competitionId, competitionId));

  it('counts the byes of a knockout', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 8].map(byesFor)).toEqual([0, 0, 0, 1, 0, 3, 2, 0]);
  });

  it('tells the organizers, the day before signup closes, of a competition short of two entries', async () => {
    const { id, ids } = await makeEvent('رویداد کم‌نفر', day(1), day(2), ['دارت']);
    await signUp(ids['دارت'], players[0]);
    await processSpecialEvents(jalaliToDate(day(1), '11:00')!);
    const notes = await db.select().from(notifications).where(and(eq(notifications.userId, organizer.id), eq(notifications.type, 'event')));
    expect(notes.some((n) => n.title.includes('دارت') && n.title.includes('کافی'))).toBe(true);
    expect((await viewOf(id)).warnings.some((w) => w.includes('دارت') && w.includes('کمتر از ۲'))).toBe(true);
  });

  it('draws with byes after signup, and stops drawing on its own once an organizer takes the draw back', async () => {
    const { id, ids } = await makeEvent('رویداد بعد از ثبت‌نام', day(-1), day(1), ['تخته', 'پرتاب']);
    for (const p of players.slice(0, 3)) await signUp(ids['تخته'], p);
    await signUp(ids['پرتاب'], players[3]);

    // Signup is over: three players in a bracket of four, so one goes through without playing.
    await processSpecialEvents(jalaliToDate(day(0), '11:00')!);
    let matches = await matchesOf(ids['تخته']);
    expect(matches.filter((m) => m.round === 1 && m.bye)).toHaveLength(1);
    // One player is never drawn, and the organizers see why.
    expect(await matchesOf(ids['پرتاب'])).toHaveLength(0);
    expect((await viewOf(id)).warnings.some((w) => w.includes('پرتاب') && w.includes('۱ نفر'))).toBe(true);

    // The organizer takes the draw back to add a fourth player: the minute job leaves it alone.
    await organizer.agent.delete(`/api/event_competitions/${ids['تخته']}/draw`).expect(200);
    const [row] = await db.select().from(eventCompetitions).where(eq(eventCompetitions.id, ids['تخته']));
    expect(row.autoDraw).toBe(false);
    await processSpecialEvents(jalaliToDate(day(0), '11:05')!);
    expect(await matchesOf(ids['تخته'])).toHaveLength(0);
    expect((await viewOf(id)).warnings.some((w) => w.includes('تخته') && w.includes('خودش قرعه نمی‌کشد'))).toBe(true);

    await signUp(ids['تخته'], players[4]);
    await organizer.agent.post(`/api/event_competitions/${ids['تخته']}/draw`).expect(200);
    matches = await matchesOf(ids['تخته']);
    expect(matches.some((m) => m.bye)).toBe(false);
    // Nor does it publish behind the organizer's back.
    await processSpecialEvents(jalaliToDate(day(0), '11:10')!);
    const [after] = await db.select().from(eventCompetitions).where(eq(eventCompetitions.id, ids['تخته']));
    expect(after.publishedAt).toBeNull();
    expect((await viewOf(id)).warnings.some((w) => w.includes('تخته') && w.includes('منتشر نشده'))).toBe(true);
    await organizer.agent.post(`/api/event_competitions/${ids['تخته']}/publish`).expect(200);
  });
});
