import { toLatinDigits, toPersianDigits } from './jalali.js';

// «صورت‌جلسات»: meetings, their minutes and the actions decided in them. A meeting is internal (between
// colleagues) or external (with another company, a customer or a contractor); each kind has its own numbers.
// Each meeting has its own secretary. The minutes go to the colleagues who were present for approval
// before they are final; only then do the actions reach the people responsible and the reminders start.

export const MEETING_KINDS = [
  { id: 'internal', label: 'داخلی' },
  { id: 'external', label: 'خارجی' },
] as const;
export type MeetingKind = (typeof MEETING_KINDS)[number]['id'];
export const meetingKindLabel = (kind: string) => MEETING_KINDS.find((k) => k.id === kind)?.label ?? kind;

export const MEETING_STATUSES = [
  { id: 'draft', label: 'پیش‌نویس', tone: 'bg-slate-100 text-slate-800' },
  { id: 'review', label: 'در انتظار تأیید حاضران', tone: 'bg-amber-100 text-amber-900' },
  { id: 'final', label: 'نهایی', tone: 'bg-emerald-100 text-emerald-900' },
  { id: 'cancelled', label: 'لغو شده', tone: 'bg-red-100 text-red-900' },
] as const;
export type MeetingStatus = (typeof MEETING_STATUSES)[number]['id'];
export const meetingStatus = (id: string) => MEETING_STATUSES.find((s) => s.id === id) ?? MEETING_STATUSES[0];

/** Who a person is in a meeting: there (or invited), or only told about its minutes («رونوشت»). */
export const MEETING_ROLES = ['attendee', 'informed'] as const;
export type MeetingRole = (typeof MEETING_ROLES)[number];

export const ATTENDANCE = [
  { id: 'present', label: 'حاضر' },
  { id: 'absent', label: 'غایب' },
  { id: 'excused', label: 'غایب با اطلاع' },
] as const;
export type Attendance = (typeof ATTENDANCE)[number]['id'];
export const attendanceLabel = (id: string) => ATTENDANCE.find((a) => a.id === id)?.label ?? id;

/** An attendee's answer to the minutes while they wait for approval. */
export type Approval = 'none' | 'pending' | 'approved' | 'commented';

/** Who an action is on: a colleague, a unit (its head answers) or someone outside (an internal follower answers). */
export const OWNER_KINDS = [
  { id: 'person', label: 'همکار' },
  { id: 'unit', label: 'واحد' },
  { id: 'external', label: 'طرف بیرونی' },
] as const;
export type OwnerKind = (typeof OWNER_KINDS)[number]['id'];

export const ACTION_STATUSES = [
  { id: 'open', label: 'باز', tone: 'bg-sky-100 text-sky-900' },
  { id: 'extension', label: 'منتظر تأیید تمدید', tone: 'bg-amber-100 text-amber-900' },
  { id: 'done', label: 'انجام شد', tone: 'bg-emerald-100 text-emerald-900' },
  { id: 'cancelled', label: 'لغو شد', tone: 'bg-slate-100 text-slate-700' },
  // An old action brought in from the Excel files and closed without follow-up.
  { id: 'archived', label: 'بایگانی (سابقه)', tone: 'bg-slate-100 text-slate-700' },
] as const;
export type ActionStatus = (typeof ACTION_STATUSES)[number]['id'];
export const actionStatus = (id: string) => ACTION_STATUSES.find((s) => s.id === id) ?? ACTION_STATUSES[0];
export const actionOpen = (status: string) => status === 'open' || status === 'extension';

export const ACTION_EVENT_LABELS: Record<string, string> = {
  done: 'انجام شد',
  not_done: 'انجام نشد',
  extension_requested: 'درخواست تمدید',
  extension_approved: 'تمدید تأیید شد',
  extension_rejected: 'تمدید رد شد',
  extended: 'تمدید شد',
  reopened: 'دوباره باز شد',
  changed: 'تغییر داده شد',
  cancelled: 'لغو شد',
  imported: 'از اکسل وارد شد',
  note: 'یادداشت پیشرفت',
};

export const MEETING_TITLE_MAX = 200;
export const MEETING_TEXT_MAX = 5000;
export const DECISION_MAX = 2000;
export const REASON_MAX = 500;
export const MEETING_PEOPLE_MAX = 60;
export const MEETING_ITEMS_MAX = 40;
export const DECISIONS_PER_ITEM_MAX = 40;
export const OWNERS_PER_DECISION_MAX = 10;
export const MEETING_FILES_MAX = 20;
/** A late step is only sent for actions whose date passed at most this many days ago (not years-old imports). */
export const LATE_WINDOW_DAYS = 30;

/** What the person in charge of the module can change; every number has a setting (Jafar: make things adjustable). */
export interface MeetingSettings {
  /** Days before the due date the person responsible is reminded (several allowed, e.g. [7, 2]). */
  remindBeforeDays: number[];
  /** Reminders go out from this hour (server local time). */
  remindHour: number;
  /** Days after the due date without an answer when the secretary is told as well. */
  secretaryAfterDays: number;
  /** Days after the due date without an answer when the responsible person's manager is told (0 = never). */
  managerAfterDays: number;
  /** New dates a person may set on their own; from the next one the secretary approves. */
  freeExtensions: number;
  /** Days the attendees have to approve the minutes; silence after that counts as approval. */
  approvalDays: number;
  /** A finished action needs a file or photo as evidence. */
  requireEvidence: boolean;
  /** Someone responsible for an action who was not in the meeting sees the whole minutes (not only their action). */
  ownersSeeMinutes: boolean;
  /** Numbers of new meetings: {yyyy} {yy} {y1} the Jalali year, {n} {n2} {n3} {n4} the running number. */
  internalNumberFormat: string;
  externalNumberFormat: string;
  /** Days an import can be taken back with one button. */
  importUndoDays: number;
  /** Notifications go by email too (when the portal has a mail server). */
  email: boolean;
  /** Scans and photos attached to a meeting are read on the server (Tesseract) so search finds their words. */
  ocr: boolean;
  /** Tesseract languages, e.g. «fas» or «fas+eng» (the language packs must be installed on the server). */
  ocrLanguages: string;
  /** Pages of one PDF that are read; the rest are not searched. */
  ocrMaxPages: number;
  /** Resolution the pages of a PDF are turned into pictures at (higher reads small print better, slower). */
  ocrDpi: number;
  /** Seconds one page may take before it is given up. */
  ocrPageTimeout: number;
}

export const DEFAULT_MEETING_SETTINGS: MeetingSettings = {
  remindBeforeDays: [2],
  remindHour: 8,
  secretaryAfterDays: 1,
  managerAfterDays: 3,
  freeExtensions: 1,
  approvalDays: 2,
  requireEvidence: false,
  ownersSeeMinutes: true,
  // As in the Excel files: internal 5001, 5002… (1405), external 1405-01, 1405-02…
  internalNumberFormat: '{y1}{n3}',
  externalNumberFormat: '{yyyy}-{n2}',
  importUndoDays: 7,
  email: false,
  ocr: true,
  // Persian alone reads Persian minutes best: with «eng» added, some Persian words come out as Latin letters.
  ocrLanguages: 'fas',
  ocrMaxPages: 20,
  ocrDpi: 300,
  ocrPageTimeout: 120,
};

const clampInt = (value: unknown, min: number, max: number, fallback: number) => {
  const n = typeof value === 'number' ? Math.round(value) : Number.NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

/** Stored settings over the defaults, with every number kept in a sane range. */
export function meetingSettings(stored: Partial<MeetingSettings> | null | undefined): MeetingSettings {
  const s = { ...DEFAULT_MEETING_SETTINGS, ...(stored ?? {}) };
  const before = Array.isArray(s.remindBeforeDays) ? s.remindBeforeDays : DEFAULT_MEETING_SETTINGS.remindBeforeDays;
  return {
    remindBeforeDays: [...new Set(before.map((d) => clampInt(d, 1, 60, 0)).filter((d) => d > 0))].sort((a, b) => b - a).slice(0, 5),
    remindHour: clampInt(s.remindHour, 0, 23, 8),
    secretaryAfterDays: clampInt(s.secretaryAfterDays, 0, 60, 1),
    managerAfterDays: clampInt(s.managerAfterDays, 0, 90, 3),
    freeExtensions: clampInt(s.freeExtensions, 0, 10, 1),
    approvalDays: clampInt(s.approvalDays, 0, 30, 2),
    requireEvidence: Boolean(s.requireEvidence),
    ownersSeeMinutes: Boolean(s.ownersSeeMinutes),
    internalNumberFormat: validFormat(s.internalNumberFormat) ? s.internalNumberFormat : DEFAULT_MEETING_SETTINGS.internalNumberFormat,
    externalNumberFormat: validFormat(s.externalNumberFormat) ? s.externalNumberFormat : DEFAULT_MEETING_SETTINGS.externalNumberFormat,
    importUndoDays: clampInt(s.importUndoDays, 1, 90, 7),
    email: Boolean(s.email),
    ocr: s.ocr === undefined ? DEFAULT_MEETING_SETTINGS.ocr : Boolean(s.ocr),
    ocrLanguages: validOcrLanguages(s.ocrLanguages) ? s.ocrLanguages : DEFAULT_MEETING_SETTINGS.ocrLanguages,
    ocrMaxPages: clampInt(s.ocrMaxPages, 1, 200, DEFAULT_MEETING_SETTINGS.ocrMaxPages),
    ocrDpi: clampInt(s.ocrDpi, 100, 600, DEFAULT_MEETING_SETTINGS.ocrDpi),
    ocrPageTimeout: clampInt(s.ocrPageTimeout, 10, 900, DEFAULT_MEETING_SETTINGS.ocrPageTimeout),
  };
}

/** «fas», «fas+eng»: names of Tesseract language packs joined by +. */
export const validOcrLanguages = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 60 && /^[a-z][a-z_]{1,19}(\+[a-z][a-z_]{1,19}){0,3}$/.test(value);

/** Where the reading of an attached file stands. */
export type FileTextStatus = 'pending' | 'running' | 'done' | 'empty' | 'failed' | 'skipped';
export const FILE_TEXT_STATUS_LABELS: Record<FileTextStatus, string> = {
  pending: 'در صف خواندن متن',
  running: 'در حال خواندن متن',
  done: 'متن خوانده شد',
  empty: 'متنی پیدا نشد',
  failed: 'خواندن متن ناموفق بود',
  skipped: 'متن خوانده نمی‌شود',
};
/** How the words were found: the PDF's own text layer, or read from the picture. */
export type FileTextSource = 'text' | 'ocr' | '';

const NUMBER_TOKENS = /\{(yyyy|yy|y1|n|n2|n3|n4)\}/g;
/** A number format must hold the running number and stay short. */
export const validFormat = (format: unknown): format is string =>
  typeof format === 'string' && format.length > 0 && format.length <= 30 && /\{n\d?\}/.test(format) && !/[{}]/.test(format.replace(NUMBER_TOKENS, ''));

/** «5001» for the first internal meeting of 1405 with the default format. */
export function formatMeetingNumber(format: string, year: number, seq: number) {
  const y = String(year);
  return format.replace(NUMBER_TOKENS, (_m, token: string) => {
    switch (token) {
      case 'yyyy': return y;
      case 'yy': return y.slice(-2);
      case 'y1': return y.slice(-1);
      case 'n': return String(seq);
      default: return String(seq).padStart(Number(token.slice(1)), '0');
    }
  });
}

export const shorten = (text: string, max = 60) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** «۲ روز» */
export const daysLabel = (n: number) => `${toPersianDigits(n)} روز`;

// ── Names in the Excel files ────────────────────────────────────────────────────────────────────────

const HONORIFICS = ['آقایان', 'آقای', 'آقا', 'خانم‌ها', 'خانم ها', 'خانمها', 'خانم', 'مهندس', 'دکتر', 'حاج آقا', 'حاج', 'سرکار', 'جناب'];

/** A name as it is compared: one spelling of ی and ک, no half-spaces, titles («آقای», «خانم», «مهندس») taken off. */
export function normalizePersonName(value: string) {
  let text = toLatinDigits(value)
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[\u200c\u200e\u200f]/g, ' ')
    .replace(/[()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  let changed = true;
  while (changed) {
    changed = false;
    for (const h of HONORIFICS) {
      if (text === h) return '';
      if (text.startsWith(`${h} `)) {
        text = text.slice(h.length + 1).trim();
        changed = true;
      }
    }
  }
  return text;
}

/** A cell that says nothing: «_», «-», «—». */
export const isBlankCell = (value: string) => /^[\s_\-—–.\\]*$/.test(value);

/**
 * Splits the «متولی» cell into the people or units named in it, and the internal follower when it says
 * «… پیگیری خانم بحری». «آقای تمیزکار و خانم خرسند» is two; «خانم ها خرسند و معروفی» is two as well.
 */
export function splitOwners(cell: string): { names: string[]; followers: string[] } {
  const text = cell.replace(/\\_/g, '_').replace(/\s+/g, ' ').trim();
  if (isBlankCell(text)) return { names: [], followers: [] };
  const followers: string[] = [];
  const main: string[] = [];
  for (const part of text.split(/[_،,/|]|\s-\s/)) {
    const p = part.trim();
    if (!p) continue;
    const follow = /^(?:با\s+)?(?:پیگیری|نظارت)\s+(.+)$/.exec(p) ?? /(.+?)\s+(?:با\s+)?(?:پیگیری|نظارت)\s+(.+)$/.exec(p);
    if (follow && follow.length === 2) followers.push(...splitAnd(follow[1]));
    else if (follow && follow.length === 3) {
      main.push(...splitAnd(follow[1]));
      followers.push(...splitAnd(follow[2]));
    } else main.push(...splitAnd(p));
  }
  const clean = (list: string[]) => [...new Set(list.map((n) => n.trim()).filter((n) => n && !isBlankCell(n)))];
  return { names: clean(main), followers: clean(followers) };
}

/** «آقای تمیزکار و خانم خرسند», and a shared title: «آقایان بوشهری، پاسیانی» / «خانم ها خرسند و معروفی». */
function splitAnd(text: string): string[] {
  const parts = text.split(/\s+و\s+/).map((p) => p.trim()).filter(Boolean);
  const plural = /^(آقایان|خانم‌ها|خانم ها|خانمها)\s+/.exec(parts[0] ?? '');
  return plural ? parts.map((p, i) => (i === 0 ? p : `${plural[1]} ${p}`)) : parts;
}

// ── Dates in the Excel files ────────────────────────────────────────────────────────────────────────

const MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
const pad = (n: number) => String(n).padStart(2, '0');

/**
 * A Jalali date written in a cell, read the way people wrote them in the files: «1405/01/10», «۱۴۰۵/۰۱/۱۰»,
 * «15 آبان», «حداکثر 30 فروردین», «10آبان», «پایان 1405», «1405/05/10_15». `year` fills in a missing year.
 * Gregorian dates and Excel serial numbers are turned to Jalali by `fromGregorian`. Returns null when
 * nothing in it is a date.
 */
export function parseCellDate(raw: string, year: number, fromGregorian: (y: number, m: number, d: number) => string): string | null {
  const text = toLatinDigits(raw).replace(/\\_/g, '_').replace(/ي/g, 'ی').trim();
  if (!text || isBlankCell(text)) return null;
  if (/^\d{4,5}(\.\d+)?$/.test(text)) {
    const serial = Number(text);
    if (serial > 20000 && serial < 80000) {
      const date = new Date(Math.round((serial - 25569) * 86_400_000));
      return fromGregorian(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
    }
  }
  const ymd = /(\d{4})\s*[/\-.]\s*(\d{1,2})\s*[/\-.]\s*(\d{1,2})/.exec(text);
  if (ymd) {
    const [y, m, d] = [Number(ymd[1]), Number(ymd[2]), Number(ymd[3])];
    if (y >= 1900) return fromGregorian(y, m, d);
    if (y >= 1300 && m >= 1 && m <= 12 && d >= 1 && d <= 31) return `${y}/${pad(m)}/${pad(d)}`;
    return null;
  }
  const yearEnd = /(?:پایان|آخر|انتهای)\s*(?:سال\s*)?(\d{4})/.exec(text);
  if (yearEnd) return `${yearEnd[1]}/12/29`;
  for (let i = 0; i < MONTHS.length; i++) {
    const day = new RegExp(`(\\d{1,2})\\s*${MONTHS[i]}(?:\\s*(?:ماه)?\\s*(\\d{4}))?`).exec(text);
    if (day) return `${day[2] ?? year}/${pad(i + 1)}/${pad(Math.min(31, Math.max(1, Number(day[1]))))}`;
    const end = new RegExp(`(?:پایان|آخر|انتهای)\\s*${MONTHS[i]}`).exec(text);
    if (end) return `${year}/${pad(i + 1)}/${i < 6 ? '31' : i < 11 ? '30' : '29'}`;
  }
  return null;
}

/** «انجام شد», «بله», «اتمام» in a status or result cell. */
export const saysDone = (value: string) => /انجام\s*شد|تکمیل|اتمام|^بله$|^done$|خاتمه/i.test(value.trim()) && !/انجام\s*نشد|نشده|خیر/.test(value);
/** «ندارد» in the «نیاز به پیگیری» cell. */
export const saysNoFollowUp = (value: string) => /ندارد|^خیر$|^نه$/.test(value.trim());
