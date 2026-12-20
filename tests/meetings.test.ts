import { and, asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '../server/db/index';
import { employees, meetingActionOwners, notifications } from '../server/db/schema';
import { processMeetingReminders, processMeetingReviews } from '../server/meetings';
import { parseSheet } from '../server/meetingsImport';
import { toJalali } from '../shared/jalali';
import { DEFAULT_MEETING_SETTINGS, normalizePersonName, parseCellDate, splitOwners } from '../shared/meetings';
import { createEmployee, resetDatabase, setupAdmin, remindOnHolidays } from './helpers';
import { buildWorkbook } from './xlsxFile';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const day = (offset: number) => toJalali(new Date(Date.now() + offset * 24 * 60 * 60 * 1000));
const TODAY = day(0);
const year = Number(TODAY.slice(0, 4));
const atHour = (hour: number, offset = 0) => {
  const d = new Date(Date.now() + offset * 86_400_000);
  d.setHours(hour, 0, 0, 0);
  return d;
};
const g2j = (y: number, m: number, d: number) => toJalali(new Date(y, m - 1, d, 12));

const meetingNotes = (userId: string) =>
  db.select().from(notifications).where(and(eq(notifications.userId, userId), eq(notifications.type, 'meeting'))).orderBy(asc(notifications.id));

describe('reading the old Excel cells', () => {
  it('reads the dates people wrote', () => {
    expect(parseCellDate('1405/01/10', 1405, g2j)).toBe('1405/01/10');
    expect(parseCellDate('۱۴۰۵/۱/۵', 1405, g2j)).toBe('1405/01/05');
    expect(parseCellDate('2026/03/29', 1405, g2j)).toBe('1405/01/09');
    expect(parseCellDate('15 آبان', 1404, g2j)).toBe('1404/08/15');
    expect(parseCellDate('10آبان', 1404, g2j)).toBe('1404/08/10');
    expect(parseCellDate('حداکثر 30 فروردین', 1405, g2j)).toBe('1405/01/30');
    expect(parseCellDate('پایان 1405', 1405, g2j)).toBe('1405/12/29');
    expect(parseCellDate('1405/05/10_15', 1405, g2j)).toBe('1405/05/10');
    expect(parseCellDate('_', 1405, g2j)).toBeNull();
    expect(parseCellDate('به زودی', 1405, g2j)).toBeNull();
    // An Excel serial date: 46110 is 2026/03/29.
    expect(parseCellDate('46110', 1405, g2j)).toBe('1405/01/09');
  });

  it('splits the «متولی» cell into people, units and followers', () => {
    expect(splitOwners('آقای مهندس تمیزکار و خانم خرسند').names).toEqual(['آقای مهندس تمیزکار', 'خانم خرسند']);
    expect(splitOwners('خانم ها خرسند و معروفی').names.map(normalizePersonName)).toEqual(['خرسند', 'معروفی']);
    expect(splitOwners('بینا_ پیگیری خانم بحری')).toEqual({ names: ['بینا'], followers: ['خانم بحری'] });
    expect(splitOwners('واحد مالی').names).toEqual(['واحد مالی']);
    expect(splitOwners('_')).toEqual({ names: [], followers: [] });
    expect(normalizePersonName('آقای مهندس تمیزکار')).toBe('تمیزکار');
  });

  it('groups the rows of a sheet into meetings, carrying merged cells down', () => {
    const rows = [
      ['صورتجلسات تهران صورتجلسات سال 1405'],
      [],
      ['ردیف', 'شماره', 'دسته داخلی/خارجی', 'تاریخ جلسه', 'میزبان جلسه', 'عنوان جلسه', 'تصمیمات مصوب در جلسه', 'نیاز به پیگیری دارد / ندارد', 'متولی تا حصول نتیجه', 'تاریخ سررسید', 'اتمام در موعد مقرر (بله/خیر)', 'تمدید تاریخ', 'تاریخ اتمام', 'نتیجه', 'وضعیت'],
      ['1', '5001', 'داخلی', '2026/03/29', 'فروش', 'جلسه هفتگی فروش', 'گزارش ماهانه', 'دارد', 'خانم خرسند', '1405/01/20', '', '', '', '', ''],
      ['2', '', '', '', '', '', 'بازدید از شعبه', 'دارد', 'واحد مالی', '15 اردیبهشت', 'بله', '', '1405/02/10', 'انجام شد', 'انجام شد'],
      ['3', '1405-01', 'خارجی', '1405/01/12', '', 'جلسه با شرکت آوند', 'ارسال قرارداد', 'دارد', 'شرکت آوند_ پیگیری خانم بحری', 'پایان 1405', '', '', '', '', ''],
      ['4', '', '', '', '', '', 'فقط برای اطلاع', 'ندارد', '_', '', '', '', '', '', ''],
    ];
    const { meetings, info } = parseSheet('صورتجلسات-1405.xlsx', 'صورتجلسات تهران', rows, DEFAULT_MEETING_SETTINGS);
    expect(info.location).toBe('تهران');
    expect(meetings).toHaveLength(2);
    expect(meetings[0]).toMatchObject({ kind: 'internal', number: '5001', date: '1405/01/09', title: 'جلسه هفتگی فروش', seq: 1 });
    expect(meetings[0].decisions).toHaveLength(2);
    expect(meetings[0].decisions[1]).toMatchObject({ done: true, doneAt: '1405/02/10', doneOnTime: true, due: '1405/02/15' });
    expect(meetings[1]).toMatchObject({ kind: 'external', number: '1405-01', seq: 1 });
    expect(meetings[1].decisions[0]).toMatchObject({ owners: ['شرکت آوند'], followers: ['خانم بحری'], due: '1405/12/29', followUp: true });
    expect(meetings[1].decisions[1].followUp).toBe(false);
  });
});

describe('«صورت‌جلسات»: minutes, approval and the follow-up of actions', () => {
  let admin: Agent;
  let sec: Person;
  let ali: Person;
  let sara: Person;
  let boss: Person;
  let outsider: Person;
  let meetingId: string;
  let aliAction: string;
  let unitAction: string;

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    await remindOnHolidays(admin);
    sec = await createEmployee(admin, { username: 'mt.sec' });
    ali = await createEmployee(admin, { username: 'mt.ali' });
    sara = await createEmployee(admin, { username: 'mt.sara', department: 'طراحی' });
    boss = await createEmployee(admin, { username: 'mt.boss' });
    outsider = await createEmployee(admin, { username: 'mt.outsider' });
    await db.update(employees).set({ directManagerId: boss.id }).where(eq(employees.id, ali.id));
  });
  afterAll(() => pool.end());

  const body = (extra: Record<string, unknown> = {}) => ({
    kind: 'internal',
    title: 'جلسهٔ هفتگی فروش',
    date: TODAY,
    location: 'تهران',
    people: [
      { employeeId: sec.id, attendance: 'present' },
      { employeeId: ali.id, attendance: 'present' },
      { employeeId: sara.id, attendance: 'absent' },
      { guestName: 'آقای مهمان', attendance: 'present' },
    ],
    items: [
      {
        title: 'فروش',
        discussion: 'گزارش فروش بررسی شد.',
        decisions: [
          { text: 'گزارش فروش آبان آماده شود', followUp: true, tags: ['فروش'], owners: [{ kind: 'person', employeeId: ali.id, dueDate: day(5) }] },
          { text: 'نمایشگاه بهاره برنامه‌ریزی شود', followUp: true, owners: [{ kind: 'unit', department: 'طراحی', responderId: sara.id, dueDate: day(10) }] },
          { text: 'گزارش جلسه در سامانه ثبت شود', followUp: false },
        ],
      },
    ],
    ...extra,
  });

  it('starts in preview: hidden from colleagues outside the pilot group', async () => {
    expect((await sec.agent.get('/api/meetings/summary').expect(200)).body).toEqual({ hidden: true });
    await sec.agent.post('/api/meetings').send(body()).expect(404);
    await admin.put('/api/settings/pilot').send({ roles: [], userIds: [sec.id, ali.id, sara.id, boss.id, outsider.id] }).expect(200);
    expect((await sec.agent.get('/api/meetings/summary').expect(200)).body).toMatchObject({ canManage: false, open: 0 });
  });

  it('refuses an action without an owner, a date or an internal follower', async () => {
    const bad = (decision: Record<string, unknown>) => body({ items: [{ title: '', decisions: [{ text: 'کار', followUp: true, ...decision }] }] });
    await sec.agent.post('/api/meetings').send(bad({ owners: [] })).expect(400);
    await sec.agent.post('/api/meetings').send(bad({ owners: [{ kind: 'person', employeeId: ali.id }] })).expect(400);
    await sec.agent.post('/api/meetings').send(bad({ owners: [{ kind: 'person', employeeId: ali.id, dueDate: day(-3) }] })).expect(400);
    const ext = await sec.agent.post('/api/meetings').send(bad({ owners: [{ kind: 'external', label: 'شرکت آوند', dueDate: day(5) }] })).expect(400);
    expect(ext.body.error).toContain('پیگیر داخلی');
    // A unit whose page names no head needs someone to answer for it.
    await sec.agent.post('/api/meetings').send(bad({ owners: [{ kind: 'unit', department: 'تولید', dueDate: day(5) }] })).expect(400);
  });

  it('leaves a draft without a number until it is sent', async () => {
    const created = (await sec.agent.post('/api/meetings').send(body()).expect(201)).body;
    meetingId = created.id;
    expect(created).toMatchObject({ status: 'draft', number: '', secretary: { id: sec.id } });
    expect(created.items[0].decisions).toHaveLength(3);
    const second = (await ali.agent.post('/api/meetings').send(body({ title: 'دومی', people: [] })).expect(201)).body;
    expect(second.number).toBe('');
    expect(second.secretary.id).toBe(ali.id);
    const external = (await ali.agent.post('/api/meetings').send(body({ kind: 'external', party: 'شرکت آوند', title: 'با آوند', people: [] })).expect(201)).body;
    expect(external.number).toBe('');
    // Drafts thrown away leave no gap in the numbers.
    await ali.agent.delete(`/api/meetings/${second.id}`).expect(200);
    await ali.agent.delete(`/api/meetings/${external.id}`).expect(200);
  });

  it('keeps a draft with its secretary until it is sent', async () => {
    await ali.agent.get(`/api/meetings/${meetingId}`).expect(404);
    expect((await ali.agent.get('/api/meetings').expect(200)).body).toEqual([]);
    expect((await sec.agent.get('/api/meetings').expect(200)).body).toHaveLength(1);
  });

  it('asks the present attendees to approve, and a comment sends it back to the secretary', async () => {
    const sent = (await sec.agent.post(`/api/meetings/${meetingId}/send`).expect(200)).body;
    expect(sent.status).toBe('review');
    expect(sent.number).toBe(`${String(year).slice(-1)}001`);
    const people = sent.people as { employeeId: string | null; approval: string }[];
    expect(people.find((p) => p.employeeId === ali.id)?.approval).toBe('pending');
    // Absent attendees, guests and the secretary do not approve.
    expect(people.find((p) => p.employeeId === sara.id)?.approval).toBe('none');
    expect((await meetingNotes(ali.id)).at(-1)?.title).toContain('منتظر تأیید');

    const seen = (await ali.agent.get(`/api/meetings/${meetingId}`).expect(200)).body;
    expect(seen).toMatchObject({ mineOnly: false, can: { approve: true, edit: false } });
    // Somebody not on the list sees nothing.
    await outsider.agent.get(`/api/meetings/${meetingId}`).expect(404);

    await ali.agent.post(`/api/meetings/${meetingId}/approve`).send({ approve: false }).expect(400);
    await ali.agent.post(`/api/meetings/${meetingId}/approve`).send({ approve: false, comment: 'تاریخ نمایشگاه اشتباه است' }).expect(200);
    expect((await meetingNotes(sec.id)).at(-1)?.title).toContain('نظر داد');
    const blocked = await sec.agent.post(`/api/meetings/${meetingId}/finalize`).expect(400);
    expect(blocked.body.error).toContain('نظر');

    // The secretary corrects it and sends it again; every answer starts over.
    await sec.agent.put(`/api/meetings/${meetingId}`).send(body({ agenda: 'اصلاح شد' })).expect(200);
    await sec.agent.post(`/api/meetings/${meetingId}/send`).expect(200);
    await ali.agent.post(`/api/meetings/${meetingId}/approve`).send({ approve: true }).expect(200);
    expect((await meetingNotes(sec.id)).at(-1)?.title).toContain('همهٔ حاضران');
  });

  it('makes the minutes final and hands each action to the one who answers it', async () => {
    await ali.agent.post(`/api/meetings/${meetingId}/finalize`).expect(403);
    const final = (await sec.agent.post(`/api/meetings/${meetingId}/finalize`).expect(200)).body;
    expect(final.status).toBe('final');
    expect((await meetingNotes(ali.id)).at(-1)?.title).toContain('اقدام تازه');
    expect((await meetingNotes(sara.id)).at(-1)?.title).toContain('اقدام تازه');
    const mine = (await ali.agent.get('/api/meetings/actions/mine').expect(200)).body;
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ decision: 'گزارش فروش آبان آماده شود', status: 'open', can: { answer: true } });
    aliAction = mine[0].id;
    unitAction = (await sara.agent.get('/api/meetings/actions/mine').expect(200)).body[0].id;
    // Sara was absent but answers for her unit, so she reads the minutes too.
    expect((await sara.agent.get(`/api/meetings/${meetingId}`).expect(200)).body.mineOnly).toBe(false);
    expect((await ali.agent.get('/api/meetings/summary').expect(200)).body).toMatchObject({ open: 1 });
    // A final correction needs a reason and is kept.
    await sec.agent.put(`/api/meetings/${meetingId}`).send(body({ agenda: 'دوباره' })).expect(400);
  });

  it('finds the minutes by what was decided', async () => {
    expect((await ali.agent.get('/api/meetings').query({ q: 'نمایشگاه' }).expect(200)).body).toHaveLength(1);
    expect((await ali.agent.get('/api/meetings').query({ q: 'ناموجود' }).expect(200)).body).toHaveLength(0);
    expect((await ali.agent.get('/api/meetings').query({ kind: 'external' }).expect(200)).body).toHaveLength(0);
    // The person in charge (here the administrator) sees every meeting that is not confidential.
    expect((await admin.get('/api/meetings').query({ q: 'فروش' }).expect(200)).body).toHaveLength(1);
  });

  it('reminds before and on the due date, then tells the secretary and the manager', async () => {
    await db.update(meetingActionOwners).set({ dueDate: day(2) }).where(eq(meetingActionOwners.id, aliAction));
    expect(await processMeetingReminders(atHour(6))).toBe(0);
    await processMeetingReminders(atHour(9));
    expect((await meetingNotes(ali.id)).at(-1)?.title).toContain('نزدیک است');
    const count = (await meetingNotes(ali.id)).length;
    await processMeetingReminders(atHour(10));
    expect(await meetingNotes(ali.id)).toHaveLength(count);

    await db.update(meetingActionOwners).set({ dueDate: TODAY }).where(eq(meetingActionOwners.id, aliAction));
    await processMeetingReminders(atHour(9));
    expect((await meetingNotes(ali.id)).at(-1)?.title).toContain('امروز موعد');

    await db.update(meetingActionOwners).set({ dueDate: day(-3) }).where(eq(meetingActionOwners.id, aliAction));
    await processMeetingReminders(atHour(9));
    expect((await meetingNotes(ali.id)).at(-1)?.title).toContain('گذشت');
    expect((await meetingNotes(sec.id)).at(-1)?.title).toContain('بی‌پاسخ');
    expect((await meetingNotes(boss.id)).at(-1)?.title).toContain('عقب‌افتاده');
  });

  it('asks why it was not done and a new date; the second extension waits for the secretary', async () => {
    await sara.agent.post(`/api/meetings/actions/${aliAction}/answer`).send({ done: true }).expect(403);
    await ali.agent.post(`/api/meetings/actions/${aliAction}/answer`).send({ done: false, reason: 'x', newDue: day(5) }).expect(400);
    await ali.agent.post(`/api/meetings/actions/${aliAction}/answer`).send({ done: false, reason: 'داده‌ها نرسید', newDue: day(-1) }).expect(400);
    await ali.agent.post(`/api/meetings/actions/${aliAction}/answer`).send({ done: false, reason: 'داده‌ها نرسید', newDue: day(5) }).expect(200);
    let action = (await ali.agent.get('/api/meetings/actions/mine').expect(200)).body[0];
    expect(action).toMatchObject({ status: 'open', dueDate: day(5), extensions: 1 });
    expect(action.history.at(-1)).toMatchObject({ kind: 'not_done', reason: 'داده‌ها نرسید' });

    await ali.agent.post(`/api/meetings/actions/${aliAction}/answer`).send({ done: false, reason: 'هنوز نرسیده', newDue: day(9) }).expect(200);
    action = (await ali.agent.get('/api/meetings/actions/mine').expect(200)).body[0];
    expect(action).toMatchObject({ status: 'extension', dueDate: day(5), requestedDue: day(9) });
    expect((await meetingNotes(sec.id)).at(-1)?.title).toContain('درخواست تمدید');
    expect((await sec.agent.get('/api/meetings/summary').expect(200)).body.extensionsToDecide).toBe(1);
    await ali.agent.post(`/api/meetings/actions/${aliAction}/extension`).send({ approve: true }).expect(403);
    await sec.agent.post(`/api/meetings/actions/${aliAction}/extension`).send({ approve: true }).expect(200);
    action = (await ali.agent.get('/api/meetings/actions/mine').expect(200)).body[0];
    expect(action).toMatchObject({ status: 'open', dueDate: day(9), extensions: 2 });
    expect((await meetingNotes(ali.id)).at(-1)?.title).toContain('تأیید شد');

    await ali.agent.post(`/api/meetings/actions/${aliAction}/answer`).send({ done: true, note: 'فرستاده شد' }).expect(200);
    action = (await ali.agent.get('/api/meetings/actions/mine').expect(200)).body[0];
    expect(action).toMatchObject({ status: 'done', doneOnTime: true, result: 'فرستاده شد' });
    expect((await meetingNotes(sec.id)).at(-1)?.title).toContain('انجام داد');
  });

  it('lets the secretary follow, change and cancel the actions of the meeting', async () => {
    const list = (await sec.agent.get('/api/meetings/actions').query({ status: 'open' }).expect(200)).body;
    expect(list.map((a: { id: string }) => a.id)).toEqual([unitAction]);
    await ali.agent.post(`/api/meetings/actions/${unitAction}/manage`).send({ action: 'cancel', reason: 'دیگر لازم نیست' }).expect(403);
    await sec.agent.post(`/api/meetings/actions/${unitAction}/manage`).send({ action: 'change', dueDate: day(20), reason: 'نمایشگاه عقب افتاد' }).expect(200);
    expect((await meetingNotes(sara.id)).at(-1)?.title).toContain('تغییر کرد');
    await sec.agent.post(`/api/meetings/actions/${unitAction}/manage`).send({ action: 'cancel', reason: 'دیگر لازم نیست' }).expect(200);
    expect((await sec.agent.get('/api/meetings/actions').query({ status: 'open' }).expect(200)).body).toEqual([]);
  });

  it('treats silence as approval once the time to answer runs out', async () => {
    const created = (await sec.agent.post('/api/meetings').send(body({ title: 'جلسهٔ دوم' })).expect(201)).body;
    await sec.agent.post(`/api/meetings/${created.id}/send`).expect(200);
    const early = await sec.agent.post(`/api/meetings/${created.id}/finalize`).expect(400);
    expect(early.body.error).toContain('تأیید نکرده');
    expect(await processMeetingReviews(new Date(Date.now() + 5 * 86_400_000))).toBe(1);
    expect((await meetingNotes(sec.id)).at(-1)?.title).toContain('آمادهٔ نهایی');
    await sec.agent.post(`/api/meetings/${created.id}/finalize`).expect(200);
  });

  it('hides a confidential meeting from everyone not on it', async () => {
    const secret = (await sec.agent.post('/api/meetings').send(body({ title: 'محرمانه', confidential: true, people: [{ employeeId: ali.id }] })).expect(201)).body;
    await sec.agent.post(`/api/meetings/${secret.id}/send`).expect(200);
    await admin.get(`/api/meetings/${secret.id}`).expect(404);
    expect((await admin.get('/api/meetings').query({ q: 'محرمانه' }).expect(200)).body).toEqual([]);
    await ali.agent.get(`/api/meetings/${secret.id}`).expect(200);
  });

  it('brings in old Excel files of every branch, matching names, and can take them back', async () => {
    await sec.agent.post('/api/meetings/imports').attach('files', Buffer.from('x'), 'a.xlsx').expect(403);
    const header = ['ردیف', 'شماره', 'دسته داخلی/خارجی', 'تاریخ جلسه', 'میزبان جلسه', 'عنوان جلسه', 'تصمیمات مصوب در جلسه', 'نیاز به پیگیری دارد / ندارد', 'متولی تا حصول نتیجه', 'تاریخ سررسید', 'اتمام در موعد مقرر (بله/خیر)', 'تمدید', 'تاریخ اتمام', 'نتیجه', 'وضعیت'];
    const file = buildWorkbook([
      {
        name: 'صورتجلسات تهران',
        rows: [
          ['صورتجلسات تهران صورتجلسات سال 1403'],
          header,
          ['1', '3001', 'داخلی', '1403/02/01', 'فروش', 'جلسهٔ قدیمی فروش', 'تمدید قرارداد انبار', 'دارد', 'آقای mt.ali', '1403/02/20', '', '', '', '', ''],
          ['2', '', '', '', '', '', 'پرداخت صورتحساب', 'دارد', 'واحد طراحی', '1403/03/01', 'بله', '', '1403/02/25', 'انجام شد', 'انجام شد'],
        ],
      },
      {
        name: 'صورتجلسات مشهد',
        rows: [header, ['1', '1403-01', 'خارجی', '1403/04/01', '', 'جلسه با شرکت آوند', 'ارسال پیش‌فاکتور', 'دارد', 'شرکت آوند_ پیگیری آقای mt.sara', '15 تیر', '', '', '', '', '']],
      },
      { name: 'گزارش', rows: [['واحد', 'تعداد'], ['فروش', '#REF!']] },
    ]);
    const preview = (await admin.post('/api/meetings/imports').attach('files', file, 'صورتجلسات-1403.xlsx').expect(201)).body;
    expect(preview.meetings).toHaveLength(2);
    expect(preview.sheets.map((s: { location: string; skipped: string }) => [s.location, Boolean(s.skipped)])).toEqual([
      ['تهران', false],
      ['مشهد', false],
      ['گزارش', true],
    ]);
    const names = Object.fromEntries(preview.names.map((n: { name: string; suggestion: unknown }) => [n.name, n.suggestion]));
    expect(names['mt.ali']).toEqual({ kind: 'person', employeeId: ali.id });
    expect(names['واحد طراحی']).toEqual({ kind: 'unit', department: 'طراحی' });
    expect(names['شرکت آوند']).toEqual({ kind: 'external', label: 'شرکت آوند' });

    const done = (
      await admin
        .post(`/api/meetings/imports/${preview.id}/commit`)
        .send({ mode: 'archive', secretaryId: sec.id, mappings: { 'واحد طراحی': { kind: 'unit', department: 'طراحی', responderId: sara.id } } })
        .expect(200)
    ).body;
    expect(done).toEqual({ meetings: 2, actions: 3, openActions: 0 });
    const found = (await admin.get('/api/meetings').query({ q: 'پیش‌فاکتور' }).expect(200)).body;
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ kind: 'external', number: '1403-01', location: 'مشهد', status: 'final', imported: true, actions: { total: 1, open: 0 } });
    const full = (await admin.get(`/api/meetings/${found[0].id}`).expect(200)).body;
    expect(full.items[0].decisions[0].owners[0]).toMatchObject({ kind: 'external', label: 'شرکت آوند', responderId: sara.id, status: 'archived', dueDate: '1403/04/15' });

    // A second import of the same file finds the meetings already there.
    const again = (await admin.post('/api/meetings/imports').attach('files', file, 'صورتجلسات-1403.xlsx').expect(201)).body;
    expect(again.meetings.every((m: { duplicateOf: string | null }) => m.duplicateOf)).toBe(true);
    await admin.post(`/api/meetings/imports/${again.id}/commit`).send({}).expect(400);

    const list = (await admin.get('/api/meetings/imports').expect(200)).body;
    const committed = list.imports.find((i: { status: string }) => i.status === 'committed');
    expect(committed.canUndo).toBe(true);
    expect((await admin.post(`/api/meetings/imports/${committed.id}/undo`).expect(200)).body.removed).toBe(2);
    expect((await admin.get('/api/meetings').query({ q: 'پیش‌فاکتور' }).expect(200)).body).toEqual([]);
  });

  it('attaches scans to the meeting whose number is in the file name', async () => {
    const upload = async (name: string) =>
      (await admin.post('/api/meetings/files').attach('file', Buffer.from('%PDF-1.4 scan'), { filename: name, contentType: 'application/pdf' }).expect(201)).body;
    const scan = await upload(`${String(year).slice(-1)}001.pdf`);
    const other = await upload('9999.pdf');
    const res = (
      await admin
        .post('/api/meetings/scans')
        .send({ files: [scan, other, { name: '5001.pdf', url: '/uploads/a.pdf', size: 10, mimeType: 'application/pdf' }] })
        .expect(200)
    ).body;
    expect(res.matched).toHaveLength(1);
    // No meeting 9999, and an address that is not a file uploaded here.
    expect(res.unmatched).toHaveLength(2);
    const files = (await sec.agent.get(`/api/meetings/${meetingId}`).expect(200)).body.files;
    expect(files).toEqual([expect.objectContaining({ url: scan.url, mimeType: 'application/pdf' })]);
    expect((await sec.agent.get(scan.url).expect(200)).headers['content-disposition']).toContain('attachment');
    await outsider.agent.get(scan.url).expect(404);
  });

  it('keeps the settings with the person in charge, in range', async () => {
    await sec.agent.get('/api/meetings/settings').expect(403);
    const current = (await admin.get('/api/meetings/settings').expect(200)).body.settings;
    await admin.put('/api/meetings/settings').send({ ...current, internalNumberFormat: 'بدون شماره' }).expect(400);
    const saved = (await admin.put('/api/meetings/settings').send({ ...current, freeExtensions: 2, remindBeforeDays: [3, 1] }).expect(200)).body.settings;
    expect(saved).toMatchObject({ freeExtensions: 2, remindBeforeDays: [3, 1] });
  });
});
