import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../server/db/index';
import { HAFEZ_FAL, pickFal, randomFal, scheduleNow } from '../shared/specialEvents';
import { toJalali } from '../shared/jalali';
import { addJalaliDays } from '../shared/todos';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const today = toJalali(new Date());
const day = (offset: number) => addJalaliDays(today, offset);

interface View {
  event: { schedule: { id: string; time: string; title: string }[] };
  fal: { mine: number | null; count: number; open: boolean };
}

describe('«برنامهٔ امشب» in order, the item on now', () => {
  const items = [
    { id: 'c', time: '17:00', title: 'انتخاب‌ها' },
    { id: 'a', time: '15:00', title: 'خوش‌آمد' },
    { id: 'b', time: '15:30', title: 'فینال فیفا' },
  ];
  const at = (clock: string) => new Date(`2026-12-21T${clock}:00`);
  const fmt = { day: () => '1405/09/30', clock: (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` };

  it('orders by time and lights the last that has started', () => {
    const before = scheduleNow(items, '1405/09/30', at('14:00'), fmt.day, fmt.clock);
    expect(before.ordered.map((i) => i.id)).toEqual(['a', 'b', 'c']);
    expect(before.current).toBeNull();
    expect(before.next?.id).toBe('a');
    const mid = scheduleNow(items, '1405/09/30', at('16:10'), fmt.day, fmt.clock);
    expect(mid.current?.id).toBe('b');
    expect(mid.next?.id).toBe('c');
    // Another day: nothing is on.
    expect(scheduleNow(items, '1405/09/29', at('16:10'), fmt.day, fmt.clock).current).toBeNull();
  });

  it('has a reading for every couplet', () => {
    expect(HAFEZ_FAL.length).toBeGreaterThanOrEqual(15);
    for (const f of HAFEZ_FAL) {
      expect(f.verse[0].length).toBeGreaterThan(10);
      expect(f.verse[1].length).toBeGreaterThan(10);
      expect(f.reading.length).toBeGreaterThan(20);
    }
  });

  it('has 60 different couplets', () => {
    expect(HAFEZ_FAL).toHaveLength(60);
    expect(new Set(HAFEZ_FAL.map((f) => f.verse[0])).size).toBe(HAFEZ_FAL.length);
    expect(new Set(HAFEZ_FAL.map((f) => f.verse[1])).size).toBe(HAFEZ_FAL.length);
    expect(new Set(HAFEZ_FAL.map((f) => f.reading)).size).toBe(HAFEZ_FAL.length);
  });

  it('deals every couplet once before any comes twice, then evenly', () => {
    const drawn: number[] = [];
    for (let i = 0; i < HAFEZ_FAL.length; i++) drawn.push(pickFal(drawn));
    expect(new Set(drawn).size).toBe(HAFEZ_FAL.length);
    // The second round: again each one once.
    for (let i = 0; i < HAFEZ_FAL.length; i++) drawn.push(pickFal(drawn));
    for (let index = 0; index < HAFEZ_FAL.length; index++) expect(drawn.filter((d) => d === index)).toHaveLength(2);
    // Which of the free ones is random, and the ends of the range are safe.
    expect(pickFal([0, 1, 2], () => 0)).toBe(3);
    expect(pickFal([0, 1, 2], () => 0.999999)).toBe(HAFEZ_FAL.length - 1);
    expect(pickFal([0, 1, 2], () => 1)).toBe(HAFEZ_FAL.length - 1);
    // A verse number from an older, longer list does not break the count.
    expect(pickFal([999, -1], () => 0)).toBe(0);
  });

  it('never repeats the hall\'s verse on the screen at the next tap', () => {
    for (const r of [0, 0.3, 0.5, 0.999999]) {
      for (const except of [0, 7, HAFEZ_FAL.length - 1]) {
        const next = randomFal(() => r, except);
        expect(next).not.toBe(except);
        expect(next).toBeGreaterThanOrEqual(0);
        expect(next).toBeLessThan(HAFEZ_FAL.length);
      }
    }
    expect(randomFal(() => 0.5)).toBe(Math.floor(HAFEZ_FAL.length / 2));
  });
});

describe('«رویداد ویژه»: the night\'s schedule, the envelopes and «فال حافظ»', () => {
  let admin: Agent;
  let organizer: Person;
  let ali: Person;
  let eventId: string;

  const view = async (agent: Agent | Person['agent']) => (await agent.get('/api/special_events/current').expect(200)).body as View;

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    organizer = await createEmployee(admin, { username: 'nt.organizer' });
    ali = await createEmployee(admin, { username: 'nt.ali' });
    const created = (await admin.post('/api/special_events').send({ title: 'یلدا', programDate: day(10), programTime: '15:00', signupEnd: day(5) }).expect(201)).body as {
      event: { id: string };
    };
    eventId = created.event.id;
    await admin.patch(`/api/special_events/${eventId}`).send({ organizerIds: [organizer.id] }).expect(200);
  });
  afterAll(() => pool.end());

  it('lets the organizers write the schedule, kept in time order', async () => {
    await ali.agent.put(`/api/special_events/${eventId}/schedule`).send({ items: [] }).expect(403);
    await organizer.agent.put(`/api/special_events/${eventId}/schedule`).send({ items: [{ time: '25:00', title: 'شام' }] }).expect(400);
    await organizer.agent.put(`/api/special_events/${eventId}/schedule`).send({ items: [{ time: '18:00', title: '' }] }).expect(400);
    const saved = (
      await organizer.agent
        .put(`/api/special_events/${eventId}/schedule`)
        .send({ items: [{ time: '18:00', title: 'شام' }, { time: '15:00', title: 'خوش‌آمد' }] })
        .expect(200)
    ).body as View;
    expect(saved.event.schedule.map((i) => i.title)).toEqual(['خوش‌آمد', 'شام']);
    // Kept ids survive an edit.
    const [first] = saved.event.schedule;
    const edited = (
      await organizer.agent
        .put(`/api/special_events/${eventId}/schedule`)
        .send({ items: [{ ...first, title: 'خوش‌آمد و چای' }] })
        .expect(200)
    ).body as View;
    expect(edited.event.schedule).toEqual([{ id: first.id, time: '15:00', title: 'خوش‌آمد و چای' }]);
  });

  it('gives each colleague one fal, the same verse when asked again', async () => {
    await ali.agent.post(`/api/special_events/${eventId}/fal`).expect(400);
    await admin.post(`/api/special_events/${eventId}/activate`).send({ force: true }).expect(200);
    expect((await view(ali.agent)).fal).toMatchObject({ mine: null, count: 0, open: true });
    const first = ((await ali.agent.post(`/api/special_events/${eventId}/fal`).expect(200)).body as View).fal;
    expect(first.mine).toBeGreaterThanOrEqual(0);
    expect(first.mine).toBeLessThan(HAFEZ_FAL.length);
    const again = ((await ali.agent.post(`/api/special_events/${eventId}/fal`).expect(200)).body as View).fal;
    expect(again).toMatchObject({ mine: first.mine, count: 1 });
    expect((await view(organizer.agent)).fal).toMatchObject({ mine: null, count: 1 });
  });

  it('gives colleagues different verses, also when they tap at the same moment', async () => {
    const people = await Promise.all(Array.from({ length: 8 }, (_, i) => createEmployee(admin, { username: `nt.fal${i}` })));
    const drawn = await Promise.all(people.map(async (p) => ((await p.agent.post(`/api/special_events/${eventId}/fal`).expect(200)).body as View).fal.mine));
    const aliVerse = (await view(ali.agent)).fal.mine;
    expect(new Set([aliVerse, ...drawn]).size).toBe(9);
    // Tapping again changes nothing.
    const again = await Promise.all(people.map(async (p) => ((await p.agent.post(`/api/special_events/${eventId}/fal`).expect(200)).body as View).fal.mine));
    expect(again).toEqual(drawn);
    expect((await view(organizer.agent)).fal.count).toBe(9);
  });

  it('puts an envelope or a verse on the big screen', async () => {
    const envelope = (await organizer.agent.put(`/api/special_events/${eventId}/screen`).send({ scene: 'envelope', awardId: 'award_x' }).expect(200)).body as {
      scene: string;
      awardId: string;
    };
    expect(envelope).toMatchObject({ scene: 'envelope', awardId: 'award_x' });
    await organizer.agent.put(`/api/special_events/${eventId}/screen`).send({ scene: 'fal', falIndex: HAFEZ_FAL.length }).expect(400);
    const fal = (await organizer.agent.put(`/api/special_events/${eventId}/screen`).send({ scene: 'fal', falIndex: 2 }).expect(200)).body as { falIndex: number; awardId: null };
    expect(fal).toMatchObject({ falIndex: 2, awardId: null });
    await ali.agent.put(`/api/special_events/${eventId}/screen`).send({ scene: 'schedule' }).expect(403);
  });
});
