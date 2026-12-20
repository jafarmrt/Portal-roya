import { toJalali, toLatinDigits } from '../shared/jalali.js';
import {
  formatMeetingNumber,
  isBlankCell,
  type MeetingKind,
  type MeetingSettings,
  normalizePersonName,
  type OwnerKind,
  parseCellDate,
  saysDone,
  saysNoFollowUp,
  splitOwners,
} from '../shared/meetings.js';

// Reading the old Excel files of minutes (one sheet per branch, one row per decision) into meetings the
// person in charge checks before they are written. Pure: the routes in server/routes/meetingsImport.ts load
// the colleagues and units and store the preview.

export interface ImportDecision {
  row: number;
  text: string;
  followUp: boolean;
  /** Names as written in «متولی», split; and the internal followers («پیگیری خانم بحری»). */
  owners: string[];
  followers: string[];
  ownerCell: string;
  due: string | null;
  dueRaw: string;
  done: boolean;
  doneAt: string | null;
  doneOnTime: boolean | null;
  result: string;
  extension: string;
}

export interface ImportMeeting {
  key: string;
  file: string;
  sheet: string;
  location: string;
  kind: MeetingKind;
  number: string;
  year: number;
  seq: number | null;
  date: string | null;
  dateRaw: string;
  title: string;
  host: string;
  decisions: ImportDecision[];
  issues: string[];
  /** An existing meeting with the same kind, number, year and branch. */
  duplicateOf: string | null;
}

export interface NameSuggestion {
  kind: OwnerKind | 'ignore';
  employeeId?: string | null;
  department?: string;
  label?: string;
}

export interface ImportName {
  /** As compared (normalizePersonName). */
  name: string;
  /** One spelling seen in the files. */
  example: string;
  count: number;
  /** Used as a follower of an outside party. */
  follower: boolean;
  suggestion: NameSuggestion | null;
  /** From the names saved in an earlier import. */
  saved: boolean;
}

export interface ImportSheetInfo {
  file: string;
  sheet: string;
  location: string;
  rows: number;
  meetings: number;
  skipped: string;
}

export interface ImportPreview {
  sheets: ImportSheetInfo[];
  meetings: ImportMeeting[];
  names: ImportName[];
}

type Column = 'number' | 'kind' | 'date' | 'host' | 'title' | 'decision' | 'followUp' | 'owner' | 'due' | 'onTime' | 'extension' | 'doneDate' | 'result' | 'status';

const clean = (value: string) => toLatinDigits(value ?? '').replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/[\u200c]/g, ' ').replace(/\s+/g, ' ').trim();

/** Which column a header cell names. Order matters: «اتمام در موعد» before «موعد», «نیاز به پیگیری» before «پیگیری». */
function columnOf(header: string): Column | null {
  const h = clean(header);
  if (!h) return null;
  if (/اتمام\s*در\s*موعد|در\s*موعد\s*مقرر/.test(h)) return 'onTime';
  if (/تمدید/.test(h)) return 'extension';
  if (/تاریخ\s*(اتمام|انجام)/.test(h)) return 'doneDate';
  if (/نیاز\s*به\s*پیگیری|پیگیری\s*دارد/.test(h)) return 'followUp';
  if (/سررسید|موعد|مهلت/.test(h)) return 'due';
  if (/تاریخ\s*(جلسه|برگزاری)|^تاریخ$/.test(h)) return 'date';
  if (/داخلی|خارجی|^دسته|^نوع/.test(h)) return 'kind';
  if (/شماره/.test(h)) return 'number';
  if (/میزبان|برگزار\s*کننده/.test(h)) return 'host';
  if (/تصمیم|مصوب|مصوبات|شرح/.test(h)) return 'decision';
  if (/عنوان|موضوع/.test(h)) return 'title';
  if (/متولی|مسئول|مجری/.test(h)) return 'owner';
  if (/نتیجه|توضیح/.test(h)) return 'result';
  if (/وضعیت/.test(h)) return 'status';
  return null;
}

/** The header row within the first rows of a sheet and the column of each field. */
export function findHeader(rows: string[][]): { at: number; columns: Partial<Record<Column, number>> } | null {
  for (let at = 0; at < Math.min(rows.length, 15); at++) {
    const columns: Partial<Record<Column, number>> = {};
    rows[at].forEach((cell, i) => {
      const c = columnOf(cell);
      if (c && columns[c] === undefined) columns[c] = i;
    });
    if (columns.decision !== undefined && (columns.title !== undefined || columns.number !== undefined)) return { at, columns };
  }
  return null;
}

/** «صورتجلسات تهران» → «تهران». */
export function locationOfSheet(sheet: string) {
  return clean(sheet)
    .replace(/صورت\s*جلسات|صورتجلسات|صورت\s*جلسه|سال\s*\d{4}|\d{4}/g, '')
    .replace(/[-_]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const gregorianToJalali = (y: number, m: number, d: number) => toJalali(new Date(y, m - 1, d, 12));

/** The Jalali year of a file: «… سال 1405» in its first rows, its name, or the year of most of its dates. */
function yearOf(fileName: string, rows: string[][]) {
  for (const row of rows.slice(0, 5)) {
    const m = /(13|14)\d{2}/.exec(clean(row.join(' ')));
    if (m) return Number(m[0]);
  }
  const m = /(13|14)\d{2}/.exec(toLatinDigits(fileName));
  return m ? Number(m[0]) : 0;
}

/** The running number inside a meeting's number, when it fits the number format of its kind. */
export function seqOf(number: string, kind: MeetingKind, year: number, s: MeetingSettings): number | null {
  const m = /(\d+)$/.exec(number);
  if (!m) return null;
  const format = kind === 'internal' ? s.internalNumberFormat : s.externalNumberFormat;
  for (let len = 1; len <= Math.min(4, m[1].length); len++) {
    const seq = Number(m[1].slice(-len));
    if (seq > 0 && formatMeetingNumber(format, year, seq) === number) return seq;
  }
  return null;
}

/** One sheet's rows into meetings: rows of the same number, title and date are one meeting. */
export function parseSheet(file: string, sheet: string, rows: string[][], s: MeetingSettings, fileYear?: number): { meetings: ImportMeeting[]; info: ImportSheetInfo } {
  const location = locationOfSheet(sheet);
  const header = findHeader(rows);
  if (!header) return { meetings: [], info: { file, sheet, location, rows: 0, meetings: 0, skipped: 'سطر عنوان ستون‌ها (شماره، عنوان، تصمیمات…) پیدا نشد.' } };
  const year = fileYear || yearOf(file, rows);
  const col = header.columns;
  const cell = (row: string[], c: Column) => (col[c] === undefined ? '' : clean(row[col[c]!] ?? ''));
  const result: ImportMeeting[] = [];
  let current: ImportMeeting | null = null;
  let last = { number: '', date: '', title: '', host: '', kind: '' };
  let count = 0;
  for (let i = header.at + 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.every((c) => isBlankCell(clean(c)))) continue;
    const text = cell(row, 'decision');
    let number = cell(row, 'number');
    let title = cell(row, 'title');
    let dateRaw = cell(row, 'date');
    let host = cell(row, 'host');
    let kindCell = cell(row, 'kind');
    // A merged cell is written only in its first row: the rows under it carry the meeting on.
    if (!title || title === last.title) {
      title ||= last.title;
      number ||= last.number;
      dateRaw ||= last.date;
      host ||= last.host;
      kindCell ||= last.kind;
    }
    if (!text && !title) continue;
    count++;
    last = { number, date: dateRaw, title, host, kind: kindCell };
    const issues: string[] = [];
    const looksNumber = /^\d[\d\-/]*$/.test(number);
    if (number && !looksNumber) {
      issues.push(`ردیف ${i + 1}: شمارهٔ «${number}» عدد نیست.`);
    }
    const kind: MeetingKind = /خارج/.test(kindCell) || (!/داخل/.test(kindCell) && /-/.test(number)) ? 'external' : 'internal';
    const date = parseCellDate(dateRaw, year, gregorianToJalali);
    const key = `${file}|${sheet}|${looksNumber ? number : ''}|${title}|${date ?? dateRaw}`;
    if (!current || current.key !== key) {
      const meetingYear = Number((date ?? '').slice(0, 4)) || year;
      current = {
        key,
        file,
        sheet,
        location,
        kind,
        number: looksNumber ? number : '',
        year: meetingYear,
        seq: looksNumber ? seqOf(number, kind, meetingYear, s) : null,
        date,
        dateRaw,
        title: title || text.slice(0, 120),
        host,
        decisions: [],
        issues,
        duplicateOf: null,
      };
      if (!date) current.issues.push(dateRaw ? `تاریخ جلسه «${dateRaw}» خوانده نشد.` : 'تاریخ جلسه نوشته نشده است.');
      if (!title) current.issues.push('عنوان جلسه نوشته نشده است؛ متن اولین مصوبه به جای عنوان گذاشته شد.');
      result.push(current);
    } else current.issues.push(...issues);
    if (!text) continue;
    const ownerCell = cell(row, 'owner');
    const { names, followers } = splitOwners(ownerCell);
    const dueRaw = cell(row, 'due');
    const due = parseCellDate(dueRaw, current.year, gregorianToJalali);
    const statusCell = cell(row, 'status');
    const resultCell = cell(row, 'result');
    const onTimeCell = cell(row, 'onTime');
    const doneDateRaw = cell(row, 'doneDate');
    const doneAt = parseCellDate(doneDateRaw, current.year, gregorianToJalali);
    const done = saysDone(statusCell) || Boolean(doneAt) || /^بله$/.test(onTimeCell);
    const followUp = !saysNoFollowUp(cell(row, 'followUp')) && names.length + followers.length > 0;
    if (followUp && !due) current.issues.push(`ردیف ${i + 1}: ${dueRaw ? `سررسید «${dueRaw}» خوانده نشد` : 'سررسید ندارد'}.`);
    current.decisions.push({
      row: i + 1,
      text,
      followUp,
      owners: names,
      followers,
      ownerCell,
      due,
      dueRaw,
      done,
      doneAt: done ? (doneAt ?? due) : null,
      doneOnTime: done ? (/^بله$/.test(onTimeCell) ? true : /^خیر$/.test(onTimeCell) ? false : doneAt && due ? doneAt <= due : null) : null,
      result: [resultCell, statusCell && !saysDone(statusCell) ? statusCell : ''].filter(Boolean).join(' — '),
      extension: cell(row, 'extension'),
    });
  }
  return { meetings: result, info: { file, sheet, location, rows: count, meetings: result.length, skipped: '' } };
}

/** A sheet that is a report and not minutes (e.g. «گزارش») has no «تصمیمات» column and is skipped by `parseSheet`. */
export function parseWorkbooks(files: { name: string; sheets: { name: string; rows: string[][] }[] }[], s: MeetingSettings) {
  const sheets: ImportSheetInfo[] = [];
  const meetings: ImportMeeting[] = [];
  for (const f of files) {
    for (const sheet of f.sheets) {
      const parsed = parseSheet(f.name, sheet.name, sheet.rows, s);
      sheets.push(parsed.info);
      meetings.push(...parsed.meetings);
    }
  }
  return { sheets, meetings };
}

export interface Directory {
  /** Colleagues: id, full name, last name. */
  people: { id: string; firstName: string; lastName: string }[];
  departments: string[];
  saved: Map<string, NameSuggestion>;
}

const unitWord = /^(واحد|تیم|بخش|دپارتمان|مدیریت|اداره|امور)\s+/;

/** The best guess for a name in «متولی»: a saved answer, a unit, a colleague, or an outside party. */
export function suggestName(name: string, dir: Directory): { suggestion: NameSuggestion | null; saved: boolean } {
  const saved = dir.saved.get(name);
  if (saved) return { suggestion: saved, saved: true };
  const n = name.replace(unitWord, '').trim();
  const unit = dir.departments.find((d) => {
    const dn = normalizePersonName(d).replace(unitWord, '').trim();
    return dn === n || dn === name;
  });
  if (unit) return { suggestion: { kind: 'unit', department: unit }, saved: false };
  const full = dir.people.filter((p) => normalizePersonName(`${p.firstName} ${p.lastName}`) === n);
  if (full.length === 1) return { suggestion: { kind: 'person', employeeId: full[0].id }, saved: false };
  const last = dir.people.filter((p) => normalizePersonName(p.lastName) === n);
  if (last.length === 1) return { suggestion: { kind: 'person', employeeId: last[0].id }, saved: false };
  if (unitWord.test(name)) return { suggestion: null, saved: false };
  if (/^(شرکت|موسسه|مؤسسه|بانک|سازمان|گروه|دفتر)\s/.test(name)) return { suggestion: { kind: 'external', label: name }, saved: false };
  return { suggestion: null, saved: false };
}

/** Every name in the files once, with how often it is used and the best guess. */
export function collectNames(meetings: ImportMeeting[], dir: Directory): ImportName[] {
  const byName = new Map<string, ImportName>();
  const add = (raw: string, follower: boolean) => {
    const name = normalizePersonName(raw);
    if (!name) return;
    const entry = byName.get(name) ?? { name, example: raw, count: 0, follower: false, ...suggestName(name, dir) };
    entry.count++;
    entry.follower ||= follower;
    byName.set(name, entry);
  };
  for (const m of meetings) for (const d of m.decisions) {
    for (const o of d.owners) add(o, false);
    for (const f of d.followers) add(f, true);
  }
  return [...byName.values()].sort((a, b) => Number(Boolean(a.suggestion)) - Number(Boolean(b.suggestion)) || b.count - a.count);
}
