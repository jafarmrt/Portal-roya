import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../server/db/index';
import { toJalali } from '../shared/jalali';
import { competitionLimitText, competitionsOf } from '../shared/specialEvents';
import { addJalaliDays } from '../shared/todos';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const today = toJalali(new Date());
const day = (offset: number) => addJalaliDays(today, offset);

interface Entry {
  id: string;
  name: string;
  status: 'in' | 'waitlist';
  members: string[];
}
interface View {
  event: { id: string; phase: string; juryIds: string[]; juryHeadId: string | null; limits: { competitionsPerPerson: number } };
  people: Record<string, { name: string }>;
  competitions: { id: string; title: string; entries: Entry[] }[];
  log: { action: string; detail: string }[];
}

describe('«هر نفر فقط در یک مسابقه»: the rule in words', () => {
  it('reads as one competition, or as the number the organizers chose', () => {
    expect(competitionLimitText(1)).toBe('هر نفر فقط در یک مسابقه شرکت می‌کند');
    expect(competitionLimitText(3)).toBe('هر نفر حداکثر در ۳ مسابقه شرکت می‌کند');
  });

  it('finds the competitions a colleague is signed up in, playing or waiting, besides the one in hand', () => {
    const competitions = [
      { id: 'fifa', entries: [{ members: ['ali'] }, { members: ['sara'] }] },
      { id: 'panto', entries: [{ members: ['ali', 'reza'] }] },
      { id: 'anar', entries: [] },
    ];
    expect(competitionsOf(competitions, 'ali').map((c) => c.id)).toEqual(['fifa', 'panto']);
    expect(competitionsOf(competitions, 'ali', 'fifa').map((c) => c.id)).toEqual(['panto']);
    expect(competitionsOf(competitions, 'mina')).toEqual([]);
  });
});

describe('«رویداد ویژه»: each colleague in as many competitions as the event allows', () => {
  let admin: Agent;
  let organizer: Person;
  let ali: Person;
  let sara: Person;
  let reza: Person;
  let mina: Person;
  let jurors: Person[];
  let eventId: string;
  let fifaId: string;
  let anarId: string;
  let pantoId: string;

  const view = async (agent: Agent | Person['agent']) => (await agent.get('/api/special_events/current').expect(200)).body as View;
  const join = (person: Person, competitionId: string, body: Record<string, unknown> = {}) => person.agent.post(`/api/event_competitions/${competitionId}/entries`).send(body);
  const limits = (body: Record<string, unknown>) => organizer.agent.put(`/api/special_events/${eventId}/limits`).send(body);
  const entryOf = async (competitionId: string, personId: string) =>
    (await view(organizer.agent)).competitions.find((c) => c.id === competitionId)!.entries.find((e) => e.members.includes(personId));

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    organizer = await createEmployee(admin, { username: 'cl.organizer' });
    ali = await createEmployee(admin, { username: 'cl.ali' });
    sara = await createEmployee(admin, { username: 'cl.sara' });
    reza = await createEmployee(admin, { username: 'cl.reza' });
    mina = await createEmployee(admin, { username: 'cl.mina' });
    jurors = [];
    for (const name of ['j1', 'j2', 'j3']) jurors.push(await createEmployee(admin, { username: `cl.${name}` }));
    const created = (await admin.post('/api/special_events').send({ title: 'یلدا', programDate: day(10), programTime: '15:00', signupEnd: day(5) }).expect(201)).body as View;
    eventId = created.event.id;
    await admin
      .patch(`/api/special_events/${eventId}`)
      .send({ organizerIds: [organizer.id], juryIds: jurors.map((j) => j.id), juryHeadId: jurors[0].id })
      .expect(200);
    const individual = { kind: 'individual', scoring: 'goals', tieRule: 'penalties', stagePolicy: 'final' };
    await organizer.agent.post(`/api/special_events/${eventId}/competitions`).send({ title: 'فیفا', capacity: 2, ...individual }).expect(201);
    await organizer.agent.post(`/api/special_events/${eventId}/competitions`).send({ title: 'چوب و انار', capacity: 4, ...individual }).expect(201);
    const all = (
      await organizer.agent
        .post(`/api/special_events/${eventId}/competitions`)
        .send({ title: 'پانتومیم', kind: 'team', teamMin: 2, teamMax: 3, capacity: 4, scoring: 'points', tieRule: 'extra', stagePolicy: 'all' })
        .expect(201)
    ).body as View;
    [fifaId, anarId, pantoId] = all.competitions.map((c) => c.id);
    await admin.post(`/api/special_events/${eventId}/activate`).send({ force: true }).expect(200);
  });
  afterAll(async () => {
    await pool.end();
  });

  it('shows the jury to everyone from the first day of signup', async () => {
    const seen = await view(ali.agent);
    expect(seen.event.phase).toBe('signup');
    expect(seen.event.juryIds).toEqual(jurors.map((j) => j.id));
    expect(seen.event.juryHeadId).toBe(jurors[0].id);
    for (const j of jurors) expect(seen.people[j.id]?.name).toBeTruthy();
  });

  it('starts with one competition for each colleague: a second signup is refused and names the first', async () => {
    expect((await view(ali.agent)).event.limits.competitionsPerPerson).toBe(1);
    await join(ali, fifaId).expect(201);
    const refused = await join(ali, anarId).expect(400);
    expect(refused.body.error).toBe('شما در «فیفا» ثبت‌نام کرده‌اید و هر نفر فقط در یک مسابقه شرکت می‌کند. برای آمدن به این مسابقه، اول از آن انصراف دهید.');
    expect(await entryOf(anarId, ali.id)).toBeUndefined();
  });

  it('lets them move: after withdrawing from one, the other takes them', async () => {
    const mine = (await entryOf(fifaId, ali.id))!;
    await ali.agent.delete(`/api/event_entries/${mine.id}`).expect(200);
    await join(ali, anarId).expect(201);
    expect((await join(ali, fifaId).expect(400)).body.error).toContain('شما در «چوب و انار» ثبت‌نام کرده‌اید');
  });

  it('counts the waiting list as being signed up', async () => {
    await join(sara, fifaId).expect(201);
    await join(reza, fifaId).expect(201);
    expect((await join(mina, fifaId).expect(201)).body.status).toBe('waitlist');
    expect((await join(mina, anarId).expect(400)).body.error).toContain('شما در «فیفا» ثبت‌نام کرده‌اید');
  });

  it('holds for teammates and for organizers signing up others, and names the colleague', async () => {
    // Ali plays «چوب و انار»: he cannot lead a team, and nobody can take him or Sara into theirs.
    expect((await join(ali, pantoId, { name: 'انارها', memberIds: [organizer.id] }).expect(400)).body.error).toContain('شما در «چوب و انار» ثبت‌نام کرده‌اید');
    const taken = await join(organizer, pantoId, { name: 'انارها', memberIds: [sara.id] }).expect(400);
    expect(taken.body.error).toBe('همکار cl.sara در «فیفا» ثبت‌نام کرده است و هر نفر فقط در یک مسابقه شرکت می‌کند.');
    const forOthers = await join(organizer, anarId, { memberIds: [reza.id] }).expect(400);
    expect(forOthers.body.error).toContain('همکار cl.reza در «فیفا» ثبت‌نام کرده است');
    // A team of people who play nothing else goes in; a teammate from another competition cannot be added later.
    await join(organizer, pantoId, { name: 'انارها', memberIds: [jurors[0].id] }).expect(400);
    const nima = await createEmployee(admin, { username: 'cl.nima' });
    await join(organizer, pantoId, { name: 'انارها', memberIds: [nima.id] }).expect(201);
    const team = (await entryOf(pantoId, organizer.id))!;
    const added = await organizer.agent.patch(`/api/event_entries/${team.id}`).send({ memberIds: [nima.id, ali.id] }).expect(400);
    expect(added.body.error).toContain('همکار cl.ali در «چوب و انار» ثبت‌نام کرده است');
    expect((await entryOf(pantoId, organizer.id))!.members).toEqual([organizer.id, nima.id]);
  });

  it('is raised by the organizers: with two, a second competition is open and a third is not', async () => {
    await limits({ competitionsPerPerson: 0 }).expect(400);
    await ali.agent.put(`/api/special_events/${eventId}/limits`).send({ competitionsPerPerson: 2 }).expect(403);
    const saved = (await limits({ competitionsPerPerson: 2 }).expect(200)).body as View;
    expect(saved.event.limits.competitionsPerPerson).toBe(2);
    expect(saved.log[0]).toMatchObject({ action: 'تنظیم‌های رویداد عوض شد', detail: 'مسابقهٔ هر نفر: ۱ ← ۲' });
    expect((await join(ali, fifaId).expect(201)).body.status).toBe('waitlist');
    const team = (await entryOf(pantoId, organizer.id))!;
    const third = await organizer.agent.patch(`/api/event_entries/${team.id}`).send({ memberIds: [team.members[1], ali.id] }).expect(400);
    expect(third.body.error).toBe('همکار cl.ali در «فیفا» و «چوب و انار» ثبت‌نام کرده است و هر نفر حداکثر در ۲ مسابقه شرکت می‌کند.');
  });

  it('is lowered without taking anyone out; the team they are in can still be changed', async () => {
    const team = (await entryOf(pantoId, organizer.id))!;
    await organizer.agent.patch(`/api/event_entries/${team.id}`).send({ memberIds: [team.members[1], sara.id] }).expect(200);
    await limits({ competitionsPerPerson: 1 }).expect(200);
    // Sara and Ali keep both places.
    expect(await entryOf(fifaId, sara.id)).toBeDefined();
    expect(await entryOf(pantoId, sara.id)).toBeDefined();
    expect(await entryOf(fifaId, ali.id)).toBeDefined();
    expect(await entryOf(anarId, ali.id)).toBeDefined();
    // Renaming the team, or dropping a member, does not ask those already in it to leave another competition.
    await organizer.agent.patch(`/api/event_entries/${team.id}`).send({ name: 'انارهای سرخ', memberIds: [sara.id] }).expect(200);
    expect((await entryOf(pantoId, sara.id))!.name).toBe('انارهای سرخ');
    // But nobody new joins a second one.
    expect((await join(reza, anarId).expect(400)).body.error).toContain('هر نفر فقط در یک مسابقه شرکت می‌کند');
  });

  it('lets only one of two signups sent together through', async () => {
    const zari = await createEmployee(admin, { username: 'cl.zari' });
    const [a, b] = await Promise.all([join(zari, anarId), join(zari, pantoId, { name: 'تک‌نفره‌ها' })]);
    expect([a.status, b.status].sort()).toEqual([201, 400]);
    const seen = await view(organizer.agent);
    expect(competitionsOf(seen.competitions, zari.id)).toHaveLength(1);
  });
});
