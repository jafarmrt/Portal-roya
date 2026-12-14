import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../server/db/index';
import { screenView } from '../server/routes/specialEvents';
import { toJalali } from '../shared/jalali';
import { SCREEN_SCENES, TOGETHER_MAX, autoDrawNote, canPlayTogether, songsUpNext } from '../shared/specialEvents';
import { addJalaliDays } from '../shared/todos';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const today = toJalali(new Date());
const day = (offset: number) => addJalaliDays(today, offset);

interface Match {
  id: string;
  entryA: string | null;
  scoreA: number | null;
  done: boolean;
  live: boolean;
}
interface View {
  event: { id: string; screen: { scene: string; competitionId: string | null; matchId: string | null; songId?: string | null } | null };
  competitions: { id: string; title: string; format: string; champion: string | null; matches: Match[]; entries: { id: string; members: string[] }[] }[];
  songs: { id: string; title: string; votes: number; playedAt: string | null; hidden: boolean }[];
}

describe('«همه با هم روی صحنه» and «آهنگ‌های شما»: the rules', () => {
  const turns = (n: number) => Array.from({ length: n }, (_, i) => ({ entryA: `e${i}` }));

  it('lets a drawn ranking of two to eight performers play at once', () => {
    expect(canPlayTogether({ format: 'ranking', matches: turns(4) })).toBe(true);
    expect(canPlayTogether({ format: 'ranking', matches: turns(TOGETHER_MAX) })).toBe(true);
    // Not drawn yet, alone, or too many to stand side by side.
    expect(canPlayTogether({ format: 'ranking', matches: [] })).toBe(false);
    expect(canPlayTogether({ format: 'ranking', matches: turns(1) })).toBe(false);
    expect(canPlayTogether({ format: 'ranking', matches: turns(TOGETHER_MAX + 1) })).toBe(false);
    // A knockout or a points table is played two at a time.
    expect(canPlayTogether({ format: 'knockout', matches: turns(4) })).toBe(false);
    expect(canPlayTogether({ format: 'league', matches: turns(4) })).toBe(false);
  });

  it('lists what comes after the song playing: not played, not hidden, in the order given', () => {
    const song = (id: string, extra: Partial<{ hidden: boolean; playedAt: string | null }> = {}) => ({ id, hidden: false, playedAt: null, ...extra });
    const songs = [song('a'), song('b', { playedAt: '2026-12-21T12:00:00Z' }), song('c', { hidden: true }), song('d'), song('e'), song('f'), song('g'), song('h')];
    expect(songsUpNext(songs, 'a').map((s) => s.id)).toEqual(['d', 'e', 'f', 'g', 'h']);
    expect(songsUpNext(songs, null, 2).map((s) => s.id)).toEqual(['a', 'd']);
    expect(songsUpNext([], null)).toEqual([]);
  });

  it('has both scenes on the remote', () => {
    const ids: string[] = SCREEN_SCENES.map((s) => s.id);
    expect(ids).toContain('together');
    expect(ids).toContain('songs');
  });
});

describe('«رویداد ویژه»: everyone on stage at once, and the songs scene', () => {
  let admin: Agent;
  let organizer: Person;
  let players: Person[];
  let eventId: string;
  let chopsticksId: string;
  let fifaId: string;

  const view = async (agent: Agent | Person['agent']) => (await agent.get('/api/special_events/current').expect(200)).body as View;
  const competition = async (id: string) => (await view(organizer.agent)).competitions.find((c) => c.id === id)!;
  const show = (agent: Agent | Person['agent'], body: Record<string, unknown>) => agent.put(`/api/special_events/${eventId}/screen`).send(body);

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    organizer = await createEmployee(admin, { username: 'tg.organizer' });
    players = [];
    for (const name of ['ali', 'sara', 'reza', 'mina']) players.push(await createEmployee(admin, { username: `tg.${name}` }));
    const created = (await admin.post('/api/special_events').send({ title: 'یلدا', programDate: day(10), programTime: '15:00', signupEnd: day(5) }).expect(201)).body as View;
    eventId = created.event.id;
    // The colleagues of these tests play several competitions of one event; this event allows it.
    await admin.put(`/api/special_events/${eventId}/limits`).send({ competitionsPerPerson: 5 }).expect(200);
    await admin.patch(`/api/special_events/${eventId}`).send({ organizerIds: [organizer.id] }).expect(200);
    await organizer.agent
      .post(`/api/special_events/${eventId}/competitions`)
      .send({ title: 'چوب و انار', kind: 'individual', capacity: 4, scoring: 'points', tieRule: 'organizer', stagePolicy: 'all', format: 'ranking', rankBy: 'high' })
      .expect(201);
    const all = (
      await organizer.agent
        .post(`/api/special_events/${eventId}/competitions`)
        .send({ title: 'فیفا', kind: 'individual', capacity: 4, scoring: 'goals', tieRule: 'penalties', stagePolicy: 'final' })
        .expect(201)
    ).body as View;
    [chopsticksId, fifaId] = all.competitions.map((c) => c.id);
    await admin.post(`/api/special_events/${eventId}/activate`).send({ force: true }).expect(200);
    for (const p of players) await p.agent.post(`/api/event_competitions/${chopsticksId}/entries`).send({}).expect(201);
    for (const p of players) await p.agent.post(`/api/event_competitions/${fifaId}/entries`).send({}).expect(201);
  });
  afterAll(async () => {
    await pool.end();
  });

  it('shows everyone at once only for a drawn ranking, and only from an organizer', async () => {
    // Before the draw there is nobody to put side by side.
    expect((await show(organizer.agent, { scene: 'together', competitionId: chopsticksId }).expect(400)).body.error).toContain('همه با هم روی صحنه');
    await organizer.agent.post(`/api/event_competitions/${chopsticksId}/draw`).expect(200);
    await organizer.agent.post(`/api/event_competitions/${chopsticksId}/publish`).expect(200);
    await organizer.agent.post(`/api/event_competitions/${fifaId}/draw`).expect(200);

    // A knockout is played two at a time; a scene without a competition has nobody on it.
    await show(organizer.agent, { scene: 'together', competitionId: fifaId }).expect(400);
    await show(organizer.agent, { scene: 'together' }).expect(404);
    await show(players[0].agent, { scene: 'together', competitionId: chopsticksId }).expect(403);

    const screen = (await show(organizer.agent, { scene: 'together', competitionId: chopsticksId }).expect(200)).body as { scene: string; competitionId: string; matchId: string | null };
    expect(screen).toMatchObject({ scene: 'together', competitionId: chopsticksId, matchId: null });
  });

  it('moves every counter live and enters all four results at the end', async () => {
    const turns = (await competition(chopsticksId)).matches;
    expect(turns).toHaveLength(4);
    // The four play at the same time: each counter moves on its own.
    const seeds = [7, 12, 9, 12];
    for (const [i, m] of turns.entries()) await organizer.agent.post(`/api/event_matches/${m.id}/live`).send({ scoreA: seeds[i], scoreB: 0 }).expect(200);
    await players[0].agent.post(`/api/event_matches/${turns[0].id}/live`).send({ scoreA: 99, scoreB: 0 }).expect(403);

    // The big screen has no account and sees all four counters.
    const onScreen = await screenView(eventId);
    expect(onScreen.screen.scene).toBe('together');
    const shown = onScreen.competitions.find((c) => c.id === chopsticksId)!;
    expect(shown.matches.map((m) => m.scoreA)).toEqual(seeds);
    expect(shown.matches.every((m) => m.live && !m.done)).toBe(true);

    // At the end the cups are counted; three results stand, one is corrected on the way in.
    for (const [i, m] of turns.entries()) await organizer.agent.post(`/api/event_matches/${m.id}/result`).send({ value: i === 3 ? 11 : seeds[i] }).expect(200);
    const done = await competition(chopsticksId);
    expect(done.matches.every((m) => m.done && !m.live)).toBe(true);
    expect(done.matches.map((m) => m.scoreA)).toEqual([7, 12, 9, 11]);
    expect(done.champion).toBe(turns[1].entryA);
    // The scene still fits once everything is played: it shows the results.
    await show(organizer.agent, { scene: 'together', competitionId: chopsticksId }).expect(200);
  });

  it('shows «آهنگ‌های شما» with the song playing and what comes next', async () => {
    const [ali, sara, reza] = players;
    await ali.agent.post(`/api/special_events/${eventId}/songs`).send({ title: 'گل سنگم', artist: 'بنان' }).expect(201);
    await sara.agent.post(`/api/special_events/${eventId}/songs`).send({ title: 'شب یلدا', artist: 'همایون' }).expect(201);
    const songs = ((await reza.agent.post(`/api/special_events/${eventId}/songs`).send({ title: 'مرا ببوس' }).expect(201)).body as View).songs;
    const yalda = songs.find((s) => s.title === 'شب یلدا')!;
    // Two colleagues say «من هم»: it leads the list.
    await ali.agent.put(`/api/event_songs/${yalda.id}/vote`).send({ on: true }).expect(200);
    await reza.agent.put(`/api/event_songs/${yalda.id}/vote`).send({ on: true }).expect(200);

    await players[0].agent.put(`/api/special_events/${eventId}/screen`).send({ scene: 'songs' }).expect(403);
    expect(((await show(organizer.agent, { scene: 'songs' }).expect(200)).body as { scene: string }).scene).toBe('songs');
    await organizer.agent.post(`/api/special_events/${eventId}/now_playing`).send({ songId: yalda.id }).expect(200);

    const onScreen = await screenView(eventId);
    // Picking the song does not change the scene.
    expect(onScreen.screen).toMatchObject({ scene: 'songs', songId: yalda.id });
    expect(onScreen.songs[0]).toMatchObject({ title: 'شب یلدا', votes: 3 });
    expect(onScreen.songs[0].playedAt).not.toBeNull();
    expect(songsUpNext(onScreen.songs, onScreen.screen.songId ?? null).map((s) => s.title)).toEqual(['گل سنگم', 'مرا ببوس']);
  });
});

describe('the auto-draw note on the organizers\' desk', () => {
  it('says the draw is published right after midnight when the program is the day after signup closes', () => {
    expect(autoDrawNote({ signupEnd: '1405/09/29', programDate: '1405/09/30' })).toContain('نیمه‌شب');
    expect(autoDrawNote({ signupEnd: '1405/09/25', programDate: '1405/09/30' })).toContain('ساعت ۱۰');
  });
});
