import { and, eq, getTableColumns, gte, inArray, isNotNull, isNull, lte, ne, or, sql } from 'drizzle-orm';
import { addJalaliDays } from '../shared/todos.js';
import { jalaliToDate, toJalali, toPersianDigits } from '../shared/jalali.js';
import { type MeetingSettings, meetingSettings, shorten } from '../shared/meetings.js';
import { managerOf, unitHeads } from '../shared/profile.js';
import { featureVisible } from '../shared/features.js';
import { normalizeForSearch } from '../shared/search.js';
import type { SessionUser } from './auth.js';
import { can } from './auth.js';
import { db } from './db/index.js';
import { departmentPages, employees, meetingActionEvents, meetingActionOwners, meetingDecisions, meetingItems, meetingPeople, meetings, settings } from './db/schema.js';
import { isDayOff } from './dayWeek.js';
import { signalUser } from './events.js';
import { newId } from './http.js';
import { featureConfig } from './features.js';
import { createNotifications, type NotificationInput } from './notify.js';
import { syncMeetingFileTexts } from './meetingsOcr.js';
import { fullName } from './serializers.js';

// The rules of «صورت‌جلسات» shared by its routes, its import and the scheduler: who sees and changes a
// meeting, and the reminders of actions.

export type MeetingRow = typeof meetings.$inferSelect;
export type OwnerRow = typeof meetingActionOwners.$inferSelect;

/** A meeting without the columns that grow large (stored versions, search text, big-screen state). */
export type MeetingLight = Omit<MeetingRow, 'revisions' | 'searchText' | 'scanText' | 'screen'>;
const { revisions: _revisions, searchText: _searchText, scanText: _scanText, screen: _screen, ...lightColumns } = getTableColumns(meetings);
/** The columns of MeetingLight, for a select that reads many meetings (lists, reports, the digest). */
export const MEETING_LIGHT = lightColumns;

export async function loadMeetingSettings(): Promise<MeetingSettings> {
  const [row] = await db.select({ meetings: settings.meetings }).from(settings).where(eq(settings.id, 'global'));
  return meetingSettings(row?.meetings);
}

export const canManageMeetings = (viewer: Pick<SessionUser, 'permissions'>) => can(viewer, 'meetings.manage');

/** What the viewer is in a meeting. */
export interface Involvement {
  secretary: boolean;
  chair: boolean;
  creator: boolean;
  /** On the list of the meeting (present, absent or «رونوشت»). */
  listed: boolean;
  /** Answers one of its actions. */
  responder: boolean;
  /** Their place on the list, when they are on it. */
  role: 'attendee' | 'informed' | null;
}

export async function involvementOf(viewerId: string, meeting: MeetingRow): Promise<Involvement> {
  return (await involvementsOf(viewerId, [meeting])).get(meeting.id)!;
}

/** What the viewer is in each of several meetings, in two queries. */
export async function involvementsOf(viewerId: string, rows: Pick<MeetingRow, 'id' | 'secretaryId' | 'chairId' | 'createdById'>[]): Promise<Map<string, Involvement>> {
  const ids = [...new Set(rows.map((r) => r.id))];
  const [listed, answering] = ids.length
    ? await Promise.all([
        db.select({ meetingId: meetingPeople.meetingId, role: meetingPeople.role }).from(meetingPeople).where(and(inArray(meetingPeople.meetingId, ids), eq(meetingPeople.employeeId, viewerId))),
        db
          .selectDistinct({ meetingId: meetingActionOwners.meetingId })
          .from(meetingActionOwners)
          .where(and(inArray(meetingActionOwners.meetingId, ids), or(eq(meetingActionOwners.responderId, viewerId), eq(meetingActionOwners.employeeId, viewerId)))),
      ])
    : [[], []];
  const roles = new Map(listed.map((r) => [r.meetingId, r.role]));
  const responding = new Set(answering.map((r) => r.meetingId));
  return new Map(
    rows.map((m) => [
      m.id,
      {
        secretary: m.secretaryId === viewerId,
        chair: m.chairId === viewerId,
        creator: m.createdById === viewerId,
        listed: roles.has(m.id),
        responder: responding.has(m.id),
        role: roles.get(m.id) ?? null,
      },
    ]),
  );
}

export interface MeetingAccess {
  view: boolean;
  /** Sees the whole minutes; otherwise only the actions that are theirs. */
  full: boolean;
  edit: boolean;
  finalize: boolean;
  /** An invited colleague before the minutes are written: sees the invitation (when, where, agenda), not the draft. */
  invitation: boolean;
}

/**
 * A draft is the secretary's (and the chair's and its writer's). Once sent, everyone on its list and everyone
 * answering one of its actions sees it; the person in charge of the module sees every meeting that is not
 * confidential. Someone who only answers an action sees the whole minutes unless it is confidential or the
 * setting says otherwise.
 */
export function accessOf(viewer: SessionUser, meeting: MeetingRow, inv: Involvement, s: MeetingSettings): MeetingAccess {
  const manager = canManageMeetings(viewer) && !meeting.confidential;
  const own = inv.secretary || inv.chair || inv.creator;
  const draft = meeting.status === 'draft';
  const invitation = draft && Boolean(meeting.invitedAt) && inv.listed && !own && !manager;
  const view = own || manager || (!draft && (inv.listed || inv.responder)) || invitation;
  const full = own || manager || inv.listed || (!draft && inv.responder && s.ownersSeeMinutes && !meeting.confidential);
  const open = meeting.status !== 'cancelled';
  return {
    view,
    invitation,
    full: view && full,
    edit: open && (inv.secretary || (draft && inv.creator) || manager),
    finalize: open && meeting.status !== 'final' && (inv.secretary || inv.chair || manager),
  };
}

/**
 * Active colleagues with an account who see «صورت‌جلسات» (while it is in preview, only the pilot group).
 * Given `among`, only those ids are looked up (one notification need not read the whole staff).
 */
export async function meetingPeopleIds(among?: readonly string[]) {
  if (among && among.length === 0) return new Set<string>();
  const config = await featureConfig();
  const people = await db
    .select({ id: employees.id, role: employees.role })
    .from(employees)
    .where(and(eq(employees.isActive, true), eq(employees.hasAccount, true), among ? inArray(employees.id, [...new Set(among)]) : undefined));
  return new Set(people.filter((p) => featureVisible(config, 'meetings', p)).map((p) => p.id));
}

/** Notifications of the module, by email too when the setting says so. */
export async function notifyMeeting(userIds: (string | null | undefined)[], input: Omit<NotificationInput, 'type' | 'linkTab'> & { linkId?: string }, s?: MeetingSettings) {
  const ids = [...new Set(userIds.filter((id): id is string => Boolean(id)))];
  if (ids.length === 0) return;
  const visible = await meetingPeopleIds(ids);
  const to = ids.filter((id) => visible.has(id));
  if (to.length === 0) return;
  const settingsNow = s ?? (await loadMeetingSettings());
  await createNotifications(to, { ...input, type: 'meeting', linkTab: 'meetings' }, { email: settingsNow.email });
  for (const id of to) signalUser(id, 'meetings');
}

export const signalMeeting = (userIds: (string | null | undefined)[]) => {
  for (const id of new Set(userIds)) if (id) signalUser(id, 'meetings');
};

/**
 * Who approves a new date asked beyond the free ones: the secretary, but for the secretary's own action the chair
 * (the secretary only when the meeting has no chair of its own).
 */
export const extensionDeciderId = (m: Pick<MeetingRow, 'secretaryId' | 'chairId'>, o: Pick<OwnerRow, 'responderId'>) =>
  o.responderId && o.responderId === m.secretaryId && m.chairId && m.chairId !== m.secretaryId ? m.chairId : m.secretaryId;

/** Whether the viewer decides on a waiting new date: the one above, or the person in charge for a meeting that is not confidential. */
export const decidesExtension = (viewer: SessionUser, m: Pick<MeetingRow, 'secretaryId' | 'chairId' | 'confidential'>, o: Pick<OwnerRow, 'responderId'>) =>
  viewer.id === extensionDeciderId(m, o) || (canManageMeetings(viewer) && !m.confidential);

// A notification may go out by email too, so of a confidential meeting it says only that something happened
// and where to look: never the text of a decision, a reason or a comment, nor the meeting's title.

/** How a notification names an action: «its decision», or for a confidential meeting only its meeting. */
export const actionName = (m: Pick<MeetingRow, 'confidential' | 'number'>, decision: string, max = 50) =>
  m.confidential ? `اقدامی از جلسهٔ محرمانهٔ ${m.number}` : `«${shorten(decision, max)}»`;

/** The free text (a reason, a comment, a note) a notification carries, held back for a confidential meeting. */
export const noteOf = (m: Pick<MeetingRow, 'confidential'>, text: string, max = 300) => (m.confidential ? 'جزئیات را در پرتال ببینید.' : shorten(text, max));

/** How a notification names a meeting: «its title», or for a confidential one its number. */
export const meetingName = (m: Pick<MeetingRow, 'confidential' | 'number' | 'title'>, max = 60) =>
  m.confidential ? `جلسهٔ محرمانهٔ ${m.number}` : `جلسهٔ «${shorten(m.title, max)}»`;

/** Whole days from one Jalali date to another (negative when `to` is earlier). */
export function daysBetween(from: string, to: string) {
  const a = jalaliToDate(from);
  const b = jalaliToDate(to);
  if (!a || !b) return 0;
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

/** The head of every unit, from the units' pages. */
export async function headsByUnit() {
  return unitHeads(await db.select({ department: departmentPages.department, headId: departmentPages.headId }).from(departmentPages));
}

/** The texts a search looks through: everything written in the meeting, and apart from it the words of its files. */
export async function refreshSearchText(meetingId: string) {
  const [meeting] = await db.select().from(meetings).where(eq(meetings.id, meetingId));
  if (!meeting) return;
  const [people, decisions, owners] = await Promise.all([
    db
      .select({ guest: meetingPeople.guestName, first: employees.firstName, last: employees.lastName })
      .from(meetingPeople)
      .leftJoin(employees, eq(employees.id, meetingPeople.employeeId))
      .where(eq(meetingPeople.meetingId, meetingId)),
    db.select({ text: meetingDecisions.text, tags: meetingDecisions.tags }).from(meetingDecisions).where(eq(meetingDecisions.meetingId, meetingId)),
    db.select({ label: meetingActionOwners.label, result: meetingActionOwners.result }).from(meetingActionOwners).where(eq(meetingActionOwners.meetingId, meetingId)),
  ]);
  const items = await db.select({ title: meetingItems.title, discussion: meetingItems.discussion }).from(meetingItems).where(eq(meetingItems.meetingId, meetingId));
  // The words read from its attached files (scans through OCR); new files are queued to be read.
  const fileTexts = await syncMeetingFileTexts(meetingId, meeting.files);
  const text = [
    meeting.number,
    meeting.title,
    meeting.party,
    meeting.location,
    meeting.place,
    meeting.hostDepartment,
    meeting.agenda,
    ...items.flatMap((i) => [i.title, i.discussion]),
    ...decisions.flatMap((d) => [d.text, ...d.tags]),
    ...owners.flatMap((o) => [o.label, o.result]),
    ...people.map((p) => p.guest || `${p.first ?? ''} ${p.last ?? ''}`),
    ...meeting.files.map((f) => f.name),
  ]
    .filter(Boolean)
    .join(' · ');
  const searchable = (value: string) => normalizeForSearch(value).replace(/\s+/g, ' ').trim();
  await db.update(meetings).set({ searchText: searchable(text), scanText: searchable(fileTexts.join(' \n ')) }).where(eq(meetings.id, meetingId));
}

// ── Reminders ───────────────────────────────────────────────────────────────────────────────────────

type ReminderKind = 'before' | 'due' | 'late' | 'manager' | 'extension' | 'extensionChair';

/** Days back a run of Fridays and holidays may hold reminders (Nowruz is the longest). */
const HOLIDAY_CATCH_UP = 7;
/** Reminders claimed in one statement. */
const CLAIM_BATCH = 500;

interface Due {
  owner: OwnerRow;
  meeting: Pick<MeetingRow, 'id' | 'number' | 'title' | 'secretaryId' | 'chairId' | 'confidential'>;
  decision: string;
}

/** The reminder keys an open action is owed today, oldest step first. */
export function remindersOwed(due: string, today: string, s: MeetingSettings, sent: readonly string[]): { key: string; kind: ReminderKind }[] {
  const owed: { key: string; kind: ReminderKind }[] = [];
  const late = daysBetween(due, today);
  for (const d of s.remindBeforeDays) if (late === -d) owed.push({ key: `b${d}:${due}`, kind: 'before' });
  if (late === 0) owed.push({ key: `d:${due}`, kind: 'due' });
  if (late > 0 && late <= s.lateWindowDays) {
    if (late >= Math.max(1, s.secretaryAfterDays)) owed.push({ key: `s:${due}`, kind: 'late' });
    if (s.managerAfterDays > 0 && late >= s.managerAfterDays) owed.push({ key: `m:${due}`, kind: 'manager' });
  }
  return owed.filter((o) => !sent.includes(o.key));
}

const actionLine = (d: Due) => (d.meeting.confidential ? actionName(d.meeting, d.decision) : `${shorten(d.decision, 70)} (جلسهٔ ${d.meeting.number || d.meeting.title})`);
const actionShort = (d: Due) => (d.meeting.confidential ? actionName(d.meeting, d.decision) : shorten(d.decision, 50));

/**
 * Before the due date, on it and after it: the person who answers an open action is reminded, and when it
 * stays unanswered the secretary and then the person's manager are told. Each person gets one notification
 * a step, however many actions it covers. Runs every minute; each reminder is claimed before it is sent.
 */
export async function processMeetingReminders(now = new Date()) {
  const s = await loadMeetingSettings();
  if (now.getHours() < s.remindHour) return 0;
  const today = toJalali(now);
  // Only the actions that can owe something today: due within the reminder window (with the days a holiday
  // held back), waiting for a new date, or following a unit's head.
  const earliest = addJalaliDays(today, -(s.lateWindowDays + HOLIDAY_CATCH_UP));
  const latest = addJalaliDays(today, Math.max(0, ...s.remindBeforeDays));
  const rows = await db
    .select({ owner: meetingActionOwners, meeting: { id: meetings.id, number: meetings.number, title: meetings.title, secretaryId: meetings.secretaryId, chairId: meetings.chairId, confidential: meetings.confidential }, decision: meetingDecisions.text })
    .from(meetingActionOwners)
    .innerJoin(meetings, eq(meetings.id, meetingActionOwners.meetingId))
    .innerJoin(meetingDecisions, eq(meetingDecisions.id, meetingActionOwners.decisionId))
    .where(
      and(
        eq(meetings.status, 'final'),
        inArray(meetingActionOwners.status, ['open', 'extension']),
        or(
          eq(meetingActionOwners.status, 'extension'),
          and(eq(meetingActionOwners.kind, 'unit'), eq(meetingActionOwners.responderAuto, true)),
          and(gte(meetingActionOwners.dueDate, earliest), lte(meetingActionOwners.dueDate, latest)),
        ),
      ),
    );
  const owed = new Map<ReminderKind, Map<string, Due[]>>();
  const add = (kind: ReminderKind, userId: string | null | undefined, d: Due) => {
    if (!userId) return;
    const byUser = owed.get(kind) ?? new Map<string, Due[]>();
    byUser.set(userId, [...(byUser.get(userId) ?? []), d]);
    owed.set(kind, byUser);
  };
  let heads: Map<string, string> | null = null;
  // A unit's action follows whoever heads the unit now (when nobody was named in particular).
  const following = rows.filter((r) => r.owner.kind === 'unit' && r.owner.responderAuto && r.owner.department);
  if (following.length) {
    heads = await headsByUnit();
    await followUnitHeads(following, heads, s);
  }
  // A Friday or holiday sends nothing; the next working day sends what those days held back too.
  if (s.skipHolidays && (await isDayOff(now))) return 0;
  const days = [today];
  if (s.skipHolidays) {
    for (let i = 1; i <= HOLIDAY_CATCH_UP; i++) {
      const day = addJalaliDays(today, -i);
      const at = jalaliToDate(day);
      if (!at || !(await isDayOff(new Date(at.getTime() + 12 * 3600_000)))) break;
      days.push(day);
    }
  }
  const waiting = rows.filter((r) => r.owner.status === 'extension');
  if (waiting.length) await extensionRemindersOwed(waiting, today, s, add);
  const claims: { row: Due; keys: { key: string; kind: ReminderKind }[] }[] = [];
  for (const row of rows) {
    if (row.owner.status !== 'open') continue;
    const due = row.owner.dueDate;
    if (!due || !row.owner.responderId) continue;
    const keys = new Map<string, { key: string; kind: ReminderKind }>();
    for (const day of days) for (const k of remindersOwed(due, day, s, row.owner.reminded)) keys.set(k.key, k);
    if (keys.size) claims.push({ row, keys: [...keys.values()] });
  }
  // Claimed together in one statement, so a second tick or a restart does not remind twice: a row is claimed
  // only while it is open and has none of today's keys yet.
  const claimed = new Set<string>();
  for (let i = 0; i < claims.length; i += CLAIM_BATCH) {
    const part = claims.slice(i, i + CLAIM_BATCH);
    const payload = JSON.stringify(part.map((c) => ({ id: c.row.owner.id, keys: c.keys.map((k) => k.key) })));
    const { rows: done } = await db.execute<{ id: string }>(sql`
      update meeting_action_owners o
      set reminded = o.reminded || array(select jsonb_array_elements_text(v.keys)), updated_at = now()
      from jsonb_to_recordset(${payload}::jsonb) as v(id text, keys jsonb)
      where o.id = v.id and o.status = 'open' and not (o.reminded && array(select jsonb_array_elements_text(v.keys)))
      returning o.id`);
    for (const r of done) claimed.add(r.id);
  }
  const managed = claims.filter((c) => claimed.has(c.row.owner.id) && c.keys.some((k) => k.kind === 'manager'));
  const people = managed.length
    ? await db
        .select({ id: employees.id, directManagerId: employees.directManagerId, department: employees.department })
        .from(employees)
        .where(inArray(employees.id, [...new Set(managed.map((c) => c.row.owner.responderId!))]))
    : [];
  if (managed.length) heads ??= await headsByUnit();
  for (const { row, keys } of claims) {
    if (!claimed.has(row.owner.id)) continue;
    const d: Due = row;
    // Reminders a holiday held back come as one: a later step stands for the earlier ones.
    const kinds = new Set(keys.map((k) => k.kind));
    if (kinds.has('due') || kinds.has('late')) kinds.delete('before');
    if (kinds.has('late')) kinds.delete('due');
    for (const kind of kinds) {
      if (kind === 'manager') {
        const person = people.find((p) => p.id === row.owner.responderId);
        const manager = person && heads ? managerOf(person, heads) : null;
        if (manager && manager.id !== row.meeting.secretaryId) add('manager', manager.id, d);
      } else {
        add(kind, row.owner.responderId, d);
        if (kind === 'late' && row.meeting.secretaryId && row.meeting.secretaryId !== row.owner.responderId) add('late', row.meeting.secretaryId, d);
      }
    }
  }
  let sent = 0;
  for (const [kind, byUser] of owed) {
    for (const [userId, list] of byUser) {
      const one = list.length === 1 ? list[0] : null;
      const mine = list.every((d) => d.owner.responderId === userId);
      const count = toPersianDigits(list.length);
      const title =
        kind === 'before'
          ? one ? `موعد اقدام نزدیک است: ${actionShort(one)}` : `موعد ${count} اقدام صورت‌جلسه نزدیک است`
          : kind === 'due'
            ? one ? `امروز موعد اقدام است: ${actionShort(one)}` : `امروز موعد ${count} اقدام صورت‌جلسه است`
            : kind === 'late'
              ? mine
                ? one ? `موعد اقدام گذشت: ${actionShort(one)}` : `موعد ${count} اقدام صورت‌جلسه گذشت`
                : `${count} اقدام از جلسه‌های شما بی‌پاسخ مانده است`
              : kind === 'extension'
                ? one ? `درخواست تمدید منتظر تصمیم شماست: ${actionShort(one)}` : `${count} درخواست تمدید منتظر تصمیم شماست`
                : kind === 'extensionChair'
                  ? `${count} درخواست تمدید در جلسه‌های شما بی‌پاسخ مانده است`
                  : `${count} اقدام عقب‌افتادهٔ همکارانتان`;
      const ask = 'بگویید انجام شد یا نه؛ اگر انجام نشده، دلیل و تاریخ تازه را بنویسید.';
      const message =
        kind === 'due' || (kind === 'late' && mine)
          ? `${one ? actionLine(one) : list.map(actionLine).join('، ')}. ${ask}`
          : list.map(actionLine).join('، ');
      const toFollowUp = kind === 'extension' || kind === 'extensionChair' || !(kind === 'before' || kind === 'due' || mine);
      await notifyMeeting([userId], { title, message: shorten(message, 400), ...(one ? { linkId: `action:${one.owner.id}` } : { linkId: toFollowUp ? 'followup' : 'mine' }) }, s);
      sent++;
    }
  }
  return sent;
}

/** Hands a unit's open actions to the unit's new head, with a line in their history; the new head is told. */
async function followUnitHeads(rows: Due[], heads: Map<string, string>, s: MeetingSettings) {
  const moved = new Map<string, Due[]>();
  for (const row of rows) {
    const head = heads.get(row.owner.department);
    if (!head || head === row.owner.responderId) continue;
    const [claimed] = await db
      .update(meetingActionOwners)
      .set({ responderId: head, updatedAt: new Date() })
      .where(and(eq(meetingActionOwners.id, row.owner.id), eq(meetingActionOwners.updatedAt, row.owner.updatedAt)))
      .returning({ updatedAt: meetingActionOwners.updatedAt });
    if (!claimed) continue;
    const names = await namesOf([row.owner.responderId, head]);
    await db.insert(meetingActionEvents).values({
      id: newId('me'),
      ownerId: row.owner.id,
      actorId: null,
      kind: 'changed',
      reason: `رئیس واحد ${row.owner.department} عوض شد (پاسخ‌گو: ${(row.owner.responderId && names.get(row.owner.responderId)?.name) || '—'} ← ${names.get(head)?.name ?? ''})`,
    });
    // The rest of this tick goes on with the new head.
    row.owner = { ...row.owner, responderId: head, updatedAt: claimed.updatedAt };
    moved.set(head, [...(moved.get(head) ?? []), row]);
  }
  for (const [head, list] of moved) {
    await notifyMeeting([head], {
      title: list.length === 1 ? `اقدامی از واحد شما به شما رسید: ${actionShort(list[0])}` : `${toPersianDigits(list.length)} اقدام صورت‌جلسهٔ واحد به شما رسید`,
      message: `${list.map(actionLine).join('، ')}. پیش‌تر رئیس قبلی واحد پاسخ‌گوی آن بود.`.slice(0, 400),
      linkId: list.length === 1 ? `action:${list[0].owner.id}` : 'mine',
    }, s);
  }
}

/**
 * A new date waiting for approval: the one who decides is reminded each day it waits (by the setting), and the
 * chair is told once when it has waited the set number of days. Keys: `xs:<day>` for the daily reminder (the
 * older ones are dropped), `xc:<day asked>` for the chair.
 */
async function extensionRemindersOwed(rows: Due[], today: string, s: MeetingSettings, add: (kind: ReminderKind, userId: string | null | undefined, d: Due) => void) {
  const asked = new Map<string, string>();
  const events = await db
    .select({ ownerId: meetingActionEvents.ownerId, at: meetingActionEvents.createdAt })
    .from(meetingActionEvents)
    .where(and(inArray(meetingActionEvents.ownerId, rows.map((r) => r.owner.id)), eq(meetingActionEvents.kind, 'extension_requested')))
    .orderBy(meetingActionEvents.createdAt);
  for (const e of events) asked.set(e.ownerId, toJalali(e.at));
  for (const row of rows) {
    const day = asked.get(row.owner.id) ?? toJalali(row.owner.updatedAt);
    const waited = daysBetween(day, today);
    if (waited < 1) continue;
    const decider = extensionDeciderId(row.meeting, row.owner);
    const keys: { key: string; kind: ReminderKind; to: string | null }[] = [];
    if (s.extensionReminders && !row.owner.reminded.includes(`xs:${today}`)) keys.push({ key: `xs:${today}`, kind: 'extension', to: decider });
    const chair = row.meeting.chairId;
    if (s.extensionEscalateDays > 0 && waited >= s.extensionEscalateDays && chair && chair !== decider && !row.owner.reminded.includes(`xc:${day}`)) {
      keys.push({ key: `xc:${day}`, kind: 'extensionChair', to: chair });
    }
    if (keys.length === 0) continue;
    const kept = row.owner.reminded.filter((k) => !k.startsWith('xs:'));
    const [claimed] = await db
      .update(meetingActionOwners)
      .set({ reminded: [...kept, ...keys.map((k) => k.key)], updatedAt: new Date() })
      .where(and(eq(meetingActionOwners.id, row.owner.id), eq(meetingActionOwners.updatedAt, row.owner.updatedAt), eq(meetingActionOwners.status, 'extension')))
      .returning({ id: meetingActionOwners.id });
    if (!claimed) continue;
    for (const k of keys) add(k.kind, k.to, row);
  }
}

/**
 * When the time to approve the minutes runs out, silence counts as approval and the secretary is told the
 * minutes can be made final.
 */
export async function processMeetingReviews(now = new Date()) {
  const today = toJalali(now);
  const due = await db.select().from(meetings).where(eq(meetings.status, 'review'));
  let told = 0;
  for (const m of due) {
    if (m.readyNotifiedAt || !m.approvalDeadline || m.approvalDeadline >= today) continue;
    const [claimed] = await db
      .update(meetings)
      .set({ readyNotifiedAt: now })
      .where(and(eq(meetings.id, m.id), eq(meetings.status, 'review')))
      .returning({ id: meetings.id });
    if (!claimed) continue;
    await db
      .update(meetingPeople)
      .set({ approval: 'approved', answeredAt: now })
      .where(and(eq(meetingPeople.meetingId, m.id), eq(meetingPeople.approval, 'pending')));
    const comments = await db.select({ id: meetingPeople.id }).from(meetingPeople).where(and(eq(meetingPeople.meetingId, m.id), eq(meetingPeople.approval, 'commented')));
    await notifyMeeting([m.secretaryId], {
      title: comments.length ? `مهلت تأیید صورت‌جلسهٔ ${m.number} تمام شد و نظرهایی مانده است` : `صورت‌جلسهٔ ${m.number} آمادهٔ نهایی شدن است`,
      message: comments.length
        ? 'مهلت تأیید حاضران تمام شد. نظرهای حاضران را ببینید، صورت‌جلسه را اصلاح کنید و نهایی کنید.'
        : 'مهلت تأیید حاضران تمام شد و کسی نظری نداد؛ صورت‌جلسه را نهایی کنید تا اقدام‌ها به مسئولانشان برسد.',
      linkId: m.id,
    });
    told++;
  }
  return told;
}

/** «امروز» plus days, for the review deadline. */
export const reviewDeadline = (s: MeetingSettings, now = new Date()) => addJalaliDays(toJalali(now), s.approvalDays);

/** Names of colleagues by id. */
export async function namesOf(ids: (string | null | undefined)[]) {
  const list = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (list.length === 0) return new Map<string, { id: string; name: string; avatarUrl: string; position: string; department: string }>();
  const rows = await db
    .select({ id: employees.id, firstName: employees.firstName, lastName: employees.lastName, avatarUrl: employees.avatarUrl, position: employees.position, department: employees.department })
    .from(employees)
    .where(inArray(employees.id, list));
  return new Map(rows.map((r) => [r.id, { id: r.id, name: fullName(r), avatarUrl: r.avatarUrl, position: r.position, department: r.department }]));
}

/** «۱۴۰۵/۰۹/۲۰ ساعت ۱۰:۰۰ تا ۱۱:۳۰، اتاق جلسات» */
export function meetingWhen(m: Pick<MeetingRow, 'date' | 'startTime' | 'endTime' | 'place' | 'location'>) {
  const time = m.startTime ? ` ساعت ${m.startTime}${m.endTime ? ` تا ${m.endTime}` : ''}` : '';
  const where = [m.place, m.location].filter(Boolean).join('، ');
  return toPersianDigits(`${m.date ?? ''}${time}${where ? `، ${where}` : ''}`);
}

/**
 * The day before an invited meeting (by the setting), its attendees who did not decline, its secretary and
 * its chair are reminded once; a new date reminds them again.
 */
export async function processMeetingInviteReminders(now = new Date()) {
  const s = await loadMeetingSettings();
  if (s.meetingReminderDays <= 0 || now.getHours() < s.remindHour) return 0;
  const day = addJalaliDays(toJalali(now), s.meetingReminderDays);
  const due = await db.select().from(meetings).where(and(eq(meetings.date, day), isNotNull(meetings.invitedAt), ne(meetings.status, 'cancelled')));
  let sent = 0;
  for (const m of due) {
    if (m.remindedFor === day) continue;
    const [claimed] = await db
      .update(meetings)
      .set({ remindedFor: day })
      .where(and(eq(meetings.id, m.id), or(isNull(meetings.remindedFor), ne(meetings.remindedFor, day))))
      .returning({ id: meetings.id });
    if (!claimed) continue;
    const people = await db
      .select({ id: meetingPeople.employeeId })
      .from(meetingPeople)
      .where(and(eq(meetingPeople.meetingId, m.id), eq(meetingPeople.role, 'attendee'), ne(meetingPeople.rsvp, 'no')));
    await notifyMeeting([...people.map((p) => p.id), m.secretaryId, m.chairId], {
      title: s.meetingReminderDays === 1 ? `یادآوری: ${meetingName(m, 50)} فرداست` : `یادآوری ${meetingName(m, 50)}`,
      message: meetingWhen(m),
      linkId: m.id,
    }, s);
    sent++;
  }
  return sent;
}

/**
 * The viewer's meetings as entries of the portal calendar: those they write or chair, and those they are
 * invited to (or whose minutes they are on). Old meetings brought in from the Excel files stay off it.
 */
export async function calendarMeetingsFor(viewerId: string) {
  const listed = db.select({ id: meetingPeople.meetingId }).from(meetingPeople).where(eq(meetingPeople.employeeId, viewerId));
  const rows = await db
    .select()
    .from(meetings)
    .where(
      and(
        ne(meetings.status, 'cancelled'),
        isNotNull(meetings.date),
        isNull(meetings.importId),
        or(
          eq(meetings.secretaryId, viewerId),
          eq(meetings.chairId, viewerId),
          eq(meetings.createdById, viewerId),
          and(inArray(meetings.id, listed), or(ne(meetings.status, 'draft'), isNotNull(meetings.invitedAt))),
        ),
      ),
    );
  const mine = rows.length
    ? await db
        .select({ meetingId: meetingPeople.meetingId, role: meetingPeople.role, rsvp: meetingPeople.rsvp })
        .from(meetingPeople)
        .where(and(eq(meetingPeople.employeeId, viewerId), inArray(meetingPeople.meetingId, rows.map((r) => r.id))))
    : [];
  return rows.map((m) => {
    const me = mine.find((x) => x.meetingId === m.id);
    return {
      id: `meeting:${m.id}`,
      meetingId: m.id,
      title: m.title,
      date: m.date as string,
      type: 'meeting' as const,
      description: m.confidential ? '' : shorten(m.agenda, 400),
      time: m.startTime ?? undefined,
      endTime: m.endTime ?? undefined,
      location: [m.place, m.location].filter(Boolean).join('، ') || undefined,
      createdAt: m.createdAt.toISOString(),
      targetDepartments: [],
      targetLocations: [],
      targetRoles: [],
      targetUserIds: [],
      targetUserCount: 0,
      notify: false,
      rsvp: false,
      forMe: true,
      myRsvp: me?.rsvp === 'yes' ? true : me?.rsvp === 'no' ? false : null,
      meetingRole: me?.role ?? null,
    };
  });
}
