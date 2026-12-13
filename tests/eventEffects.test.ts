import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../server/db/index';
import { toJalali } from '../shared/jalali';
import { CELEBRATE_SEC_RANGE, DEFAULT_EVENT_EFFECTS, eventEffects, wheelPosition, wheelProgress, WHEEL_SPIN_MS, type ScreenState } from '../shared/specialEvents';
import { addJalaliDays } from '../shared/todos';
import { shade, stepParticle } from '../src/components/event/stage/engine';
import { celebrationPlan, planLength, type CelebrationKind, type FxStep } from '../src/components/event/stage/plan';
import { app, createEmployee, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const today = toJalali(new Date());
const day = (offset: number) => addJalaliDays(today, offset);

/** The same "chance" every time, so a plan can be compared with itself. */
function seeded(seed = 7) {
  let a = seed;
  return () => {
    a = (a * 1664525 + 1013904223) % 4294967296;
    return a / 4294967296;
  };
}

const ALL_KINDS: CelebrationKind[] = ['champion', 'award', 'wheel', 'match', 'reveal', 'board', 'confetti', 'fireworks', 'seeds', 'gold'];
const rockets = (steps: FxStep[]) => steps.filter((s) => s.type === 'rocket');
const pieces = (steps: FxStep[]) => steps.reduce((n, s) => n + (s.type === 'cannon' || s.type === 'fountain' ? s.count : 0), 0);

describe('an event’s effects: the usual choice, and what the organizers saved', () => {
  it('starts full, twelve seconds for a winner, with sound', () => {
    expect(eventEffects()).toEqual({ level: 'full', celebrateSec: 12, sound: true });
    expect(eventEffects({})).toEqual(DEFAULT_EVENT_EFFECTS);
    expect(eventEffects(null)).toEqual(DEFAULT_EVENT_EFFECTS);
  });
  it('takes what was saved and keeps the usual choice for the rest', () => {
    expect(eventEffects({ level: 'calm' })).toEqual({ level: 'calm', celebrateSec: 12, sound: true });
    expect(eventEffects({ celebrateSec: CELEBRATE_SEC_RANGE.max, sound: false })).toEqual({ level: 'full', celebrateSec: 60, sound: false });
  });
  it('does not trust a value the organizers could not have saved', () => {
    expect(eventEffects({ level: 'loud' as never, celebrateSec: 2, sound: 'yes' as never })).toEqual(DEFAULT_EVENT_EFFECTS);
    expect(eventEffects({ celebrateSec: 61 })).toEqual(DEFAULT_EVENT_EFFECTS);
    expect(eventEffects({ celebrateSec: 7.5 })).toEqual(DEFAULT_EVENT_EFFECTS);
  });
});

describe('what a celebration is made of', () => {
  it('plays nothing when the effects are off', () => {
    for (const kind of ALL_KINDS) expect(celebrationPlan(kind, 'off', 12)).toEqual([]);
  });

  it('has something to play for every kind, in time order, with every place on the screen', () => {
    for (const level of ['calm', 'full'] as const) {
      for (const kind of ALL_KINDS) {
        const steps = celebrationPlan(kind, level, 12, {}, seeded());
        expect(steps.length, `${kind} ${level}`).toBeGreaterThan(0);
        expect(steps.map((s) => s.at)).toEqual([...steps.map((s) => s.at)].sort((a, b) => a - b));
        for (const s of steps) {
          expect(s.at).toBeGreaterThanOrEqual(0);
          if (s.type === 'rocket' || s.type === 'sparkle') {
            expect(s.x).toBeGreaterThanOrEqual(0);
            expect(s.x).toBeLessThanOrEqual(1);
            expect(s.y).toBeGreaterThan(0);
            expect(s.y).toBeLessThan(1);
          }
        }
      }
    }
  });

  it('flies no rocket on the calm level, unless the organizer asks for fireworks by name', () => {
    for (const kind of ALL_KINDS.filter((k) => k !== 'fireworks' && k !== 'seeds')) {
      expect(rockets(celebrationPlan(kind, 'calm', 12, {}, seeded())), kind).toHaveLength(0);
    }
    const calm = rockets(celebrationPlan('fireworks', 'calm', 12, {}, seeded()));
    const full = rockets(celebrationPlan('fireworks', 'full', 12, {}, seeded()));
    expect(calm.length).toBeGreaterThan(0);
    expect(full.length).toBeGreaterThan(calm.length);
  });

  it('is lighter on the calm level: fewer pieces, a shorter celebration', () => {
    for (const kind of ['champion', 'award', 'wheel', 'match', 'confetti'] as const) {
      expect(pieces(celebrationPlan(kind, 'calm', 12, {}, seeded())), kind).toBeLessThan(pieces(celebrationPlan(kind, 'full', 12, {}, seeded())));
    }
    expect(planLength(celebrationPlan('champion', 'calm', 12, {}, seeded()))).toBeLessThan(planLength(celebrationPlan('champion', 'full', 12, {}, seeded())));
  });

  it('celebrates a champion for as long as the organizers set', () => {
    const short = celebrationPlan('champion', 'full', 5, {}, seeded());
    const long = celebrationPlan('champion', 'full', 30, {}, seeded());
    expect(planLength(short)).toBe(5000);
    expect(planLength(long)).toBe(30000);
    expect(rockets(long).length).toBeGreaterThan(rockets(short).length * 3);
    // Whatever the length, it ends with the volley: six rockets in its last second and a half.
    expect(rockets(long).filter((r) => r.at >= 28_500)).toHaveLength(6);
    // The shortest the organizers can set still has its opening and its end.
    expect(planLength(celebrationPlan('champion', 'full', CELEBRATE_SEC_RANGE.min, {}, seeded()))).toBe(3000);
  });

  it('keeps a champion’s rockets off the middle of the screen, where the winner is', () => {
    for (const kind of ['champion', 'award', 'wheel'] as const) {
      for (const r of rockets(celebrationPlan(kind, 'full', 20, {}, seeded()))) {
        expect(r.x < 0.34 || r.x > 0.66, `${kind} rocket at ${r.x}`).toBe(true);
      }
    }
  });

  it('keeps the small moments short, whatever the length of a winner’s celebration', () => {
    for (const kind of ['match', 'reveal'] as const) {
      expect(planLength(celebrationPlan(kind, 'full', 60, {}, seeded()))).toBeLessThan(3000);
    }
    expect(planLength(celebrationPlan('board', 'full', 60, {}, seeded()))).toBeLessThanOrEqual(5000);
  });

  it('sends a match’s paper from the winner’s side', () => {
    const left = celebrationPlan('match', 'full', 12, { side: 'left' }, seeded());
    expect(left.filter((s) => s.type === 'cannon').every((s) => s.type === 'cannon' && s.side === 'left')).toBe(true);
    expect(rockets(left).every((r) => r.x < 0.5)).toBe(true);
    const both = celebrationPlan('match', 'full', 12, {}, seeded());
    expect(new Set(both.flatMap((s) => (s.type === 'cannon' ? [s.side] : [])))).toEqual(new Set(['left', 'right']));
  });

  it('puts the stars where the winner’s picture is', () => {
    const [first] = celebrationPlan('match', 'full', 12, { x: 0.74, y: 0.42 }, seeded());
    expect(first).toMatchObject({ at: 0, type: 'sparkle', x: 0.74, y: 0.42 });
  });

  it('is the same plan for the same chance', () => {
    expect(celebrationPlan('champion', 'full', 12, {}, seeded(3))).toEqual(celebrationPlan('champion', 'full', 12, {}, seeded(3)));
  });
});

describe('a piece in the air', () => {
  const piece = () => ({ x: 0, y: 0, vx: 100, vy: -200, age: 0, life: 1, drag: 1.5, gravity: 400, delay: 0 });

  it('is pulled down and slowed by the air, and lasts its life', () => {
    const p = piece();
    expect(stepParticle(p, 0.1)).toBe(true);
    expect(p.x).toBeGreaterThan(0);
    expect(p.y).toBeLessThan(0);
    expect(p.vx).toBeLessThan(100);
    expect(p.vy).toBeGreaterThan(-200);
    let steps = 1;
    while (stepParticle(p, 0.1)) steps += 1;
    expect(steps).toBe(10);
    // By then it has turned and is falling.
    expect(p.vy).toBeGreaterThan(0);
  });

  it('waits out its delay before it moves', () => {
    const p = { ...piece(), delay: 0.25 };
    expect(stepParticle(p, 0.1)).toBe(true);
    expect(stepParticle(p, 0.1)).toBe(true);
    expect(p).toMatchObject({ x: 0, y: 0, age: 0 });
    stepParticle(p, 0.1);
    stepParticle(p, 0.1);
    expect(p.age).toBeGreaterThan(0);
  });

  it('gives a paper piece a darker back', () => {
    expect(shade('#FFFFFF', 0.5)).toBe('#808080');
    expect(shade('#E63950', 1)).toBe('#e63950');
    expect(shade('#102030', 0)).toBe('#000000');
  });
});

describe('the wheel’s reel', () => {
  it('rolls smoothly to the last name and stops on it', () => {
    expect(wheelProgress(0, 36)).toBe(0);
    expect(wheelProgress(WHEEL_SPIN_MS, 36)).toBe(35);
    expect(wheelProgress(WHEEL_SPIN_MS * 3, 36)).toBe(35);
    let before = -1;
    for (let t = 0; t <= WHEEL_SPIN_MS; t += 250) {
      const now = wheelProgress(t, 36);
      expect(now).toBeGreaterThanOrEqual(before);
      // The name in the frame is the one the reel has reached.
      expect(wheelPosition(t, 36)).toBe(Math.floor(now));
      before = now;
    }
    expect(wheelProgress(1000, 1)).toBe(0);
  });
});

interface View {
  event: { id: string; effects: { level: string; celebrateSec: number; sound: boolean }; screen: ScreenState | null };
  log: { action: string; detail: string }[];
}

describe('«جلوه‌های صفحهٔ بزرگ» and «جشن»: the organizers choose how the screen celebrates', () => {
  let admin: Agent;
  let organizer: Person;
  let juror: Person;
  let ali: Person;
  let eventId: string;

  const view = async (agent: Agent | Person['agent']) => (await agent.get('/api/special_events/current').expect(200)).body as View;
  const effects = (agent: Agent | Person['agent'], body: Record<string, unknown>) => agent.put(`/api/special_events/${eventId}/effects`).send(body);
  const cheer = (agent: Agent | Person['agent'], kind: unknown) => agent.post(`/api/special_events/${eventId}/screen/cheer`).send({ kind });

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    organizer = await createEmployee(admin, { username: 'fx.organizer' });
    juror = await createEmployee(admin, { username: 'fx.juror' });
    const juror2 = await createEmployee(admin, { username: 'fx.juror2' });
    const juror3 = await createEmployee(admin, { username: 'fx.juror3' });
    ali = await createEmployee(admin, { username: 'fx.ali' });
    const created = (await admin.post('/api/special_events').send({ title: 'یلدا', programDate: day(10), programTime: '15:00', signupEnd: day(5) }).expect(201)).body as View;
    eventId = created.event.id;
    await admin.patch(`/api/special_events/${eventId}`).send({ organizerIds: [organizer.id], juryIds: [juror.id, juror2.id, juror3.id], juryHeadId: juror.id }).expect(200);
    await admin.post(`/api/special_events/${eventId}/activate`).send({ force: true }).expect(200);
  });
  afterAll(async () => {
    await pool.end();
  });

  it('starts every event with the full effects, and tells everyone', async () => {
    expect((await view(ali.agent)).event.effects).toEqual({ level: 'full', celebrateSec: 12, sound: true });
  });

  it('is for the organizers only, and takes a level, 3 to 60 seconds and a switch', async () => {
    await effects(ali.agent, { level: 'off' }).expect(403);
    await effects(juror.agent, { level: 'off' }).expect(403);
    await effects(organizer.agent, { level: 'loud' }).expect(400);
    await effects(organizer.agent, { celebrateSec: 2 }).expect(400);
    await effects(organizer.agent, { celebrateSec: 61 }).expect(400);
    await effects(organizer.agent, { celebrateSec: 7.5 }).expect(400);
    await effects(organizer.agent, { sound: 'no' }).expect(400);
    expect((await view(ali.agent)).event.effects).toEqual({ level: 'full', celebrateSec: 12, sound: true });
  });

  it('saves each choice on its own and writes who changed what', async () => {
    const saved = (await effects(organizer.agent, { level: 'calm' }).expect(200)).body as View;
    expect(saved.event.effects).toEqual({ level: 'calm', celebrateSec: 12, sound: true });
    expect(saved.log[0]).toMatchObject({ action: 'جلوه‌های صفحهٔ بزرگ عوض شد', detail: 'شدت جلوه‌ها: کامل ← ملایم' });
    const both = (await effects(organizer.agent, { celebrateSec: 20, sound: false }).expect(200)).body as View;
    expect(both.event.effects).toEqual({ level: 'calm', celebrateSec: 20, sound: false });
    expect(both.log[0].detail).toBe('مدت جشن برنده: ۱۲ ← ۲۰ ثانیه، صدای جلوه‌ها: خاموش');
    // Everyone's page follows the same choice.
    expect((await view(ali.agent)).event.effects).toEqual({ level: 'calm', celebrateSec: 20, sound: false });
  });

  it('writes nothing in the history when nothing changed', async () => {
    const before = (await view(organizer.agent)).log.length;
    await effects(organizer.agent, { level: 'calm', sound: false }).expect(200);
    expect((await view(organizer.agent)).log).toHaveLength(before);
  });

  it('«جشن»: an organizer or a juror fires a celebration; the scene on the screen stays', async () => {
    await cheer(ali.agent, 'confetti').expect(403);
    await cheer(organizer.agent, 'balloons').expect(400);
    await organizer.agent.put(`/api/special_events/${eventId}/screen`).send({ scene: 'jury', caption: 'داوران امشب' }).expect(200);
    const before = (await view(organizer.agent)).event.screen!;
    const first = (await cheer(organizer.agent, 'fireworks').expect(200)).body as ScreenState;
    expect(first.cheer).toMatchObject({ n: 1, kind: 'fireworks' });
    expect(Date.now() - new Date(first.cheer!.at).getTime()).toBeLessThan(5000);
    // Each one counts up, so a screen plays each once; the scene, its caption and its version are untouched.
    const second = (await cheer(juror.agent, 'seeds').expect(200)).body as ScreenState;
    expect(second.cheer).toMatchObject({ n: 2, kind: 'seeds' });
    expect(second).toMatchObject({ scene: 'jury', caption: 'داوران امشب', version: before.version });
    // Switching the scene keeps the last «جشن» as it was (the screen has played it already).
    const switched = (await organizer.agent.put(`/api/special_events/${eventId}/screen`).send({ scene: 'welcome' }).expect(200)).body as ScreenState;
    expect(switched.cheer).toMatchObject({ n: 2, kind: 'seeds' });
  });

  it('tells a paired screen the effects and the last «جشن»', async () => {
    const screen = request.agent(app);
    const hello = (await screen.post('/api/event_screen/hello').expect(200)).body as { code: string };
    await organizer.agent.post(`/api/special_events/${eventId}/screens/pair`).send({ code: hello.code }).expect(200);
    const state = (await screen.get('/api/event_screen/state').expect(200)).body as { paired: boolean; event: View['event']; screen: ScreenState };
    expect(state.paired).toBe(true);
    expect(state.event.effects).toEqual({ level: 'calm', celebrateSec: 20, sound: false });
    expect(state.screen.cheer).toMatchObject({ n: 2, kind: 'seeds' });
  });
});
