import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hoursOverlap } from '../shared/clashes';
import { pool } from '../server/db/index';
import { toJalali } from '../shared/jalali';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const inDays = (days: number) => toJalali(new Date(Date.now() + days * 86_400_000));
const DAY = inDays(5);

describe('hours that overlap', () => {
  it('counts a shared minute, not a meeting that starts when the other ends', () => {
    expect(hoursOverlap({ start: '10:00', end: '11:00' }, { start: '10:59', end: '12:00' }, 60)).toBe(true);
    expect(hoursOverlap({ start: '10:00', end: '11:00' }, { start: '11:00', end: '12:00' }, 60)).toBe(false);
  });
  it('takes a meeting without an end for the assumed length, and one without a start for no clash', () => {
    expect(hoursOverlap({ start: '10:00' }, { start: '10:45', end: '12:00' }, 60)).toBe(true);
    expect(hoursOverlap({ start: '10:00' }, { start: '10:45', end: '12:00' }, 30)).toBe(false);
    expect(hoursOverlap({ start: '10:00', end: '11:00' }, { start: null }, 60)).toBe(false);
  });
});

describe('«هشدار تداخل هنگام دعوت»', () => {
  let admin: Agent;
  let secretary: Person;
  let traveller: Person;
  let busy: Person;
  let free: Person;
  let hr: Person;
  let meetingId: string;

  const setState = (key: string, state: string) => admin.put(`/api/settings/features/${key}`).send({ state }).expect(200);
  const everyone = () => [secretary, traveller, busy, free].map((p) => p.id);
  const ask = async (agent: Agent, extra: object = {}) =>
    (await agent.post('/api/clashes').send({ date: DAY, startTime: '10:30', endTime: '11:30', people: everyone(), ...extra }).expect(200)).body as { id: string; name: string; reasons: string[] }[];
  const reasons = (list: { id: string; reasons: string[] }[]) => Object.fromEntries(list.map((c) => [c.id, c.reasons]));
  const newMeeting = async (agent: Agent, people: string[], extra: object = {}) =>
    (
      await agent
        .post('/api/meetings')
        .send({ kind: 'internal', title: 'جلسهٔ پنهان بودجه', date: DAY, startTime: '10:00', endTime: '11:00', people: people.map((employeeId) => ({ employeeId, guestName: '', role: 'attendee', attendance: 'present' })), items: [], files: [], ...extra })
        .expect(201)
    ).body.id as string;

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    secretary = await createEmployee(admin, { username: 'clash.secretary', department: 'd' });
    traveller = await createEmployee(admin, { username: 'clash.traveller' });
    busy = await createEmployee(admin, { username: 'clash.busy' });
    free = await createEmployee(admin, { username: 'clash.free' });
    hr = await createEmployee(admin, { username: 'clash.hr', department: 'd' });
    await setState('hrServices', 'on');
    await setState('meetings', 'on');
    const settings = (await admin.get('/api/hr/settings').expect(200)).body;
    await admin
      .put('/api/hr/settings')
      .send({ org: { deputies: [], hrManagerIds: [hr.id], financeManagerIds: [], paymentIds: [], ceoIds: [] }, hr: settings.hr })
      .expect(200);
    const mission = (await traveller.agent.post('/api/hr/requests').send({ form: 'mission', destination: 'شیراز', purpose: 'بازدید', fromDate: inDays(4), toDate: inDays(6), costs: [] }).expect(201)).body;
    await hr.agent.post(`/api/hr/requests/${mission.id}/decision`).send({ decision: 'approve' }).expect(200);
    meetingId = await newMeeting(admin, [busy.id]);
  });
  afterAll(() => pool.end());

  it('is not there while its switch is off', async () => {
    await secretary.agent.post('/api/clashes').send({ date: DAY, startTime: '10:30', endTime: '', people: [] }).expect(404);
    await setState('clashWarnings', 'on');
  });

  it('names the traveller, and the invited of another meeting once they are invited', async () => {
    // A draft is still its writer's own plan.
    expect(reasons(await ask(secretary.agent))).toEqual({ [traveller.id]: ['mission'] });
    await admin.post(`/api/meetings/${meetingId}/invite`).expect(200);
    const found = await ask(secretary.agent);
    expect(reasons(found)).toEqual({ [traveller.id]: ['mission'], [busy.id]: ['meeting'] });
    expect(JSON.stringify(found)).not.toContain('بودجه');
    expect(JSON.stringify(found)).not.toContain('شیراز');
  });

  it('looks at the hour for meetings and only at the day for missions', async () => {
    expect(reasons(await ask(secretary.agent, { startTime: '11:00', endTime: '12:00' }))).toEqual({ [traveller.id]: ['mission'] });
    expect(reasons(await ask(secretary.agent, { startTime: '', endTime: '' }))).toEqual({ [traveller.id]: ['mission'] });
    expect(await ask(secretary.agent, { date: inDays(7) })).toEqual([]);
  });

  it('does not count the meeting itself, nor someone who said they are not coming', async () => {
    expect(reasons(await ask(admin, { exceptMeeting: meetingId }))).toEqual({ [traveller.id]: ['mission'] });
    await busy.agent.post(`/api/meetings/${meetingId}/rsvp`).send({ attending: false }).expect(200);
    expect(reasons(await ask(secretary.agent))).toEqual({ [traveller.id]: ['mission'] });
  });

  it('counts the meetings of the calendar, for their audience', async () => {
    const event = (await admin.post('/api/calendar_events').send({ title: 'همایش', date: DAY, type: 'meeting', time: '11:00', targetUserIds: [free.id], rsvp: true }).expect(201)).body;
    expect(reasons(await ask(secretary.agent))).toEqual({ [traveller.id]: ['mission'], [free.id]: ['meeting'] });
    const audience = { departments: ['فروش'], locations: [], roles: [], userIds: [] };
    expect(reasons(await ask(admin, { people: undefined, audience, exceptEvent: event.id }))).toEqual({ [traveller.id]: ['mission'] });
    await free.agent.post(`/api/calendar_events/${event.id}/rsvp`).send({ attending: false }).expect(200);
    expect(reasons(await ask(secretary.agent))).toEqual({ [traveller.id]: ['mission'] });
  });

  it('answers only whoever invites, about days to come, and tells nothing of a hidden part', async () => {
    await secretary.agent.post('/api/clashes').send({ date: DAY, startTime: '10:30', endTime: '', audience: { departments: [], locations: [], roles: [], userIds: [] } }).expect(403);
    expect(await ask(secretary.agent, { date: inDays(-1) })).toEqual([]);
    await setState('hrServices', 'off');
    expect(await ask(secretary.agent)).toEqual([]);
    await setState('meetings', 'off');
    await secretary.agent.post('/api/clashes').send({ date: DAY, startTime: '10:30', endTime: '', people: everyone() }).expect(403);
  });
});
