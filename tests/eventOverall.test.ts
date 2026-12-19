import fs from 'node:fs';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { config } from '../server/config';
import { db, pool } from '../server/db/index';
import { specialEvents } from '../server/db/schema';
import { DEFAULT_EVENT_OVERALL, eventOverall, overallStandings } from '../shared/specialEvents';
import { toJalali } from '../shared/jalali';
import { addJalaliDays } from '../shared/todos';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const today = toJalali(new Date());
const day = (offset: number) => addJalaliDays(today, offset);

interface Row {
  employeeId: string;
  points: number;
  quiz: number;
  predictions: number;
  kid: number;
  correct: number;
  rank: number;
}
interface View {
  overall: { settings: { winners: number; predictionPoints: number; kidPoints: number }; leaders: Row[]; me: Row | null };
  quiz: { current: { id: string } | null };
  kid: { photos: { id: string; employeeId: string }[]; current: { options: string[] } | null };
  log: { action: string; detail: string }[];
  event: { screen: { scene: string } | null };
}

describe('«برندگان همگانی شب»: the parts added up', () => {
  const parts = (quiz: [string, number, number][], predictions: [string, number][], kid: [string, number][]) => ({
    quiz: new Map(quiz.map(([id, points, correct]) => [id, { points, correct }])),
    predictions: new Map(predictions.map(([id, correct]) => [id, { correct }])),
    kid: new Map(kid),
  });

  it('adds the quiz’s points to 500 for each right prediction and each right guess', () => {
    const rows = overallStandings(parts([['a', 1800, 2], ['b', 900, 1]], [['b', 2], ['c', 1]], [['c', 1], ['a', 0]]), DEFAULT_EVENT_OVERALL);
    expect(rows).toEqual([
      { employeeId: 'b', points: 1900, quiz: 900, predictions: 1000, kid: 0, correct: 3, rank: 1 },
      { employeeId: 'a', points: 1800, quiz: 1800, predictions: 0, kid: 0, correct: 2, rank: 2 },
      { employeeId: 'c', points: 1000, quiz: 0, predictions: 500, kid: 500, correct: 2, rank: 3 },
    ]);
  });

  it('puts more right answers first on level points, shares a place when both are level, and leaves out nothing-at-all', () => {
    const rows = overallStandings(parts([['a', 1000, 1], ['b', 0, 0], ['d', 1000, 1]], [['b', 2], ['e', 0]], []), DEFAULT_EVENT_OVERALL);
    expect(rows.map((r) => [r.employeeId, r.rank])).toEqual([
      ['b', 1],
      ['a', 2],
      ['d', 2],
    ]);
  });

  it('weighs the parts as the organizers set, and takes only numbers they could have saved', () => {
    const rows = overallStandings(parts([['a', 1000, 1]], [], [['b', 1]]), { winners: 3, predictionPoints: 0, kidPoints: 2000 });
    expect(rows.map((r) => r.employeeId)).toEqual(['b', 'a']);
    expect(eventOverall({ winners: 5, kidPoints: 0 })).toEqual({ winners: 5, predictionPoints: 500, kidPoints: 0 });
    expect(eventOverall({ winners: 0, predictionPoints: 2001, kidPoints: 1.5 })).toEqual(DEFAULT_EVENT_OVERALL);
    expect(eventOverall(null)).toEqual(DEFAULT_EVENT_OVERALL);
  });
});

describe('«برندگان همگانی شب» over the API', () => {
  let admin: Agent;
  let organizer: Person;
  let ali: Person;
  let sara: Person;
  let reza: Person;
  let eventId: string;
  const files: string[] = [];

  const view = async (agent: Agent | Person['agent']) => (await agent.get('/api/special_events/current').expect(200)).body as View;

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    organizer = await createEmployee(admin, { username: 'ov.organizer' });
    ali = await createEmployee(admin, { username: 'ov.ali' });
    sara = await createEmployee(admin, { username: 'ov.sara' });
    reza = await createEmployee(admin, { username: 'ov.reza' });
    const created = (await admin.post('/api/special_events').send({ title: 'یلدا', programDate: day(10), programTime: '15:00', signupEnd: day(5) }).expect(201)).body as {
      event: { id: string };
    };
    eventId = created.event.id;
    await admin.patch(`/api/special_events/${eventId}`).send({ organizerIds: [organizer.id] }).expect(200);
    await admin.post(`/api/special_events/${eventId}/activate`).send({ force: true }).expect(200);
  });
  afterAll(async () => {
    for (const f of files) fs.rmSync(path.join(config.uploadDir, path.basename(f)), { force: true });
    await pool.end();
  });

  it('adds the quiz and «این بچه کیه؟» into one table that everyone sees, the organizers left out', async () => {
    fs.mkdirSync(config.uploadDir, { recursive: true });
    for (const who of ['ali', 'sara']) {
      const name = `kid-overall-${who}.png`;
      fs.writeFileSync(path.join(config.uploadDir, name), 'not really a photo');
      files.push(`/uploads/${name}`);
    }
    await ali.agent.put(`/api/special_events/${eventId}/kid_photo`).send({ url: files[0] }).expect(200);
    await sara.agent.put(`/api/special_events/${eventId}/kid_photo`).send({ url: files[1] }).expect(200);
    await organizer.agent
      .put(`/api/special_events/${eventId}/quiz_questions`)
      .send({ questions: [{ text: 'بلندترین شب سال؟', options: ['یلدا', 'نوروز'], correct: 0, seconds: 20 }] })
      .expect(200);
    expect((await view(reza.agent)).overall).toEqual({ settings: DEFAULT_EVENT_OVERALL, leaders: [], me: null });

    await db.update(specialEvents).set({ programDate: today, programTime: '00:00', signupEnd: day(-3), showUntil: day(2) }).where(eq(specialEvents.id, eventId));
    // The quiz: Reza right, Sara wrong.
    const q = ((await organizer.agent.post(`/api/special_events/${eventId}/quiz/next`).send({}).expect(200)).body as View).quiz.current!;
    await reza.agent.put(`/api/event_quiz/${q.id}/answer`).send({ choice: 0 }).expect(200);
    await sara.agent.put(`/api/event_quiz/${q.id}/answer`).send({ choice: 1 }).expect(200);
    // Nothing counts before the answer is shown.
    expect((await view(reza.agent)).overall.leaders).toEqual([]);
    await organizer.agent.post(`/api/special_events/${eventId}/quiz/reveal`).expect(200);

    // «این بچه کیه؟»: Ali's photo; Sara guesses right, Reza wrong.
    const aliPhoto = (await view(organizer.agent)).kid.photos.find((p) => p.employeeId === ali.id)!;
    await organizer.agent.post(`/api/event_kid_photos/${aliPhoto.id}/show`).expect(200);
    await sara.agent.put(`/api/event_kid_photos/${aliPhoto.id}/guess`).send({ pick: ali.id }).expect(200);
    await reza.agent.put(`/api/event_kid_photos/${aliPhoto.id}/guess`).send({ pick: sara.id }).expect(200);
    await organizer.agent.post(`/api/event_kid_photos/${aliPhoto.id}/reveal`).expect(200);

    const forSara = await view(sara.agent);
    expect(forSara.overall.leaders.map((r) => [r.employeeId, r.rank])).toEqual([
      [reza.id, 1],
      [sara.id, 2],
    ]);
    expect(forSara.overall.leaders[0].points).toBeGreaterThan(900);
    expect(forSara.overall.leaders[0]).toMatchObject({ quiz: forSara.overall.leaders[0].points, kid: 0, correct: 1 });
    expect(forSara.overall.me).toMatchObject({ employeeId: sara.id, points: 500, quiz: 0, kid: 500, rank: 2 });
    expect((await view(ali.agent)).overall.me).toBeNull();
  });

  it('lets the organizers weigh the parts and choose how many win, and shows the winners on the big screen', async () => {
    const settings = (body: Record<string, unknown>) => organizer.agent.put(`/api/special_events/${eventId}/overall`).send(body);
    await ali.agent.put(`/api/special_events/${eventId}/overall`).send({ kidPoints: 2000 }).expect(403);
    await settings({ kidPoints: 2001 }).expect(400);
    await settings({ winners: 0 }).expect(400);
    await settings({ winners: 2.5 }).expect(400);
    const saved = (await settings({ kidPoints: 2000, winners: 2 }).expect(200)).body as View;
    expect(saved.overall.settings).toEqual({ winners: 2, predictionPoints: 500, kidPoints: 2000 });
    expect(saved.overall.leaders.map((r) => r.employeeId)).toEqual([sara.id, reza.id]);
    expect(saved.log[0]).toMatchObject({ action: 'برندگان همگانی تنظیم شد' });
    expect(saved.log[0].detail).toContain('۲۰۰۰');

    const screen = (await organizer.agent.put(`/api/special_events/${eventId}/screen`).send({ scene: 'overall' }).expect(200)).body as { scene: string };
    expect(screen.scene).toBe('overall');
  });
});
