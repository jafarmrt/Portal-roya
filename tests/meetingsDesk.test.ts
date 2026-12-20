import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '../server/db/index';
import { employees } from '../server/db/schema';
import { toJalali } from '../shared/jalali';
import { ordinalFa } from '../shared/meetings';
import { readTime } from '../shared/time';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const day = (offset: number) => toJalali(new Date(Date.now() + offset * 24 * 60 * 60 * 1000));

describe('times and words', () => {
  it('reads a 24-hour time typed in any of the usual ways', () => {
    expect(readTime('۹')).toBe('09:00');
    expect(readTime('۹۳۰')).toBe('09:30');
    expect(readTime('1430')).toBe('14:30');
    expect(readTime('14.5')).toBe('14:05');
    expect(readTime('۱۰:۰۰')).toBe('10:00');
    expect(readTime('')).toBe('');
    expect(readTime('25:00')).toBeNull();
    expect(readTime('ده')).toBeNull();
  });

  it('writes ordinals as words', () => {
    expect(ordinalFa(1)).toBe('نخست');
    expect(ordinalFa(2)).toBe('دوم');
    expect(ordinalFa(12)).toBe('۱۲م');
  });
});

describe('«صورت‌جلسات»: the secretary’s desk and what the buttons need to know', () => {
  let admin: Agent;
  let sec: Person;
  let ali: Person;
  let sara: Person;
  let leaver: Person;

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    sec = await createEmployee(admin, { username: 'dk.sec' });
    ali = await createEmployee(admin, { username: 'dk.ali' });
    sara = await createEmployee(admin, { username: 'dk.sara' });
    leaver = await createEmployee(admin, { username: 'dk.leaver' });
    await admin.put('/api/settings/pilot').send({ roles: [], userIds: [sec.id, ali.id, sara.id, leaver.id] }).expect(200);
  });
  afterAll(() => pool.end());

  const minutes = (extra: Record<string, unknown> = {}) => ({
    kind: 'internal',
    title: 'جلسهٔ تولید',
    date: day(0),
    people: [{ employeeId: sec.id }, { employeeId: ali.id, attendance: 'present' }],
    items: [],
    ...extra,
  });

  it('tells the secretary who will approve, and why the minutes cannot be made final yet', async () => {
    const lone = (await sec.agent.post('/api/meetings').send(minutes({ people: [{ employeeId: sec.id }] })).expect(201)).body;
    expect(lone.approverCount).toBe(0);
    const m = (await sec.agent.post('/api/meetings').send(minutes()).expect(201)).body;
    expect(m.approverCount).toBe(1);
    const sent = (await sec.agent.post(`/api/meetings/${m.id}/send`).expect(200)).body;
    expect(sent.finalizeHint).toContain('هنوز تأیید نکرده‌اند');
    await ali.agent.post(`/api/meetings/${m.id}/approve`).send({ approve: false, comment: 'نام واحد اشتباه است' }).expect(200);
    expect((await sec.agent.get(`/api/meetings/${m.id}`).expect(200)).body.finalizeHint).toContain('نظر داده‌اند');
    // Ali sees no buttons of the secretary.
    expect((await ali.agent.get(`/api/meetings/${m.id}`).expect(200)).body).toMatchObject({ approverCount: null, finalizeHint: '' });
  });

  it('gathers what waits for the secretary', async () => {
    const ready = (await sec.agent.post('/api/meetings').send(minutes({ title: 'جلسهٔ آماده' })).expect(201)).body;
    await sec.agent.post(`/api/meetings/${ready.id}/send`).expect(200);
    await ali.agent.post(`/api/meetings/${ready.id}/approve`).send({ approve: true }).expect(200);
    // Held a week ago and never sent.
    await sec.agent.post('/api/meetings').send(minutes({ title: 'جلسهٔ فراموش‌شده', date: day(-7) })).expect(201);
    const final = (
      await sec.agent
        .post('/api/meetings')
        .send(
          minutes({
            title: 'جلسهٔ اقدام‌ها',
            date: day(-10),
            people: [{ employeeId: sec.id }],
            items: [
              {
                title: 'کارها',
                decisions: [
                  { text: 'کار عقب‌افتاده', followUp: true, owners: [{ kind: 'person', employeeId: sara.id, dueDate: day(-5) }] },
                  { text: 'کار همکار رفته', followUp: true, owners: [{ kind: 'person', employeeId: leaver.id, dueDate: day(20) }] },
                ],
              },
            ],
          }),
        )
        .expect(201)
    ).body;
    await sec.agent.post(`/api/meetings/${final.id}/send`).expect(200);
    await db.update(employees).set({ isActive: false }).where(eq(employees.id, leaver.id));
    // The late one gets a fresh date at finalize (package 2), so make it late again.
    const late = (await sara.agent.get('/api/meetings/actions/mine').expect(200)).body[0];
    await sec.agent.post(`/api/meetings/actions/${late.id}/manage`).send({ action: 'change', dueDate: day(0), reason: 'موعد امروز' }).expect(200);

    const desk = (await sec.agent.get('/api/meetings/desk').expect(200)).body;
    expect(desk.runs).toBe(true);
    expect(desk.toFix.map((m: { title: string }) => m.title)).toEqual(['جلسهٔ تولید']);
    expect(desk.ready.map((m: { title: string }) => m.title)).toEqual(['جلسهٔ آماده']);
    expect(desk.drafts.map((m: { title: string }) => m.title)).toEqual(['جلسهٔ فراموش‌شده']);
    expect(desk.noResponder).toBe(1);
    const summary = (await sec.agent.get('/api/meetings/summary').expect(200)).body;
    expect(summary).toMatchObject({ runsMeetings: true, desk: 4 });
    expect((await ali.agent.get('/api/meetings/summary').expect(200)).body.runsMeetings).toBe(false);
  });

  it('lists the meetings of one secretary or chair', async () => {
    const other = (await ali.agent.post('/api/meetings').send(minutes({ title: 'جلسهٔ علی', people: [{ employeeId: ali.id }, { employeeId: sec.id, attendance: 'present' }] })).expect(201)).body;
    await ali.agent.post(`/api/meetings/${other.id}/send`).expect(200);
    const titles = async (person: string) => ((await sec.agent.get('/api/meetings').query({ person }).expect(200)).body as { title: string }[]).map((m) => m.title);
    expect(await titles(ali.id)).toEqual(['جلسهٔ علی']);
    const own = await titles(sec.id);
    expect(own).toContain('جلسهٔ آماده');
    expect(own).not.toContain('جلسهٔ علی');
  });

  it('shows a version from before a correction to those who read the minutes', async () => {
    const m = (
      await sec.agent
        .post('/api/meetings')
        .send(minutes({ people: [{ employeeId: sec.id }], items: [{ title: 'بودجه', decisions: [{ text: 'خرید دستگاه برش', followUp: false, owners: [] }] }] }))
        .expect(201)
    ).body;
    await sec.agent.post(`/api/meetings/${m.id}/send`).expect(200);
    await sec.agent
      .put(`/api/meetings/${m.id}`)
      .send(minutes({ people: [{ employeeId: sec.id }], reason: 'مبلغ اصلاح شد', items: [{ title: 'بودجه', decisions: [{ text: 'خرید دستگاه برش لیزری', followUp: false, owners: [] }] }] }))
      .expect(200);
    const old = (await sec.agent.get(`/api/meetings/${m.id}/revisions/0`).expect(200)).body;
    expect(old).toMatchObject({ reason: 'مبلغ اصلاح شد', title: 'جلسهٔ تولید' });
    expect(old.items[0].decisions[0].text).toBe('خرید دستگاه برش');
    await sec.agent.get(`/api/meetings/${m.id}/revisions/5`).expect(404);
    await sara.agent.get(`/api/meetings/${m.id}/revisions/0`).expect(404);
  });
});
