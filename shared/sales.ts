import { JALALI_MONTH_NAMES, toPersianDigits } from './jalali.js';

// «تارگت فروش»: how far the company, a sales unit and one salesperson are from their target. The figures come
// from Rahkaran's views (deploy/RAHKARAN.md); the portal only adds them up and says where one should be by today.
// There are two targets side by side: by money (in rials) and by number. Nobody is ranked, and a person's figures
// are for them and their managers only.

export type Currency = 'toman' | 'rial';
/** What a target counts: money, or how many. */
export type Measure = 'amount' | 'quantity';
export const MEASURES: readonly Measure[] = ['amount', 'quantity'];
/** «تارگت ریالی» and «تارگت عددی», as the organisation calls them. What is counted is the views' business. */
export const MEASURE_LABELS: Record<Measure, string> = { amount: 'ریالی', quantity: 'عددی' };
/** The same thing by each measure that has a target or sales. */
export type By<T> = Partial<Record<Measure, T>>;

export type MomentRule = 'off' | 'full' | 'steps';

export interface SalesSettings {
  /** What colleagues outside a sales unit see of it. */
  unitsForAll: 'none' | 'percent' | 'amount';
  currency: Currency;
  /** The target that comes first and that the celebrations go by. */
  main: Measure;
  /** This many percentage points around the plan still count as «طبق برنامه». */
  tolerance: number;
  /** During the day the views are read again every so many minutes, from one hour to another. */
  everyMinutes: number;
  fromHour: number;
  toHour: number;
  /** Older figures than this are not shown, and the admins are told. */
  staleHours: number;
  /** When reaching the month's target is celebrated, and with whom for a unit. */
  moments: MomentRule;
  momentsFor: 'unit' | 'all';
  powerBiUrl: string;
  /** Made-up figures for the administrator while the views are not there and the part is in preview. */
  sample: boolean;
  /** Who runs each sales unit, by the unit's code: they see its people. */
  managers: Record<string, string[]>;
}

export const DEFAULT_SALES_SETTINGS: SalesSettings = {
  unitsForAll: 'percent',
  currency: 'toman',
  main: 'amount',
  tolerance: 3,
  everyMinutes: 60,
  fromHour: 7,
  toHour: 20,
  staleHours: 24,
  moments: 'steps',
  momentsFor: 'unit',
  powerBiUrl: '',
  sample: true,
  managers: {},
};

export const SALES_LIMITS = {
  tolerance: { min: 0, max: 20 },
  everyMinutes: { min: 15, max: 720 },
  staleHours: { min: 2, max: 168 },
} as const;

export const salesSettings = (stored: Partial<SalesSettings> | null | undefined): SalesSettings => ({ ...DEFAULT_SALES_SETTINGS, ...stored });

/** The shares of a month's target that are celebrated, smallest first. */
export const momentSteps = (rule: MomentRule): number[] => (rule === 'off' ? [] : rule === 'full' ? [100] : [50, 75, 100]);

// ——— Where one should be ———

/** The working days of the current month: gone before today, and still to come with today. */
export interface MonthDays {
  passed: number;
  left: number;
}

export type Pace = 'ahead' | 'on' | 'behind';
export const PACE_LABELS: Record<Pace, string> = { ahead: 'جلوتر از برنامه', on: 'طبق برنامه', behind: 'عقب‌تر از برنامه' };

export interface Progress {
  target: number;
  achieved: number;
  /** 0 once the target is reached. */
  remaining: number;
  /** Whole percent of the target; null without a target. */
  percent: number | null;
  /** Whole percent of the target that belongs before today; null without a target. */
  expected: number | null;
  pace: Pace | null;
}

/** What outsiders see of a unit: neither money nor numbers. */
export type Share = Pick<Progress, 'percent' | 'expected' | 'pace'>;

const share = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : null);

export function progressOf(target: number, achieved: number, expected: number, tolerance: number): Progress {
  const percent = share(achieved, target);
  const plan = share(expected, target);
  const pace: Pace | null = percent === null || plan === null ? null : percent >= 100 || percent > plan + tolerance ? 'ahead' : percent < plan - tolerance ? 'behind' : 'on';
  return {
    target,
    achieved,
    remaining: Math.max(0, target - achieved),
    // 99.6% is not yet «رسید», so it is rounded down.
    percent: percent === null ? null : Math.floor(percent),
    expected: plan === null ? null : Math.round(plan),
    pace,
  };
}

/** A month's plan is spread evenly over its working days; today counts from tomorrow on. */
export function monthProgress(target: number, achieved: number, days: MonthDays, tolerance: number): Progress {
  const total = days.passed + days.left;
  return progressOf(target, achieved, total > 0 ? (target * days.passed) / total : target, tolerance);
}

/**
 * The year's plan by today: the months gone in full and the working days gone of this one. Each month has its
 * own target, so a slow season is not read as being late.
 */
export function yearProgress(months: { target: number; achieved: number }[], month: number, days: MonthDays, tolerance: number): Progress {
  const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
  const total = days.passed + days.left;
  const now = months[month - 1]?.target ?? 0;
  const expected = sum(months.slice(0, month - 1).map((m) => m.target)) + (total > 0 ? (now * days.passed) / total : now);
  return progressOf(sum(months.map((m) => m.target)), sum(months.map((m) => m.achieved)), expected, tolerance);
}

/** What each working day left must bring; null when nothing is left to bring or no day is. */
export const perDay = (p: Pick<Progress, 'remaining'>, days: MonthDays) => (p.remaining > 0 && days.left > 0 ? p.remaining / days.left : null);

/** What each month left of the year must bring on average, this one counting for the days it still has. */
export function perMonth(p: Pick<Progress, 'remaining'>, month: number, days: MonthDays) {
  const total = days.passed + days.left;
  const months = 12 - month + (total > 0 ? days.left / total : 0);
  return p.remaining > 0 && months > 0 ? p.remaining / Math.max(1, months) : null;
}

// ——— Words ———

export const CURRENCY_LABELS: Record<Currency, string> = { toman: 'تومان', rial: 'ریال' };

const signed = (value: number, text: string) => `${value < 0 ? '−' : ''}${toPersianDigits(text).replace('.', '٫')}`;

/** «۳٫۲ میلیارد»: two digits that matter are enough to act on. */
function shortNumber(value: number): string {
  const size = Math.abs(value);
  // The size is chosen after rounding, so 999.96 million is «۱ میلیارد».
  const steps: [number, string][] = [[1e12, 'هزار میلیارد'], [1e9, 'میلیارد'], [1e6, 'میلیون'], [1e3, 'هزار']];
  const step = steps.find(([n]) => Math.round((size / n) * 10) / 10 >= 1);
  const scaled = step ? size / step[0] : size;
  const text = scaled >= 100 || !step ? String(Math.round(scaled)) : String(Math.round(scaled * 10) / 10);
  return [signed(value, text), step?.[1]].filter(Boolean).join(' ');
}

/** «۳٫۲ میلیارد تومان»: short enough for a card. */
export const salesAmount = (rials: number, currency: Currency, withUnit = true): string =>
  [shortNumber(Math.round(currency === 'toman' ? rials / 10 : rials)), withUnit ? CURRENCY_LABELS[currency] : ''].filter(Boolean).join(' ');

/** «۱۲٬۴۸۰ عدد»: a number of things is known exactly, so it is written whole up to a million. */
export function salesQuantity(quantity: number, withUnit = true): string {
  const size = Math.abs(quantity);
  // Below ten a tenth still says something: «روزی ۲٫۵ عدد».
  const rounded = size < 10 ? Math.round(size * 10) / 10 : Math.round(size);
  const text = rounded >= 1e6 ? shortNumber(quantity) : signed(rounded === 0 ? 0 : quantity, String(rounded).replace(/\B(?=(\d{3})+$)/g, '٬'));
  return withUnit ? `${text} عدد` : text;
}

/** A figure in the words of its measure. */
export const salesFigure = (value: number, measure: Measure, currency: Currency, withUnit = true): string =>
  measure === 'amount' ? salesAmount(value, currency, withUnit) : salesQuantity(value, withUnit);

/** The measures something has, the main one first. */
export const measuresOf = (by: By<unknown>, main: Measure): Measure[] => [main, ...MEASURES.filter((m) => m !== main)].filter((m) => by[m] !== undefined);

export const monthName = (month: number) => JALALI_MONTH_NAMES[month - 1] ?? '';
export const percentText = (percent: number | null) => (percent === null ? 'بدون تارگت' : `${toPersianDigits(percent)}٪`);

// ——— What the server answers ———

export interface MonthFigures {
  month: number;
  target: number;
  achieved: number;
}

export interface UnitLine {
  code: string;
  name: string;
  month: By<Share>;
  /** With the figures themselves, for those who may see them. */
  figures: By<Progress> | null;
  /** Sold today; null where the figures are not shown. */
  today: By<number> | null;
  /** The viewer is one of its people or runs it. */
  mine: boolean;
  /** The viewer may open it and see its people. */
  open: boolean;
}

export interface SalesMoment {
  id: number;
  text: string;
  /** Jalali day. */
  day: string;
}

interface SalesNow {
  source: 'rahkaran' | 'sample';
  updatedAt: string | null;
  year: number;
  month: number;
  days: MonthDays;
  currency: Currency;
  main: Measure;
  powerBiUrl: string;
}

export interface CompanyTarget {
  year: Progress;
  month: Progress;
  months: MonthFigures[];
  last: { month: number; percent: number } | null;
}
export interface OwnTarget {
  month: Progress;
  year: Progress;
  best: { month: number; amount: number } | null;
}

export interface SalesSummary extends SalesNow {
  company: By<CompanyTarget>;
  units: UnitLine[];
  /** Null for someone without a target or sales of their own. */
  mine: By<OwnTarget> | null;
  moments: SalesMoment[];
}
/** `hidden`: there is nothing to show (not switched on, no views yet, or figures too old). */
export type SalesAnswer = { hidden: true; reason: 'none' | 'stale' } | ({ hidden: false } & SalesSummary);
export const NO_SALES: SalesAnswer = { hidden: true, reason: 'none' };

export interface PersonLine {
  /** The person's number in the views; negative for a made-up one. */
  partyId: number;
  name: string;
  /** Null for someone who is not in the portal. */
  employeeId: string | null;
  month: By<Progress>;
  year: By<Progress>;
}

export interface UnitDetail {
  code: string;
  name: string;
  month: By<Progress>;
  year: By<Progress>;
  months: By<MonthFigures[]>;
  people: PersonLine[];
}

export interface SalesPageData {
  units: UnitLine[];
  /** The viewer's direct reports who have a target or sales, whatever unit they are in. */
  reports: PersonLine[];
}

export interface SalesStatus {
  /** Names of the views in .env; none = not set up. */
  views: string[];
  runs: { at: string; ok: boolean; full: boolean; error: string; by: string | null; counts: Record<string, number> }[];
  lastOkAt: string | null;
  units: { code: string; name: string; people: number }[];
  /** People of the views nobody in the portal is linked to. */
  unknownPeople: { partyId: number; name: string }[];
  /** The administrator sees made-up figures now. */
  sampleShown: boolean;
}
