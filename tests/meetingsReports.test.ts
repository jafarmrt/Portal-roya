import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '../server/db/index';
import { employees, meetingActionOwners, notifications, settings } from '../server/db/schema';
import { composeDigests, processMeetingDigest, weekStart } from '../server/meetingsReports';
import { idsWithPermission } from '../server/roles';
import { readWorkbook } from '../server/spreadsheet';
import { buildXlsxWorkbook, columnName } from '../server/xlsxWriter';
import { toJalali } from '../shared/jalali';
import { actionStats, jalaliWeekday, sheetName } from '../shared/meetings';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Person = Awaited<ReturnType<typeof createEmployee>>;

const day = (offset: number) => toJalali(new Date(Date.now() + offset * 86_400_000));
const TODAY = day(0);

describe('counting actions for a report', () => {
  const a = (status: string, extra: Partial<Parameters<typeof actionStats>[0][number]> = {}) => ({ status, dueDate: null, originalDue: null, doneAt: null, doneOnTime: null, extensions: 0, ...extra });
  it('tells open, late, due soon, done on time and extended apart', () => {
    const st = actionStats(
      [
        a('open', { dueDate: '1405/01/05' }),
        a('open', { dueDate: '1405/01/12' }),
        a('extension', { dueDate: '1405/01/30', extensions: 2 }),
        a('done', { dueDate: '1405/01/09', originalDue: '1405/01/02', doneAt: '1405/01/08', doneOnTime: true, extensions: 1 }),
        a('done', { dueDate: '1405/01/04', doneAt: '1405/01/06', doneOnTime: false }),
        a('cancelled'),
        a('archived'),
      ],
      '1405/01/10',
      7,
    );
    expect(st).toMatchObject({ total: 7, open: 3, late: 1, dueSoon: 1, done: 2, onTime: 1, onTimeOriginal: 0, doneLate: 1, extended: 2, extensions: 3, cancelled: 1, archived: 1, onTimePercent: 50, avgLateDays: 5 });
    expect(actionStats([], '1405/01/10')).toMatchObject({ total: 0, onTimePercent: null, avgLateDays: null });
  });

  it('knows the Iranian week', () => {
    // 1405/01/01 is a Saturday.
    expect(jalaliWeekday('1405/01/01')).toBe(0);
    expect(jalaliWeekday('1405/01/07')).toBe(6);
    expect(weekStart('1405/01/10')).toBe('1405/01/08');
  });
});

describe('writing Excel files', () => {
  it('writes sheets the reader reads back', () => {
    const file = buildXlsxWorkbook([
      { name: 'مصوبات', rows: [['شماره', 'عنوان'], ['5001', 'جلسهٔ <فروش> & بازاریابی'], [12, null]] },
      { name: sheetName('گزارش: واحدها / شعبه‌ها [۱۴۰۵] با نامی بلندتر از سی و یک حرف'), rows: [['واحد'], ['فروش']] },
    ]);
    const sheets = readWorkbook(file, 'x.xlsx');
    expect(sheets[0].name).toBe('مصوبات');
    expect(sheets[1].name).toBe('گزارش واحدها شعبه‌ها ۱۴۰۵ با نامی بلندتر'.slice(0, 31));
    expect(sheets[0].rows).toEqual([['شماره', 'عنوان'], ['5001', 'جلسهٔ <فروش> & بازاریابی'], ['12']]);
    expect(columnName(0)).toBe('A');
    expect(columnName(25)).toBe('Z');
    expect(columnName(26)).toBe('AA');
  });
});

describe('«صورت‌جلسات»: reports, Excel and the weekly digest', () => {
  let admin: Agent;
  let sec: Person;
  let ali: Person;
  let sara: Person;
  let boss: Person;
  let outsider: Person;

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    sec = await createEmployee(admin, { username: 'rp.sec', department: 'تولید' });
    ali = await createEmployee(admin, { username: 'rp.ali', department: 'فروش' });
    sara = await createEmployee(admin, { username: 'rp.sara', department: 'طراحی' });
    boss = await createEmployee(admin, { username: 'rp.boss', department: 'فروش' });
    outsider = await createEmployee(admin, { username: 'rp.outsider' });
    await db.update(employees).set({ directManagerId: boss.id }).where(eq(employees.id, ali.id));
    await admin.put('/api/settings/pilot').send({ roles: [], userIds: [sec.id, ali.id, sara.id, boss.id, outsider.id] }).expect(200);

    const meeting = (await sec.agent
      .post('/api/meetings')
      .send({
        kind: 'internal',
        title: 'جلسهٔ ماهانهٔ فروش',
        date: TODAY,
        location: 'تهران',
        hostDepartment: 'فروش',
        people: [
          { employeeId: sec.id, attendance: 'present' },
          { employeeId: ali.id, attendance: 'present' },
        ],
        items: [
          {
            title: 'فروش',
            decisions: [
              { text: 'گزارش فروش آماده شود', followUp: true, owners: [{ kind: 'person', employeeId: ali.id, dueDate: day(3) }] },
              { text: 'قرارداد نمایندگی بررسی شود', followUp: true, owners: [{ kind: 'person', employeeId: ali.id, dueDate: day(20) }] },
              { text: 'کاتالوگ تازه طراحی شود', followUp: true, owners: [{ kind: 'unit', department: 'طراحی', responderId: sara.id, dueDate: day(4) }] },
              { text: 'گزارش در سامانه ثبت شود', followUp: false },
            ],
          },
        ],
      })
      .expect(201)).body;
    await sec.agent.post(`/api/meetings/${meeting.id}/send`).expect(200);
    await ali.agent.post(`/api/meetings/${meeting.id}/approve`).send({ approve: true }).expect(200);
    await sec.agent.post(`/api/meetings/${meeting.id}/finalize`).expect(200);
    // The first of Ali's actions is late, the design one was done late.
    const aliActions = (await ali.agent.get('/api/meetings/actions/mine').expect(200)).body as { id: string; decision: string }[];
    const report = aliActions.find((x) => x.decision.startsWith('گزارش'))!;
    await db.update(meetingActionOwners).set({ dueDate: day(-4) }).where(eq(meetingActionOwners.id, report.id));
    const design = (await sara.agent.get('/api/meetings/actions/mine').expect(200)).body[0];
    await db.update(meetingActionOwners).set({ dueDate: day(-2) }).where(eq(meetingActionOwners.id, design.id));
    await sara.agent.post(`/api/meetings/actions/${design.id}/answer`).send({ done: true, note: 'طراحی شد' }).expect(200);
  });
  afterAll(() => pool.end());

  it('counts the actions by unit and by person for the secretary', async () => {
    const r = (await sec.agent.get('/api/meetings/reports').expect(200)).body;
    expect(r.totals).toMatchObject({ total: 3, open: 2, late: 1, done: 1, doneLate: 1, onTimePercent: 0 });
    expect(r.units[0]).toMatchObject({ name: 'فروش', stats: { open: 2, late: 1 } });
    expect(r.units.find((u: { name: string }) => u.name === 'طراحی')).toMatchObject({ stats: { done: 1, onTime: 0 } });
    expect(r.people[0]).toMatchObject({ personId: ali.id, stats: { open: 2, late: 1 } });
    expect(r.late).toHaveLength(1);
    expect(r.late[0]).toMatchObject({ decision: 'گزارش فروش آماده شود', lateDays: 4, unit: 'فروش' });
    expect(r.locations).toEqual(['تهران']);
  });

  it('shows a manager only their people, and someone else nothing', async () => {
    const r = (await boss.agent.get('/api/meetings/reports').expect(200)).body;
    expect(r.totals.total).toBe(2);
    expect(r.people.map((p: { personId: string }) => p.personId)).toEqual([ali.id]);
    expect(r.reach.team).toBe(1);
    expect((await outsider.agent.get('/api/meetings/reports').expect(200)).body.totals.total).toBe(0);
    // The person in charge sees everything that is not confidential.
    expect((await admin.get('/api/meetings/reports').expect(200)).body.totals.total).toBe(3);
    expect((await admin.get('/api/meetings/reports').query({ kind: 'external' }).expect(200)).body.totals.total).toBe(0);
  });

  it('exports the meetings and actions in the columns of the old files', async () => {
    const res = await sec.agent.get('/api/meetings/export.xlsx').buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    }).expect(200);
    expect(res.headers['content-type']).toContain('spreadsheetml');
    const sheets = readWorkbook(res.body as Buffer, 'x.xlsx');
    expect(sheets.map((s) => s.name)).toEqual(['مصوبات', 'جلسات', 'گزارش واحدها', 'گزارش افراد']);
    const [header, ...rows] = sheets[0].rows;
    expect(header.slice(0, 15)).toEqual(['ردیف', 'شماره', 'داخلی/خارجی', 'تاریخ جلسه', 'میزبان', 'عنوان', 'تصمیمات مصوب', 'نیاز به پیگیری', 'متولی', 'سررسید', 'اتمام در موعد', 'تمدید', 'تاریخ اتمام', 'نتیجه', 'وضعیت']);
    // Every decision, the one without follow-up too.
    expect(rows).toHaveLength(4);
    const design = rows.find((r) => r[6] === 'کاتالوگ تازه طراحی شود')!;
    expect(design[10]).toBe('خیر');
    expect(design[13]).toBe('طراحی شد');
    expect(design[14]).toBe('انجام شد');
    expect(rows.find((r) => r[6] === 'گزارش در سامانه ثبت شود')![7]).toBe('ندارد');

    // The manager's file holds only their people's actions.
    const managerFile = await boss.agent.get('/api/meetings/export.xlsx').query({ splitByLocation: 'true' }).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    }).expect(200);
    const managerSheets = readWorkbook(managerFile.body as Buffer, 'x.xlsx');
    expect(managerSheets[0].name).toBe('مصوبات تهران');
    expect(managerSheets[0].rows).toHaveLength(3);
  });

  it('sends the weekly digest once, on the day set, to secretaries, managers and the person in charge', async () => {
    const notes = await composeDigests();
    expect(notes.get(sec.id)?.message).toContain('دبیرشان هستید');
    expect(notes.get(sec.id)?.message).toContain('۱ عقب‌افتاده');
    expect(notes.get(boss.id)?.message).toContain('همکارانتان');
    const [inCharge] = await idsWithPermission('meetings.manage');
    expect(notes.get(inCharge)?.message).toContain('همهٔ جلسه‌ها');
    expect(notes.get(outsider.id)).toBeUndefined();
    expect((await sec.agent.get('/api/meetings/digest/preview').expect(200)).body.note.title).toBe('خلاصهٔ هفتگی صورت‌جلسات');

    const now = new Date();
    now.setHours(9, 0, 0, 0);
    const weekday = jalaliWeekday(toJalali(now));
    // Tomorrow's weekday: not yet.
    if (weekday < 6) {
      await db.update(settings).set({ meetings: { digestWeekday: weekday + 1 } }).where(eq(settings.id, 'global'));
      expect(await processMeetingDigest(now)).toBe(0);
    }
    await db.update(settings).set({ meetings: { digestWeekday: weekday, digestHour: 8, digestManagers: false } }).where(eq(settings.id, 'global'));
    const early = new Date(now);
    early.setHours(7);
    expect(await processMeetingDigest(early)).toBe(0);
    expect(await processMeetingDigest(now)).toBeGreaterThan(0);
    expect(await processMeetingDigest(now)).toBe(0);
    const got = (id: string) => db.select().from(notifications).where(and(eq(notifications.userId, id), eq(notifications.title, 'خلاصهٔ هفتگی صورت‌جلسات')));
    expect(await got(sec.id)).toHaveLength(1);
    expect(await got(boss.id)).toHaveLength(0);
  });

  it('keeps the digest settings with the person in charge', async () => {
    const current = (await admin.get('/api/meetings/settings').expect(200)).body.settings;
    const saved = (await admin.put('/api/meetings/settings').send({ ...current, digestWeekday: 3, digestHour: 10, dueSoonDays: 5, digestAdmins: false }).expect(200)).body.settings;
    expect(saved).toMatchObject({ digestWeekday: 3, digestHour: 10, dueSoonDays: 5, digestAdmins: false });
    await admin.put('/api/meetings/settings').send({ ...current, digestWeekday: 9 }).expect(400);
  });
});
