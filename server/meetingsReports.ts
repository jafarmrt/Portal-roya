import { and, eq, inArray, sql } from 'drizzle-orm';
import { addJalaliDays } from '../shared/todos.js';
import { isValidJalaliDate, toJalali, toPersianDigits } from '../shared/jalali.js';
import {
  actionOpen,
  actionStats,
  actionStatus,
  jalaliDaysBetween,
  jalaliWeekday,
  meetingKindLabel,
  sheetName,
  shorten,
  type ActionStats,
  type MeetingKind,
  type MeetingSettings,
} from '../shared/meetings.js';
import { managerOf } from '../shared/profile.js';
import type { SessionUser } from './auth.js';
import { db } from './db/index.js';
import { employees, meetingActionOwners, meetingDecisions, meetingItems, meetings, occasionAnnouncements } from './db/schema.js';
import { actionName, canManageMeetings, headsByUnit, loadMeetingSettings, MEETING_LIGHT, notifyMeeting, type MeetingLight, type OwnerRow } from './meetings.js';
import { idsWithPermission } from './roles.js';
import { fullName } from './serializers.js';
import { buildXlsxWorkbook, type Cell, type SheetInput } from './xlsxWriter.js';

// «صورت‌جلسات»: the reports by unit and by person (open, late, done on time, extended), the Excel file of
// the meetings and their actions (the columns of the old Master.xlsx), and the weekly digest to
// secretaries, managers and the person in charge.

export interface ReportFilters {
  from?: string;
  to?: string;
  kind?: MeetingKind | '';
  location?: string;
  year?: number;
  /** Old actions brought in from Excel and closed without follow-up. */
  includeArchived?: boolean;
}

interface Person {
  id: string;
  name: string;
  department: string;
  directManagerId: string | null;
}

interface DecisionRow {
  meeting: MeetingLight;
  decision: { id: string; text: string; followUp: boolean; tags: string[]; order: number; itemOrder: number | null };
  owner: OwnerRow | null;
}

/** The people of the portal, and who manages whom (a direct manager, else the head of the unit). */
async function peopleIndex() {
  const [rows, heads] = await Promise.all([
    db.select({ id: employees.id, firstName: employees.firstName, lastName: employees.lastName, department: employees.department, directManagerId: employees.directManagerId }).from(employees),
    headsByUnit(),
  ]);
  const people = new Map<string, Person>(rows.map((r) => [r.id, { id: r.id, name: fullName(r), department: r.department, directManagerId: r.directManagerId }]));
  const managerOfId = (id: string | null | undefined) => {
    const p = id ? people.get(id) : undefined;
    return p ? (managerOf(p, heads)?.id ?? null) : null;
  };
  return { people, heads, managerOfId };
}

type People = Awaited<ReturnType<typeof peopleIndex>>;

/** Every decision of the final minutes that match the filters, with each of its owners (one row each). */
async function decisionRows(f: ReportFilters): Promise<DecisionRow[]> {
  const conditions = [eq(meetings.status, 'final')];
  if (f.kind) conditions.push(eq(meetings.kind, f.kind));
  if (f.location) conditions.push(eq(meetings.location, f.location));
  if (f.year) conditions.push(eq(meetings.year, f.year));
  if (f.from && isValidJalaliDate(f.from)) conditions.push(sql`${meetings.date} >= ${f.from}`);
  if (f.to && isValidJalaliDate(f.to)) conditions.push(sql`${meetings.date} <= ${f.to}`);
  const rows = await db
    .select({
      meeting: MEETING_LIGHT,
      decision: { id: meetingDecisions.id, text: meetingDecisions.text, followUp: meetingDecisions.followUp, tags: meetingDecisions.tags, order: meetingDecisions.order, itemOrder: meetingItems.order },
      owner: meetingActionOwners,
    })
    .from(meetingDecisions)
    .innerJoin(meetings, eq(meetings.id, meetingDecisions.meetingId))
    .leftJoin(meetingItems, eq(meetingItems.id, meetingDecisions.itemId))
    .leftJoin(meetingActionOwners, eq(meetingActionOwners.decisionId, meetingDecisions.id))
    .where(and(...conditions));
  const filtered = f.includeArchived ? rows : rows.filter((r) => r.owner?.status !== 'archived');
  return filtered.sort(
    (a, b) =>
      (a.meeting.date ?? '').localeCompare(b.meeting.date ?? '') ||
      a.meeting.number.localeCompare(b.meeting.number, 'fa', { numeric: true }) ||
      (a.decision.itemOrder ?? 0) - (b.decision.itemOrder ?? 0) ||
      a.decision.order - b.decision.order ||
      (a.owner?.createdAt.getTime() ?? 0) - (b.owner?.createdAt.getTime() ?? 0),
  );
}

/**
 * What the viewer may see in a report: whole meetings they keep (secretary, chair, writer) or, for the person in
 * charge, every one that is not confidential; and the actions of the people they manage, of the units they
 * head, and their own.
 */
function reachOf(viewer: SessionUser, index: People) {
  const manage = canManageMeetings(viewer);
  const team = new Set([...index.people.values()].filter((p) => p.id !== viewer.id && index.managerOfId(p.id) === viewer.id).map((p) => p.id));
  const units = new Set([...index.heads.entries()].filter(([, head]) => head === viewer.id).map(([unit]) => unit));
  const wholeMeeting = (m: MeetingLight) => (manage && !m.confidential) || m.secretaryId === viewer.id || m.chairId === viewer.id || m.createdById === viewer.id;
  const action = (o: OwnerRow, m: MeetingLight): boolean =>
    wholeMeeting(m) ||
    o.responderId === viewer.id ||
    o.employeeId === viewer.id ||
    (!m.confidential && ((o.responderId && team.has(o.responderId)) || (o.employeeId && team.has(o.employeeId)) || (Boolean(o.department) && units.has(o.department))));
  return { manage, team, units, wholeMeeting, action };
}

/** The unit an action is counted under: the unit named on it, else that of its colleague or of whoever answers it. */
function unitOf(o: OwnerRow, index: People) {
  return o.department || index.people.get(o.employeeId ?? '')?.department || index.people.get(o.responderId ?? '')?.department || 'بدون واحد';
}

function personOf(o: OwnerRow, index: People) {
  const id = o.responderId ?? o.employeeId;
  const p = id ? index.people.get(id) : undefined;
  return p ? { key: p.id, id: p.id, name: p.name, department: p.department } : { key: `label:${o.label}`, id: null, name: o.label || 'نامشخص', department: '' };
}

export interface ReportGroup {
  key: string;
  name: string;
  department?: string;
  personId?: string | null;
  stats: ActionStats;
}

export interface LateAction {
  id: string;
  decision: string;
  owner: string;
  responder: string;
  unit: string;
  dueDate: string;
  lateDays: number;
  extensions: number;
  meeting: { id: string; number: string; title: string };
}

export interface MeetingsReport {
  totals: ActionStats;
  units: ReportGroup[];
  people: ReportGroup[];
  late: LateAction[];
  meetings: number;
  locations: string[];
  reach: { manage: boolean; keeps: boolean; team: number; units: string[] };
  today: string;
  dueSoonDays: number;
}

function groupStats<T extends { key: string }>(items: { group: T; facts: OwnerRow }[], today: string, dueSoonDays: number) {
  const groups = new Map<string, { group: T; list: OwnerRow[] }>();
  for (const { group, facts } of items) {
    const g = groups.get(group.key) ?? { group, list: [] };
    g.list.push(facts);
    groups.set(group.key, g);
  }
  return [...groups.values()]
    .map(({ group, list }) => ({ ...group, stats: actionStats(list, today, dueSoonDays) }))
    .sort((a, b) => b.stats.late - a.stats.late || b.stats.open - a.stats.open || b.stats.total - a.stats.total || a.key.localeCompare(b.key, 'fa'));
}

/** The actions the viewer may see, by unit and by person. */
export async function meetingsReport(viewer: SessionUser, f: ReportFilters, now = new Date()): Promise<MeetingsReport> {
  const [rows, index, s] = await Promise.all([decisionRows(f), peopleIndex(), loadMeetingSettings()]);
  const reach = reachOf(viewer, index);
  const today = toJalali(now);
  const owned = rows.filter((r): r is DecisionRow & { owner: OwnerRow } => Boolean(r.owner) && reach.action(r.owner!, r.meeting));
  const units = groupStats(
    owned.map((r) => {
      const name = unitOf(r.owner, index);
      return { group: { key: name, name }, facts: r.owner };
    }),
    today,
    s.dueSoonDays,
  );
  const people = groupStats(
    owned.map((r) => {
      const p = personOf(r.owner, index);
      return { group: { key: p.key, name: p.name, department: p.department, personId: p.id }, facts: r.owner };
    }),
    today,
    s.dueSoonDays,
  );
  const late = owned
    .filter((r) => actionOpen(r.owner.status) && r.owner.dueDate && r.owner.dueDate < today)
    .map((r) => ({
      id: r.owner.id,
      decision: r.decision.text,
      owner: r.owner.label,
      responder: personOf(r.owner, index).name,
      unit: unitOf(r.owner, index),
      dueDate: r.owner.dueDate!,
      lateDays: jalaliDaysBetween(r.owner.dueDate!, today),
      extensions: r.owner.extensions,
      meeting: { id: r.meeting.id, number: r.meeting.number, title: r.meeting.title },
    }))
    .sort((a, b) => b.lateDays - a.lateDays)
    .slice(0, 100);
  const locations = [...new Set(rows.filter((r) => reach.wholeMeeting(r.meeting) || (r.owner && reach.action(r.owner, r.meeting))).map((r) => r.meeting.location).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fa'));
  return {
    totals: actionStats(owned.map((r) => r.owner), today, s.dueSoonDays),
    units,
    people,
    late,
    meetings: new Set(owned.map((r) => r.meeting.id)).size,
    locations,
    reach: {
      manage: reach.manage,
      keeps: rows.some((r) => r.meeting.secretaryId === viewer.id || r.meeting.chairId === viewer.id),
      team: reach.team.size,
      units: [...reach.units],
    },
    today,
    dueSoonDays: s.dueSoonDays,
  };
}

// ── Excel ───────────────────────────────────────────────────────────────────────────────────────────

const yesNo = (v: boolean | null | undefined) => (v === null || v === undefined ? '' : v ? 'بله' : 'خیر');

/** The columns of the old «صورتجلسات Master.xlsx», then what the portal knows besides. */
export const EXPORT_COLUMNS = [
  'ردیف',
  'شماره',
  'داخلی/خارجی',
  'تاریخ جلسه',
  'میزبان',
  'عنوان',
  'تصمیمات مصوب',
  'نیاز به پیگیری',
  'متولی',
  'سررسید',
  'اتمام در موعد',
  'تمدید',
  'تاریخ اتمام',
  'نتیجه',
  'وضعیت',
  'شعبه',
  'طرف جلسه',
  'دبیر',
  'پاسخگو',
  'واحد',
  'سررسید اولیه',
  'روز تأخیر',
  'دلیل/درخواست تمدید',
  'برچسب‌ها',
] as const;

const MEETING_COLUMNS = ['شماره', 'داخلی/خارجی', 'تاریخ', 'عنوان', 'شعبه', 'میزبان', 'طرف جلسه', 'دبیر', 'رئیس جلسه', 'محرمانه', 'مصوبات', 'اقدام‌ها', 'باز', 'عقب‌افتاده', 'انجام‌شده', 'انجام به‌موقع'] as const;

const STAT_COLUMNS = ['کل اقدام‌ها', 'باز', 'عقب‌افتاده', 'میانگین روز تأخیر', `موعد نزدیک`, 'انجام‌شده', 'به‌موقع', 'با تأخیر', 'به‌موقع با موعد اول', 'درصد به‌موقع', 'تمدیدشده', 'تعداد تمدیدها', 'لغو شده'] as const;
const statCells = (st: ActionStats): Cell[] => [st.total, st.open, st.late, st.avgLateDays, st.dueSoon, st.done, st.onTime, st.doneLate, st.onTimeOriginal, st.onTimePercent, st.extended, st.extensions, st.cancelled];

export interface ExportOptions extends ReportFilters {
  /** One sheet of actions per branch («شعبه»), as the old files kept them. */
  splitByLocation?: boolean;
}

/** The workbook of the meetings and actions the viewer may see. */
export async function meetingsWorkbook(viewer: SessionUser, f: ExportOptions, now = new Date()) {
  const [rows, index, s] = await Promise.all([decisionRows(f), peopleIndex(), loadMeetingSettings()]);
  const reach = reachOf(viewer, index);
  const today = toJalali(now);
  // A whole meeting the viewer keeps comes with every decision; otherwise only the actions they may follow.
  const kept = rows.filter((r) => reach.wholeMeeting(r.meeting) || (r.owner && reach.action(r.owner, r.meeting)));
  const names = (id: string | null | undefined) => (id ? (index.people.get(id)?.name ?? '') : '');
  const actionRow = (r: DecisionRow, n: number): Cell[] => {
    const o = r.owner;
    const late = o && actionOpen(o.status) && o.dueDate && o.dueDate < today ? jalaliDaysBetween(o.dueDate, today) : o?.status === 'done' && o.doneAt && o.dueDate && o.doneAt > o.dueDate ? jalaliDaysBetween(o.dueDate, o.doneAt) : null;
    return [
      n,
      r.meeting.number,
      meetingKindLabel(r.meeting.kind),
      r.meeting.date ?? '',
      r.meeting.hostDepartment,
      r.meeting.title,
      r.decision.text,
      r.decision.followUp || o ? 'دارد' : 'ندارد',
      o?.label ?? '',
      o?.dueDate ?? '',
      o?.status === 'done' ? yesNo(o.doneOnTime) : '',
      o ? (o.extensions > 0 ? o.extensions : 'ندارد') : '',
      o?.doneAt ?? '',
      o?.result ?? '',
      o ? actionStatus(o.status).label : '',
      r.meeting.location,
      r.meeting.party,
      names(r.meeting.secretaryId),
      names(o?.responderId),
      o ? unitOf(o, index) : '',
      o && o.originalDue && o.originalDue !== o.dueDate ? o.originalDue : '',
      late && late > 0 ? late : null,
      o?.requestReason ?? '',
      r.decision.tags.join('، '),
    ];
  };
  const actionSheet = (name: string, list: DecisionRow[]): SheetInput => ({
    name: sheetName(name),
    rows: [[...EXPORT_COLUMNS], ...list.map((r, i) => actionRow(r, i + 1))],
    widths: [6, 10, 10, 12, 16, 30, 50, 10, 22, 12, 10, 8, 12, 30, 16, 10, 18, 18, 18, 18, 12, 9, 30, 16],
  });
  const sheets: SheetInput[] = [];
  if (f.splitByLocation) {
    const byLocation = new Map<string, DecisionRow[]>();
    for (const r of kept) byLocation.set(r.meeting.location || 'بدون شعبه', [...(byLocation.get(r.meeting.location || 'بدون شعبه') ?? []), r]);
    const used = new Set<string>();
    for (const [location, list] of [...byLocation].sort((a, b) => a[0].localeCompare(b[0], 'fa'))) {
      let name = sheetName(`مصوبات ${location}`);
      for (let i = 2; used.has(name); i++) name = sheetName(`مصوبات ${location}`.slice(0, 27) + ` ${i}`);
      used.add(name);
      sheets.push({ ...actionSheet(name, list), name });
    }
    if (sheets.length === 0) sheets.push(actionSheet('مصوبات', []));
  } else sheets.push(actionSheet('مصوبات', kept));

  const byMeeting = new Map<string, DecisionRow[]>();
  for (const r of kept) byMeeting.set(r.meeting.id, [...(byMeeting.get(r.meeting.id) ?? []), r]);
  sheets.push({
    name: 'جلسات',
    rows: [
      [...MEETING_COLUMNS],
      ...[...byMeeting.values()].map((list) => {
        const m = list[0].meeting;
        const owners = list.flatMap((r) => (r.owner ? [r.owner] : []));
        const st = actionStats(owners, today, s.dueSoonDays);
        return [m.number, meetingKindLabel(m.kind), m.date ?? '', m.title, m.location, m.hostDepartment, m.party, names(m.secretaryId), names(m.chairId), m.confidential ? 'بله' : '', new Set(list.map((r) => r.decision.id)).size, st.total, st.open, st.late, st.done, st.onTimePercent === null ? '' : `${st.onTimePercent}٪`];
      }),
    ],
  });

  const owned = kept.filter((r): r is DecisionRow & { owner: OwnerRow } => Boolean(r.owner) && reach.action(r.owner!, r.meeting));
  const units = groupStats(owned.map((r) => ({ group: { key: unitOf(r.owner, index), name: unitOf(r.owner, index) }, facts: r.owner })), today, s.dueSoonDays);
  const people = groupStats(owned.map((r) => ({ group: personOf(r.owner, index), facts: r.owner })), today, s.dueSoonDays);
  const totals = actionStats(owned.map((r) => r.owner), today, s.dueSoonDays);
  sheets.push({ name: 'گزارش واحدها', rows: [['واحد', ...STAT_COLUMNS], ...units.map((u) => [u.name, ...statCells(u.stats)]), ['جمع', ...statCells(totals)]] });
  sheets.push({ name: 'گزارش افراد', rows: [['مسئول', 'واحد', ...STAT_COLUMNS], ...people.map((p) => [p.name, p.department, ...statCells(p.stats)]), ['جمع', '', ...statCells(totals)]] });
  return buildXlsxWorkbook(sheets);
}

// ── Weekly digest ───────────────────────────────────────────────────────────────────────────────────

export interface DigestNote {
  title: string;
  message: string;
  linkId: string;
}

const fa = (n: number) => toPersianDigits(n);

/** «۵ اقدام باز: ۲ عقب‌افتاده، ۱ با موعد تا ۷ روز آینده» */
function countsLine(st: ActionStats, s: MeetingSettings) {
  const parts = [`${fa(st.open)} اقدام باز`];
  const details = [st.late ? `${fa(st.late)} عقب‌افتاده` : '', st.dueSoon ? `${fa(st.dueSoon)} با موعد تا ${fa(s.dueSoonDays)} روز آینده` : ''].filter(Boolean);
  return details.length ? `${parts[0]} (${details.join('، ')})` : parts[0];
}

/**
 * What each person gets this week, in one notification: secretaries the actions of their meetings, managers
 * those of their people, and the person in charge the whole picture with the units most behind. Nobody gets a
 * note when there is nothing open and nothing was done in the week.
 */
export async function composeDigests(now = new Date(), s?: MeetingSettings, only?: string): Promise<Map<string, DigestNote>> {
  const settings = s ?? (await loadMeetingSettings());
  const today = toJalali(now);
  const weekAgo = addJalaliDays(today, -7);
  const index = await peopleIndex();
  const rows = await db
    .select({ owner: meetingActionOwners, meeting: MEETING_LIGHT, decision: meetingDecisions.text })
    .from(meetingActionOwners)
    .innerJoin(meetings, eq(meetings.id, meetingActionOwners.meetingId))
    .innerJoin(meetingDecisions, eq(meetingDecisions.id, meetingActionOwners.decisionId))
    .where(and(eq(meetings.status, 'final'), inArray(meetingActionOwners.status, ['open', 'extension', 'done'])));
  const live = rows.filter((r) => actionOpen(r.owner.status) || (r.owner.status === 'done' && r.owner.doneAt && r.owner.doneAt >= weekAgo));
  const parts = new Map<string, { lines: string[]; link: string }>();
  // A preview builds only the viewer's own part.
  const add = (userId: string | null | undefined, line: string, link: string) => {
    if (!userId || (only && userId !== only)) return;
    const p = parts.get(userId) ?? { lines: [], link };
    p.lines.push(line);
    parts.set(userId, p);
  };
  const lateNames = (list: typeof live, withPerson: boolean) =>
    list
      .filter((r) => r.owner.status === 'open' && r.owner.dueDate && r.owner.dueDate < today)
      .sort((a, b) => (a.owner.dueDate ?? '').localeCompare(b.owner.dueDate ?? ''))
      .slice(0, 3)
      .map((r) => `${actionName(r.meeting, r.decision, 40)}${withPerson ? ` با ${personOf(r.owner, index).name}` : ''}، ${fa(jalaliDaysBetween(r.owner.dueDate!, today))} روز`)
      .join('؛ ');
  const summary = (list: typeof live, who: string, withPerson: boolean) => {
    const open = list.filter((r) => actionOpen(r.owner.status));
    const done = list.filter((r) => r.owner.status === 'done');
    if (open.length === 0 && done.length === 0) return '';
    const st = actionStats(open.map((r) => r.owner), today, settings.dueSoonDays);
    const onTime = done.filter((r) => r.owner.doneOnTime !== false).length;
    const late = lateNames(list, withPerson);
    return [
      `${who}: ${countsLine(st, settings)}`,
      done.length ? `؛ در هفتهٔ گذشته ${fa(done.length)} اقدام انجام شد${done.length ? ` (${fa(onTime)} به‌موقع)` : ''}` : '',
      late ? `. عقب‌افتاده‌ترین‌ها: ${late}` : '',
    ].join('');
  };

  if (settings.digestSecretaries) {
    const bySecretary = new Map<string, typeof live>();
    for (const r of live) if (r.meeting.secretaryId) bySecretary.set(r.meeting.secretaryId, [...(bySecretary.get(r.meeting.secretaryId) ?? []), r]);
    for (const [id, list] of bySecretary) {
      const waiting = list.filter((r) => r.owner.status === 'extension').length;
      const line = summary(list, 'جلسه‌هایی که دبیرشان هستید', true);
      if (line) add(id, `${line}${waiting ? `. ${fa(waiting)} درخواست تمدید منتظر تأیید شماست` : ''}.`, 'followup');
    }
  }
  if (settings.digestManagers) {
    const byManager = new Map<string, typeof live>();
    for (const r of live) {
      if (r.meeting.confidential) continue;
      const manager = index.managerOfId(r.owner.responderId);
      if (manager && manager !== r.owner.responderId) byManager.set(manager, [...(byManager.get(manager) ?? []), r]);
    }
    for (const [id, list] of byManager) {
      const line = summary(list, 'اقدام‌های همکارانتان', true);
      if (line) add(id, `${line}.`, 'reports');
    }
  }
  if (settings.digestAdmins && (!only || (await idsWithPermission('meetings.manage')).includes(only))) {
    const visible = live.filter((r) => !r.meeting.confidential);
    const line = summary(visible, 'همهٔ جلسه‌ها', false);
    if (line) {
      const behind = groupStats(
        visible.filter((r) => actionOpen(r.owner.status)).map((r) => ({ group: { key: unitOf(r.owner, index) }, facts: r.owner })),
        today,
        settings.dueSoonDays,
      )
        .filter((u) => u.stats.late > 0)
        .slice(0, 3)
        .map((u) => `${u.key} (${fa(u.stats.late)})`)
        .join('، ');
      const admins = await idsWithPermission('meetings.manage');
      for (const id of only ? admins.filter((a) => a === only) : admins) add(id, `${line}${behind ? `. بیشترین عقب‌افتاده: ${behind}` : ''}.`, 'reports');
    }
  }
  const notes = new Map<string, DigestNote>();
  for (const [id, p] of parts) {
    notes.set(id, { title: 'خلاصهٔ هفتگی صورت‌جلسات', message: shorten(p.lines.join(' \n'), 900), linkId: p.lines.length > 1 ? 'reports' : p.link });
  }
  return notes;
}

/** The Saturday that starts the week of a day. */
export const weekStart = (day: string) => addJalaliDays(day, -jalaliWeekday(day));

/**
 * Once a week, on the day and from the hour of the settings, the digest goes out. A week is claimed before it
 * is sent, so a second tick or another server does not send it again; a day missed (the server was off) is
 * made up later in the same week.
 */
export async function processMeetingDigest(now = new Date()) {
  const s = await loadMeetingSettings();
  if (!s.digestEnabled) return 0;
  const today = toJalali(now);
  if (jalaliWeekday(today) < s.digestWeekday || (jalaliWeekday(today) === s.digestWeekday && now.getHours() < s.digestHour)) return 0;
  const week = weekStart(today);
  const [sent] = await db
    .select({ week: occasionAnnouncements.subjectId })
    .from(occasionAnnouncements)
    .where(and(eq(occasionAnnouncements.kind, 'meetings_digest'), eq(occasionAnnouncements.subjectId, week)));
  if (sent) return 0;
  // Built first and claimed after: a digest that fails to build is tried again on the next tick, not lost for the week.
  const notes = await composeDigests(now, s);
  const claimed = await db
    .insert(occasionAnnouncements)
    .values({ kind: 'meetings_digest', subjectId: week, jalaliYear: Number(week.slice(0, 4)) })
    .onConflictDoNothing()
    .returning();
  if (claimed.length === 0) return 0;
  for (const [id, note] of notes) await notifyMeeting([id], note, s);
  return notes.size;
}
