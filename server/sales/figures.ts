import { and, eq, gte, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import moment from 'moment-jalaali';
import { toJalali, toPersianDigits } from '../../shared/jalali.js';
import { type MonthDays, type MonthFigures, monthProgress, type Progress, yearProgress } from '../../shared/sales.js';
import { isDayOff } from '../dayWeek.js';
import { db } from '../db/index.js';
import { employees, rahkaranPeople, salesDaily, salesTargets, salesUnitMembers, salesUnits } from '../db/schema.js';
import { fullName } from '../serializers.js';
import type { TargetRow, UnitRow } from './views.js';

// The year's targets and sales by month, as every page and card adds them up. Who may see which of it is
// decided in answers.ts.

interface Sold {
  month: number;
  unitCode: string | null;
  partyId: number | null;
  amount: number;
}

export interface FiguresInput {
  year: number;
  month: number;
  /** Today, Jalali. */
  today: string;
  days: MonthDays;
  units: UnitRow[];
  targets: TargetRow[];
  sales: Sold[];
  soldToday: Omit<Sold, 'month'>[];
  /** Who is in which unit today. */
  members: { unitCode: string; partyId: number }[];
  people: Map<number, { name: string; employeeId: string | null }>;
}

const total = (list: { amount: number }[]) => list.reduce((sum, x) => sum + x.amount, 0);
const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);

export class Figures {
  constructor(private readonly input: FiguresInput) {}

  get year() { return this.input.year; }
  get month() { return this.input.month; }
  get today() { return this.input.today; }
  get days() { return this.input.days; }
  get units() { return this.input.units; }

  unitName(code: string) {
    return this.input.units.find((u) => u.code === code)?.name ?? code;
  }
  unitsOf(partyId: number) {
    return [...new Set(this.input.members.filter((m) => m.partyId === partyId).map((m) => m.unitCode))];
  }
  isMember(code: string, partyId: number | null) {
    return partyId !== null && this.input.members.some((m) => m.unitCode === code && m.partyId === partyId);
  }
  members(code: string) {
    return [...new Set(this.input.members.filter((m) => m.unitCode === code).map((m) => m.partyId))];
  }
  person(partyId: number) {
    return this.input.people.get(partyId) ?? { name: `شمارهٔ ${toPersianDigits(partyId)}`, employeeId: null };
  }

  /** A unit's own target where it has one, else its people's together. */
  private unitTarget(code: string, month: number) {
    const rows = this.input.targets.filter((t) => t.unitCode === code && t.month === month);
    const own = rows.filter((t) => t.partyId === null);
    return total(own.length ? own : rows);
  }
  /** The company's own target where it has one, else its units' together. */
  private companyTarget(month: number) {
    const own = this.input.targets.filter((t) => t.month === month && t.unitCode === null && t.partyId === null);
    return own.length ? total(own) : this.input.units.reduce((sum, u) => sum + this.unitTarget(u.code, month), 0);
  }

  company(): MonthFigures[] {
    return MONTHS.map((month) => ({ month, target: this.companyTarget(month), achieved: total(this.input.sales.filter((s) => s.month === month)) }));
  }
  unit(code: string): MonthFigures[] {
    return MONTHS.map((month) => ({ month, target: this.unitTarget(code, month), achieved: total(this.input.sales.filter((s) => s.month === month && s.unitCode === code)) }));
  }
  /** One person over all the units they sold in, or only in one of them. */
  of(partyId: number, code?: string): MonthFigures[] {
    const own = <T extends { partyId: number | null; unitCode: string | null }>(list: T[]) => list.filter((x) => x.partyId === partyId && (code === undefined || x.unitCode === code));
    const [targets, sales] = [own(this.input.targets), own(this.input.sales)];
    return MONTHS.map((month) => ({ month, target: total(targets.filter((t) => t.month === month)), achieved: total(sales.filter((s) => s.month === month)) }));
  }
  soldToday(code: string) {
    return total(this.input.soldToday.filter((s) => s.unitCode === code));
  }

  /** The people of a unit's page: in it now, or with a target or sales in it this year. */
  peopleOf(code: string): number[] {
    const with_ = [...this.input.targets, ...this.input.sales].filter((x) => x.unitCode === code && x.partyId !== null).map((x) => x.partyId!);
    return [...new Set([...this.members(code), ...with_])];
  }
  hasFigures(partyId: number) {
    return [...this.input.targets, ...this.input.sales].some((x) => x.partyId === partyId && x.amount !== 0);
  }
  /** Everyone the figures name. */
  parties(): number[] {
    return [...new Set([...this.input.targets, ...this.input.sales, ...this.input.members].map((x) => x.partyId).filter((p): p is number => p !== null))];
  }

  monthOf(months: MonthFigures[], tolerance: number): Progress {
    const m = months[this.month - 1];
    return monthProgress(m.target, m.achieved, this.days, tolerance);
  }
  yearOf(months: MonthFigures[], tolerance: number): Progress {
    return yearProgress(months, this.month, this.days, tolerance);
  }
}

/** The working days of the month `now` is in; Fridays and the calendar's holidays are left out. */
export async function monthDays(now: Date): Promise<MonthDays> {
  const today = toJalali(now);
  const day = moment(now).startOf('jMonth').hour(12);
  const month = day.jMonth();
  const out = { passed: 0, left: 0 };
  for (; day.jMonth() === month; day.add(1, 'day')) {
    if (await isDayOff(day.toDate())) continue;
    if (day.format('jYYYY/jMM/jDD') < today) out.passed++;
    else out.left++;
  }
  return out;
}

/** What was read is added up once for everyone who asks until the next reading; a new holiday shows in minutes. */
const KEEP_MS = 5 * 60_000;
let kept: { key: string; at: number; figures: Figures } | null = null;
export const forgetFigures = () => {
  kept = null;
};

/** The figures of the current year from the copy of the views. `syncId` is the reading they come from. */
export async function loadFigures(syncId: number, now = new Date()): Promise<Figures> {
  const today = toJalali(now);
  const key = `${syncId}|${today}`;
  if (kept?.key === key && Date.now() - kept.at < KEEP_MS) return kept.figures;
  const [year, month] = today.split('/').map(Number);
  const monthPart = sql<number>`substr(${salesDaily.day}, 6, 2)::int`;
  const [units, targets, sales, soldToday, members, staff, listed, days] = await Promise.all([
    db.select().from(salesUnits),
    db.select().from(salesTargets).where(eq(salesTargets.year, year)),
    db
      .select({ month: monthPart, unitCode: salesDaily.unitCode, partyId: salesDaily.partyId, amount: sql<number>`sum(${salesDaily.amount})`.mapWith(Number) })
      .from(salesDaily)
      .where(and(gte(salesDaily.day, `${year}/01/01`), lte(salesDaily.day, `${year}/12/31`)))
      .groupBy(monthPart, salesDaily.unitCode, salesDaily.partyId),
    db.select({ unitCode: salesDaily.unitCode, partyId: salesDaily.partyId, amount: salesDaily.amount }).from(salesDaily).where(eq(salesDaily.day, today)),
    db
      .select({ unitCode: salesUnitMembers.unitCode, partyId: salesUnitMembers.partyId })
      .from(salesUnitMembers)
      .where(and(lte(salesUnitMembers.fromDay, today), or(isNull(salesUnitMembers.toDay), gte(salesUnitMembers.toDay, today)))),
    db.select({ id: employees.id, firstName: employees.firstName, lastName: employees.lastName, partyId: employees.rahkaranPartyId }).from(employees),
    db.select({ partyId: rahkaranPeople.partyId, firstName: rahkaranPeople.firstName, lastName: rahkaranPeople.lastName }).from(rahkaranPeople),
    monthDays(now),
  ]);
  const people = new Map<number, { name: string; employeeId: string | null }>(listed.map((p) => [p.partyId, { name: fullName(p), employeeId: null }]));
  for (const e of staff) if (e.partyId !== null) people.set(e.partyId, { name: fullName(e), employeeId: e.id });
  const figures = new Figures({ year, month, today, days, units: units.sort((a, b) => a.name.localeCompare(b.name, 'fa')), targets, sales, soldToday, members, people });
  kept = { key, at: Date.now(), figures };
  return figures;
}

/** The company's result of last month in percent; in Farvardin it is last year's Esfand. */
export async function lastMonth(figures: Figures): Promise<{ month: number; percent: number } | null> {
  if (figures.month > 1) {
    const m = figures.company()[figures.month - 2];
    return m.target > 0 ? { month: m.month, percent: Math.floor((m.achieved / m.target) * 100) } : null;
  }
  const year = figures.year - 1;
  const targets = await db.select().from(salesTargets).where(and(eq(salesTargets.year, year), eq(salesTargets.month, 12)));
  const [{ amount }] = await db
    .select({ amount: sql<number>`coalesce(sum(${salesDaily.amount}), 0)`.mapWith(Number) })
    .from(salesDaily)
    .where(and(gte(salesDaily.day, `${year}/12/01`), lte(salesDaily.day, `${year}/12/31`)));
  const units = [...new Set(targets.map((t) => t.unitCode))].filter((c): c is string => c !== null).map((code) => ({ code, name: code }));
  const then = new Figures({ year, month: 12, today: '', days: { passed: 0, left: 0 }, units, targets, sales: [], soldToday: [], members: [], people: new Map() });
  const { target } = then.company()[11];
  return target > 0 ? { month: 12, percent: Math.floor((amount / target) * 100) } : null;
}

/** The portal's colleagues behind some people of the views. */
export async function colleaguesOf(parties: number[]): Promise<string[]> {
  if (parties.length === 0) return [];
  const rows = await db.select({ id: employees.id }).from(employees).where(and(eq(employees.isActive, true), inArray(employees.rahkaranPartyId, parties)));
  return rows.map((r) => r.id);
}
