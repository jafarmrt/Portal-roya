import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../server/db/index';
import { toJalali } from '../shared/jalali';
import { addJalaliDays } from '../shared/todos';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const today = toJalali(new Date());
const day = (offset: number) => addJalaliDays(today, offset);

interface Award {
  id: string;
  title: string;
  stage: string;
  myNomination: { nomineeId: string; reason: string } | null;
  nominated: { id: string; count: number; out: boolean }[] | null;
  nominees: { id: string; removed?: boolean }[];
}
interface View {
  awards: Award[];
  people: Record<string, { name: string }>;
}

// «انتخاب‌ها» are chosen among all colleagues: the ones who only appear in the phone book (a workshop
// colleague without a portal account) can be nominated, shortlisted and win like anyone else.
describe('«انتخاب‌های یلدا»: every active colleague can be nominated, with or without an account', () => {
  let admin: Agent;
  let juror: Person;
  let ali: Person;
  let sara: Person;
  let workerId: string;
  let goneId: string;
  let eventId: string;
  let awardId: string;

  const view = async (agent: Agent | Person['agent']) => (await agent.get('/api/special_events/current').expect(200)).body as View;
  const nominate = (who: Person, nomineeId: string) => who.agent.put(`/api/event_awards/${awardId}/nomination`).send({ nomineeId, reason: 'همیشه لبخند دارد' });

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    juror = await createEmployee(admin, { username: 'ev.juror' });
    const j2 = await createEmployee(admin, { username: 'ev.j2' });
    const j3 = await createEmployee(admin, { username: 'ev.j3' });
    ali = await createEmployee(admin, { username: 'ev.ali' });
    sara = await createEmployee(admin, { username: 'ev.sara' });
    const book = { hasAccount: false, position: 'تکنسین', department: 'تولید' };
    workerId = (await admin.post('/api/employees').send({ ...book, firstName: 'محمد', lastName: 'جعفری' }).expect(201)).body.employee.id;
    goneId = (await admin.post('/api/employees').send({ ...book, firstName: 'میثم', lastName: 'نصیری' }).expect(201)).body.employee.id;
    await admin.patch(`/api/employees/${goneId}`).send({ isActive: false }).expect(200);
    const created = await admin.post('/api/special_events').send({ title: 'یلدا', programDate: day(10), programTime: '15:00', signupEnd: day(5) }).expect(201);
    eventId = created.body.event.id;
    await admin.patch(`/api/special_events/${eventId}`).send({ juryIds: [juror.id, j2.id, j3.id], juryHeadId: juror.id }).expect(200);
    await admin.post(`/api/special_events/${eventId}/activate`).send({ force: true }).expect(200);
    const made = (await admin.post(`/api/special_events/${eventId}/awards`).send({ title: 'خوش‌خنده‌ترین', icon: '😄' }).expect(201)).body as View;
    awardId = made.awards[0].id;
  });
  afterAll(() => pool.end());

  it('takes a nomination for a colleague without a portal account, not for one who has left', async () => {
    await nominate(ali, workerId).expect(200);
    await nominate(sara, workerId).expect(200);
    expect((await view(ali.agent)).awards[0].myNomination).toMatchObject({ nomineeId: workerId });
    expect((await nominate(ali, goneId).expect(400)).body.error).toBe('فقط همکاران فعال را می‌شود معرفی کرد.');
    // Still never a juror.
    await nominate(ali, juror.id).expect(400);

    const seen = await view(admin);
    expect(seen.awards[0].nominated).toEqual([{ id: workerId, count: 2, out: false }]);
    expect(seen.people[workerId].name).toBe('محمد جعفری');
  });

  it('shortlists that colleague; the jury can take them off when they ask', async () => {
    await admin.post(`/api/special_events/${eventId}/awards/shortlist`).expect(200);
    expect((await view(juror.agent)).awards[0].nominees.map((n) => n.id)).toEqual([workerId]);
    await admin.post(`/api/special_events/${eventId}/awards/publish`).expect(200);
    expect((await view(sara.agent)).awards[0].nominees.map((n) => n.id)).toEqual([workerId]);

    await juror.agent.post(`/api/event_awards/${awardId}/nominees/${workerId}/remove`).send({ reason: 'خودش خواست نباشد' }).expect(200);
    expect((await view(sara.agent)).awards[0].nominees).toEqual([]);
    // And the jury can add a colleague without an account too.
    await juror.agent.post(`/api/event_awards/${awardId}/nominees`).send({ employeeId: goneId, note: 'دلیل خوب' }).expect(400);
    await juror.agent.post(`/api/event_awards/${awardId}/nominees`).send({ employeeId: workerId, note: 'نظرش عوض شد' }).expect(200);
    expect((await view(sara.agent)).awards[0].nominees.map((n) => n.id)).toEqual([workerId]);
  });
});
