import moment from 'moment-jalaali';
import { toPersianDigits } from '../../shared/jalali.js';
import { config } from '../config.js';
import { cleanText, quoteViewName, RahkaranUnavailableError, withConnection } from '../rahkaran.js';

// Reads Rahkaran's sales views (portal.SalesTarget, portal.SalesDaily, portal.SalesUnitMember; deploy/RAHKARAN.md)
// or the one view that holds all three under a RowType column. Only SELECTs, with the portal's read-only login.

export interface TargetRow {
  year: number;
  month: number;
  /** Null: the whole company's own target. */
  unitCode: string | null;
  /** Null: the whole unit's. */
  partyId: number | null;
  amount: number;
}
export interface SaleRow {
  day: string;
  unitCode: string | null;
  partyId: number | null;
  amount: number;
}
export interface MemberRow {
  unitCode: string;
  partyId: number;
  fromDay: string;
  toDay: string | null;
}
export interface UnitRow {
  code: string;
  name: string;
}
export interface SalesViews {
  units: UnitRow[];
  targets: TargetRow[];
  daily: SaleRow[];
  members: MemberRow[];
  /** Rows that could not be read: no date, no month, no amount. */
  skipped: number;
}

export const salesViewNames = (): string[] => config.rahkaran?.salesViews ?? [];

const KINDS = {
  target: { type: 'Target', columns: ['FiscalYear', 'Month', 'SalesUnitCode', 'SalesUnitName', 'PartyID', 'Amount'] },
  sale: { type: 'Sale', columns: ['Date', 'SalesUnitCode', 'PartyID', 'Amount'] },
  member: { type: 'Member', columns: ['SalesUnitCode', 'SalesUnitName', 'PartyID', 'FromDate', 'ToDate'] },
} as const;
type Kind = keyof typeof KINDS;
type Raw = Record<string, unknown>;

/** The query for one kind of row; `since` ('YYYYMMDD') leaves out older days. */
export function salesQuery(views: string[], kind: Kind, since: string | null): string {
  const { type, columns } = KINDS[kind];
  const single = views.length === 1;
  const view = single ? views[0] : views[(Object.keys(KINDS) as Kind[]).indexOf(kind)];
  const where = [single ? `[RowType] = '${type}'` : '', kind === 'sale' && since && /^\d{8}$/.test(since) ? `[Date] >= '${since}'` : ''].filter(Boolean);
  return `SELECT ${columns.map((c) => `[${c}]`).join(', ')} FROM ${quoteViewName(view)}${where.length ? ` WHERE ${where.join(' AND ')}` : ''}`;
}

const number = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};
const partyOf = (value: unknown): number | null => {
  const n = number(value);
  return n !== null && Number.isSafeInteger(n) && n > 0 && n <= 2_147_483_647 ? n : null;
};
/** Amounts are whole rials, and small enough to add up exactly. */
const amountOf = (value: unknown): number | null => {
  const n = number(value);
  return n !== null && Math.abs(n) < 1e15 ? Math.round(n) : null;
};
const codeOf = (value: unknown): string | null => cleanText(value) || null;

/** A date of the views (a plain date, read as UTC) as Jalali 'YYYY/MM/DD'; '' for none. */
export function dayOf(value: unknown): string {
  if (value === null || value === undefined || value === '') return '';
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime()) || date.getUTCFullYear() < 1950 || date.getUTCFullYear() > 2200) return '';
  return moment.utc(date).format('jYYYY/jMM/jDD');
}

/** Cleans the rows of the views and refuses what would show a wrong number. */
export function cleanSales(raw: Record<Kind, Raw[]>): SalesViews {
  let skipped = 0;
  const units = new Map<string, string>();
  const nameUnit = (code: string | null, name: unknown) => {
    if (code) units.set(code, cleanText(name) || units.get(code) || code);
  };

  const targets: TargetRow[] = [];
  const seen = new Set<string>();
  for (const r of raw.target) {
    const [year, month, amount] = [number(r.FiscalYear), number(r.Month), amountOf(r.Amount)];
    if (year === null || month === null || amount === null || !Number.isInteger(year) || year < 1390 || year > 1500 || !Number.isInteger(month) || month < 1 || month > 12 || amount < 0) {
      skipped++;
      continue;
    }
    const row: TargetRow = { year, month, unitCode: codeOf(r.SalesUnitCode), partyId: partyOf(r.PartyID), amount };
    const key = [year, month, row.unitCode, row.partyId].join('|');
    // A month's target repeated on every day of its sales would be thirty times too much.
    if (seen.has(key)) {
      throw new RahkaranUnavailableError(`تارگت ماه ${toPersianDigits(`${month}/${year}`)} برای یک واحد یا یک نفر بیش از یک بار آمده است (واحد ${row.unitCode ?? '-'}، PartyID ${row.partyId ?? '-'}). هر تارگت باید یک ردیف باشد.`);
    }
    seen.add(key);
    nameUnit(row.unitCode, r.SalesUnitName);
    targets.push(row);
  }

  // The same person, day and unit on several rows are parts of one day's sales.
  const days = new Map<string, SaleRow>();
  for (const r of raw.sale) {
    const [day, amount] = [dayOf(r.Date), amountOf(r.Amount)];
    if (!day || amount === null) {
      skipped++;
      continue;
    }
    const row: SaleRow = { day, unitCode: codeOf(r.SalesUnitCode), partyId: partyOf(r.PartyID), amount };
    const key = [day, row.unitCode, row.partyId].join('|');
    const same = days.get(key);
    if (same) same.amount += amount;
    else days.set(key, row);
    if (row.unitCode && !units.has(row.unitCode)) units.set(row.unitCode, row.unitCode);
  }

  const members: MemberRow[] = [];
  for (const r of raw.member) {
    const [unitCode, partyId] = [codeOf(r.SalesUnitCode), partyOf(r.PartyID)];
    if (!unitCode || partyId === null) {
      skipped++;
      continue;
    }
    nameUnit(unitCode, r.SalesUnitName);
    members.push({ unitCode, partyId, fromDay: dayOf(r.FromDate), toDay: dayOf(r.ToDate) || null });
  }

  return { units: [...units].map(([code, name]) => ({ code, name })), targets, daily: [...days.values()], members, skipped };
}

/** Reads the views; with `since` only the days from then on (targets and members always whole). */
export async function readSalesViews(since: string | null = null): Promise<SalesViews> {
  const views = salesViewNames();
  if (views.length === 0) throw new RahkaranUnavailableError('RAHKARAN_SALES_VIEWS is not set.');
  const raw = await withConnection(async (pool) => {
    const read = async (kind: Kind) => (await pool.request().query(salesQuery(views, kind, since))).recordset as Raw[];
    // One connection, so one after another.
    return { target: await read('target'), sale: await read('sale'), member: await read('member') };
  });
  return cleanSales(raw);
}
