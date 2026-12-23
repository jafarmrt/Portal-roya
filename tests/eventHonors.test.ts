import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '../server/db/index';
import { employees, eventHonors, eventKidGuesses, eventKidPhotos, notifications, specialEvents } from '../server/db/schema';
import { processSpecialEvents } from '../server/routes/specialEvents';
import { type HonorSource, competitionPlaces, eventNameWithYear } from '../shared/eventHonors';
import { toJalali, toPersianDigits } from '../shared/jalali';
import { addJalaliDays } from '../shared/todos';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;
interface Item {
  key: string;
  employeeId: string;
  label: string;
  status: string;
  outdated: boolean;
}
interface Page {
  events: { id: string; title: string; items: Item[] }[];
}

const today = toJalali(new Date());
const day = (offset: number) => addJalaliDays(today, offset);
/** Nine in the morning: the scheduler sends its messages from eight. */
const morning = () => {
  const d = new Date();
  d.setHours(9, 0, 0, 0);
  return d;
};

const match = (over: Partial<HonorSource['competitions'][number]['matches'][number]>) => ({
  round: 1,
  third: false,
  entryA: null,
  entryB: null,
  scoreA: null,
  scoreB: null,
  winnerId: null,
  done: true,
  ...over,
});
const competition = (over: Partial<HonorSource['competitions'][number]>): HonorSource['competitions'][number] => ({
  id: 'c',
  title: 'فیفا',
  format: 'knockout',
  rankBy: 'high',
  champion: null,
  entries: [],
  matches: [],
  ...over,
});

describe('who came first, second and third', () => {
  it('reads a knockout from its final and the match for third place', () => {
    const matches = [
      match({ entryA: 'a', entryB: 'b', winnerId: 'a' }),
      match({ entryA: 'c', entryB: 'd', winnerId: 'd' }),
      match({ round: 2, entryA: 'a', entryB: 'd', winnerId: 'd' }),
      match({ round: 2, third: true, entryA: 'b', entryB: 'c', winnerId: 'c' }),
    ];
    expect(competitionPlaces(competition({ champion: 'd', matches }))).toEqual([
      { entryId: 'd', place: 1 },
      { entryId: 'a', place: 2 },
      { entryId: 'c', place: 3 },
    ]);
    expect(competitionPlaces(competition({ matches }))).toEqual([]);
  });

  it('reads a ranking, the one level with the picked champion coming second, the absent left out', () => {
    const matches = [
      match({ entryA: 'a', scoreA: 9 }),
      match({ entryA: 'b', scoreA: 9 }),
      match({ entryA: 'c', scoreA: 7 }),
      match({ entryA: 'd', scoreA: 5 }),
      match({ entryA: 'e' }),
    ];
    expect(competitionPlaces(competition({ format: 'ranking', champion: 'b', matches }))).toEqual([
      { entryId: 'b', place: 1 },
      { entryId: 'a', place: 2 },
      { entryId: 'c', place: 3 },
    ]);
  });

  it('puts the year in the name of the event once', () => {
    expect(eventNameWithYear('شب یلدا', '1405/09/30')).toBe('شب یلدا ۱۴۰۵');
    expect(eventNameWithYear('شب یلدا 1405', '1405/09/30')).toBe('شب یلدا 1405');
  });
});

describe('badges of an event in the profiles, approved by the administrator', () => {
  let admin: Agent;
  let adminId: string;
  let manager: Person;
  let ali: Person;
  let sara: Person;
  let reza: Person;
  let eventId: string;
  let competitionId: string;

  const page = async () => (await admin.get('/api/event_honors').expect(200)).body as Page;
  const badges = async () => (await reza.agent.get('/api/event_badges').expect(200)).body as Record<string, { label: string; recent: boolean }[]>;
  const notes = (userId: string) => db.select().from(notifications).where(and(eq(notifications.userId, userId), eq(notifications.type, 'event')));
  const setDates = (dates: Partial<typeof specialEvents.$inferInsert>) => db.update(specialEvents).set(dates).where(eq(specialEvents.id, eventId));

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    adminId = (await db.select().from(employees).where(eq(employees.role, 'admin')))[0].id;
    manager = await createEmployee(admin, { username: 'hn.manager' });
    ali = await createEmployee(admin, { username: 'hn.ali' });
    sara = await createEmployee(admin, { username: 'hn.sara' });
    reza = await createEmployee(admin, { username: 'hn.reza' });
    const created = (await admin.post('/api/special_events').send({ title: 'شب یلدا', programDate: day(10), programTime: '15:00', signupEnd: day(5) }).expect(201)).body as { event: { id: string } };
    eventId = created.event.id;
    await admin.patch(`/api/special_events/${eventId}`).send({ organizerIds: [manager.id] }).expect(200);
    await admin.post(`/api/special_events/${eventId}/activate`).send({ force: true }).expect(200);
    const made = (
      await manager.agent
        .post(`/api/special_events/${eventId}/competitions`)
        .send({ title: 'فیفا', kind: 'individual', capacity: 2, scoring: 'goals', tieRule: 'penalties', stagePolicy: 'final' })
        .expect(201)
    ).body as { competitions: { id: string }[] };
    competitionId = made.competitions[0].id;
    for (const p of [ali, sara]) await p.agent.post(`/api/event_competitions/${competitionId}/entries`).send({}).expect(201);
    await manager.agent.post(`/api/event_competitions/${competitionId}/draw`).expect(200);
    await manager.agent.post(`/api/event_competitions/${competitionId}/publish`).expect(200);
    const drawn = (await manager.agent.get('/api/special_events/current').expect(200)).body as {
      competitions: { entries: { id: string; members: string[] }[]; matches: { id: string; entryA: string }[] }[];
    };
    const final = drawn.competitions[0].matches[0];
    const aliFirst = drawn.competitions[0].entries.find((e) => e.id === final.entryA)!.members[0] === ali.id;
    await setDates({ programDate: today, programTime: '00:00', signupEnd: day(-3), showUntil: day(2) });
    await manager.agent.post(`/api/event_matches/${final.id}/result`).send(aliFirst ? { scoreA: 2, scoreB: 0 } : { scoreA: 0, scoreB: 2 }).expect(200);
    // Reza guessed one childhood photo right: the first of «برندگان همگانی».
    await db.insert(eventKidPhotos).values({ id: 'kid1', eventId, employeeId: ali.id, url: '/uploads/none.png', options: [ali.id, sara.id], shownAt: new Date(), revealedAt: new Date() });
    await db.insert(eventKidGuesses).values({ photoId: 'kid1', employeeId: reza.id, pick: ali.id });
  });
  afterAll(() => pool.end());

  it('waits until the day after the program', async () => {
    expect((await page()).events).toEqual([]);
    await admin
      .post(`/api/event_honors/${eventId}/decide`)
      .send({ status: 'approved', items: [{ key: `competition:${competitionId}:1`, employeeId: ali.id }] })
      .expect(400);
    await processSpecialEvents(morning());
    expect((await notes(adminId)).some((n) => n.linkId === 'honors')).toBe(false);
  });

  it('asks the administrator once, and shows nobody anything before the approval', async () => {
    await setDates({ programDate: day(-1) });
    await processSpecialEvents(morning());
    await processSpecialEvents(morning());
    expect((await notes(adminId)).filter((n) => n.linkId === 'honors')).toHaveLength(1);
    const items = (await page()).events[0].items;
    expect(items.map((i) => [i.employeeId, i.label, i.status])).toEqual([
      [ali.id, 'قهرمان فیفا', 'waiting'],
      [sara.id, 'نایب‌قهرمان فیفا', 'waiting'],
      [reza.id, 'نفر ۱ برندگان همگانی', 'waiting'],
    ]);
    expect(await badges()).toEqual({});
  });

  it('is only for the administrator, not for the organizers', async () => {
    await manager.agent.get('/api/event_honors').expect(403);
    await manager.agent
      .post(`/api/event_honors/${eventId}/decide`)
      .send({ status: 'approved', items: [{ key: `competition:${competitionId}:1`, employeeId: ali.id }] })
      .expect(403);
  });

  it('puts an approved badge in the profile with its year, tells the winner once, and takes it off again', async () => {
    const champion = { key: `competition:${competitionId}:1`, employeeId: ali.id };
    const decide = (status: string, items: object[]) => admin.post(`/api/event_honors/${eventId}/decide`).send({ status, items });
    await decide('approved', [champion]).expect(200);
    const year = toPersianDigits(day(-1).slice(0, 4));
    expect(await badges()).toEqual({ [ali.id]: [{ kind: 'game', place: 1, label: 'قهرمان فیفا', event: `شب یلدا ${year}`, theme: 'yalda', recent: true }] });
    const told = async () => (await notes(ali.id)).filter((n) => n.title.includes('به پروفایل شما اضافه شد'));
    expect(await told()).toHaveLength(1);

    await decide('declined', [champion]).expect(200);
    expect(await badges()).toEqual({});
    await decide('approved', [champion]).expect(200);
    expect(await told()).toHaveLength(1);
    // Something nobody won cannot be approved.
    await decide('approved', [{ key: `competition:${competitionId}:1`, employeeId: sara.id }]).expect(409);
  });

  it('keeps the overall winners when the childhood photos are deleted at the end', async () => {
    await admin.get(`/api/special_events/${eventId}/archive`).expect(400);
    await setDates({ programDate: day(-5), signupEnd: day(-8), showUntil: day(-1) });
    await processSpecialEvents(morning());
    expect(await db.select().from(eventKidPhotos)).toHaveLength(0);
    const overall = (await page()).events[0].items.find((i) => i.key === 'overall:1');
    expect(overall).toMatchObject({ employeeId: reza.id, status: 'waiting', outdated: false });
    await admin.post(`/api/event_honors/${eventId}/decide`).send({ status: 'approved', items: [{ key: 'overall:1', employeeId: reza.id }] }).expect(200);
    expect(Object.keys(await badges()).sort()).toEqual([ali.id, reza.id].sort());
  });

  it("starts next year's event beside this one, which stays in the archive with its badges", async () => {
    // A year later: the badges stay in the profiles, but no longer beside the names in the phone book.
    await db.update(eventHonors).set({ eventDate: '1403/09/30', eventName: 'شب یلدا ۱۴۰۳' });
    const next = (await admin.post('/api/special_events').send({ title: 'شب یلدای بعد', programDate: day(20), programTime: '15:00' }).expect(201)).body as { event: { id: string } };
    const current = (await admin.get('/api/special_events/current').expect(200)).body as { event: { id: string }; competitions: unknown[] };
    expect(current.event.id).toBe(next.event.id);
    expect(current.competitions).toEqual([]);
    expect((await badges())[ali.id]).toEqual([{ kind: 'game', place: 1, label: 'قهرمان فیفا', event: 'شب یلدا ۱۴۰۳', theme: 'yalda', recent: false }]);

    const archive = (await admin.get(`/api/special_events/${eventId}/archive`).expect(200)).body as { view: { competitions: { champion: string | null }[]; me: Record<string, boolean> }; honors: Item[] };
    expect(archive.view.competitions[0].champion).toBeTruthy();
    expect(Object.values(archive.view.me).some(Boolean)).toBe(false);
    expect(archive.honors).toHaveLength(3);
    await reza.agent.get(`/api/special_events/${eventId}/archive`).expect(403);
  });
});
