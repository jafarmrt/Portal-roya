import { jalaliDaysInMonth, jalaliToDate, toLatinDigits, toPersianDigits } from './jalali.js';
import { addJalaliDays } from './todos.js';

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

/** An invited attendee's answer to the invitation: coming or not. */
export type Rsvp = 'none' | 'yes' | 'no';

/** How often the meetings of a series («کمیته») are held; the next date is suggested from it. */
export const SERIES_RECURRENCES = [
  { id: 'none', label: 'بدون دورهٔ ثابت', days: 0 },
  { id: 'weekly', label: 'هفتگی', days: 7 },
  { id: 'biweekly', label: 'دو هفته یک بار', days: 14 },
  { id: 'monthly', label: 'ماهانه', days: 0 },
] as const;
export type SeriesRecurrence = (typeof SERIES_RECURRENCES)[number]['id'];
export const recurrenceLabel = (id: string) => SERIES_RECURRENCES.find((r) => r.id === id)?.label ?? id;

/** The suggested date of a series' next meeting: a week, two weeks or the same day of the next Jalali month. */
export function nextSeriesDate(last: string, recurrence: string) {
  const r = SERIES_RECURRENCES.find((x) => x.id === recurrence);
  if (!r || r.id === 'none') return null;
  if (r.days > 0) return addJalaliDays(last, r.days);
  const [y, m, d] = last.split('/').map(Number);
  if (!y || !m || !d) return null;
  const ny = m === 12 ? y + 1 : y;
  const nm = m === 12 ? 1 : m + 1;
  const max = nm <= 6 ? 31 : nm <= 11 ? 30 : 29;
  return `${ny}/${String(nm).padStart(2, '0')}/${String(Math.min(d, max)).padStart(2, '0')}`;
}

export const SERIES_MEMBERS_MAX = 60;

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

// ── The big screen of the meeting room ──────────────────────────────────────────────────────────────
// The TV in the meeting room opens the portal at #screen like the special event's big screen: it shows a
// 4-digit code, the secretary types it in the meeting, and from then on the screen only reads that meeting.

export const MEETING_SCREEN_SCENES = [
  { id: 'agenda', label: 'دستور جلسه', hint: 'موضوع‌های جلسه؛ موضوعِ در حال بحث پررنگ است.' },
  { id: 'topic', label: 'موضوع در حال بحث', hint: 'یک موضوع، بزرگ، با مصوبه‌هایش.' },
  { id: 'actions', label: 'اقدام‌های این جلسه', hint: 'مصوبه‌های نیازمند پیگیری، مسئول و موعد.' },
  { id: 'followup', label: 'پیگیری جلسه‌های قبل', hint: 'اقدام‌های بازِ جلسه‌های پیشین؛ دیرکردها قرمز.' },
  { id: 'auto', label: 'خودکار', hint: 'دستور جلسه، اقدام‌ها و پیگیری‌ها به نوبت.' },
] as const;
export type MeetingScreenScene = (typeof MEETING_SCREEN_SCENES)[number]['id'];

export interface MeetingScreenState {
  scene: MeetingScreenScene;
  /** The topic being discussed now (highlighted on «دستور جلسه», shown on «موضوع در حال بحث»). */
  itemId: string | null;
  /** Grows on every change, so the screen knows the remote moved. */
  version: number;
}
export const DEFAULT_MEETING_SCREEN: MeetingScreenState = { scene: 'agenda', itemId: null, version: 0 };

/** Which earlier open actions the screen lists: none, those of earlier meetings of the same series, or every open action of the people present. */
export const SCREEN_FOLLOW_UPS = [
  { id: 'none', label: 'هیچ' },
  { id: 'series', label: 'جلسه‌های قبلیِ همان سری (یا هم‌عنوان)' },
  { id: 'attendees', label: 'اقدام‌های بازِ حاضران این جلسه' },
] as const;
export type ScreenFollowUp = (typeof SCREEN_FOLLOW_UPS)[number]['id'];
/** Earlier open actions on one screen at most. */
export const SCREEN_FOLLOW_UP_MAX = 80;

/**
 * The title that ties a meeting to its series: «جلسه هفتگی فروش ۱۲» and «جلسهٔ هفتگی فروش - ۱۳» are one
 * series. Digits, dates, punctuation and «شماره» are dropped; ی/ک, ه/ۀ and half-spaces are one spelling.
 */
export function meetingSeriesKey(title: string) {
  return toLatinDigits(title)
    .toLowerCase()
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[ۀة]/g, 'ه')
    .replace(/\s?[\u064B-\u065F\u0670\u0654]/g, '')
    .replace(/[\u200c\u200e\u200f]/g, ' ')
    .replace(/\d+/g, ' ')
    .replace(/[^\p{L}\s]/gu, ' ')
    .replace(/(^|\s)(شماره|نوبت|ش)(?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The page a long list is on after `elapsedSec` seconds, when each page stays `rotateSec`. */
export function screenPage(count: number, perPage: number, elapsedSec: number, rotateSec: number) {
  const pages = Math.max(1, Math.ceil(count / Math.max(1, perPage)));
  return { page: Math.floor(Math.max(0, elapsedSec) / Math.max(1, rotateSec)) % pages, pages };
}

export const MEETING_TITLE_MAX = 200;
export const MEETING_TEXT_MAX = 5000;
export const DECISION_MAX = 2000;
export const REASON_MAX = 500;
export const MEETING_PEOPLE_MAX = 60;
export const MEETING_ITEMS_MAX = 40;
export const DECISIONS_PER_ITEM_MAX = 40;
export const OWNERS_PER_DECISION_MAX = 10;
export const MEETING_FILES_MAX = 20;
/** Where the files of «صورت‌جلسات» are uploaded and served from; they are kept privately, never under /uploads. */
export const MEETING_FILES_ENDPOINT = '/api/meetings/files';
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
  /** Days late reminders keep going after the due date (the secretary and the manager included). */
  lateWindowDays: number;
  /** Minutes made final (or imported to be followed) with an action already past due: its new due date is today plus this. */
  lateFinalizeDays: number;
  /** New dates a person may set on their own; from the next one the secretary approves. */
  freeExtensions: number;
  /** The secretary is reminded every day of new dates waiting for their approval. */
  extensionReminders: boolean;
  /** Days a new date may wait before the chair is told as well (0 = never). */
  extensionEscalateDays: number;
  /** Days the attendees have to approve the minutes; silence after that counts as approval. */
  approvalDays: number;
  /** A finished action needs a file or photo as evidence. */
  requireEvidence: boolean;
  /** Someone responsible for an action who was not in the meeting sees the whole minutes (not only their action). */
  ownersSeeMinutes: boolean;
  /** Numbers of new meetings: {yyyy} {yy} {y1} the Jalali year, {n} {n2} {n3} {n4} the running number. */
  internalNumberFormat: string;
  externalNumberFormat: string;
  /** Each branch (the meeting's «محل برگزاری») runs its own numbers, as the old Excel sheets did; otherwise one run for all. */
  numberPerBranch: boolean;
  /** Days an import can be taken back with one button. */
  importUndoDays: number;
  /** No reminders on a Friday or holiday: they go out on the next working day. */
  skipHolidays: boolean;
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
  /** Words read with less confidence than this (0 to 100) are left out. */
  ocrMinConfidence: number;
  /** Percent of a page's words that must be read with certainty; below it the page is taken for handwriting and left out. */
  ocrMinSure: number;
  /** The weekly digest of open and late actions. */
  digestEnabled: boolean;
  /** The day it goes out: 0 Saturday … 6 Friday (the Iranian week). */
  digestWeekday: number;
  /** From this hour (server local time). */
  digestHour: number;
  /** Who receives it: secretaries (their meetings' actions), managers (their people's), the person in charge (everything). */
  digestSecretaries: boolean;
  digestManagers: boolean;
  digestAdmins: boolean;
  /** «Due soon» in the digest and the reports: due within this many days. */
  dueSoonDays: number;
  /** Days before an invited meeting when its attendees are reminded (0 = no reminder). */
  meetingReminderDays: number;
  /** How long a meeting without an end is taken to last, when clashes are looked for. */
  assumedMinutes: number;
  /** Earlier meetings of a series whose open actions are brought into the next one ("follow-up of the last meetings"); 0 = all. */
  carryOverMeetings: number;
  /** The big screen of the meeting room: which earlier open actions it lists under «پیگیری جلسه‌های قبل». */
  screenFollowUp: ScreenFollowUp;
  /** Seconds each page (and each scene in «خودکار») stays on the big screen before the next. */
  screenRotateSeconds: number;
  /** Rows of actions on one page of the big screen. */
  screenRowsPerPage: number;
  /** The big screen shows who is responsible for each action. */
  screenShowOwners: boolean;
  /** Hours a paired big screen keeps showing the meeting before it asks for a new code. */
  screenHours: number;
}

export const DEFAULT_MEETING_SETTINGS: MeetingSettings = {
  remindBeforeDays: [2],
  remindHour: 8,
  secretaryAfterDays: 1,
  managerAfterDays: 3,
  lateWindowDays: 30,
  lateFinalizeDays: 7,
  freeExtensions: 1,
  extensionReminders: true,
  extensionEscalateDays: 3,
  approvalDays: 2,
  requireEvidence: false,
  ownersSeeMinutes: true,
  // As in the Excel files: internal 5001, 5002… (1405), external 1405-01, 1405-02…
  internalNumberFormat: '{y1}{n3}',
  externalNumberFormat: '{yyyy}-{n2}',
  numberPerBranch: false,
  importUndoDays: 7,
  skipHolidays: true,
  email: false,
  ocr: true,
  // Persian alone reads Persian minutes best: with «eng» added, some Persian words come out as Latin letters.
  ocrLanguages: 'fas',
  ocrMaxPages: 20,
  ocrDpi: 300,
  ocrPageTimeout: 120,
  ocrMinConfidence: 60,
  ocrMinSure: 60,
  digestEnabled: true,
  digestWeekday: 0,
  digestHour: 8,
  digestSecretaries: true,
  digestManagers: true,
  digestAdmins: true,
  dueSoonDays: 7,
  meetingReminderDays: 1,
  assumedMinutes: 60,
  carryOverMeetings: 0,
  screenFollowUp: 'series',
  screenRotateSeconds: 20,
  screenRowsPerPage: 7,
  screenShowOwners: true,
  screenHours: 12,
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
    lateWindowDays: clampInt(s.lateWindowDays, 1, 365, DEFAULT_MEETING_SETTINGS.lateWindowDays),
    lateFinalizeDays: clampInt(s.lateFinalizeDays, 1, 60, DEFAULT_MEETING_SETTINGS.lateFinalizeDays),
    freeExtensions: clampInt(s.freeExtensions, 0, 10, 1),
    extensionReminders: s.extensionReminders === undefined ? DEFAULT_MEETING_SETTINGS.extensionReminders : Boolean(s.extensionReminders),
    extensionEscalateDays: clampInt(s.extensionEscalateDays, 0, 30, DEFAULT_MEETING_SETTINGS.extensionEscalateDays),
    approvalDays: clampInt(s.approvalDays, 0, 30, 2),
    requireEvidence: Boolean(s.requireEvidence),
    ownersSeeMinutes: Boolean(s.ownersSeeMinutes),
    internalNumberFormat: validFormat(s.internalNumberFormat) ? s.internalNumberFormat : DEFAULT_MEETING_SETTINGS.internalNumberFormat,
    externalNumberFormat: validFormat(s.externalNumberFormat) ? s.externalNumberFormat : DEFAULT_MEETING_SETTINGS.externalNumberFormat,
    numberPerBranch: Boolean(s.numberPerBranch),
    importUndoDays: clampInt(s.importUndoDays, 1, 90, 7),
    skipHolidays: s.skipHolidays === undefined ? DEFAULT_MEETING_SETTINGS.skipHolidays : Boolean(s.skipHolidays),
    email: Boolean(s.email),
    ocr: s.ocr === undefined ? DEFAULT_MEETING_SETTINGS.ocr : Boolean(s.ocr),
    ocrLanguages: validOcrLanguages(s.ocrLanguages) ? s.ocrLanguages : DEFAULT_MEETING_SETTINGS.ocrLanguages,
    ocrMaxPages: clampInt(s.ocrMaxPages, 1, 200, DEFAULT_MEETING_SETTINGS.ocrMaxPages),
    ocrDpi: clampInt(s.ocrDpi, 100, 600, DEFAULT_MEETING_SETTINGS.ocrDpi),
    ocrPageTimeout: clampInt(s.ocrPageTimeout, 10, 900, DEFAULT_MEETING_SETTINGS.ocrPageTimeout),
    ocrMinConfidence: clampInt(s.ocrMinConfidence, 0, 95, DEFAULT_MEETING_SETTINGS.ocrMinConfidence),
    ocrMinSure: clampInt(s.ocrMinSure, 0, 95, DEFAULT_MEETING_SETTINGS.ocrMinSure),
    digestEnabled: Boolean(s.digestEnabled),
    digestWeekday: clampInt(s.digestWeekday, 0, 6, 0),
    digestHour: clampInt(s.digestHour, 0, 23, 8),
    digestSecretaries: Boolean(s.digestSecretaries),
    digestManagers: Boolean(s.digestManagers),
    digestAdmins: Boolean(s.digestAdmins),
    dueSoonDays: clampInt(s.dueSoonDays, 1, 60, 7),
    meetingReminderDays: clampInt(s.meetingReminderDays, 0, 14, 1),
    assumedMinutes: clampInt(s.assumedMinutes, 15, 480, 60),
    carryOverMeetings: clampInt(s.carryOverMeetings, 0, 50, 0),
    screenFollowUp: SCREEN_FOLLOW_UPS.some((f) => f.id === s.screenFollowUp) ? s.screenFollowUp : DEFAULT_MEETING_SETTINGS.screenFollowUp,
    screenRotateSeconds: clampInt(s.screenRotateSeconds, 5, 600, 20),
    screenRowsPerPage: clampInt(s.screenRowsPerPage, 3, 20, 7),
    screenShowOwners: s.screenShowOwners === undefined ? true : Boolean(s.screenShowOwners),
    screenHours: clampInt(s.screenHours, 1, 72, 12),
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
  empty: 'متن چاپی خوانا ندارد',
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

const ORDINALS = ['', 'نخست', 'دوم', 'سوم', 'چهارم', 'پنجم', 'ششم', 'هفتم', 'هشتم', 'نهم', 'دهم'];
/** «نخست»، «دوم»، «سوم»… as a word after its noun («تمدید دوم»); past ten «۱۱م». */
export const ordinalFa = (n: number) => ORDINALS[n] ?? `${toPersianDigits(n)}م`;

// ── Dates in the Excel files ────────────────────────────────────────────────────────────────────────

const MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
const pad = (n: number) => String(n).padStart(2, '0');
/** A day kept inside its month: «۳۱ مهر» is the 30th, «۳۰ اسفند» of a common year the 29th. */
const jalaliDay = (y: number, m: number, d: number) => `${y}/${pad(m)}/${pad(Math.min(jalaliDaysInMonth(y, m), Math.max(1, d)))}`;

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
    if (y >= 1300 && m >= 1 && m <= 12 && d >= 1 && d <= 31) return jalaliDay(y, m, d);
    return null;
  }
  const yearEnd = /(?:پایان|آخر|انتهای)\s*(?:سال\s*)?(\d{4})/.exec(text);
  if (yearEnd) return `${yearEnd[1]}/12/29`;
  for (let i = 0; i < MONTHS.length; i++) {
    // The month as a whole word: «دی» but not the «دی» of «دیگر».
    const day = new RegExp(`(\\d{1,2})\\s*${MONTHS[i]}(?!\\p{L})(?:\\s*(?:ماه)?\\s*(\\d{4}))?`, 'u').exec(text);
    if (day) return jalaliDay(Number(day[2] ?? year), i + 1, Number(day[1]));
    const end = new RegExp(`(?:پایان|آخر|انتهای)\\s*${MONTHS[i]}(?!\\p{L})`, 'u').exec(text);
    if (end) return jalaliDay(year, i + 1, 31);
  }
  return null;
}

/** A whole word: not a piece of a longer one («باز» but not «بازدید»). */
const word = (w: string) => `(?<!\\p{L})(?:${w})(?!\\p{L})`;
const SAYS_DONE = new RegExp(['انجام\\s*(?:شد|گرفت)', 'تکمیل', 'اتمام', 'خاتمه', 'پایان\\s*یافت', 'بسته\\s*شد', '^(?:بله|done|ok|✓|✔)$'].join('|'), 'iu');
/** Words that say a cell is not finished, whatever else it says («عدم اتمام», «ناتمام», «تکمیل نشده»…). */
const SAYS_NOT_DONE = new RegExp(
  [
    'نا\\s*تمام',
    word('عدم'),
    word('نشد|نشده|نشدن|نیافت|نیافته|نگرفت|نگرفته'),
    'نیمه\\s*تمام',
    'در\\s*حال',
    'در\\s*دست',
    'تا\\s*حدی',
    word('ناقص|جاری|معوق|باز|خیر|بخشی|لغو'),
    '^(?:no|open|pending)$',
  ].join('|'),
  'iu',
);

/**
 * «انجام شد», «بله», «اتمام», «تکمیل شد» in a status or result cell. A cell that says the work is not
 * finished («ناتمام», «عدم اتمام», «انجام نشد», «در حال انجام», «تکمیل نشده», «خیر», «باز») is not done.
 */
export const saysDone = (value: string) => {
  const text = value.replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/\u200c/g, ' ').trim();
  return SAYS_DONE.test(text) && !SAYS_NOT_DONE.test(text);
};
/** «ندارد» in the «نیاز به پیگیری» cell. */
export const saysNoFollowUp = (value: string) => /ندارد|^خیر$|^نه$/.test(value.trim());

// ── Reports ─────────────────────────────────────────────────────────────────────────────────────────

export const WEEKDAYS = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'] as const;

/** Whole days from one Jalali date to another (negative when `to` is earlier). */
export function jalaliDaysBetween(from: string, to: string) {
  const a = jalaliToDate(from);
  const b = jalaliToDate(to);
  if (!a || !b) return 0;
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

/** What a report needs to know about one action. */
export interface ActionFacts {
  status: string;
  dueDate: string | null;
  originalDue: string | null;
  doneAt: string | null;
  doneOnTime: boolean | null;
  extensions: number;
}

export interface ActionStats {
  total: number;
  /** Open or waiting for an extension. */
  open: number;
  /** Open with its date passed. */
  late: number;
  /** Open, due within `dueSoonDays` (today included). */
  dueSoon: number;
  done: number;
  /** Done by the date it had when it was done (after any extension). */
  onTime: number;
  /** Done by the first date it was given, with no extension counted. */
  onTimeOriginal: number;
  doneLate: number;
  /** Actions given at least one new date, and all new dates together. */
  extended: number;
  extensions: number;
  cancelled: number;
  archived: number;
  /** Share of the finished actions done on time, 0–100; null when none is finished. */
  onTimePercent: number | null;
  /** Average days past the date of the open late actions. */
  avgLateDays: number | null;
}

/** The counts of a report row: open, late, done on time, extended. Old imported actions only count as «archived». */
export function actionStats(list: readonly ActionFacts[], today: string, dueSoonDays = 7): ActionStats {
  const st: ActionStats = { total: 0, open: 0, late: 0, dueSoon: 0, done: 0, onTime: 0, onTimeOriginal: 0, doneLate: 0, extended: 0, extensions: 0, cancelled: 0, archived: 0, onTimePercent: null, avgLateDays: null };
  let lateDays = 0;
  for (const a of list) {
    st.total++;
    if (a.extensions > 0) {
      st.extended++;
      st.extensions += a.extensions;
    }
    if (actionOpen(a.status)) {
      st.open++;
      if (a.dueDate && a.dueDate < today) {
        st.late++;
        lateDays += jalaliDaysBetween(a.dueDate, today);
      } else if (a.dueDate && jalaliDaysBetween(today, a.dueDate) < dueSoonDays) st.dueSoon++;
    } else if (a.status === 'done') {
      st.done++;
      const onTime = a.doneOnTime ?? (a.doneAt && a.dueDate ? a.doneAt <= a.dueDate : true);
      if (onTime) st.onTime++;
      else st.doneLate++;
      const first = a.originalDue ?? a.dueDate;
      if (onTime && (!first || !a.doneAt || a.doneAt <= first)) st.onTimeOriginal++;
    } else if (a.status === 'cancelled') st.cancelled++;
    else if (a.status === 'archived') st.archived++;
  }
  st.onTimePercent = st.done ? Math.round((st.onTime * 100) / st.done) : null;
  st.avgLateDays = st.late ? Math.round((lateDays * 10) / st.late) / 10 : null;
  return st;
}

/** The day of the Iranian week of a Jalali date: Saturday 0 … Friday 6. */
export function jalaliWeekday(date: string) {
  const d = jalaliToDate(date);
  return d ? (d.getDay() + 1) % 7 : 0;
}

/** Excel sheet names: at most 31 characters, none of : \ / ? * [ ]. */
export const sheetName = (name: string) => name.replace(/[:\\/?*[\]]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 31) || 'Sheet';
