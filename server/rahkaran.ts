import { and, desc, eq, gte, inArray, isNotNull, isNull, notInArray } from 'drizzle-orm';
import moment from 'moment-jalaali';
import mssql from 'mssql';
import { isValidJalaliDate, toLatinDigits, toPersianDigits } from '../shared/jalali.js';
import { ADMIN_ROLE_ID } from '../shared/permissions.js';
import { openWorkText } from '../shared/openWork.js';
import { BASELINE_DAYS, type RahkaranHold, type RahkaranSettings, rahkaranSettings } from '../shared/rahkaran.js';
import { audit, auditSystem } from './audit.js';
import type { Employee, SessionUser } from './auth.js';
import { phoneBookMatches } from './claim.js';
import { config } from './config.js';
import { db } from './db/index.js';
import { employees, rahkaranPeople, rahkaranSyncs, settings } from './db/schema.js';
import { broadcastChange } from './events.js';
import { HttpError } from './http.js';
import { normalizeLoginName } from './ldap.js';
import { createNotifications } from './notify.js';
import { openWorkOf } from './openWork.js';
import { forgetPushDevices } from './push.js';
import { idsWithPermission } from './roles.js';
import { fullName } from './serializers.js';
import { ensureSettings } from './settings.js';
import { clearUnitHead } from './unitHeads.js';

// The staff list of Rahkaran (the company's ERP) is read from a SQL Server view, with a read-only login
// that may only SELECT from that view. Each colleague is linked to their Rahkaran person by PartyID:
// the sync links them by Windows username (else e-mail) and a manager links the rest by hand.
// Rahkaran is the source of the name, hire date and personnel code; the birthday, mobile and e-mail
// only fill fields that are empty in the portal, since colleagues keep those current themselves.
// A linked colleague the view stops listing has left: after some days they are deactivated, unless the
// list looks incomplete (see reviewMissing).

/** One person of the view, cleaned: dates are Jalali 'YYYY/MM/DD' or ''. */
export interface RahkaranPerson {
  partyId: number;
  employeeCode: string;
  domainUserName: string;
  firstName: string;
  lastName: string;
  email: string;
  mobile: string;
  birthDate: string;
  hireDate: string;
}

/** The view's columns the portal reads, by the name the portal gives them. */
export const RAHKARAN_COLUMNS = {
  partyId: 'partyid',
  employeeCode: 'EmployeeCode',
  domainUserName: 'DomainUserName',
  firstName: 'firstname',
  lastName: 'lastname',
  email: 'email',
  mobile: 'mobile',
  birthDate: 'birthdate',
  hireDate: 'employmentdate',
} as const satisfies Record<keyof RahkaranPerson, string>;

/** Fields Rahkaran decides while a colleague is linked; they are not edited in the portal. */
export const RAHKARAN_OWNED = ['firstName', 'lastName', 'hireDate'] as const;
export type RahkaranOwnedField = (typeof RAHKARAN_OWNED)[number];

export const RAHKARAN_FIELD_LABELS: Record<RahkaranOwnedField, string> = {
  firstName: 'نام',
  lastName: 'نام خانوادگی',
  hireDate: 'تاریخ استخدام',
};

/** The name the audit log gives the daily sync. */
const SYNC_ACTOR = 'همگام‌سازی خودکار راهکاران';
/** Runs kept for the status page. */
const KEEP_SYNCS = 50;
/** A failed daily sync is tried again after this long, on the same day. */
const RETRY_MS = 60 * 60 * 1000;

export class RahkaranUnavailableError extends Error {}

export function isRahkaranEnabled() {
  return config.rahkaran !== null;
}

/** The fields Rahkaran decides for this colleague now: none while the connection is not set up. */
export function lockedFields(employee: Pick<Employee, 'rahkaranFields'>): RahkaranOwnedField[] {
  return isRahkaranEnabled() ? (employee.rahkaranFields as RahkaranOwnedField[]) : [];
}

function rahkaranConfig() {
  if (!config.rahkaran) throw new HttpError(400, 'اتصال به راهکاران روی این سرور تنظیم نشده است (RAHKARAN_SQL_SERVER در فایل .env).');
  return config.rahkaran;
}

/** `dbo.ViewName` as `[dbo].[ViewName]`; config.ts allows only letters, digits and _ in it. */
export function quoteViewName(view: string) {
  return view.split('.').map((part) => `[${part}]`).join('.');
}

/** Opens a connection for one job and closes it afterwards; any failure is a RahkaranUnavailableError. */
async function withConnection<T>(job: (pool: mssql.ConnectionPool) => Promise<T>): Promise<T> {
  const c = rahkaranConfig();
  const pool = new mssql.ConnectionPool({
    server: c.server,
    ...(c.port ? { port: c.port } : {}),
    database: c.database,
    user: c.user,
    password: c.password,
    connectionTimeout: c.timeoutMs,
    requestTimeout: c.timeoutMs * 4,
    pool: { min: 0, max: 1 },
    options: {
      encrypt: c.encrypt,
      trustServerCertificate: c.trustServerCertificate,
      ...(c.instance && !c.port ? { instanceName: c.instance } : {}),
      // Rahkaran's datetime columns hold plain dates; read as UTC they keep their calendar day.
      useUTC: true,
      appName: 'roya-portal',
    },
  });
  try {
    await pool.connect();
  } catch (err) {
    throw new RahkaranUnavailableError(`Connecting to SQL Server failed: ${(err as Error).message}`);
  }
  try {
    return await job(pool);
  } catch (err) {
    throw new RahkaranUnavailableError(`Reading the Rahkaran view failed: ${(err as Error).message}`);
  } finally {
    await pool.close().catch(() => undefined);
  }
}

/** The view's rows, with only the columns in RAHKARAN_COLUMNS (named as the portal names them). */
export async function readRahkaranRows(): Promise<Record<string, unknown>[]> {
  const view = quoteViewName(rahkaranConfig().view);
  const columns = Object.entries(RAHKARAN_COLUMNS).map(([as, column]) => `[${column}] AS [${as}]`).join(', ');
  return withConnection(async (pool) => (await pool.request().query(`SELECT ${columns} FROM ${view}`)).recordset);
}

/** Reads and cleans the staff of the view. Rows without a usable PartyID are left out. */
export async function fetchRahkaranPeople(): Promise<RahkaranPerson[]> {
  return toPeople(await readRahkaranRows());
}

/** Text as the portal writes it: one spelling of ی and ک, no direction marks, single spaces. */
export function cleanText(value: unknown) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/ي/g, 'ی')
    .replace(/ى/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[\u200e\u200f\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * A Rahkaran date as Jalali 'YYYY/MM/DD'. Empty values, placeholders such as 1900-01-01 and dates in
 * the future become '' so they never replace a real date in the portal.
 */
export function toJalaliDay(value: unknown, now = new Date()): string {
  if (value === null || value === undefined || value === '') return '';
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) return '';
  const day = moment.utc(date);
  if (day.year() < 1921 || date.getTime() > now.getTime()) return '';
  const jalali = day.format('jYYYY/jMM/jDD');
  return isValidJalaliDate(jalali) ? jalali : '';
}

function toPerson(row: Record<string, unknown>, now: Date): RahkaranPerson | null {
  const partyId = Number(row.partyId);
  if (!Number.isSafeInteger(partyId) || partyId <= 0 || partyId > 2_147_483_647) return null;
  const username = cleanText(row.domainUserName);
  return {
    partyId,
    employeeCode: toLatinDigits(cleanText(row.employeeCode)),
    domainUserName: username ? normalizeLoginName(username) : '',
    firstName: cleanText(row.firstName),
    lastName: cleanText(row.lastName),
    email: cleanText(row.email).replace(/\s/g, ''),
    mobile: toLatinDigits(cleanText(row.mobile)).replace(/\s/g, ''),
    birthDate: toJalaliDay(row.birthDate, now),
    hireDate: toJalaliDay(row.hireDate, now),
  };
}

/** Cleans the view's rows; a PartyID listed twice keeps its first row. */
export function toPeople(rows: Record<string, unknown>[], now = new Date()): RahkaranPerson[] {
  const seen = new Set<number>();
  const people: RahkaranPerson[] = [];
  for (const row of rows) {
    const person = toPerson(row, now);
    if (!person || seen.has(person.partyId)) continue;
    seen.add(person.partyId);
    people.push(person);
  }
  return people;
}

const lower = (value: string | null | undefined) => (value ?? '').trim().toLowerCase();

/** Values that occur exactly once, so a match by them is certain. */
function uniqueBy<T>(items: T[], key: (item: T) => string) {
  const counts = new Map<string, number>();
  for (const item of items) {
    const k = key(item);
    if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const map = new Map<string, T>();
  for (const item of items) {
    const k = key(item);
    if (k && counts.get(k) === 1) map.set(k, item);
  }
  return map;
}

/**
 * Pairs colleagues who are not linked yet with Rahkaran people nobody is linked to: by Windows
 * username, else by e-mail. Only certain matches count: a username or e-mail that two people share is
 * left for a manager.
 */
export function matchPeople(unlinked: Employee[], free: RahkaranPerson[]) {
  const byUsername = uniqueBy(free, (p) => p.domainUserName);
  const byEmail = uniqueBy(free, (p) => lower(p.email));
  const employeesByEmail = uniqueBy(unlinked, (e) => lower(e.email));
  const taken = new Set<number>();
  const pairs: { employee: Employee; person: RahkaranPerson; by: 'username' | 'email' }[] = [];
  for (const employee of unlinked) {
    let person = employee.username ? byUsername.get(lower(employee.username)) : undefined;
    let by: 'username' | 'email' = 'username';
    if (!person && employeesByEmail.get(lower(employee.email)) === employee) {
      person = byEmail.get(lower(employee.email));
      by = 'email';
    }
    if (!person || taken.has(person.partyId)) continue;
    taken.add(person.partyId);
    pairs.push({ employee, person, by });
  }
  return pairs;
}

/** What linking to (or refreshing from) this Rahkaran person changes on the colleague. */
export function rahkaranUpdate(employee: Employee, person: RahkaranPerson) {
  const set: Partial<Pick<Employee, RahkaranOwnedField | 'employeeCode' | 'rahkaranFields' | 'birthDate' | 'mobile' | 'email'>> = {};
  const owned = RAHKARAN_OWNED.filter((field) => person[field] !== '');
  for (const field of owned) if (employee[field] !== person[field]) set[field] = person[field];
  if (employee.employeeCode !== person.employeeCode) set.employeeCode = person.employeeCode;
  if (owned.join() !== employee.rahkaranFields.join()) set.rahkaranFields = [...owned];
  // Kept current by the colleague; Rahkaran only fills them in.
  if (!employee.birthDate && person.birthDate) set.birthDate = person.birthDate;
  if (!employee.mobile && person.mobile) set.mobile = person.mobile;
  if (!employee.email && person.email) set.email = person.email;
  return set;
}

/** Field names that changed, for the audit log; the personnel code and owned-field list are bookkeeping. */
const VISIBLE_CHANGES: Record<string, string> = {
  ...RAHKARAN_FIELD_LABELS,
  birthDate: 'تاریخ تولد',
  mobile: 'موبایل',
  email: 'ایمیل',
  employeeCode: 'کد پرسنلی',
};

export interface SyncCounts {
  /** People read from the view. */
  people: number;
  /** Colleagues linked by this run. */
  linked: number;
  /** Linked colleagues whose details changed. */
  updated: number;
  /** Colleagues linked in all, after the run. */
  linkedTotal: number;
  /** Active colleagues still without a Rahkaran person. */
  unlinkedEmployees: number;
  /** Rahkaran people nobody is linked to. */
  unlinkedPeople: number;
  /** Linked colleagues whose person the view no longer lists. */
  missing: number;
  /** Colleagues deactivated by this run because Rahkaran no longer lists them. */
  deactivated: number;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function currentSettings() {
  return rahkaranSettings((await ensureSettings()).rahkaran);
}

/** Changes what happens to colleagues Rahkaran no longer lists. */
export async function saveRahkaranSettings(actor: SessionUser, next: RahkaranSettings) {
  const before = await currentSettings();
  await db.update(settings).set({ rahkaran: next }).where(eq(settings.id, 'global'));
  // Switched on again later, everyone gets the full notice period from then.
  if (!next.autoDeactivate) await db.update(employees).set({ rahkaranMissingSince: null }).where(eq(employees.isActive, true));
  if (JSON.stringify(before) === JSON.stringify(next)) return;
  await audit(actor, {
    action: 'update',
    entity: 'settings',
    title: 'غیرفعال‌سازی خودکار با راهکاران',
    detail: next.autoDeactivate
      ? `روشن؛ مهلت ${toPersianDigits(next.graceDays)} روز، سقف ${toPersianDigits(next.maxPeople)} نفر، افت فهرست تا ${toPersianDigits(next.maxDropPercent)}٪`
      : 'خاموش',
  });
}

/** Calendar days between two moments (server local time). */
function daysBetween(from: Date, to: Date) {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.round((day(to) - day(from)) / 86_400_000);
}

type Listed = Pick<RahkaranPerson, 'partyId' | 'employeeCode' | 'domainUserName' | 'email'>;

/**
 * Tells whether Rahkaran still lists a colleague under another PartyID (their record was made anew):
 * someone nobody is linked to has their Windows username, personnel code or e-mail.
 */
function listedAnew(people: Listed[], linkedParties: Set<number>) {
  const free = people.filter((p) => !linkedParties.has(p.partyId));
  const usernames = new Set(free.map((p) => p.domainUserName).filter(Boolean));
  const codes = new Set(free.map((p) => p.employeeCode).filter(Boolean));
  const emails = new Set(free.map((p) => lower(p.email)).filter(Boolean));
  return (e: Pick<Employee, 'username' | 'employeeCode' | 'email'>) =>
    usernames.has(lower(e.username)) || codes.has(e.employeeCode) || emails.has(lower(e.email));
}

interface MissingReview {
  hold: RahkaranHold | null;
  /** Missing for the first time: their notice period starts. */
  noticed: Employee[];
  deactivated: Employee[];
  /** Deactivated by an earlier run and listed again; a manager decides whether they are back. */
  returned: Employee[];
}

/**
 * Follows the linked colleagues the view does not list, and deactivates those whose notice period is
 * over. Needs two readings on different days to agree, and does nothing when the list looks incomplete:
 * much shorter than lately, or too many colleagues missing at once. Portal admins, those a manager keeps
 * active and those listed under another PartyID are left alone.
 */
async function reviewMissing(tx: Tx, people: RahkaranPerson[], rules: RahkaranSettings, now: Date): Promise<MissingReview> {
  const linked = await tx.select().from(employees).where(isNotNull(employees.rahkaranPartyId));
  const listed = new Set(people.map((p) => p.partyId));
  const back = linked.filter((e) => listed.has(e.rahkaranPartyId!) && (e.rahkaranMissingSince || e.rahkaranDeactivatedAt || e.rahkaranKeepActive));
  if (back.length > 0) {
    await tx
      .update(employees)
      .set({ rahkaranMissingSince: null, rahkaranDeactivatedAt: null, rahkaranKeepActive: false })
      .where(inArray(employees.id, back.map((e) => e.id)));
  }
  const review: MissingReview = { hold: null, noticed: [], deactivated: [], returned: back.filter((e) => !e.isActive && e.rahkaranDeactivatedAt) };
  if (!rules.autoDeactivate) return review;

  const since = new Date(now.getTime() - BASELINE_DAYS * 86_400_000);
  const recent = await tx.select({ counts: rahkaranSyncs.counts }).from(rahkaranSyncs).where(and(eq(rahkaranSyncs.ok, true), gte(rahkaranSyncs.startedAt, since)));
  const longest = Math.max(0, ...recent.map((r) => r.counts.people ?? 0));
  const anew = listedAnew(people, new Set(linked.map((e) => e.rahkaranPartyId!)));
  const missing = linked.filter((e) => e.isActive && !listed.has(e.rahkaranPartyId!) && !e.rahkaranKeepActive && e.role !== ADMIN_ROLE_ID && !anew(e));
  if (people.length < longest * (1 - rules.maxDropPercent / 100)) review.hold = 'shorter';
  else if (missing.length > rules.maxPeople) review.hold = 'many';
  if (review.hold) return review;

  for (const employee of missing) {
    // Whatever a manager changed meanwhile (kept active, linked anew, deactivated) wins.
    const unchanged = and(
      eq(employees.id, employee.id),
      eq(employees.isActive, true),
      eq(employees.rahkaranKeepActive, false),
      eq(employees.rahkaranPartyId, employee.rahkaranPartyId!),
    );
    if (!employee.rahkaranMissingSince) {
      const [row] = await tx.update(employees).set({ rahkaranMissingSince: now }).where(unchanged).returning();
      if (row) review.noticed.push(row);
    } else if (daysBetween(employee.rahkaranMissingSince, now) >= rules.graceDays) {
      const [row] = await tx.update(employees).set({ isActive: false, rahkaranDeactivatedAt: now }).where(unchanged).returning();
      if (row) review.deactivated.push(row);
    }
  }
  return review;
}

const HOLD_TEXT: Record<RahkaranHold, string> = {
  shorter: 'فهرستی که از راهکاران خوانده شد خیلی کوتاه‌تر از روزهای قبل بود',
  many: 'تعداد زیادی از همکاران یک‌باره در فهرست راهکاران نبودند',
};

/** Ends what a deactivated colleague had, and tells those who manage staff what the run found. */
async function followUpMissing(actor: SessionUser | null, review: MissingReview, rules: RahkaranSettings, wasHeld: boolean) {
  const leftOpen: string[] = [];
  for (const employee of review.deactivated) {
    await forgetPushDevices(employee.id);
    // Read before the unit loses its head. Nobody is here to ask for a successor, so whoever manages staff is told.
    const { items } = await openWorkOf(employee);
    if (items.length > 0) leftOpen.push(`${fullName(employee)}: ${openWorkText(items, toPersianDigits)}`);
    await clearUnitHead(actor ?? SYNC_ACTOR, employee.id);
    // The rule did this, whoever pressed the button.
    await auditSystem(SYNC_ACTOR, {
      action: 'update',
      entity: 'employee',
      id: employee.id,
      title: fullName(employee),
      detail: `غیرفعال شد، چون ${toPersianDigits(daysBetween(employee.rahkaranMissingSince!, employee.rahkaranDeactivatedAt!))} روز در فهرست راهکاران نبود`,
    });
  }
  const parts = [
    review.deactivated.length > 0 ? `غیرفعال شد: ${nameList(review.deactivated)}.` : '',
    leftOpen.length > 0 ? `نقش یا کار باز مانده و جانشین می‌خواهد. ${leftOpen.join('؛ ')}. در «ویرایش پروفایل» همان همکار، جانشین را تعیین کنید.` : '',
    review.noticed.length > 0
      ? `دیگر در فهرست راهکاران نیست و اگر برنگردد ${toPersianDigits(rules.graceDays)} روز دیگر غیرفعال می‌شود: ${nameList(review.noticed)}. اگر باید فعال بماند، در «راهکاران» گزینهٔ «فعال بماند» را بزنید.`
      : '',
    review.returned.length > 0 ? `دوباره در فهرست راهکاران است ولی حسابش غیرفعال مانده: ${nameList(review.returned)}. اگر برگشته، فعالش کنید.` : '',
    // Said once, not every day the list stays like that.
    review.hold && !wasHeld ? `${HOLD_TEXT[review.hold]}؛ برای احتیاط کسی غیرفعال نشد. فهرست را در «راهکاران» بررسی کنید.` : '',
  ].filter(Boolean);
  if (parts.length === 0) return;
  await createNotifications(await idsWithPermission('users.manage'), {
    title: 'کارکنان و راهکاران',
    message: parts.join('\n'),
    type: 'system',
    linkTab: 'people',
  });
}

const nameList = (list: Employee[]) =>
  list.slice(0, 15).map(fullName).join('، ') + (list.length > 15 ? ` و ${toPersianDigits(list.length - 15)} نفر دیگر` : '');

/** Keeps a colleague active although Rahkaran does not list them, or lets the rule apply to them again. */
export async function keepActive(actor: SessionUser, employeeId: string, keep: boolean) {
  const [row] = await db
    .update(employees)
    // Either way a later notice period starts from the beginning.
    .set({ rahkaranKeepActive: keep, rahkaranMissingSince: null })
    .where(and(eq(employees.id, employeeId), eq(employees.isActive, true), isNotNull(employees.rahkaranPartyId)))
    .returning();
  if (!row) throw new HttpError(404, 'همکار فعالی که به راهکاران وصل باشد پیدا نشد.');
  await audit(actor, {
    action: 'update',
    entity: 'employee',
    id: row.id,
    title: fullName(row),
    detail: keep ? 'با اینکه در فهرست راهکاران نیست، فعال می‌ماند' : 'اگر در فهرست راهکاران نباشد، خودکار غیرفعال می‌شود',
  });
}

let running: Promise<SyncCounts> | null = null;

/**
 * Reads the view and brings the portal up to date: links who can be linked, then refreshes every
 * linked colleague. `actor` is who pressed «همگام‌سازی الان», null for the daily run. One run at a time.
 */
export function syncRahkaran(actor: SessionUser | null, read: () => Promise<RahkaranPerson[]> = fetchRahkaranPeople) {
  if (running) throw new HttpError(409, 'همگام‌سازی با راهکاران همین حالا در جریان است؛ چند لحظه بعد نتیجه را ببینید.');
  running = runSync(actor, read).finally(() => {
    running = null;
  });
  return running;
}

async function runSync(actor: SessionUser | null, read: () => Promise<RahkaranPerson[]>): Promise<SyncCounts> {
  const startedAt = new Date();
  let people: RahkaranPerson[];
  try {
    people = await read();
    // Staff do not all leave at once: an empty view is a fault, and the last list stays.
    if (people.length === 0) throw new RahkaranUnavailableError('The Rahkaran view returned no people.');
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await recordRun(actor, startedAt, false, message, {});
    throw err;
  }

  const rules = await currentSettings();
  const [previous] = await db.select({ hold: rahkaranSyncs.hold }).from(rahkaranSyncs).where(eq(rahkaranSyncs.ok, true)).orderBy(desc(rahkaranSyncs.id)).limit(1);
  const { counts, linked, updated, review } = await db.transaction(async (tx) => {
    // The snapshot is replaced as a whole, so someone who left Rahkaran's list is no longer offered.
    await tx.delete(rahkaranPeople);
    for (let i = 0; i < people.length; i += 500) {
      await tx.insert(rahkaranPeople).values(people.slice(i, i + 500).map((p) => ({ ...p, syncedAt: startedAt })));
    }
    const all = await tx.select().from(employees);
    const byParty = new Map(people.map((p) => [p.partyId, p]));
    const linkedParties = new Set(all.flatMap((e) => (e.rahkaranPartyId !== null ? [e.rahkaranPartyId] : [])));
    const pairs = matchPeople(
      all.filter((e) => e.rahkaranPartyId === null),
      people.filter((p) => !linkedParties.has(p.partyId)),
    );
    const newly = new Map(pairs.map((p) => [p.employee.id, p.person]));

    const linked: Employee[] = [];
    const updated: { employee: Employee; fields: string[] }[] = [];
    for (const employee of all) {
      const person = employee.rahkaranPartyId !== null ? byParty.get(employee.rahkaranPartyId) : newly.get(employee.id);
      if (!person) continue;
      const set = rahkaranUpdate(employee, person);
      const isNew = employee.rahkaranPartyId === null;
      if (!isNew && Object.keys(set).length === 0) continue;
      const [row] = await tx
        .update(employees)
        .set({ ...set, ...(isNew ? { rahkaranPartyId: person.partyId } : {}) })
        // Someone linked by hand meanwhile keeps that link.
        .where(isNew ? and(eq(employees.id, employee.id), isNull(employees.rahkaranPartyId)) : eq(employees.id, employee.id))
        .returning();
      if (!row) continue;
      if (isNew) linked.push(row);
      const fields = Object.keys(set).filter((k) => VISIBLE_CHANGES[k] && k !== 'employeeCode');
      if (!isNew && fields.length > 0) updated.push({ employee: row, fields });
    }

    const review = await reviewMissing(tx, people, rules, startedAt);
    const after = await tx.select({ id: employees.id, partyId: employees.rahkaranPartyId, isActive: employees.isActive }).from(employees);
    const nowLinked = new Set(after.flatMap((e) => (e.partyId !== null ? [e.partyId] : [])));
    const counts: SyncCounts = {
      people: people.length,
      linked: linked.length,
      updated: updated.length,
      linkedTotal: nowLinked.size,
      unlinkedEmployees: after.filter((e) => e.isActive && e.partyId === null).length,
      unlinkedPeople: people.filter((p) => !nowLinked.has(p.partyId)).length,
      missing: after.filter((e) => e.partyId !== null && !byParty.has(e.partyId)).length,
      deactivated: review.deactivated.length,
    };
    return { counts, linked, updated, review };
  });

  await recordRun(actor, startedAt, true, '', counts, review.hold);
  await followUpMissing(actor, review, rules, Boolean(previous?.hold));
  if (linked.length > 0 || updated.length > 0) {
    const detail = [
      linked.length > 0 ? `${toPersianDigits(linked.length)} نفر به راهکاران وصل شد: ${nameList(linked)}` : '',
      updated.length > 0 ? `${toPersianDigits(updated.length)} نفر به‌روز شد: ${nameList(updated.map((u) => u.employee))}` : '',
    ].filter(Boolean).join('؛ ');
    const entry = { action: 'update' as const, entity: 'employee' as const, title: 'همگام‌سازی با راهکاران', detail };
    if (actor) await audit(actor, entry);
    else await auditSystem(SYNC_ACTOR, entry);
  }
  if (linked.length > 0 || updated.length > 0 || review.deactivated.length > 0) broadcastChange('employees');
  return counts;
}

async function recordRun(actor: SessionUser | null, startedAt: Date, ok: boolean, error: string, counts: Partial<SyncCounts>, hold: RahkaranHold | null = null) {
  try {
    await db.insert(rahkaranSyncs).values({ startedAt, actorId: actor?.id ?? null, ok, error: error.slice(0, 1000), counts, hold });
    const old = await db.select({ id: rahkaranSyncs.id }).from(rahkaranSyncs).orderBy(desc(rahkaranSyncs.id)).offset(KEEP_SYNCS);
    if (old.length > 0) await db.delete(rahkaranSyncs).where(inArray(rahkaranSyncs.id, old.map((r) => r.id)));
  } catch (err) {
    console.error('Could not record the Rahkaran sync:', err);
  }
}

const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/**
 * The daily sync, from RAHKARAN_SYNC_HOUR on: once a day, and again an hour after a failure.
 * Called every minute by the scheduler; returns whether it ran.
 */
export async function processRahkaranSync(now = new Date()) {
  const c = config.rahkaran;
  if (!c || running || now.getHours() < c.syncHour) return false;
  const [last] = await db
    .select({ startedAt: rahkaranSyncs.startedAt, ok: rahkaranSyncs.ok })
    .from(rahkaranSyncs)
    .where(isNull(rahkaranSyncs.actorId))
    .orderBy(desc(rahkaranSyncs.startedAt))
    .limit(1);
  if (last && sameDay(last.startedAt, now) && (last.ok || now.getTime() - last.startedAt.getTime() < RETRY_MS)) return false;
  try {
    await syncRahkaran(null);
  } catch (err) {
    console.error('Rahkaran sync failed:', err instanceof Error ? err.message : err);
  }
  return true;
}

/** Someone just linked or unlinked is not followed as missing. */
const NOT_MISSING = { rahkaranMissingSince: null, rahkaranDeactivatedAt: null, rahkaranKeepActive: false };

/** Links a colleague to a Rahkaran person of the last sync (null unlinks) and takes over their details. */
export async function linkEmployee(actor: SessionUser, employeeId: string, partyId: number | null) {
  const [employee] = await db.select().from(employees).where(eq(employees.id, employeeId));
  if (!employee) throw new HttpError(404, 'همکار پیدا نشد.');

  if (partyId === null) {
    if (employee.rahkaranPartyId === null) return employee;
    const [row] = await db
      .update(employees)
      .set({ rahkaranPartyId: null, employeeCode: '', rahkaranFields: [], ...NOT_MISSING })
      .where(eq(employees.id, employee.id))
      .returning();
    await audit(actor, { action: 'update', entity: 'employee', id: row.id, title: fullName(row), detail: 'ارتباط با راهکاران برداشته شد' });
    broadcastChange('employees');
    return row;
  }

  const [person] = await db.select().from(rahkaranPeople).where(eq(rahkaranPeople.partyId, partyId));
  if (!person) throw new HttpError(404, 'این شخص در آخرین همگام‌سازی راهکاران نبود؛ یک بار «همگام‌سازی الان» را بزنید.');
  const [holder] = await db.select().from(employees).where(eq(employees.rahkaranPartyId, partyId));
  if (holder && holder.id !== employee.id) throw new HttpError(409, `این شخص راهکاران به ${fullName(holder)} وصل است.`);

  const set = rahkaranUpdate(employee, person);
  const [row] = await db
    .update(employees)
    .set({ ...set, rahkaranPartyId: partyId, ...NOT_MISSING })
    .where(eq(employees.id, employee.id))
    .returning()
    .catch((err) => {
      // Someone else was linked to the same person a moment ago.
      if ((err as { code?: string }).code === '23505') throw new HttpError(409, 'این شخص راهکاران همین حالا به همکار دیگری وصل شد.');
      throw err;
    });
  const code = person.employeeCode ? ` (کد پرسنلی ${toPersianDigits(person.employeeCode)})` : '';
  await audit(actor, { action: 'update', entity: 'employee', id: row.id, title: fullName(row), detail: `به ${person.firstName} ${person.lastName}${code} در راهکاران وصل شد` });
  broadcastChange('employees');
  return row;
}

/**
 * Links a colleague who has just signed in with AD for the first time to the Rahkaran person with their
 * Windows username, so their name comes from Rahkaran at once instead of after the next daily sync.
 * Left to the sync (or a manager) when the person is already linked, the username is not certain, or
 * the phone book has an entry with that name: the first-sign-in form then asks whether that entry is them.
 * Never fails the sign-in.
 */
export async function linkAtFirstSignIn(employee: Employee): Promise<Employee> {
  if (!isRahkaranEnabled() || employee.rahkaranPartyId !== null || !employee.username) return employee;
  try {
    const found = await db.select().from(rahkaranPeople).where(eq(rahkaranPeople.domainUserName, lower(employee.username)));
    if (found.length !== 1) return employee;
    const [person] = found;
    const [holder] = await db.select({ id: employees.id }).from(employees).where(eq(employees.rahkaranPartyId, person.partyId));
    if (holder) return employee;
    if ((await phoneBookMatches(person.firstName, person.lastName)).length > 0) return employee;

    const [row] = await db
      .update(employees)
      .set({ ...rahkaranUpdate(employee, person), rahkaranPartyId: person.partyId })
      .where(and(eq(employees.id, employee.id), isNull(employees.rahkaranPartyId)))
      .returning();
    if (!row) return employee;
    const code = person.employeeCode ? ` (کد پرسنلی ${toPersianDigits(person.employeeCode)})` : '';
    await auditSystem(SYNC_ACTOR, {
      action: 'update',
      entity: 'employee',
      id: row.id,
      title: fullName(row),
      detail: `در اولین ورود با اکتیو دایرکتوری (${row.username}) به ${person.firstName} ${person.lastName}${code} در راهکاران وصل شد`,
    });
    broadcastChange('employees');
    return row;
  } catch (err) {
    // E.g. someone linked the same person a moment ago; the sync tries again tonight.
    console.error('Linking to Rahkaran at first sign-in failed:', err instanceof Error ? err.message : err);
    return employee;
  }
}

/** What managers see on the Rahkaran panel. */
export async function rahkaranStatus() {
  const enabled = isRahkaranEnabled();
  const runs = await db.select().from(rahkaranSyncs).orderBy(desc(rahkaranSyncs.startedAt)).limit(1);
  const [lastOk] = await db
    .select({ startedAt: rahkaranSyncs.startedAt })
    .from(rahkaranSyncs)
    .where(eq(rahkaranSyncs.ok, true))
    .orderBy(desc(rahkaranSyncs.startedAt))
    .limit(1);
  const linkedRows = await db
    .select()
    .from(employees)
    .where(isNotNull(employees.rahkaranPartyId));
  const linkedParties = linkedRows.map((r) => r.rahkaranPartyId!);
  const freePeople = await db
    .select({
      partyId: rahkaranPeople.partyId,
      employeeCode: rahkaranPeople.employeeCode,
      firstName: rahkaranPeople.firstName,
      lastName: rahkaranPeople.lastName,
      domainUserName: rahkaranPeople.domainUserName,
      email: rahkaranPeople.email,
    })
    .from(rahkaranPeople)
    .where(linkedParties.length > 0 ? notInArray(rahkaranPeople.partyId, linkedParties) : undefined)
    .orderBy(rahkaranPeople.lastName, rahkaranPeople.firstName);
  const listed = new Set(
    (await db.select({ partyId: rahkaranPeople.partyId }).from(rahkaranPeople)).map((r) => r.partyId),
  );
  const unlinked = await db
    .select({ id: employees.id, firstName: employees.firstName, lastName: employees.lastName, username: employees.username, department: employees.department })
    .from(employees)
    .where(and(isNull(employees.rahkaranPartyId), eq(employees.isActive, true)))
    .orderBy(employees.firstName, employees.lastName);
  const last = runs[0];
  const rules = await currentSettings();
  const anew = listedAnew(freePeople, new Set());
  /** What becomes of a colleague Rahkaran does not list. */
  const outlook = (e: Employee) => {
    if (!e.isActive) return e.rahkaranDeactivatedAt ? ('deactivated' as const) : ('inactive' as const);
    if (e.role === ADMIN_ROLE_ID) return 'admin' as const;
    if (e.rahkaranKeepActive) return 'kept' as const;
    if (anew(e)) return 'anew' as const;
    return rules.autoDeactivate && e.rahkaranMissingSince ? ('leaving' as const) : ('waiting' as const);
  };
  return {
    enabled,
    view: enabled ? config.rahkaran!.view : '',
    syncHour: enabled ? config.rahkaran!.syncHour : null,
    lastRun: last ? { at: last.startedAt.toISOString(), ok: last.ok, error: last.error, counts: last.counts, hold: last.hold, manual: last.actorId !== null } : null,
    lastSuccessAt: lastOk?.startedAt.toISOString() ?? null,
    settings: rules,
    linkedCount: linkedRows.length,
    unlinkedEmployees: unlinked.map((e) => ({ id: e.id, name: fullName(e), username: e.username ?? '', department: e.department })),
    unlinkedPeople: freePeople.map((p) => ({ partyId: p.partyId, employeeCode: p.employeeCode, name: `${p.firstName} ${p.lastName}`.trim(), domainUserName: p.domainUserName })),
    // Only meaningful once a sync has read the view.
    missing:
      listed.size === 0
        ? []
        : linkedRows
            .filter((r) => !listed.has(r.rahkaranPartyId!))
            .map((r) => ({
              id: r.id,
              name: fullName(r),
              partyId: r.rahkaranPartyId!,
              isActive: r.isActive,
              outlook: outlook(r),
              /** Days left before the sync deactivates them; null when it will not. */
              daysLeft: outlook(r) === 'leaving' ? Math.max(0, rules.graceDays - daysBetween(r.rahkaranMissingSince!, new Date())) : null,
              deactivatedAt: r.rahkaranDeactivatedAt?.toISOString() ?? null,
            })),
  };
}

/**
 * `node server-dist/index.cjs rahkaran-test` checks the settings in .env without starting the portal:
 * connects, reads the view, and tells how many colleagues the sync would link. Prints no personal data.
 */
export async function describeRahkaran() {
  const c = rahkaranConfig();
  const rows = await readRahkaranRows();
  const people = toPeople(rows);
  const all = await db.select().from(employees);
  const linkedParties = new Set(all.flatMap((e) => (e.rahkaranPartyId !== null ? [e.rahkaranPartyId] : [])));
  const pairs = matchPeople(
    all.filter((e) => e.rahkaranPartyId === null),
    people.filter((p) => !linkedParties.has(p.partyId)),
  );
  const count = (pick: (p: RahkaranPerson) => string) => people.filter((p) => pick(p) !== '').length;
  return {
    server: c.instance && !c.port ? `${c.server}\\${c.instance}` : `${c.server}${c.port ? `,${c.port}` : ''}`,
    database: c.database,
    view: c.view,
    rows: rows.length,
    people: people.length,
    rowsWithoutPartyId: rows.length - people.length,
    withWindowsUsername: count((p) => p.domainUserName),
    withEmail: count((p) => p.email),
    withBirthDate: count((p) => p.birthDate),
    withHireDate: count((p) => p.hireDate),
    portalColleagues: all.length,
    alreadyLinked: linkedParties.size,
    wouldLinkByUsername: pairs.filter((p) => p.by === 'username').length,
    wouldLinkByEmail: pairs.filter((p) => p.by === 'email').length,
  };
}
