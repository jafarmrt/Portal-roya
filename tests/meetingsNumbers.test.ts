import { and, eq, like } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '../server/db/index';
import { eventScreens, meetingActionEvents, meetingActionOwners, meetings, notifications } from '../server/db/schema';
import { processMeetingReminders } from '../server/meetings';
import { isValidJalaliDate, toJalali } from '../shared/jalali';
import { parseCellDate } from '../shared/meetings';
import { ensureDepartment } from '../server/departments';
import { setHead } from '../server/org';
import { createEmployee, resetDatabase, setupAdmin, remindOnHolidays } from './helpers';
import { buildWorkbook } from './xlsxFile';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const day = (offset: number) => toJalali(new Date(Date.now() + offset * 24 * 60 * 60 * 1000));
const TODAY = day(0);
const YEAR = Number(TODAY.slice(0, 4));
const y1 = String(YEAR).slice(-1);
const g2j = (y: number, m: number, d: number) => toJalali(new Date(y, m - 1, d, 12));
const atHour = (hour: number) => {
  const d = new Date();
  d.setHours(hour, 0, 0, 0);
  return d;
};

describe('Jalali dates', () => {
  it('refuses a day past the end of its month', () => {
    expect(isValidJalaliDate('1405/07/31')).toBe(false);
    expect(isValidJalaliDate('1405/07/30')).toBe(true);
    expect(isValidJalaliDate('1405/06/31')).toBe(true);
    expect(isValidJalaliDate('1403/12/30')).toBe(true);
    expect(isValidJalaliDate('1405/12/30')).toBe(false);
  });

  it('reads a month name only as a whole word, and keeps the day inside the month', () => {
    expect(parseCellDate('تا ۲ دیگر', 1405, g2j)).toBeNull();
    expect(parseCellDate('۲ دی', 1405, g2j)).toBe('1405/10/02');
    expect(parseCellDate('31 مهر', 1405, g2j)).toBe('1405/07/30');
    expect(parseCellDate('1405/07/31', 1405, g2j)).toBe('1405/07/30');
    expect(parseCellDate('پایان اسفند', 1405, g2j)).toBe('1405/12/29');
    expect(parseCellDate('30 اسفند 1403', 1405, g2j)).toBe('1403/12/30');
  });
});

describe('«صورت‌جلسات»: numbers, cancelling, unit heads and the Excel import', () => {
  let admin: Agent;
  let sec: Person;
  let ali: Person;
  let sara: Person;

  const notes = async (who: Person, text: string) =>
    (await db.select().from(notifications).where(and(eq(notifications.userId, who.id), like(notifications.title, `%${text}%`)))).length;

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    await remindOnHolidays(admin);
    sec = await createEmployee(admin, { username: 'nm.sec' });
    ali = await createEmployee(admin, { username: 'nm.ali' });
    sara = await createEmployee(admin, { username: 'nm.sara' });
    await admin.put('/api/settings/pilot').send({ roles: [], userIds: [sec.id, ali.id, sara.id] }).expect(200);
  });
  afterAll(() => pool.end());

  const draft = (extra: Record<string, unknown> = {}) => ({ kind: 'internal', title: 'جلسهٔ هماهنگی', date: TODAY, people: [{ employeeId: sec.id, attendance: 'present' }], items: [], ...extra });
  const create = async (extra: Record<string, unknown> = {}) => (await sec.agent.post('/api/meetings').send(draft(extra)).expect(201)).body as { id: string; number: string };
  const send = async (id: string) => (await sec.agent.post(`/api/meetings/${id}/send`).expect(200)).body as { number: string; status: string };

  it('gives meetings sent at the same moment different numbers, in order and without gaps', async () => {
    const thrown = await create();
    expect(thrown.number).toBe('');
    await sec.agent.delete(`/api/meetings/${thrown.id}`).expect(200);
    const drafts = await Promise.all([1, 2, 3, 4, 5].map(() => create()));
    const sent = await Promise.all(drafts.map((d) => send(d.id)));
    expect(sent.every((m) => m.status === 'final')).toBe(true);
    expect(sent.map((m) => m.number).sort()).toEqual([1, 2, 3, 4, 5].map((n) => `${y1}00${n}`));
  });

  it('goes on after numbers that came in with old files', async () => {
    const d = await create();
    await db.insert(meetings).values({ id: 'meeting-old-40', kind: 'internal', year: YEAR, seq: 40, number: `${y1}040`, title: 'قدیمی', date: TODAY, status: 'final' });
    expect((await send(d.id)).number).toBe(`${y1}041`);
  });

  it('takes a number of the new year when a meeting waiting for approval moves to the next year', async () => {
    const d = await create({ people: [{ employeeId: sec.id }, { employeeId: ali.id, attendance: 'present' }] });
    const inReview = await send(d.id);
    expect(inReview).toMatchObject({ status: 'review', number: `${y1}042` });
    const nextYear = `${YEAR + 1}/01/05`;
    const moved = (await sec.agent.put(`/api/meetings/${d.id}`).send(draft({ date: nextYear, people: [{ employeeId: sec.id }, { employeeId: ali.id, attendance: 'present' }] })).expect(200)).body;
    expect(moved).toMatchObject({ number: `${String(YEAR + 1).slice(-1)}001`, year: YEAR + 1 });
    // A day that does not exist is refused.
    await sec.agent.put(`/api/meetings/${d.id}`).send(draft({ date: `${YEAR}/07/31` })).expect(400);
  });

  it('numbers each branch apart when the setting says so', async () => {
    const current = (await admin.get('/api/meetings/settings').expect(200)).body.settings;
    await admin.put('/api/meetings/settings').send({ ...current, numberPerBranch: true }).expect(200);
    const mashhad = await create({ kind: 'external', party: 'شرکت آوند', location: 'مشهد' });
    const tehran = await create({ kind: 'external', party: 'شرکت آوند', location: 'تهران' });
    const mashhad2 = await create({ kind: 'external', party: 'شرکت آوند', location: 'مشهد' });
    expect((await send(mashhad.id)).number).toBe(`${YEAR}-01`);
    expect((await send(tehran.id)).number).toBe(`${YEAR}-01`);
    expect((await send(mashhad2.id)).number).toBe(`${YEAR}-02`);
    await admin.put('/api/meetings/settings').send({ ...current, numberPerBranch: false }).expect(200);
  });

  it('takes a cancelling back, opening again only the actions it closed, and lets go of the room screen', async () => {
    const d = await create({
      items: [
        {
          title: 'کارها',
          decisions: [
            { text: 'خرید میز تازه', followUp: true, owners: [{ kind: 'person', employeeId: ali.id, dueDate: day(5) }] },
            { text: 'نقاشی دیوار', followUp: true, owners: [{ kind: 'person', employeeId: ali.id, dueDate: day(6) }] },
          ],
        },
      ],
    });
    await send(d.id);
    const owners = await db.select().from(meetingActionOwners).where(eq(meetingActionOwners.meetingId, d.id));
    const painting = owners.find((o) => o.dueDate === day(6))!;
    await sec.agent.post(`/api/meetings/actions/${painting.id}/manage`).send({ action: 'cancel', reason: 'لازم نیست' }).expect(200);
    await db.insert(eventScreens).values({ id: 'screen-1', tokenHash: 'h1', code: '1234', meetingId: d.id, expiresAt: new Date(Date.now() + 3_600_000) });

    await sec.agent.post(`/api/meetings/${d.id}/cancel`).send({ reason: 'جلسه تکراری بود' }).expect(200);
    await sec.agent.post(`/api/meetings/${d.id}/cancel`).send({ reason: 'دوباره' }).expect(403);
    expect(await db.select().from(eventScreens).where(eq(eventScreens.meetingId, d.id))).toEqual([]);
    const cancelled = (await sec.agent.get(`/api/meetings/${d.id}`).expect(200)).body;
    expect(cancelled).toMatchObject({ status: 'cancelled', can: { restore: true } });
    await ali.agent.post(`/api/meetings/${d.id}/restore`).send({ reason: 'اشتباه شد' }).expect(403);

    const restored = (await sec.agent.post(`/api/meetings/${d.id}/restore`).send({ reason: 'اشتباه لغو شد' }).expect(200)).body;
    expect(restored.status).toBe('final');
    const after = await db.select().from(meetingActionOwners).where(eq(meetingActionOwners.meetingId, d.id));
    expect(after.find((o) => o.id === painting.id)?.status).toBe('cancelled');
    expect(after.find((o) => o.id !== painting.id)?.status).toBe('open');
    expect(await notes(ali, 'از لغو برگشت')).toBe(1);
    await sec.agent.post(`/api/meetings/${d.id}/restore`).send({ reason: 'باز هم' }).expect(400);
  });

  it('hands a unit’s action to the unit’s new head, unless someone was named for it', async () => {
    await ensureDepartment('مالی');
    await db.transaction((tx) => setHead(tx, null, 'مالی', ali.id));
    const d = await create({
      items: [
        {
          title: 'مالی',
          decisions: [
            { text: 'بستن حساب‌های فصل', followUp: true, owners: [{ kind: 'unit', department: 'مالی', dueDate: day(10) }] },
            { text: 'پرداخت بیمه', followUp: true, owners: [{ kind: 'unit', department: 'مالی', responderId: sec.id, dueDate: day(10) }] },
          ],
        },
      ],
    });
    await send(d.id);
    let owners = await db.select().from(meetingActionOwners).where(eq(meetingActionOwners.meetingId, d.id));
    const followed = owners.find((o) => o.responderAuto)!;
    expect(followed.responderId).toBe(ali.id);
    expect(owners.filter((o) => o.responderAuto)).toHaveLength(1);

    await db.transaction((tx) => setHead(tx, null, 'مالی', sara.id));
    await processMeetingReminders(atHour(23));
    owners = await db.select().from(meetingActionOwners).where(eq(meetingActionOwners.meetingId, d.id));
    expect(owners.find((o) => o.id === followed.id)?.responderId).toBe(sara.id);
    expect(owners.find((o) => o.id !== followed.id)?.responderId).toBe(sec.id);
    const events = await db.select().from(meetingActionEvents).where(eq(meetingActionEvents.ownerId, followed.id));
    expect(events.find((e) => e.kind === 'changed')?.reason).toContain('رئیس واحد مالی');
    expect(await notes(sara, 'به شما رسید')).toBe(1);
  });

  it('commits an import once, and asks before taking back what was answered since', async () => {
    const header = ['ردیف', 'شماره', 'دسته داخلی/خارجی', 'تاریخ جلسه', 'میزبان جلسه', 'عنوان جلسه', 'تصمیمات مصوب در جلسه', 'نیاز به پیگیری دارد / ندارد', 'متولی تا حصول نتیجه', 'تاریخ سررسید', 'اتمام در موعد مقرر (بله/خیر)', 'تمدید', 'تاریخ اتمام', 'نتیجه', 'وضعیت'];
    const rows = Array.from({ length: 30 }, (_, i) => [String(i + 1), String(3100 + i), 'داخلی', '1403/02/01', 'فروش', `جلسهٔ قدیمی ${i}`, `مصوبهٔ ${i}`, 'دارد', 'آقای nm.ali', '1403/02/20', '', '', '', '', '']);
    const file = buildWorkbook([{ name: 'صورتجلسات تهران', rows: [header, ...rows] }]);
    const preview = (await admin.post('/api/meetings/imports').attach('files', file, 'صورتجلسات-1403.xlsx').expect(201)).body;
    const body = { mode: 'open', secretaryId: sec.id };
    const [a, b] = await Promise.all([admin.post(`/api/meetings/imports/${preview.id}/commit`).send(body), admin.post(`/api/meetings/imports/${preview.id}/commit`).send(body)]);
    expect([a.status, b.status].filter((st) => st === 200)).toHaveLength(1);
    expect([404, 409]).toContain([a.status, b.status].find((st) => st !== 200));
    expect((await db.select().from(meetings).where(like(meetings.title, 'جلسهٔ قدیمی%'))).length).toBe(30);

    const mine = (await ali.agent.get('/api/meetings/actions/mine').expect(200)).body as { id: string; decision: string }[];
    const one = mine.find((r) => r.decision === 'مصوبهٔ 3')!;
    await ali.agent.post(`/api/meetings/actions/${one.id}/answer`).send({ done: true, note: 'انجام شد' }).expect(200);
    const asked = await admin.post(`/api/meetings/imports/${preview.id}/undo`).send({}).expect(409);
    expect(asked.body).toMatchObject({ code: 'confirm_undo' });
    expect(asked.body.error).toContain('پاسخ');
    expect((await admin.post(`/api/meetings/imports/${preview.id}/undo`).send({ confirm: true }).expect(200)).body.removed).toBe(30);
  });
});
