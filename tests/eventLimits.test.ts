import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../server/db/index';
import { toJalali } from '../shared/jalali';
import { DEFAULT_EVENT_LIMITS, EVENT_LIMIT_RANGE, eventLimits } from '../shared/specialEvents';
import { addJalaliDays } from '../shared/todos';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const today = toJalali(new Date());
const day = (offset: number) => addJalaliDays(today, offset);

interface View {
  event: { id: string; limits: { competitionsPerPerson: number; songsPerPerson: number; wishesPerPerson: number; ideasPerPerson: number } };
  songs: { id: string; title: string; mine: boolean }[];
  log: { action: string; detail: string }[];
}

describe('an event’s limits: the usual numbers, and what the organizers saved', () => {
  it('starts from the usual numbers', () => {
    expect(eventLimits()).toEqual(DEFAULT_EVENT_LIMITS);
    expect(eventLimits({})).toEqual({ competitionsPerPerson: 1, songsPerPerson: 3, wishesPerPerson: 3, ideasPerPerson: 5 });
  });
  it('takes what was saved and keeps the usual number for the rest', () => {
    expect(eventLimits({ songsPerPerson: 5 })).toEqual({ competitionsPerPerson: 1, songsPerPerson: 5, wishesPerPerson: 3, ideasPerPerson: 5 });
    expect(eventLimits({ wishesPerPerson: EVENT_LIMIT_RANGE.max, ideasPerPerson: EVENT_LIMIT_RANGE.min })).toEqual({ competitionsPerPerson: 1, songsPerPerson: 3, wishesPerPerson: 20, ideasPerPerson: 1 });
  });
  it('does not trust a number that is not one the organizers could have saved', () => {
    expect(eventLimits({ songsPerPerson: 0, wishesPerPerson: 21, ideasPerPerson: 2.5 })).toEqual(DEFAULT_EVENT_LIMITS);
    expect(eventLimits({ songsPerPerson: '7' as unknown as number })).toEqual(DEFAULT_EVENT_LIMITS);
    expect(eventLimits(null)).toEqual(DEFAULT_EVENT_LIMITS);
  });
});

describe('«تنظیم‌های رویداد»: the organizers change what each colleague may send', () => {
  let admin: Agent;
  let organizer: Person;
  let ali: Person;
  let eventId: string;

  const view = async (agent: Agent | Person['agent']) => (await agent.get('/api/special_events/current').expect(200)).body as View;
  const limits = (agent: Agent | Person['agent'], body: Record<string, unknown>) => agent.put(`/api/special_events/${eventId}/limits`).send(body);
  const song = (title: string) => ali.agent.post(`/api/special_events/${eventId}/songs`).send({ title });
  const wish = (text: string) => ali.agent.post(`/api/special_events/${eventId}/wishes`).send({ text });
  const idea = (text: string) => ali.agent.post(`/api/special_events/${eventId}/ideas`).send({ kind: 'game', text });

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    organizer = await createEmployee(admin, { username: 'lim.organizer' });
    ali = await createEmployee(admin, { username: 'lim.ali' });
    const created = (await admin.post('/api/special_events').send({ title: 'یلدا', programDate: day(10), programTime: '15:00', signupEnd: day(5) }).expect(201)).body as View;
    eventId = created.event.id;
    await admin.patch(`/api/special_events/${eventId}`).send({ organizerIds: [organizer.id] }).expect(200);
    await admin.post(`/api/special_events/${eventId}/activate`).send({ force: true }).expect(200);
  });
  afterAll(async () => {
    await pool.end();
  });

  it('starts every event with one competition, 3 songs, 3 wishes and 5 ideas for each colleague', async () => {
    expect((await view(ali.agent)).event.limits).toEqual({ competitionsPerPerson: 1, songsPerPerson: 3, wishesPerPerson: 3, ideasPerPerson: 5 });
    for (const title of ['یک', 'دو', 'سه']) await song(title).expect(201);
    expect((await song('چهار').expect(400)).body.error).toContain('هر نفر تا ۳ آهنگ');
  });

  it('is for the organizers only, and takes whole numbers from 1 to 20', async () => {
    await limits(ali.agent, { songsPerPerson: 5 }).expect(403);
    await limits(organizer.agent, { songsPerPerson: 0 }).expect(400);
    await limits(organizer.agent, { songsPerPerson: 21 }).expect(400);
    await limits(organizer.agent, { wishesPerPerson: 2.5 }).expect(400);
    await limits(organizer.agent, { ideasPerPerson: '4' }).expect(400);
    expect((await view(ali.agent)).event.limits).toEqual({ competitionsPerPerson: 1, songsPerPerson: 3, wishesPerPerson: 3, ideasPerPerson: 5 });
  });

  it('raises the songs of each colleague: the fourth song goes in, the sixth does not', async () => {
    const saved = (await limits(organizer.agent, { songsPerPerson: 5 }).expect(200)).body as View;
    expect(saved.event.limits).toEqual({ competitionsPerPerson: 1, songsPerPerson: 5, wishesPerPerson: 3, ideasPerPerson: 5 });
    // Everyone sees the new number, and the organizers see who changed it.
    expect((await view(ali.agent)).event.limits.songsPerPerson).toBe(5);
    expect(saved.log[0]).toMatchObject({ action: 'تنظیم‌های رویداد عوض شد', detail: 'آهنگ پیشنهادی هر نفر: ۳ ← ۵' });
    await song('چهار').expect(201);
    await song('پنج').expect(201);
    expect((await song('شش').expect(400)).body.error).toContain('هر نفر تا ۵ آهنگ');
  });

  it('lowers it again without taking away what was sent', async () => {
    const saved = (await limits(organizer.agent, { songsPerPerson: 2 }).expect(200)).body as View;
    expect(saved.event.limits.songsPerPerson).toBe(2);
    expect((await view(ali.agent)).songs.filter((s) => s.mine)).toHaveLength(5);
    expect((await song('شش').expect(400)).body.error).toContain('هر نفر تا ۲ آهنگ');
  });

  it('sets wishes and ideas the same way, each on its own', async () => {
    await limits(organizer.agent, { wishesPerPerson: 1, ideasPerPerson: 2 }).expect(200);
    expect((await view(ali.agent)).event.limits).toEqual({ competitionsPerPerson: 1, songsPerPerson: 2, wishesPerPerson: 1, ideasPerPerson: 2 });
    await wish('سالی پر از خنده').expect(201);
    expect((await wish('و سلامتی').expect(400)).body.error).toContain('هر نفر تا ۱ آرزو');
    await idea('بازی گروهی تازه').expect(201);
    await idea('شب شعر کوتاه').expect(201);
    expect((await idea('مسابقهٔ آشپزی').expect(400)).body.error).toContain('هر نفر تا ۲ ایده');
  });

  it('writes nothing in the history when nothing changed', async () => {
    const before = (await view(organizer.agent)).log.length;
    await limits(organizer.agent, { wishesPerPerson: 1 }).expect(200);
    expect((await view(organizer.agent)).log).toHaveLength(before);
  });
});
