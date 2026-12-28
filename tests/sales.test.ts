import { eq, sql } from 'drizzle-orm';
import moment from 'moment-jalaali';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { measuresOf, monthProgress, perDay, perMonth, progressOf, salesAmount, salesQuantity, yearProgress, type SalesAnswer, type SalesSummary } from '../shared/sales';
import { config } from '../server/config';
import { db, pool } from '../server/db/index';
import { auditLog, employees, notifications, salesDaily, salesSyncs, settings } from '../server/db/schema';
import { describeSales } from '../server/sales/describe';
import { forgetFigures, monthDays } from '../server/sales/figures';
import { DEFAULT_SALES_SETTINGS } from '../shared/sales';
import { dueSync, processSalesSync, syncSales } from '../server/sales/sync';
import { cleanSales, dayOf, salesQuery, type SalesViews } from '../server/sales/views';
import { setHead } from '../server/org';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

const VIEWS = ['portal.SalesTarget', 'portal.SalesDaily', 'portal.SalesUnitMember'];
const setUp = () => {
  config.rahkaran = {
    server: '192.0.2.1', instance: '', port: undefined, database: 'x', user: 'x', password: 'x', view: 'dbo.x', encrypt: true, trustServerCertificate: true, syncHour: 4, salesViews: VIEWS, timeoutMs: 1000,
  };
};

/** 24 Azar 1405, a working day, at noon. */
const NOW = new Date('2026-12-15T12:00:00+03:30');
const utc = (day: string) => new Date(`${day}T00:00:00Z`);
const B = 1e9;

/** Two units: «پروژه» (people 1 and 2) and «شیراز» (person 3). The month is Azar; Aban is complete. */
function views(over: { sold1?: number; sold3?: number } = {}): SalesViews {
  // Only the target by money; `counted` below adds the one by number.
  const quantity = null;
  return {
    units: [{ code: 'P', name: 'پروژه' }, { code: 'S', name: 'شیراز' }],
    targets: [8, 9, 10].flatMap((month) => [
      { year: 1405, month, unitCode: 'P', partyId: null, amount: 100 * B, quantity },
      { year: 1405, month, unitCode: 'P', partyId: 1, amount: 60 * B, quantity },
      { year: 1405, month, unitCode: 'P', partyId: 2, amount: 40 * B, quantity },
      { year: 1405, month, unitCode: 'S', partyId: 3, amount: 50 * B, quantity },
    ]),
    daily: [
      { day: '1405/08/10', unitCode: 'P', partyId: 1, amount: 70 * B, quantity },
      { day: '1405/08/12', unitCode: 'S', partyId: 3, amount: 80 * B, quantity },
      { day: '1405/09/05', unitCode: 'P', partyId: 1, amount: (over.sold1 ?? 20) * B, quantity },
      { day: '1405/09/24', unitCode: 'P', partyId: 2, amount: 10 * B, quantity },
      { day: '1405/09/06', unitCode: 'S', partyId: 3, amount: (over.sold3 ?? 40) * B, quantity },
    ],
    members: [
      { unitCode: 'P', partyId: 1, fromDay: '1400/01/01', toDay: null },
      { unitCode: 'P', partyId: 2, fromDay: '1400/01/01', toDay: null },
      { unitCode: 'S', partyId: 3, fromDay: '1400/01/01', toDay: null },
      { unitCode: 'S', partyId: 1, fromDay: '1400/01/01', toDay: '1404/12/29' },
    ],
    skipped: 0,
  };
}
/** The same with a target by number beside it: 100 a month for «پروژه», 60 of them for person 1, and none for «شیراز». */
function counted(sold1 = 30): SalesViews {
  const v = views();
  const target = (unit: string, party: number | null) => (unit !== 'P' ? null : party === null ? 100 : party === 1 ? 60 : 40);
  return {
    ...v,
    targets: v.targets.map((t) => ({ ...t, quantity: target(t.unitCode!, t.partyId) })),
    daily: v.daily.map((d) => ({ ...d, quantity: d.unitCode === 'S' ? null : d.day === '1405/09/05' ? sold1 : 10.5 })),
  };
}
const sync = (v = views(), now = NOW, full = true) => syncSales(null, { full, now, read: async () => v });

type Person = Awaited<ReturnType<typeof createEmployee>>;
let admin: Awaited<ReturnType<typeof setupAdmin>>;
let people: Record<'one' | 'two' | 'three' | 'outsider' | 'head' | 'boss', Person>;

const at = (now: Date) => vi.useFakeTimers({ toFake: ['Date'], now });
const summary = async (p: { agent: Person['agent'] }) => (await p.agent.get('/api/sales/summary').expect(200)).body as SalesAnswer;
const shown = async (p: { agent: Person['agent'] }) => {
  const answer = await summary(p);
  if (answer.hidden) throw new Error(`hidden: ${answer.reason}`);
  return answer as SalesSummary;
};
const setting = (changes: Record<string, unknown>, agent = admin) => {
  const put = async () => {
    const now = (await admin.get('/api/settings/centre').expect(200)).body.values;
    return agent.put('/api/settings/centre').send({ changes: Object.entries(changes).map(([key, value]) => ({ key, value, was: now[key] })) });
  };
  return {
    expect: async (status: number) => {
      const res = await put();
      expect([res.status, res.body.failed ?? []]).toEqual([status, []]);
    },
    refused: async (message: RegExp) => expect((await put()).body.failed[0].message).toMatch(message),
  };
};

afterAll(() => pool.end());

describe('the numbers', () => {
  it('compares with the plan by working days', () => {
    const days = { passed: 10, left: 10 };
    expect(monthProgress(100, 50, days, 3)).toMatchObject({ percent: 50, expected: 50, pace: 'on', remaining: 50 });
    expect(monthProgress(100, 54, days, 3).pace).toBe('ahead');
    expect(monthProgress(100, 46, days, 3).pace).toBe('behind');
    expect(monthProgress(100, 47, days, 3).pace).toBe('on');
    expect(monthProgress(0, 30, days, 3)).toMatchObject({ percent: null, expected: null, pace: null });
    // Almost there is not there, and past it nothing is left.
    expect(progressOf(1000, 999, 1000, 0)).toMatchObject({ percent: 99, remaining: 1 });
    expect(progressOf(100, 120, 100, 0)).toMatchObject({ percent: 120, remaining: 0, pace: 'ahead' });
    expect(perDay({ remaining: 50 }, days)).toBe(5);
    expect(perDay({ remaining: 50 }, { passed: 20, left: 0 })).toBeNull();
  });

  it('gives each month of the year its own weight', () => {
    const months = Array.from({ length: 12 }, (_, i) => ({ target: i < 6 ? 5 : 15, achieved: i < 6 ? 5 : 0 }));
    // Six light months done in full, the seventh about to start: on plan although half the year gave a quarter.
    expect(yearProgress(months, 7, { passed: 0, left: 20 }, 0)).toMatchObject({ target: 120, achieved: 30, percent: 25, expected: 25, pace: 'on' });
    expect(perMonth({ remaining: 90 }, 7, { passed: 0, left: 20 })).toBe(15);
    expect(perMonth({ remaining: 90 }, 12, { passed: 10, left: 10 })).toBe(90);
  });

  it('writes amounts short, in toman or rial', () => {
    expect(salesAmount(32 * B, 'toman')).toBe('۳٫۲ میلیارد تومان');
    expect(salesAmount(32 * B, 'rial')).toBe('۳۲ میلیارد ریال');
    expect(salesAmount(9_999_600_000, 'toman')).toBe('۱ میلیارد تومان');
    expect(salesAmount(4_500_000_000, 'toman', false)).toBe('۴۵۰ میلیون');
    expect(salesAmount(0, 'toman')).toBe('۰ تومان');
    expect(salesAmount(-20_000_000, 'toman')).toBe('−۲ میلیون تومان');
  });
});

it('writes a number of things whole up to a million', () => {
  expect(salesQuantity(12480)).toBe('۱۲٬۴۸۰ عدد');
  expect(salesQuantity(2.46, false)).toBe('۲٫۵');
  expect(salesQuantity(999.7)).toBe('۱٬۰۰۰ عدد');
  expect(salesQuantity(-1200)).toBe('−۱٬۲۰۰ عدد');
  expect(salesQuantity(0)).toBe('۰ عدد');
  expect(salesQuantity(1_250_000)).toBe('۱٫۳ میلیون عدد');
});

describe('reading the views', () => {
  it('asks three views or one, and only from a day on for sales', () => {
    expect(salesQuery(VIEWS, 'sale', '20261023')).toBe("SELECT [Date], [SalesUnitCode], [PartyID], [Amount], [Quantity] FROM [portal].[SalesDaily] WHERE [Date] >= '20261023'");
    expect(salesQuery(VIEWS, 'target', '20261023')).not.toContain('WHERE');
    expect(salesQuery(['portal.Sales'], 'sale', '20261023')).toContain("FROM [portal].[Sales] WHERE [RowType] = 'Sale' AND [Date] >= '20261023'");
    expect(salesQuery(['portal.Sales'], 'member', null)).toMatch(/WHERE \[RowType\] = 'Member'$/);
    expect(salesQuery(VIEWS, 'sale', "1' OR 1=1")).not.toContain('OR');
  });

  it('turns rows into Jalali days and whole rials, adding up a day that comes in parts', () => {
    expect(dayOf(utc('2026-03-21'))).toBe('1405/01/01');
    expect(dayOf(null)).toBe('');
    const got = cleanSales({
      target: [
        { FiscalYear: 1405, Month: 9, SalesUnitCode: ' P ', SalesUnitName: 'پروژه‌ي یک', PartyID: null, Amount: '1000', Quantity: 12.3456 },
        { FiscalYear: 1405, Month: 8, SalesUnitCode: 'P', SalesUnitName: 'پروژه‌ي یک', PartyID: null, Amount: null, Quantity: 40 },
        { FiscalYear: 1405, Month: 7, SalesUnitCode: 'P', SalesUnitName: 'پروژه‌ي یک', PartyID: null, Amount: null, Quantity: null },
        { FiscalYear: 1405, Month: 13, SalesUnitCode: 'P', SalesUnitName: 'x', PartyID: 1, Amount: 10 },
      ],
      sale: [
        { Date: utc('2026-12-15'), SalesUnitCode: 'P', PartyID: 7, Amount: 100.4, Quantity: 2 },
        { Date: utc('2026-12-15'), SalesUnitCode: 'P', PartyID: 7, Amount: -30, Quantity: -0.5 },
        { Date: null, SalesUnitCode: 'P', PartyID: 7, Amount: 5 },
        { Date: utc('2026-12-14'), SalesUnitCode: 'Q', PartyID: null, Amount: 5 },
      ],
      member: [{ SalesUnitCode: 'P', SalesUnitName: null, PartyID: 7, FromDate: utc('2020-01-01'), ToDate: null }, { SalesUnitCode: 'P', SalesUnitName: null, PartyID: null, FromDate: null, ToDate: null }],
    });
    expect(got.targets).toEqual([
      { year: 1405, month: 9, unitCode: 'P', partyId: null, amount: 1000, quantity: 12.346 },
      { year: 1405, month: 8, unitCode: 'P', partyId: null, amount: null, quantity: 40 },
    ]);
    expect(got.daily).toEqual([{ day: '1405/09/24', unitCode: 'P', partyId: 7, amount: 70, quantity: 1.5 }, { day: '1405/09/23', unitCode: 'Q', partyId: null, amount: 5, quantity: null }]);
    expect(got.units).toEqual([{ code: 'P', name: 'پروژه‌ی یک' }, { code: 'Q', name: 'Q' }]);
    expect(got.members).toHaveLength(1);
    expect(got.skipped).toBe(4);
  });

  it('refuses a target that comes twice, which would show too much', () => {
    const t = { FiscalYear: 1405, Month: 9, SalesUnitCode: 'P', SalesUnitName: 'پ', PartyID: 7, Amount: 10 };
    expect(() => cleanSales({ target: [t, t], sale: [], member: [] })).toThrow(/بیش از یک بار/);
  });
});

describe('with a copy of the views', () => {
  // Making the colleagues takes most of the time, so they are made once.
  beforeAll(async () => {
    setUp();
    await resetDatabase();
    admin = await setupAdmin();
    people = {} as typeof people;
    for (const [i, name] of (['one', 'two', 'three', 'outsider', 'head', 'boss'] as const).entries()) {
      people[name] = await createEmployee(admin, { username: `s.${name}` });
      if (i < 3) await db.update(employees).set({ rahkaranPartyId: i + 1 }).where(eq(employees.id, people[name].id));
    }
    await db.update(employees).set({ directManagerId: people.boss.id }).where(eq(employees.id, people.two.id));
  });
  beforeEach(async () => {
    forgetFigures();
    setUp();
    await db.execute(sql`truncate sales_units, sales_targets, sales_daily, sales_unit_members, sales_syncs, sales_moments, notifications, audit_log restart identity cascade`);
    await db.update(settings).set({ sales: { ...DEFAULT_SALES_SETTINGS, managers: { P: [people.head.id] } } });
    await admin.put('/api/settings/features/salesTarget').send({ state: 'on' }).expect(200);
    at(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    config.rahkaran = null;
  });

  it('shows everyone the company, and a unit in percent only', async () => {
    await sync();
    const got = await shown(people.outsider);
    const days = await monthDays(NOW);
    expect(days.passed + days.left).toBeGreaterThan(20);
    // Units' own targets where there are, their people's otherwise: 100 + 50.
    expect(got).toMatchObject({ year: 1405, month: 9, source: 'rahkaran', days, mine: null });
    expect(got.company.amount?.month).toMatchObject({ target: 150 * B, achieved: 70 * B, percent: 46 });
    expect(got.company.amount?.year).toMatchObject({ target: 450 * B, achieved: 220 * B });
    expect(got.company.amount?.last).toEqual({ month: 8, percent: 100 });
    expect(got.units.map((u) => [u.name, u.month.amount?.percent, u.figures, u.today, u.open])).toEqual([['پروژه', 30, null, null, false], ['شیراز', 80, null, null, false]]);
    expect(JSON.stringify(got.units)).not.toContain('remaining');
    await people.outsider.agent.get('/api/sales/units/P').expect(404);
    expect((await people.outsider.agent.get('/api/sales/page').expect(200)).body.reports).toEqual([]);
  });

  it('shows a salesperson their own target and their unit, never a colleague’s', async () => {
    await sync();
    const got = await shown(people.one);
    expect(got.mine).toEqual({ amount: expect.objectContaining({ month: expect.objectContaining({ target: 60 * B, achieved: 20 * B, percent: 33 }), year: expect.objectContaining({ achieved: 90 * B }), best: { month: 8, amount: 70 * B } }) });
    expect(got.units[0]).toMatchObject({ code: 'P', mine: true, open: false, today: { amount: 10 * B }, figures: { amount: { target: 100 * B, achieved: 30 * B } } });
    // The membership in Shiraz ended last year.
    expect(got.units[1]).toMatchObject({ code: 'S', mine: false, figures: null });
    await people.one.agent.get('/api/sales/units/P').expect(404);
  });

  it('keeps the target by number beside the one by money, only where there is one', async () => {
    await sync(counted());
    const got = await shown(people.one);
    expect(measuresOf(got.company, got.main)).toEqual(['amount', 'quantity']);
    // The company's is its units' together; «شیراز» has none by number.
    expect(got.company.quantity?.month).toMatchObject({ target: 100, achieved: 40.5, percent: 40 });
    expect(got.company.amount?.month).toMatchObject({ target: 150 * B, percent: 46 });
    expect(got.mine?.quantity?.month).toMatchObject({ target: 60, achieved: 30, percent: 50 });
    expect(got.units.map((u) => [u.code, Object.keys(u.month)])).toEqual([['P', ['amount', 'quantity']], ['S', ['amount']]]);
    expect(got.units[0]).toMatchObject({ figures: { quantity: { remaining: 59.5 } }, today: { amount: 10 * B, quantity: 10.5 } });
    // Outsiders get percents of both and the figures of neither.
    const outside = (await shown(people.outsider)).units[0];
    expect(outside).toMatchObject({ month: { quantity: { percent: 40 } }, figures: null, today: null });
    expect(JSON.stringify(outside)).not.toContain('achieved');
    await setting({ 'sales.main': 'quantity' }).expect(200);
    const now = await shown(people.one);
    expect(measuresOf(now.company, now.main)).toEqual(['quantity', 'amount']);
  });

  it('celebrates the main target, says which one it is, and tells no old news when the other becomes the main one', async () => {
    const told = async () => (await db.select().from(notifications).where(eq(notifications.userId, people.one.id))).filter((n) => n.type === 'sales').map((n) => n.title);
    await sync(counted());
    await sync(counted(70));
    // By number the unit passed 75% and person 1 the whole; the main target is by money, and stood still.
    expect(await told()).toEqual([]);
    await setting({ 'sales.main': 'quantity' }).expect(200);
    await sync(counted(70));
    expect(await told()).toEqual([]);
    await sync(counted(95));
    expect((await told()).sort()).toEqual(['شرکت به تارگت عددی آذر رسید 🎉', 'واحد پروژه به تارگت عددی آذر رسید 🎉']);
    expect((await shown(people.one)).moments.map((m) => m.text)).toEqual(expect.arrayContaining(['شرکت به تارگت عددی آذر رسید 🎉']));
  });

  it('opens a unit and its people to whoever runs it, and a report to the direct manager', async () => {
    await sync();
    expect((await shown(people.head)).units.map((u) => [u.code, u.open])).toEqual([['P', true], ['S', false]]);
    const unit = (await people.head.agent.get('/api/sales/units/P').expect(200)).body;
    expect(unit.people.map((p: { partyId: number; month: { amount: { percent: number } } }) => [p.partyId, p.month.amount.percent])).toEqual(expect.arrayContaining([[1, 33], [2, 25]]));
    expect(unit.people).toHaveLength(2);
    await people.head.agent.get('/api/sales/units/S').expect(404);
    const page = (await people.boss.agent.get('/api/sales/page').expect(200)).body;
    expect(page.reports.map((p: { partyId: number }) => p.partyId)).toEqual([2]);
    expect(page.units.find((u: { code: string }) => u.code === 'P').figures).not.toBeNull();
    await people.boss.agent.get('/api/sales/units/P').expect(404);
  });

  it('counts the head of the unit as the manager of those with no direct manager', async () => {
    await sync();
    const reportsOf = async (p: Person) => ((await p.agent.get('/api/sales/page').expect(200)).body.reports as { partyId: number }[]).map((r) => r.partyId).sort();
    expect(await reportsOf(people.outsider)).toEqual([]);
    const [{ department }] = await db.select({ department: employees.department }).from(employees).where(eq(employees.id, people.one.id));
    await db.transaction((tx) => setHead(tx, null, department, people.outsider.id));
    // «two» has a direct manager of their own.
    expect(await reportsOf(people.outsider)).toEqual([1, 3]);
    expect(await reportsOf(people.boss)).toEqual([2]);
    await db.transaction((tx) => setHead(tx, null, department, null));
  });

  it('follows the choice of what others see of a unit', async () => {
    await sync();
    await setting({ 'sales.unitsForAll': 'none' }).expect(200);
    expect((await shown(people.outsider)).units).toEqual([]);
    expect((await shown(people.three)).units.map((u) => u.code)).toEqual(['S']);
    await setting({ 'sales.unitsForAll': 'amount' }).expect(200);
    expect((await shown(people.outsider)).units[0].figures).toMatchObject({ amount: { achieved: 30 * B } });
  });

  it('is out of reach while the part is off, and hidden when the figures are old', async () => {
    expect(await summary(people.one)).toEqual({ hidden: true, reason: 'none' });
    await sync();
    at(new Date(NOW.getTime() + 25 * 3600_000));
    expect(await summary(people.one)).toEqual({ hidden: true, reason: 'stale' });
    await admin.put('/api/settings/features/salesTarget').send({ state: 'off' }).expect(200);
    expect(await summary(people.one)).toEqual({ hidden: true, reason: 'none' });
    await people.one.agent.get('/api/sales/page').expect(404);
    await admin.get('/api/sales/status').expect(200);
  });

  it('keeps the last good copy when a view fails or comes back empty', async () => {
    await sync();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(sync({ ...views(), daily: [] })).rejects.toThrow(/هیچ ردیفی/);
    await expect(syncSales(null, { now: NOW, read: async () => { throw new Error('login failed'); } })).rejects.toThrow('login failed');
    expect((await shown(people.outsider)).company.amount?.month.achieved).toBe(70 * B);
    const status = (await admin.get('/api/sales/status').expect(200)).body;
    expect(status.runs.map((r: { ok: boolean }) => r.ok)).toEqual([false, false, true]);
    expect(status.runs[0].error).toBe('login failed');
    await people.head.agent.get('/api/sales/status').expect(403);
  });

  it('reads the last two months again by day and leaves older days alone', async () => {
    await sync({ ...views(), daily: [...views().daily, { day: '1405/02/01', unitCode: 'P', partyId: 1, amount: 5 * B, quantity: null }] });
    await sync({ ...views({ sold1: 25 }), daily: views({ sold1: 25 }).daily }, NOW, false);
    const days = await db.select().from(salesDaily);
    expect(days.find((d) => d.day === '1405/02/01')?.amount).toBe(5 * B);
    expect(days.find((d) => d.day === '1405/09/05')?.amount).toBe(25 * B);
    expect(days).toHaveLength(6);
  });

  it('knows when a reading is due', async () => {
    const rules = DEFAULT_SALES_SETTINGS;
    const clock = (hour: number, minute = 0, day = 15) => new Date(`2026-12-${day}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00+03:30`);
    expect(await dueSync(clock(3), rules)).toBeNull();
    expect(await dueSync(clock(5), rules)).toBe('full');
    await db.insert(salesSyncs).values({ startedAt: clock(4), full: true, ok: true, error: '', counts: {} });
    expect(await dueSync(clock(6), rules)).toBeNull();
    expect(await dueSync(clock(8), rules)).toBe('recent');
    await db.insert(salesSyncs).values({ startedAt: clock(8), full: false, ok: false, error: 'x', counts: {} });
    expect(await dueSync(clock(8, 30), rules)).toBeNull();
    expect(await dueSync(clock(9), rules)).toBe('recent');
    expect(await dueSync(clock(20, 30), rules)).toBeNull();
    expect(await dueSync(clock(4, 0, 16), rules)).toBe('full');
  });

  it('celebrates a step once, with those it is about, and a person alone', async () => {
    const told = async (p: Person) => (await db.select().from(notifications).where(eq(notifications.userId, p.id))).filter((n) => n.type === 'sales').map((n) => n.title);
    await sync();
    // The first reading brings no news.
    expect(await told(people.one)).toEqual([]);
    await sync(views({ sold1: 65 }));
    expect(await told(people.one)).toEqual(expect.arrayContaining([expect.stringContaining('واحد پروژه به ۷۵٪'), expect.stringContaining('شرکت به ۷۵٪'), expect.stringContaining('به تارگت آذر خود رسیدید')]));
    expect(await told(people.one)).toHaveLength(3);
    expect(await told(people.two)).toHaveLength(2);
    expect(await told(people.head)).toHaveLength(2);
    expect(await told(people.outsider)).toEqual([expect.stringContaining('شرکت به ۷۵٪')]);
    await sync(views({ sold1: 66 }));
    expect(await told(people.one)).toHaveLength(3);
    expect((await shown(people.outsider)).moments.map((m) => m.text)).toEqual(['شرکت به ۷۵٪ تارگت آذر رسید']);
    expect((await shown(people.one)).moments).toHaveLength(3);
  });

  it('tells the administrators once when the figures have gone old', async () => {
    await sync();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const later = new Date(NOW.getTime() + 25 * 3600_000);
    at(later);
    await processSalesSync(later);
    await processSalesSync(new Date(later.getTime() + 60_000));
    const old = (await db.select().from(notifications)).filter((n) => n.title.includes('خوانده نمی‌شود'));
    expect(old).toHaveLength(1);
  });

  it('writes a change of managers into the history by name, and refuses impossible settings', async () => {
    await setting({ 'sales.managers': { P: [people.boss.id], S: ['nobody'] } }).expect(200);
    const [row] = (await db.select().from(auditLog)).filter((a) => a.settingKey === 'sales.managers').slice(-1);
    expect(row.detail).toBe('واحد P: اضافه: همکار s.boss؛ حذف: همکار s.head');
    await setting({ 'sales.powerBiUrl': 'javascript:alert(1)' }).refused(/Power BI/);
    await setting({ 'sales.fromHour': 20, 'sales.toHour': 8 }).refused(/ساعت پایان/);
    await setting({ 'sales.unitsForAll': 'amount' }, people.head.agent).expect(403);
  });

  it('describes the views for the command line without naming anyone', async () => {
    const got = await describeSales(NOW, async () => views());
    const both = await describeSales(NOW, async () => counted());
    expect(both.units[0]).toMatchObject({ '1405/09': { target: { quantity: 100 }, sales: { quantity: 40.5 } } });
    expect(got).toMatchObject({ targetRows: 12, salesRows: 5, people: 3, peopleLinkedInPortal: 3, firstDay: '1405/08/10', lastDay: '1405/09/24' });
    expect(got.units[0]).toMatchObject({ code: 'P', '1405/09': { target: { amount: 100 * B, quantity: null }, sales: { amount: 30 * B, quantity: null } } });
  });

  it('shows made-up figures to an administrator only, in preview, until the views are set up', async () => {
    config.rahkaran = null;
    expect(await summary({ agent: admin })).toEqual({ hidden: true, reason: 'none' });
    await admin.put('/api/settings/features/salesTarget').send({ state: 'preview' }).expect(200);
    const got = await shown({ agent: admin });
    expect(got.source).toBe('sample');
    expect(got.mine).not.toBeNull();
    expect((await admin.get('/api/sales/units/sample-1').expect(200)).body.people.length).toBeGreaterThan(1);
    // Someone of the pilot group sees the part, but no invented numbers.
    await admin.put('/api/settings/pilot').send({ roles: [], userIds: [people.one.id] }).expect(200);
    expect(await summary(people.one)).toEqual({ hidden: true, reason: 'none' });
    setUp();
    expect(await summary({ agent: admin })).toEqual({ hidden: true, reason: 'none' });
    await setting({ 'sales.sample': false }).expect(200);
    config.rahkaran = null;
    expect(await summary({ agent: admin })).toEqual({ hidden: true, reason: 'none' });
  });
});

it('reads the calendar the same way whatever the hour', async () => {
  const morning = await monthDays(moment(NOW).hour(1).toDate());
  expect(await monthDays(moment(NOW).hour(23).toDate())).toEqual(morning);
});
