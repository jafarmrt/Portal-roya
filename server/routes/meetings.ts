import { and, desc, eq, gt, ilike, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { currentJalaliYear, isValidJalaliDate, TIME_RE, toJalali, toPersianDigits } from '../../shared/jalali.js';
import {
  ACTION_STATUSES,
  actionOpen,
  ATTENDANCE,
  DECISION_MAX,
  DECISIONS_PER_ITEM_MAX,
  DEFAULT_MEETING_SCREEN,
  DEFAULT_MEETING_SETTINGS,
  formatMeetingNumber,
  MEETING_FILES_MAX,
  MEETING_ITEMS_MAX,
  MEETING_KINDS,
  MEETING_PEOPLE_MAX,
  MEETING_ROLES,
  MEETING_SCREEN_SCENES,
  MEETING_STATUSES,
  MEETING_TEXT_MAX,
  MEETING_TITLE_MAX,
  meetingSettings,
  nextSeriesDate,
  ordinalFa,
  OWNER_KINDS,
  OWNERS_PER_DECISION_MAX,
  REASON_MAX,
  SCREEN_FOLLOW_UPS,
  SERIES_MEMBERS_MAX,
  SERIES_RECURRENCES,
  shorten,
  validFormat,
  validOcrLanguages,
  type MeetingScreenScene,
  type MeetingSettings,
} from '../../shared/meetings.js';
import { normalizeForSearch } from '../../shared/search.js';
import { addJalaliDays } from '../../shared/todos.js';
import { audit } from '../audit.js';
import type { SessionUser } from '../auth.js';
import { db } from '../db/index.js';
import {
  employees,
  eventScreens,
  meetingActionEvents,
  meetingActionOwners,
  meetingCounters,
  meetingDecisions,
  meetingFileTexts,
  meetingItems,
  meetingPeople,
  meetingRemovedActions,
  meetings,
  meetingSeries,
  settings,
  type MeetingFile,
} from '../db/schema.js';
import { HttpError, currentUser, newId, parse, route } from '../http.js';
import {
  accessOf,
  actionName,
  canManageMeetings,
  daysBetween,
  decidesExtension,
  extensionDeciderId,
  headsByUnit,
  involvementOf,
  involvementsOf,
  loadMeetingSettings,
  meetingName,
  meetingPeopleIds,
  namesOf,
  meetingWhen,
  noteOf,
  notifyMeeting,
  refreshSearchText,
  reviewDeadline,
  signalMeeting,
  type MeetingRow,
  MEETING_LIGHT,
  type OwnerRow,
} from '../meetings.js';
import { claimMeetingFiles } from '../meetingFiles.js';
import { meetingFileTextCounts, requeueMeetingFileTexts } from '../meetingsOcr.js';
import { engineProblem, ocrEngine } from '../ocr.js';
import { config } from '../config.js';
import { eventToIcs } from '../ics.js';
import { fullName } from '../serializers.js';
import { recordScope } from '../settingsHistory.js';
import { meetingFilesRouter } from './meetingFiles.js';
import { meetingsImportRouter } from './meetingsImport.js';
import { meetingsReportsRouter } from './meetingsReports.js';

// «صورت‌جلسات»: meetings, their minutes, the attendees' approval and the follow-up of every action.

export const meetingsRouter = Router();
meetingsRouter.use(meetingFilesRouter);
meetingsRouter.use(meetingsImportRouter);
meetingsRouter.use(meetingsReportsRouter);

const id = z.string().min(1).max(100);
const jalali = z.string().refine(isValidJalaliDate, 'تاریخ را درست وارد کنید.');
const time = z.string().regex(TIME_RE, 'ساعت را درست وارد کنید.');
const file = z.object({ name: z.string().max(300), url: z.string().max(500).startsWith('/'), size: z.number().int().min(0), mimeType: z.string().max(200) });
const files = z.array(file).max(MEETING_FILES_MAX);
const reason = z.string().trim().min(3, 'دلیل را بنویسید.').max(REASON_MAX);

const ownerSchema = z.object({
  id: id.optional(),
  kind: z.enum(OWNER_KINDS.map((k) => k.id) as ['person', 'unit', 'external']),
  employeeId: id.nullish(),
  department: z.string().trim().max(200).optional(),
  label: z.string().trim().max(200).optional(),
  responderId: id.nullish(),
  dueDate: jalali.nullish(),
});

const decisionSchema = z.object({
  id: id.optional(),
  text: z.string().trim().min(1, 'متن مصوبه را بنویسید.').max(DECISION_MAX),
  followUp: z.boolean().default(false),
  tags: z.array(z.string().trim().min(1).max(40)).max(10).default([]),
  owners: z.array(ownerSchema).max(OWNERS_PER_DECISION_MAX).default([]),
});

const itemSchema = z.object({
  id: id.optional(),
  title: z.string().trim().max(MEETING_TITLE_MAX).default(''),
  discussion: z.string().trim().max(MEETING_TEXT_MAX).default(''),
  decisions: z.array(decisionSchema).max(DECISIONS_PER_ITEM_MAX).default([]),
});

const personSchema = z.object({
  employeeId: id.nullish(),
  guestName: z.string().trim().max(200).optional(),
  role: z.enum(MEETING_ROLES).default('attendee'),
  attendance: z.enum(ATTENDANCE.map((a) => a.id) as ['present', 'absent', 'excused']).default('present'),
});

const meetingSchema = z.object({
  kind: z.enum(MEETING_KINDS.map((k) => k.id) as ['internal', 'external']),
  title: z.string().trim().min(1, 'عنوان جلسه را بنویسید.').max(MEETING_TITLE_MAX),
  date: jalali,
  startTime: time.nullish(),
  endTime: time.nullish(),
  location: z.string().trim().max(200).default(''),
  place: z.string().trim().max(300).default(''),
  hostDepartment: z.string().trim().max(200).default(''),
  party: z.string().trim().max(300).default(''),
  agenda: z.string().trim().max(MEETING_TEXT_MAX).default(''),
  secretaryId: id.nullish(),
  chairId: id.nullish(),
  confidential: z.boolean().default(false),
  people: z.array(personSchema).max(MEETING_PEOPLE_MAX).default([]),
  items: z.array(itemSchema).max(MEETING_ITEMS_MAX).default([]),
  files: files.default([]),
  /** The series («کمیته») the meeting belongs to. */
  seriesId: id.nullish(),
  /** Why final minutes are corrected. */
  reason: z.string().trim().max(REASON_MAX).optional(),
  /** The secretary saw that the correction takes answered actions off the minutes, and goes on. */
  confirmRemoval: z.boolean().optional(),
  /** While the attendees approve: a small correction (a typo) that keeps the approvals already given. */
  keepApprovals: z.boolean().optional(),
});
type MeetingInput = z.infer<typeof meetingSchema>;

async function meetingOf(meetingId: string) {
  const [row] = await db.select().from(meetings).where(eq(meetings.id, meetingId));
  if (!row) throw new HttpError(404, 'جلسه پیدا نشد.');
  return row;
}

async function accessFor(viewer: SessionUser, meeting: MeetingRow, s?: MeetingSettings) {
  const inv = await involvementOf(viewer.id, meeting);
  return { inv, access: accessOf(viewer, meeting, inv, s ?? (await loadMeetingSettings())) };
}

/** Where a meeting's number comes from: its kind, its Jalali year and, when the setting says so, its branch. */
function numberRun(m: Pick<MeetingRow, 'kind' | 'date' | 'year' | 'location'>, s: MeetingSettings) {
  const year = Number((m.date ?? '').slice(0, 4)) || m.year || currentJalaliYear();
  const branch = s.numberPerBranch ? m.location.trim() : '';
  return { kind: m.kind, year, branch, key: `${m.kind}|${year}|${branch}` };
}

/**
 * The next number of a run, taken under the counter's row lock, so two meetings sent at the same moment never
 * share one. A run that imported or older meetings already use goes on after their highest number.
 */
async function nextNumber(run: ReturnType<typeof numberRun>, s: MeetingSettings) {
  const highest = sql`(select coalesce(max(${meetings.seq}), 0) from ${meetings} where ${meetings.kind} = ${run.kind} and ${meetings.year} = ${run.year}${
    run.branch ? sql` and trim(${meetings.location}) = ${run.branch}` : sql``
  })`;
  const [row] = await db
    .insert(meetingCounters)
    .values({ key: run.key, last: sql`${highest} + 1` })
    .onConflictDoUpdate({ target: meetingCounters.key, set: { last: sql`greatest(${meetingCounters.last}, ${highest}) + 1`, updatedAt: new Date() } })
    .returning({ last: meetingCounters.last });
  const seq = row.last;
  return { year: run.year, seq, number: formatMeetingNumber(run.kind === 'internal' ? s.internalNumberFormat : s.externalNumberFormat, run.year, seq) };
}

/**
 * A meeting gets its number when it is first sent for approval, made final or its invitation goes out: a draft
 * that is thrown away leaves no gap, and the numbers follow the order the meetings were really held in.
 */
async function ensureNumber(meeting: MeetingRow, s: MeetingSettings): Promise<MeetingRow> {
  if (meeting.seq !== null && meeting.number) return meeting;
  const { year, seq, number } = await nextNumber(numberRun(meeting, s), s);
  const [numbered] = await db
    .update(meetings)
    .set({ year, seq, number })
    .where(and(eq(meetings.id, meeting.id), isNull(meetings.seq)))
    .returning();
  return numbered ?? (await meetingOf(meeting.id));
}

/** Checks the people named in the minutes and works out who answers each action. */
/** What the minutes already hold: a person kept as they were is not refused for having lost their account since. */
interface KeptPeople {
  secretaryId: string | null;
  chairId: string | null;
  responders: Map<string, string | null>;
  /** The unit actions that follow whoever heads the unit. */
  auto: Set<string>;
}

async function resolveInput(input: MeetingInput, viewer: SessionUser, kept?: KeptPeople) {
  const visible = await meetingPeopleIds();
  const heads = await headsByUnit();
  const named = [
    input.secretaryId,
    input.chairId,
    ...input.people.map((p) => p.employeeId),
    ...input.items.flatMap((i) => i.decisions.flatMap((d) => d.owners.flatMap((o) => [o.employeeId, o.responderId]))),
  ].filter((x): x is string => Boolean(x));
  const known = await namesOf(named);
  for (const pid of named) if (!known.has(pid)) throw new HttpError(400, 'یکی از همکاران انتخاب‌شده پیدا نشد.');
  const needsAccount = (pid: string | null | undefined, what: string) => {
    if (pid && !visible.has(pid)) throw new HttpError(400, `بخش «صورت‌جلسات» برای ${known.get(pid)?.name ?? 'این همکار'} (${what}) هنوز باز نیست یا حساب فعال ندارد.`);
  };
  if (!kept || (input.secretaryId ?? viewer.id) !== kept.secretaryId) needsAccount(input.secretaryId ?? viewer.id, 'دبیر');
  if (input.chairId && input.chairId !== kept?.chairId) needsAccount(input.chairId, 'رئیس جلسه');
  for (const p of input.people) if (!p.employeeId && !p.guestName) throw new HttpError(400, 'برای مهمان بیرونی نام بنویسید.');
  const items = input.items.map((item) => ({
    ...item,
    decisions: item.decisions.map((d) => ({
      ...d,
      owners: d.followUp
        ? d.owners.map((o) => {
            let responderId: string | null = o.responderId ?? null;
            let responderAuto = false;
            let label = o.label ?? '';
            if (o.kind === 'person') {
              if (!o.employeeId) throw new HttpError(400, `برای مصوبهٔ «${shorten(d.text, 40)}» مسئول را انتخاب کنید.`);
              responderId = o.employeeId;
              label = known.get(o.employeeId)?.name ?? label;
            } else if (o.kind === 'unit') {
              if (!o.department) throw new HttpError(400, `برای مصوبهٔ «${shorten(d.text, 40)}» واحد مسئول را انتخاب کنید.`);
              // Nobody named, or the head the unit had (kept as it was): it follows the unit's head of today.
              const followsHead = !responderId || Boolean(o.id && kept?.auto.has(o.id) && kept.responders.get(o.id) === responderId);
              if (followsHead && heads.get(o.department)) {
                responderId = heads.get(o.department) ?? null;
                responderAuto = true;
              }
              if (!responderId) throw new HttpError(400, `واحد «${o.department}» مسئول ندارد؛ کسی را که از طرف واحد پاسخ می‌دهد انتخاب کنید.`);
              label = o.department;
            } else {
              if (!label) throw new HttpError(400, `برای مصوبهٔ «${shorten(d.text, 40)}» نام طرف بیرونی را بنویسید.`);
              if (!responderId) throw new HttpError(400, `برای «${label}» پیگیر داخلی را انتخاب کنید؛ او به جای طرف بیرونی پاسخ می‌دهد.`);
            }
            // Someone who left still stands on the actions already given them; the secretary hands those on («واگذاری»).
            if (!(o.id && kept?.responders.has(o.id) && kept.responders.get(o.id) === responderId)) needsAccount(responderId, 'مسئول پاسخ');
            if (!o.dueDate) throw new HttpError(400, `برای مصوبهٔ «${shorten(d.text, 40)}» موعد را مشخص کنید.`);
            if (o.dueDate < input.date) throw new HttpError(400, 'موعد اقدام نمی‌تواند پیش از تاریخ جلسه باشد.');
            return { ...o, responderId, responderAuto, label };
          })
        : [],
    })),
  }));
  for (const item of items) for (const d of item.decisions) if (d.followUp && d.owners.length === 0) throw new HttpError(400, `برای مصوبهٔ «${shorten(d.text, 40)}» که پیگیری دارد دست‌کم یک مسئول بگذارید.`);
  return { items, known };
}

interface SaveOptions {
  /** The minutes are final: changes reach the people responsible, and an action taken off them is kept aside. */
  final: boolean;
  /** The version before a correction, written in the same transaction as the correction. */
  revision?: { reason: string; snapshot: unknown };
}

/**
 * Writes the minutes: the meeting's own fields and its people, topics, decisions and the people responsible.
 * Rows sent with their id are kept (an action keeps its answers and history); the rest are new; what is no
 * longer sent goes. On final minutes an action that goes is kept, with its whole history, among the meeting's
 * «اقدام‌های برداشته‌شده»; when one of them was already answered the secretary is asked first
 * (409 `confirm_removal`).
 */
async function saveMinutes(meeting: MeetingRow, input: MeetingInput, viewer: SessionUser, o: SaveOptions) {
  const { final } = o;
  const before = await db
    .select({ id: meetingActionOwners.id, responderId: meetingActionOwners.responderId, responderAuto: meetingActionOwners.responderAuto })
    .from(meetingActionOwners)
    .where(eq(meetingActionOwners.meetingId, meeting.id));
  const { items } = await resolveInput(input, viewer, {
    secretaryId: meeting.secretaryId,
    chairId: meeting.chairId,
    responders: new Map(before.map((b) => [b.id, b.responderId])),
    auto: new Set(before.filter((b) => b.responderAuto).map((b) => b.id)),
  });
  if (input.seriesId && input.seriesId !== meeting.seriesId) {
    const [series] = await db.select().from(meetingSeries).where(eq(meetingSeries.id, input.seriesId));
    if (!series || !seriesVisible(viewer, series)) throw new HttpError(400, 'سری جلسه پیدا نشد.');
    if (!(await mayJoinSeries(viewer, series))) throw new HttpError(403, 'جلسه را فقط دبیر، رئیس و اعضای یک سری به آن سری اضافه می‌کنند.');
  }
  const changes: { ownerId: string; kind: 'new' | 'changed'; responderId: string | null; oldDue?: string | null; newDue?: string | null }[] = [];
  await db.transaction(async (tx) => {
    const files = await claimMeetingFiles(input.files as MeetingFile[], { viewerId: viewer.id, meetingId: meeting.id, kept: meeting.files, tx });
    await tx
      .update(meetings)
      .set({
        kind: input.kind,
        title: input.title,
        date: input.date,
        startTime: input.startTime ?? null,
        endTime: input.endTime ?? null,
        location: input.location,
        place: input.place,
        hostDepartment: input.hostDepartment,
        party: input.kind === 'external' ? input.party : '',
        agenda: input.agenda,
        secretaryId: input.secretaryId ?? meeting.secretaryId ?? viewer.id,
        chairId: input.chairId ?? null,
        confidential: input.confidential,
        files,
        seriesId: input.seriesId ?? null,
        ...(o.revision ? { revisions: [...meeting.revisions, { at: new Date().toISOString(), byId: viewer.id, ...o.revision }].slice(-20) } : {}),
        updatedAt: new Date(),
      })
      .where(eq(meetings.id, meeting.id));

    // People: replaced, but an attendee keeps their approval when they stay on the list.
    const oldPeople = await tx.select().from(meetingPeople).where(eq(meetingPeople.meetingId, meeting.id));
    await tx.delete(meetingPeople).where(eq(meetingPeople.meetingId, meeting.id));
    const seen = new Set<string>();
    const people = input.people.filter((p) => {
      const key = p.employeeId ?? `guest:${p.guestName}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    if (people.length > 0) {
      await tx.insert(meetingPeople).values(
        people.map((p, order) => {
          const before = p.employeeId ? oldPeople.find((o) => o.employeeId === p.employeeId) : undefined;
          return {
            id: newId('mp'),
            meetingId: meeting.id,
            employeeId: p.employeeId ?? null,
            guestName: p.employeeId ? '' : (p.guestName ?? ''),
            role: p.role,
            attendance: p.role === 'informed' ? ('absent' as const) : p.attendance,
            approval: before?.approval ?? 'none',
            comment: before?.comment ?? '',
            answeredAt: before?.answeredAt ?? null,
            rsvp: before?.rsvp ?? 'none',
            readAt: before?.readAt ?? null,
            order,
          };
        }),
      );
    }

    const oldItems = new Set((await tx.select({ id: meetingItems.id }).from(meetingItems).where(eq(meetingItems.meetingId, meeting.id))).map((r) => r.id));
    const decisionRows = await tx.select().from(meetingDecisions).where(eq(meetingDecisions.meetingId, meeting.id));
    const oldDecisions = new Set(decisionRows.map((r) => r.id));
    const oldOwners = new Map((await tx.select().from(meetingActionOwners).where(eq(meetingActionOwners.meetingId, meeting.id))).map((r) => [r.id, r]));
    const keptItems = new Set<string>();
    const keptDecisions = new Set<string>();
    const keptOwners = new Set<string>();
    for (const [itemOrder, item] of items.entries()) {
      const itemId = item.id && oldItems.has(item.id) ? item.id : newId('mi');
      keptItems.add(itemId);
      await tx
        .insert(meetingItems)
        .values({ id: itemId, meetingId: meeting.id, order: itemOrder, title: item.title, discussion: item.discussion })
        .onConflictDoUpdate({ target: meetingItems.id, set: { order: itemOrder, title: item.title, discussion: item.discussion } });
      for (const [decisionOrder, d] of item.decisions.entries()) {
        const decisionId = d.id && oldDecisions.has(d.id) ? d.id : newId('md');
        keptDecisions.add(decisionId);
        await tx
          .insert(meetingDecisions)
          .values({ id: decisionId, meetingId: meeting.id, itemId, order: decisionOrder, text: d.text, followUp: d.followUp, tags: d.tags })
          .onConflictDoUpdate({ target: meetingDecisions.id, set: { itemId, order: decisionOrder, text: d.text, followUp: d.followUp, tags: d.tags } });
        for (const o of d.owners) {
          const before = o.id ? oldOwners.get(o.id) : undefined;
          const values = {
            kind: o.kind,
            label: o.label,
            employeeId: o.kind === 'person' ? (o.employeeId ?? null) : null,
            department: o.kind === 'unit' ? (o.department ?? '') : '',
            responderId: o.responderId,
            responderAuto: o.responderAuto,
          };
          if (before && before.decisionId === decisionId) {
            keptOwners.add(before.id);
            const dueChanged = (o.dueDate ?? null) !== before.dueDate && actionOpen(before.status);
            await tx
              .update(meetingActionOwners)
              .set({
                ...values,
                ...(dueChanged ? { dueDate: o.dueDate ?? null, reminded: [] } : {}),
                ...(before.status === 'open' || before.status === 'extension' ? {} : {}),
                updatedAt: new Date(),
              })
              .where(eq(meetingActionOwners.id, before.id));
            if (final && (dueChanged || before.responderId !== o.responderId)) {
              changes.push({ ownerId: before.id, kind: 'changed', responderId: o.responderId, oldDue: before.dueDate, newDue: o.dueDate ?? null });
            }
          } else {
            const ownerId = newId('mo');
            keptOwners.add(ownerId);
            await tx.insert(meetingActionOwners).values({
              id: ownerId,
              decisionId,
              meetingId: meeting.id,
              ...values,
              originalDue: o.dueDate ?? null,
              dueDate: o.dueDate ?? null,
              status: 'open',
            });
            if (final) changes.push({ ownerId, kind: 'new', responderId: o.responderId });
          }
        }
      }
    }
    const goneOwners = [...oldOwners.keys()].filter((k) => !keptOwners.has(k));
    if (goneOwners.length && final) {
      await keepRemovedActions(
        tx,
        meeting,
        goneOwners.map((k) => oldOwners.get(k)!),
        decisionRows,
        viewer,
        input,
      );
    }
    if (goneOwners.length) await tx.delete(meetingActionOwners).where(inArray(meetingActionOwners.id, goneOwners));
    const goneDecisions = [...oldDecisions].filter((k) => !keptDecisions.has(k));
    if (goneDecisions.length) await tx.delete(meetingDecisions).where(inArray(meetingDecisions.id, goneDecisions));
    const goneItems = [...oldItems].filter((k) => !keptItems.has(k));
    if (goneItems.length) await tx.delete(meetingItems).where(inArray(meetingItems.id, goneItems));
    for (const c of changes) {
      await tx.insert(meetingActionEvents).values({
        id: newId('me'),
        ownerId: c.ownerId,
        actorId: viewer.id,
        kind: c.kind === 'new' ? 'changed' : 'changed',
        reason: input.reason ?? '',
        oldDue: c.oldDue ?? null,
        newDue: c.newDue ?? null,
      });
    }
  });
  await refreshSearchText(meeting.id);
  return changes;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Actions taken off final minutes: each is kept as it stood (who, due date, answer, proof) with its history,
 * before its row and its events go. When one had already been answered, the secretary is asked first.
 */
async function keepRemovedActions(
  tx: Tx,
  meeting: MeetingRow,
  gone: OwnerRow[],
  decisionRows: (typeof meetingDecisions.$inferSelect)[],
  viewer: SessionUser,
  input: MeetingInput,
) {
  const events = await tx.select().from(meetingActionEvents).where(inArray(meetingActionEvents.ownerId, gone.map((g) => g.id))).orderBy(meetingActionEvents.createdAt);
  const text = (g: OwnerRow) => decisionRows.find((d) => d.id === g.decisionId)?.text ?? '';
  const answered = gone.filter((g) => g.status !== 'open' || g.extensions > 0 || events.some((e) => e.ownerId === g.id && e.kind !== 'changed'));
  if (answered.length && !input.confirmRemoval) {
    const list = answered.slice(0, 3).map((g) => `«${shorten(text(g), 40)}» (${g.label})`).join('، ');
    throw new HttpError(
      409,
      `با این اصلاح ${toPersianDigits(answered.length)} اقدام که پاسخ یا سابقه دارد از صورت‌جلسه برداشته می‌شود: ${list}${answered.length > 3 ? ' و…' : ''}. پاسخ و سابقهٔ آن‌ها در بخش «اقدام‌های برداشته‌شده» همین جلسه می‌ماند.`,
      'confirm_removal',
    );
  }
  const names = await namesOf(gone.flatMap((g) => [g.responderId, g.employeeId]).concat(events.map((e) => e.actorId)));
  await tx.insert(meetingRemovedActions).values(
    gone.map((g) => ({
      id: newId('mra'),
      meetingId: meeting.id,
      ownerId: g.id,
      decision: text(g),
      reason: input.reason ?? '',
      removedById: viewer.id,
      snapshot: {
        kind: g.kind,
        label: g.label,
        employeeId: g.employeeId,
        department: g.department,
        responderId: g.responderId,
        responder: g.responderId ? (names.get(g.responderId)?.name ?? '') : '',
        originalDue: g.originalDue,
        dueDate: g.dueDate,
        status: g.status,
        extensions: g.extensions,
        requestedDue: g.requestedDue,
        requestReason: g.requestReason,
        result: g.result,
        evidence: g.evidence,
        doneAt: g.doneAt,
        doneOnTime: g.doneOnTime,
        createdAt: g.createdAt.toISOString(),
        history: events
          .filter((e) => e.ownerId === g.id)
          .map((e) => ({ id: e.id, kind: e.kind, by: e.actorId ? (names.get(e.actorId)?.name ?? '') : '', reason: e.reason, oldDue: e.oldDue, newDue: e.newDue, at: e.createdAt.toISOString() })),
      },
    })),
  );
}

/** Who may put a meeting into a series: those who run it, its members, and whoever already holds one of its meetings. */
async function mayJoinSeries(viewer: SessionUser, row: SeriesRow) {
  if (seriesEditor(viewer, row) || row.members.some((m) => m.employeeId === viewer.id)) return true;
  const [held] = await db
    .select({ id: meetings.id })
    .from(meetings)
    .where(and(eq(meetings.seriesId, row.id), or(eq(meetings.secretaryId, viewer.id), eq(meetings.chairId, viewer.id), eq(meetings.createdById, viewer.id))))
    .limit(1);
  return Boolean(held);
}

/** Where the reading of each attached file stands (the text itself is fetched when someone opens it). */
async function fileTextStates(meetingId: string) {
  const rows = await db
    .select({ url: meetingFileTexts.fileUrl, status: meetingFileTexts.status, source: meetingFileTexts.source, pages: meetingFileTexts.pages, error: meetingFileTexts.error, chars: sql<number>`length(${meetingFileTexts.text})::int` })
    .from(meetingFileTexts)
    .where(eq(meetingFileTexts.meetingId, meetingId));
  return rows.map((r) => ({ ...r, chars: Number(r.chars) }));
}

/**
 * «پیگیری مصوبات جلسات قبل»: the actions of the earlier meetings of the same series that are still open,
 * and those finished since the last meeting, so the next meeting goes over them.
 */
async function carryOverOf(meeting: MeetingRow, viewer: SessionUser, s: MeetingSettings) {
  if (!meeting.seriesId || !meeting.date) return [];
  const earlier = await db
    .select()
    .from(meetings)
    .where(and(eq(meetings.seriesId, meeting.seriesId), ne(meetings.id, meeting.id), ne(meetings.status, 'cancelled'), sql`${meetings.date} <= ${meeting.date}`))
    .orderBy(desc(meetings.date), desc(meetings.createdAt));
  // The meetings held before this one whose minutes are final; the newest is "the last meeting".
  const finals = earlier.filter((m) => m.status === 'final' && m.date);
  const kept = s.carryOverMeetings > 0 ? finals.slice(0, s.carryOverMeetings) : finals;
  if (kept.length === 0) return [];
  const last = kept[0].date ?? '';
  // Each earlier meeting shows only what the viewer may see of it: all of its actions when they see its whole
  // minutes, their own when they only answer some, nothing of a meeting (a confidential one) they do not see.
  const involvement = await involvementsOf(viewer.id, kept);
  const shown = new Map(kept.map((m) => [m.id, accessOf(viewer, m, involvement.get(m.id)!, s)]));
  const reach = kept.filter((m) => shown.get(m.id)?.view);
  if (reach.length === 0) return [];
  const rows = await actionRows(inArray(meetings.id, reach.map((m) => m.id)), viewer, 100_000);
  return rows.filter((r) => {
    const access = shown.get(r.meeting.id);
    if (!access?.full && r.responderId !== viewer.id && r.employeeId !== viewer.id) return false;
    return actionOpen(r.status) || (r.status === 'done' && r.doneAt && r.doneAt >= last);
  });
}

/** Everything about one meeting the viewer may see. */
async function fullMeeting(viewer: SessionUser, meeting: MeetingRow) {
  const s = await loadMeetingSettings();
  const { inv, access } = await accessFor(viewer, meeting, s);
  if (!access.view) throw new HttpError(404, 'جلسه پیدا نشد.');
  const [people, items, decisions, owners] = await Promise.all([
    db.select().from(meetingPeople).where(eq(meetingPeople.meetingId, meeting.id)).orderBy(meetingPeople.order),
    db.select().from(meetingItems).where(eq(meetingItems.meetingId, meeting.id)).orderBy(meetingItems.order),
    db.select().from(meetingDecisions).where(eq(meetingDecisions.meetingId, meeting.id)).orderBy(meetingDecisions.order),
    db.select().from(meetingActionOwners).where(eq(meetingActionOwners.meetingId, meeting.id)).orderBy(meetingActionOwners.createdAt),
  ]);
  const events = owners.length
    ? await db.select().from(meetingActionEvents).where(inArray(meetingActionEvents.ownerId, owners.map((o) => o.id))).orderBy(meetingActionEvents.createdAt)
    : [];
  const names = await namesOf([
    meeting.secretaryId,
    meeting.chairId,
    meeting.createdById,
    ...people.map((p) => p.employeeId),
    ...owners.flatMap((o) => [o.responderId, o.employeeId]),
    ...events.map((e) => e.actorId),
  ]);
  const today = toJalali(new Date());
  const mineOnly = !access.full;
  // An invitation shows when, where and the agenda; the draft of the minutes stays with the secretary.
  const invitation = access.invitation;
  const visibleOwner = (o: OwnerRow) => !mineOnly || o.responderId === viewer.id || o.employeeId === viewer.id;
  const myRow = people.find((p) => p.employeeId === viewer.id);
  const [series] = meeting.seriesId ? await db.select().from(meetingSeries).where(eq(meetingSeries.id, meeting.seriesId)) : [];
  const carryOver = access.full && series ? await carryOverOf(meeting, viewer, s) : [];
  const own = inv.secretary || inv.chair || inv.creator || canManageMeetings(viewer);
  // Actions a correction took off the final minutes, kept with their history for those who run the meeting.
  const removed =
    access.full && !invitation && own && meeting.status === 'final'
      ? await db.select().from(meetingRemovedActions).where(eq(meetingRemovedActions.meetingId, meeting.id)).orderBy(desc(meetingRemovedActions.removedAt))
      : [];
  const removedBy = await namesOf(removed.map((r) => r.removedById));
  const active = (inv.secretary || canManageMeetings(viewer)) && meeting.status === 'final' ? await meetingPeopleIds() : undefined;
  return {
    ...meetingSummary(meeting, names),
    agenda: mineOnly ? '' : meeting.agenda,
    invitedAt: meeting.invitedAt?.toISOString() ?? null,
    series: series ? { id: series.id, title: series.title, recurrence: series.recurrence } : null,
    nextDate: series && meeting.date ? nextSeriesDate(meeting.date, series.recurrence) : null,
    carryOver,
    invitation,
    myRole: myRow?.role ?? null,
    myRsvp: myRow?.rsvp ?? 'none',
    myReadAt: myRow?.readAt?.toISOString() ?? null,
    place: meeting.place,
    startTime: meeting.startTime,
    endTime: meeting.endTime,
    approvalDeadline: meeting.approvalDeadline,
    files: mineOnly || invitation ? [] : meeting.files,
    fileTexts: mineOnly || invitation ? [] : await fileTextStates(meeting.id),
    revisions: mineOnly || invitation ? [] : meeting.revisions.map((r) => ({ at: r.at, by: names.get(r.byId)?.name ?? '', reason: r.reason })),
    createdBy: meeting.createdById ? (names.get(meeting.createdById) ?? null) : null,
    people: mineOnly
      ? []
      : people.map((p) => ({
          id: p.id,
          employeeId: p.employeeId,
          person: p.employeeId ? (names.get(p.employeeId) ?? null) : null,
          guestName: p.guestName,
          role: p.role,
          attendance: p.attendance,
          approval: p.approval,
          comment: p.comment,
          rsvp: p.rsvp,
          readAt: p.readAt?.toISOString() ?? null,
        })),
    items: items
      .map((item) => ({
        id: item.id,
        title: item.title,
        discussion: mineOnly ? '' : item.discussion,
        decisions: decisions
          .filter((d) => d.itemId === item.id)
          .filter((d) => !mineOnly || owners.some((o) => o.decisionId === d.id && visibleOwner(o)))
          .map((d) => ({
            id: d.id,
            text: d.text,
            followUp: d.followUp,
            tags: d.tags,
            owners: owners.filter((o) => o.decisionId === d.id && visibleOwner(o)).map((o) => ownerView(o, names, events, today, viewer, meeting, inv.secretary || canManageMeetings(viewer), active)),
          })),
      }))
      .filter((item) => !invitation && (!mineOnly || item.decisions.length > 0)),
    mineOnly,
    removedActions: removed.map((r) => ({
      id: r.id,
      decision: r.decision,
      reason: r.reason,
      removedAt: r.removedAt.toISOString(),
      removedBy: r.removedById ? (removedBy.get(r.removedById)?.name ?? '') : '',
      action: r.snapshot,
    })),
    screen: canScreen(access, meeting) ? { state: meeting.screen ?? DEFAULT_MEETING_SCREEN, connected: await connectedScreens(meeting.id) } : null,
    // For the secretary's buttons: how many will be asked to approve (none: sending makes it final at once), and
    // why «نهایی کردن» cannot be pressed yet.
    approverCount: access.edit && (meeting.status === 'draft' || meeting.status === 'review') ? (await approversOf(meeting)).length : null,
    finalizeHint: access.finalize && meeting.status === 'review' ? finalizeHint(meeting, people, today) : '',
    can: {
      screen: canScreen(access, meeting),
      edit: access.edit,
      finalize: access.finalize,
      send: access.edit && (meeting.status === 'draft' || meeting.status === 'review'),
      approve: meeting.status === 'review' && Boolean(myRow && (myRow.approval === 'pending' || myRow.approval === 'commented' || myRow.approval === 'approved')),
      cancel: access.edit && meeting.status !== 'cancelled',
      restore: meeting.status === 'cancelled' && (inv.secretary || (canManageMeetings(viewer) && !meeting.confidential)),
      remove: meeting.status === 'draft' && (inv.secretary || inv.creator),
      // Invitations go out before the meeting is held, while the minutes are still a draft.
      invite: access.edit && meeting.status === 'draft' && Boolean(meeting.date && meeting.date >= today),
      rsvp: Boolean(myRow && myRow.role === 'attendee' && meeting.secretaryId !== viewer.id && meeting.invitedAt && meeting.status !== 'cancelled' && meeting.date && meeting.date >= today),
      read: Boolean(myRow && myRow.role === 'informed' && meeting.status === 'final'),
      nextInSeries: Boolean(series && series.active && own),
    },
    myApproval: myRow?.approval ?? 'none',
  };
}

/** Why final minutes in review cannot be made final yet ('' when they can), as the finalize route checks it. */
function finalizeHint(meeting: MeetingRow, people: { approval: string }[], today: string) {
  const commented = people.filter((p) => p.approval === 'commented').length;
  if (commented) return `${toPersianDigits(commented)} نفر نظر داده‌اند؛ صورت‌جلسه را اصلاح کنید و دوباره بفرستید.`;
  const pending = people.filter((p) => p.approval === 'pending').length;
  if (pending && meeting.approvalDeadline && meeting.approvalDeadline >= today) {
    return `${toPersianDigits(pending)} نفر هنوز تأیید نکرده‌اند؛ تا ${toPersianDigits(meeting.approvalDeadline)} منتظر بمانید یا تا همه تأیید کنند.`;
  }
  return '';
}

type Names = Awaited<ReturnType<typeof namesOf>>;

// ─── The meeting room's big screen ───────────────────────────────────────────

/** The secretary, the chair and the person in charge run the room's screen, while the meeting is not cancelled. */
const canScreen = (access: { edit: boolean; finalize: boolean; full: boolean }, meeting: MeetingRow) =>
  meeting.status !== 'cancelled' && access.full && (access.edit || access.finalize);

async function connectedScreens(meetingId: string) {
  const rows = await db
    .select({ id: eventScreens.id })
    .from(eventScreens)
    .where(and(eq(eventScreens.meetingId, meetingId), gt(eventScreens.expiresAt, new Date())));
  return rows.length;
}

async function screenAccess(req: Request) {
  const viewer = currentUser(req);
  const meeting = await meetingOf(String(req.params.id));
  const { access } = await accessFor(viewer, meeting);
  if (!access.view) throw new HttpError(404, 'جلسه پیدا نشد.');
  if (!canScreen(access, meeting)) throw new HttpError(403, 'صفحهٔ بزرگ جلسه را دبیر یا رئیس جلسه می‌گرداند.');
  return { viewer, meeting };
}

function meetingSummary(m: MeetingRow, names: Names) {
  return {
    id: m.id,
    kind: m.kind,
    number: m.number,
    year: m.year,
    title: m.title,
    date: m.date,
    location: m.location,
    hostDepartment: m.hostDepartment,
    party: m.party,
    status: m.status,
    confidential: m.confidential,
    imported: Boolean(m.importId),
    secretary: m.secretaryId ? (names.get(m.secretaryId) ?? null) : null,
    chair: m.chairId ? (names.get(m.chairId) ?? null) : null,
    updatedAt: m.updatedAt.toISOString(),
  };
}

const ANSWER_EVENTS = new Set(['done', 'not_done', 'extension_requested']);

function ownerView(
  o: OwnerRow,
  names: Names,
  events: (typeof meetingActionEvents.$inferSelect)[],
  today: string,
  viewer: SessionUser,
  meeting: MeetingRow,
  follows: boolean,
  active?: Set<string>,
) {
  // Actions run from the day the minutes are final; before that nothing is late.
  const late = meeting.status === 'final' && o.dueDate && actionOpen(o.status) ? Math.max(0, daysBetween(o.dueDate, today)) : 0;
  return {
    id: o.id,
    kind: o.kind,
    label: o.label,
    employeeId: o.employeeId,
    department: o.department,
    responder: o.responderId ? (names.get(o.responderId) ?? null) : null,
    responderId: o.responderId,
    /** The one who answers has no account here any more (left, or the section was closed to them): hand the action on. */
    responderInactive: Boolean(follows && active && o.responderId && actionOpen(o.status) && !active.has(o.responderId)),
    originalDue: o.originalDue,
    dueDate: o.dueDate,
    status: o.status,
    extensions: o.extensions,
    requestedDue: o.requestedDue,
    requestReason: o.requestReason,
    result: o.result,
    evidence: o.evidence,
    doneAt: o.doneAt,
    doneOnTime: o.doneOnTime,
    lateDays: late,
    history: events
      .filter((e) => e.ownerId === o.id)
      .map((e) => ({
        id: e.id,
        kind: e.kind,
        by: e.actorId ? (names.get(e.actorId)?.name ?? '') : '',
        // An answer the secretary recorded for the one responsible (an outside party, someone away).
        onBehalf: Boolean(e.actorId && o.responderId && e.actorId !== o.responderId && ANSWER_EVENTS.has(e.kind)),
        reason: e.reason,
        oldDue: e.oldDue,
        newDue: e.newDue,
        at: e.createdAt.toISOString(),
      })),
    can: {
      answer: meeting.status === 'final' && o.status === 'open' && (o.responderId === viewer.id || meeting.secretaryId === viewer.id),
      /** The secretary answers for someone else: shown apart from the viewer's own answers. */
      onBehalf: meeting.status === 'final' && o.status === 'open' && o.responderId !== viewer.id && meeting.secretaryId === viewer.id,
      decide: meeting.status === 'final' && o.status === 'extension' && decidesExtension(viewer, meeting, o),
      manage: meeting.status === 'final' && follows,
    },
  };
}

/** Meetings the viewer is involved in (or, for the person in charge, every one that is not confidential). */
async function visibleMeetingIds(viewer: SessionUser) {
  const [listed, answering] = await Promise.all([
    db.select({ id: meetingPeople.meetingId }).from(meetingPeople).where(eq(meetingPeople.employeeId, viewer.id)),
    db
      .select({ id: meetingActionOwners.meetingId })
      .from(meetingActionOwners)
      .where(or(eq(meetingActionOwners.responderId, viewer.id), eq(meetingActionOwners.employeeId, viewer.id))),
  ]);
  return new Set([...listed, ...answering].map((r) => r.id));
}

const listSchema = z.object({
  q: z.string().trim().max(100).default(''),
  kind: z.enum(['internal', 'external', '']).default(''),
  status: z.enum(['draft', 'review', 'final', 'cancelled', '']).default(''),
  location: z.string().max(200).default(''),
  from: z.string().max(10).default(''),
  to: z.string().max(10).default(''),
  year: z.coerce.number().int().min(0).max(1500).default(0),
  /** Meetings this colleague was secretary or chair of (the names the list shows). */
  person: z.string().max(100).default(''),
  /** How many rows at most; the list asks for more as the person reaches the end. */
  limit: z.coerce.number().int().min(1).max(2000).default(500),
});


/**
 * The meetings the viewer may see, newest first, with what the list shows of each. A search looks only
 * through what the viewer may read. `limit` rows at most (the list asks for more as the person scrolls).
 */
export async function listMeetings(viewer: SessionUser, f: z.infer<typeof listSchema>) {
  const mine = await visibleMeetingIds(viewer);
  const manager = canManageMeetings(viewer);
  const own = or(eq(meetings.secretaryId, viewer.id), eq(meetings.chairId, viewer.id), eq(meetings.createdById, viewer.id));
  // A draft reaches the people on its list once they are invited to it.
  const involved = mine.size ? and(or(ne(meetings.status, 'draft'), isNotNull(meetings.invitedAt)), inArray(meetings.id, [...mine])) : undefined;
  const reach = manager ? or(own, involved, eq(meetings.confidential, false)) : or(own, involved);
  const conditions = [reach];
  if (manager) conditions.push(or(own, ne(meetings.status, 'draft'), involved));
  if (f.kind) conditions.push(eq(meetings.kind, f.kind));
  if (f.status) conditions.push(eq(meetings.status, f.status));
  if (f.location) conditions.push(eq(meetings.location, f.location));
  if (f.year) conditions.push(eq(meetings.year, f.year));
  if (f.person) conditions.push(or(eq(meetings.secretaryId, f.person), eq(meetings.chairId, f.person)));
  if (f.from && isValidJalaliDate(f.from)) conditions.push(sql`${meetings.date} >= ${f.from}`);
  if (f.to && isValidJalaliDate(f.to)) conditions.push(sql`${meetings.date} <= ${f.to}`);
  const words = normalizeForSearch(f.q).replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  for (const w of words) {
    const pattern = `%${w.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    conditions.push(or(ilike(meetings.searchText, pattern), ilike(meetings.scanText, pattern)));
  }
  // A line of text around the first word found, cut in the database so the whole text never travels. What was
  // written in the portal comes first; the words of a file only when the word is not there.
  const first = words[0] ?? '';
  const written = sql<number>`strpos(${meetings.searchText}, ${first})`;
  const inFile = sql<boolean>`${written} = 0`;
  const source = sql`(case when ${inFile} then coalesce(${meetings.scanText}, '') else ${meetings.searchText} end)`;
  const at = sql<number>`strpos(${source}, ${first})`;
  const picked = await db
    .select({ ...MEETING_LIGHT, around: first ? sql<string>`substring(${source} from greatest(1, ${at} - 40) for ${first.length + 140})` : sql<string>`''`, aroundAt: first ? at : sql<number>`0`, inFile: first ? inFile : sql<boolean>`false` })
    .from(meetings)
    .where(and(...conditions))
    .orderBy(desc(meetings.date), desc(meetings.createdAt))
    .limit(f.limit);
  const found = picked.map((m) => ({ ...m, revisions: [], searchText: '', scanText: null, screen: null }) as MeetingRow & { around: string; aroundAt: number; inFile: boolean });
  const s = await loadMeetingSettings();
  const involvement = await involvementsOf(viewer.id, found);
  const accessById = new Map(found.map((m) => [m.id, accessOf(viewer, m, involvement.get(m.id)!, s)]));
  // A search looks only through what the viewer may read of each meeting: everything when they see the whole
  // minutes; otherwise its number, title and place, the agenda of an invitation and the actions that are theirs.
  const readable = new Map<string, string>();
  const limited = found.filter((m) => accessById.get(m.id)?.view && (!accessById.get(m.id)?.full || accessById.get(m.id)?.invitation));
  if (words.length && limited.length) {
    const theirs = await db
      .select({ meetingId: meetingActionOwners.meetingId, text: meetingDecisions.text, label: meetingActionOwners.label, result: meetingActionOwners.result })
      .from(meetingActionOwners)
      .innerJoin(meetingDecisions, eq(meetingDecisions.id, meetingActionOwners.decisionId))
      .where(and(inArray(meetingActionOwners.meetingId, limited.map((m) => m.id)), or(eq(meetingActionOwners.responderId, viewer.id), eq(meetingActionOwners.employeeId, viewer.id))));
    for (const m of limited) {
      const invitation = accessById.get(m.id)?.invitation;
      const parts = [
        m.number,
        m.title,
        m.party,
        m.location,
        m.place,
        m.hostDepartment,
        invitation ? m.agenda : '',
        ...(invitation ? [] : theirs.filter((t) => t.meetingId === m.id).flatMap((t) => [t.text, t.label, t.result])),
      ];
      readable.set(m.id, normalizeForSearch(parts.filter(Boolean).join(' \n ')).replace(/\s+/g, ' ').trim());
    }
  }
  const rows = found.filter((m) => {
    if (!accessById.get(m.id)?.view) return false;
    const text = readable.get(m.id);
    return text === undefined || words.every((w) => text.includes(w));
  });
  const names = await namesOf(rows.flatMap((m) => [m.secretaryId, m.chairId]));
  const ids = rows.map((m) => m.id);
  const counts = ids.length
    ? await db
        .select({ meetingId: meetingActionOwners.meetingId, status: meetingActionOwners.status, dueDate: meetingActionOwners.dueDate })
        .from(meetingActionOwners)
        .where(inArray(meetingActionOwners.meetingId, ids))
    : [];
  const mineRows = ids.length
    ? await db
        .select({ meetingId: meetingPeople.meetingId, approval: meetingPeople.approval, role: meetingPeople.role, rsvp: meetingPeople.rsvp, readAt: meetingPeople.readAt })
        .from(meetingPeople).where(and(eq(meetingPeople.employeeId, viewer.id), inArray(meetingPeople.meetingId, ids)))
    : [];
  const countsOf = new Map<string, typeof counts>();
  for (const c of counts) countsOf.set(c.meetingId, [...(countsOf.get(c.meetingId) ?? []), c]);
  const mineOf = new Map(mineRows.map((r) => [r.meetingId, r]));
  const today = toJalali(new Date());
  // A line of text around the first word found, so the list shows why a meeting matched.
  const snippet = (m: (typeof found)[number]) => {
    if (!words.length) return '';
    const text = readable.get(m.id);
    if (text === undefined) return m.aroundAt > 0 ? `${m.aroundAt > 41 ? '…' : ''}${m.around}…` : '';
    const at = text.indexOf(words[0]);
    if (at < 0) return '';
    return `${at > 40 ? '…' : ''}${text.slice(Math.max(0, at - 40), at + 100)}…`;
  };
  return rows.map((m) => {
    const own = countsOf.get(m.id) ?? [];
    const me = mineOf.get(m.id);
    return {
      ...meetingSummary(m, names),
      actions: {
        total: own.length,
        open: own.filter((c) => actionOpen(c.status)).length,
        done: own.filter((c) => c.status === 'done').length,
        late: m.status === 'final' ? own.filter((c) => actionOpen(c.status) && c.dueDate && c.dueDate < today).length : 0,
      },
      snippet: snippet(m),
      // The line comes from an attached file, not from the minutes.
      snippetFromFile: Boolean(m.inFile && !readable.has(m.id) && m.aroundAt > 0),
      myApproval: me?.approval ?? 'none',
      startTime: m.startTime,
      invited: Boolean(m.invitedAt),
      myRole: me?.role ?? null,
      myRsvp: me?.rsvp ?? 'none',
      toRead: Boolean(me && me.role === 'informed' && m.status === 'final' && !me.readAt),
    };
  });
}

/**
 * The portal's search box: meetings the viewer may read (as in the list, with the same limits on what a search
 * looks through) and the actions they answer whose decision has the words.
 */
export async function searchMeetingsFor(viewer: SessionUser, q: string) {
  const found = await listMeetings(viewer, listSchema.parse({ q, limit: 8 }));
  const words = normalizeForSearch(q).replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  // A person answers a bounded number of actions, so their own are read and matched here, with the same rules
  // for letters and digits as the rest of the search.
  const own = words.length
    ? await db
        .select({ id: meetingActionOwners.id, decision: meetingDecisions.text, label: meetingActionOwners.label, status: meetingActionOwners.status, dueDate: meetingActionOwners.dueDate, number: meetings.number, title: meetings.title })
        .from(meetingActionOwners)
        .innerJoin(meetingDecisions, eq(meetingDecisions.id, meetingActionOwners.decisionId))
        .innerJoin(meetings, eq(meetings.id, meetingActionOwners.meetingId))
        .where(and(eq(meetingActionOwners.responderId, viewer.id), eq(meetings.status, 'final')))
        .orderBy(desc(meetingActionOwners.createdAt))
        .limit(2000)
    : [];
  const actions = own
    .filter((a) => {
      const text = normalizeForSearch(`${a.decision} ${a.label}`).replace(/\s+/g, ' ');
      return words.every((w) => text.includes(w));
    })
    .slice(0, 8);
  return {
    meetings: found.map((m) => ({ id: m.id, number: m.number, title: m.title, date: m.date, status: m.status, snippet: m.snippet, snippetFromFile: m.snippetFromFile })),
    actions: actions.map((a) => ({ id: a.id, decision: shorten(a.decision, 140), status: a.status, dueDate: a.dueDate, meeting: a.number || a.title })),
  };
}

meetingsRouter.get(
  '/meetings',
  route(async (req, res) => {
    res.json(await listMeetings(currentUser(req), parse(listSchema, req.query)));
  }),
);

/** The page's counters and what the viewer may do. */
meetingsRouter.get(
  '/meetings/summary',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const s = await loadMeetingSettings();
    const today = toJalali(new Date());
    const [mine, approvals, extensions, toRead, invitations] = await Promise.all([
      db
        .select({ dueDate: meetingActionOwners.dueDate })
        .from(meetingActionOwners)
        .innerJoin(meetings, eq(meetings.id, meetingActionOwners.meetingId))
        .where(and(eq(meetingActionOwners.responderId, viewer.id), eq(meetingActionOwners.status, 'open'), eq(meetings.status, 'final'))),
      db
        .select({ id: meetingPeople.id })
        .from(meetingPeople)
        .innerJoin(meetings, eq(meetings.id, meetingPeople.meetingId))
        .where(and(eq(meetingPeople.employeeId, viewer.id), eq(meetings.status, 'review'), inArray(meetingPeople.approval, ['pending']))),
      db
        .select({ responderId: meetingActionOwners.responderId, secretaryId: meetings.secretaryId, chairId: meetings.chairId })
        .from(meetingActionOwners)
        .innerJoin(meetings, eq(meetings.id, meetingActionOwners.meetingId))
        .where(and(or(eq(meetings.secretaryId, viewer.id), eq(meetings.chairId, viewer.id)), eq(meetings.status, 'final'), eq(meetingActionOwners.status, 'extension'))),
      db
        .select({ id: meetingPeople.id })
        .from(meetingPeople)
        .innerJoin(meetings, eq(meetings.id, meetingPeople.meetingId))
        .where(and(eq(meetingPeople.employeeId, viewer.id), eq(meetingPeople.role, 'informed'), eq(meetings.status, 'final'), isNull(meetingPeople.readAt))),
      db
        .select({ id: meetingPeople.id })
        .from(meetingPeople)
        .innerJoin(meetings, eq(meetings.id, meetingPeople.meetingId))
        .where(
          and(
            eq(meetingPeople.employeeId, viewer.id),
            eq(meetingPeople.role, 'attendee'),
            eq(meetingPeople.rsvp, 'none'),
            isNotNull(meetings.invitedAt),
            ne(meetings.status, 'cancelled'),
            ne(meetings.secretaryId, viewer.id),
            sql`${meetings.date} >= ${today}`,
          ),
        ),
    ]);
    const desk = await deskOf(viewer, today);
    res.json({
      canManage: canManageMeetings(viewer),
      // «کارتابل دبیر»: whether the viewer runs meetings, and how many things there wait for them.
      runsMeetings: desk.runs,
      desk: desk.toFix.length + desk.ready.length + desk.drafts.length + desk.extensions + desk.noResponder,
      open: mine.length,
      dueToday: mine.filter((m) => m.dueDate === today).length,
      late: mine.filter((m) => m.dueDate && m.dueDate < today).length,
      toApprove: approvals.length,
      extensionsToDecide: extensions.filter((e) => extensionDeciderId(e, e) === viewer.id).length,
      toRead: toRead.length,
      invitations: invitations.length,
      rules: { freeExtensions: s.freeExtensions, requireEvidence: s.requireEvidence, approvalDays: s.approvalDays },
    });
  }),
);

/**
 * What waits for a secretary (or chair): minutes with attendees' comments to fix, minutes ready to be made final,
 * new dates to decide, open actions nobody can answer any more, late actions and old drafts.
 */
export async function deskOf(viewer: SessionUser, today: string) {
  const ownMeetings = await db
    .select({ id: meetings.id, number: meetings.number, title: meetings.title, date: meetings.date, status: meetings.status, secretaryId: meetings.secretaryId, chairId: meetings.chairId, createdById: meetings.createdById, approvalDeadline: meetings.approvalDeadline, confidential: meetings.confidential })
    .from(meetings)
    .where(and(or(eq(meetings.secretaryId, viewer.id), eq(meetings.chairId, viewer.id), and(eq(meetings.createdById, viewer.id), eq(meetings.status, 'draft'))), ne(meetings.status, 'cancelled')));
  const review = ownMeetings.filter((m) => m.status === 'review');
  const answers = review.length
    ? await db.select({ meetingId: meetingPeople.meetingId, approval: meetingPeople.approval }).from(meetingPeople).where(inArray(meetingPeople.meetingId, review.map((m) => m.id)))
    : [];
  const view = (m: (typeof ownMeetings)[number], note: string) => ({ id: m.id, number: m.number, title: m.title, date: m.date, note });
  const toFix = review
    .filter((m) => m.secretaryId === viewer.id)
    .map((m) => ({ m, n: answers.filter((a) => a.meetingId === m.id && a.approval === 'commented').length }))
    .filter((x) => x.n > 0)
    .map((x) => view(x.m, `${toPersianDigits(x.n)} نفر نظر داده‌اند`));
  const ready = review
    .filter((m) => !answers.some((a) => a.meetingId === m.id && a.approval === 'commented'))
    .filter((m) => {
      const pending = answers.filter((a) => a.meetingId === m.id && a.approval === 'pending').length;
      return pending === 0 || Boolean(m.approvalDeadline && m.approvalDeadline < today);
    })
    .map((m) => view(m, 'آمادهٔ نهایی شدن'));
  const drafts = ownMeetings
    .filter((m) => m.status === 'draft' && (m.secretaryId === viewer.id || m.createdById === viewer.id) && m.date && m.date < today)
    .map((m) => view(m, `جلسه ${toPersianDigits(daysBetween(m.date!, today))} روز پیش برگزار شده و صورت‌جلسه هنوز فرستاده نشده`));
  const finalIds = ownMeetings.filter((m) => m.status === 'final' && m.secretaryId === viewer.id).map((m) => m.id);
  const allFinalIds = ownMeetings.filter((m) => m.status === 'final').map((m) => m.id);
  const open = allFinalIds.length
    ? await db
        .select({ meetingId: meetingActionOwners.meetingId, status: meetingActionOwners.status, dueDate: meetingActionOwners.dueDate, responderId: meetingActionOwners.responderId })
        .from(meetingActionOwners)
        .where(and(inArray(meetingActionOwners.meetingId, allFinalIds), inArray(meetingActionOwners.status, ['open', 'extension'])))
    : [];
  const byId = new Map(ownMeetings.map((m) => [m.id, m]));
  const extensions = open.filter((o) => o.status === 'extension' && extensionDeciderId(byId.get(o.meetingId)!, o) === viewer.id).length;
  const ownOpen = open.filter((o) => finalIds.includes(o.meetingId));
  const active = await meetingPeopleIds(ownOpen.flatMap((o) => (o.responderId ? [o.responderId] : [])));
  const noResponder = ownOpen.filter((o) => !o.responderId || !active.has(o.responderId)).length;
  const late = ownOpen.filter((o) => o.status === 'open' && o.dueDate && o.dueDate < today).length;
  return { runs: ownMeetings.length > 0, toFix, ready, drafts, extensions, noResponder, late };
}

meetingsRouter.get(
  '/meetings/desk',
  route(async (req, res) => {
    const viewer = currentUser(req);
    res.json(await deskOf(viewer, toJalali(new Date())));
  }),
);

/** The actions the viewer answers, open first, and the ones finished in the last 60 days. */
meetingsRouter.get(
  '/meetings/actions/mine',
  route(async (req, res) => {
    const viewer = currentUser(req);
    res.json(await actionRows(and(eq(meetingActionOwners.responderId, viewer.id), eq(meetings.status, 'final')), viewer, 60));
  }),
);

const followSchema = z.object({ q: z.string().trim().max(100).default(''), status: z.enum(['open', 'late', 'extension', 'done', 'all']).default('open') });

/** «پیگیری مصوبات»: the actions of the viewer's meetings (secretary or chair), or of every meeting for the person in charge. */
meetingsRouter.get(
  '/meetings/actions',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const f = parse(followSchema, req.query);
    const reach = canManageMeetings(viewer)
      ? or(eq(meetings.confidential, false), eq(meetings.secretaryId, viewer.id), eq(meetings.chairId, viewer.id))
      : or(eq(meetings.secretaryId, viewer.id), eq(meetings.chairId, viewer.id));
    const today = toJalali(new Date());
    const status =
      f.status === 'open'
        ? inArray(meetingActionOwners.status, ['open', 'extension'])
        : f.status === 'late'
          ? and(eq(meetingActionOwners.status, 'open'), sql`${meetingActionOwners.dueDate} < ${today}`)
          : f.status === 'extension'
            ? eq(meetingActionOwners.status, 'extension')
            : f.status === 'done'
              ? eq(meetingActionOwners.status, 'done')
              : undefined;
    const q = normalizeForSearch(f.q).trim();
    const rows = await actionRows(and(eq(meetings.status, 'final'), reach, status), viewer, f.status === 'all' || f.status === 'done' ? 100_000 : 0);
    res.json(q ? rows.filter((r) => normalizeForSearch(`${r.decision} ${r.label} ${r.responder?.name ?? ''} ${r.meeting.number} ${r.meeting.title}`).includes(q)) : rows);
  }),
);

async function actionRows(where: ReturnType<typeof and>, viewer: SessionUser, finishedDays: number) {
  const rows = await db
    .select({ owner: meetingActionOwners, decision: meetingDecisions.text, meeting: meetings })
    .from(meetingActionOwners)
    .innerJoin(meetings, eq(meetings.id, meetingActionOwners.meetingId))
    .innerJoin(meetingDecisions, eq(meetingDecisions.id, meetingActionOwners.decisionId))
    .where(where)
    .orderBy(meetingActionOwners.dueDate)
    .limit(3000);
  const today = toJalali(new Date());
  const cutoff = Date.now() - finishedDays * 86_400_000;
  const kept = rows.filter((r) => actionOpen(r.owner.status) || r.owner.updatedAt.getTime() >= cutoff);
  const events = kept.length
    ? await db.select().from(meetingActionEvents).where(inArray(meetingActionEvents.ownerId, kept.map((r) => r.owner.id))).orderBy(meetingActionEvents.createdAt)
    : [];
  const names = await namesOf([...kept.flatMap((r) => [r.owner.responderId, r.meeting.secretaryId]), ...events.map((e) => e.actorId)]);
  const manager = canManageMeetings(viewer);
  const active = await meetingPeopleIds(kept.flatMap((r) => (r.owner.responderId ? [r.owner.responderId] : [])));
  return kept.map((r) => ({
    ...ownerView(r.owner, names, events, today, viewer, r.meeting, r.meeting.secretaryId === viewer.id || (manager && !r.meeting.confidential), active),
    decision: r.decision,
    meeting: { id: r.meeting.id, number: r.meeting.number, title: r.meeting.title, date: r.meeting.date, kind: r.meeting.kind, secretary: r.meeting.secretaryId ? (names.get(r.meeting.secretaryId) ?? null) : null },
  }));
}

meetingsRouter.get(
  '/meetings/settings',
  route(async (req, res) => {
    const viewer = currentUser(req);
    if (!canManageMeetings(viewer)) throw new HttpError(403, 'دسترسی ندارید.');
    const current = await loadMeetingSettings();
    res.json({ settings: current, defaults: DEFAULT_MEETING_SETTINGS, ocr: await ocrStatus(current) });
  }),
);

/** Whether this server can read scans, and how many files stand where. */
async function ocrStatus(s: MeetingSettings) {
  const engine = await ocrEngine(true);
  return { engine, problem: s.ocr ? engineProblem(engine, s.ocrLanguages, true) : '', counts: await meetingFileTextCounts() };
}

/** Reads again the files that failed or were skipped, e.g. after Tesseract was installed. */
meetingsRouter.post(
  '/meetings/files/reread',
  route(async (req, res) => {
    const viewer = currentUser(req);
    if (!canManageMeetings(viewer)) throw new HttpError(403, 'دسترسی ندارید.');
    const input = parse(z.object({ all: z.boolean().default(false) }), req.body ?? {});
    const count = await requeueMeetingFileTexts({ statuses: input.all ? undefined : ['failed', 'skipped', 'empty'] });
    res.json({ count, ocr: await ocrStatus(await loadMeetingSettings()) });
  }),
);

const settingsSchema = z.object({
  remindBeforeDays: z.array(z.number().int().min(1).max(60)).max(5),
  remindHour: z.number().int().min(0).max(23),
  secretaryAfterDays: z.number().int().min(0).max(60),
  managerAfterDays: z.number().int().min(0).max(90),
  freeExtensions: z.number().int().min(0).max(10),
  lateWindowDays: z.number().int().min(1).max(365).default(DEFAULT_MEETING_SETTINGS.lateWindowDays),
  lateFinalizeDays: z.number().int().min(1).max(60).default(DEFAULT_MEETING_SETTINGS.lateFinalizeDays),
  extensionReminders: z.boolean().default(DEFAULT_MEETING_SETTINGS.extensionReminders),
  extensionEscalateDays: z.number().int().min(0).max(30).default(DEFAULT_MEETING_SETTINGS.extensionEscalateDays),
  approvalDays: z.number().int().min(0).max(30),
  requireEvidence: z.boolean(),
  ownersSeeMinutes: z.boolean(),
  internalNumberFormat: z.string().max(30).refine(validFormat, 'قالب شماره باید {n} یا {n3} و مانند آن را داشته باشد.'),
  externalNumberFormat: z.string().max(30).refine(validFormat, 'قالب شماره باید {n} یا {n3} و مانند آن را داشته باشد.'),
  numberPerBranch: z.boolean().default(DEFAULT_MEETING_SETTINGS.numberPerBranch),
  importUndoDays: z.number().int().min(1).max(90),
  skipHolidays: z.boolean().default(DEFAULT_MEETING_SETTINGS.skipHolidays),
  email: z.boolean(),
  ocr: z.boolean().default(DEFAULT_MEETING_SETTINGS.ocr),
  ocrLanguages: z.string().trim().max(60).refine(validOcrLanguages, 'زبان‌ها را مانند fas یا fas+eng بنویسید.').default(DEFAULT_MEETING_SETTINGS.ocrLanguages),
  ocrMaxPages: z.number().int().min(1).max(200).default(DEFAULT_MEETING_SETTINGS.ocrMaxPages),
  ocrDpi: z.number().int().min(100).max(600).default(DEFAULT_MEETING_SETTINGS.ocrDpi),
  ocrPageTimeout: z.number().int().min(10).max(900).default(DEFAULT_MEETING_SETTINGS.ocrPageTimeout),
  ocrMinConfidence: z.number().int().min(0).max(95).default(DEFAULT_MEETING_SETTINGS.ocrMinConfidence),
  ocrMinSure: z.number().int().min(0).max(95).default(DEFAULT_MEETING_SETTINGS.ocrMinSure),
  digestEnabled: z.boolean().default(true),
  digestWeekday: z.number().int().min(0).max(6).default(0),
  digestHour: z.number().int().min(0).max(23).default(8),
  digestSecretaries: z.boolean().default(true),
  digestManagers: z.boolean().default(true),
  digestAdmins: z.boolean().default(true),
  dueSoonDays: z.number().int().min(1).max(60).default(7),
  meetingReminderDays: z.number().int().min(0).max(14).default(DEFAULT_MEETING_SETTINGS.meetingReminderDays),
  assumedMinutes: z.number().int().min(15).max(480).default(DEFAULT_MEETING_SETTINGS.assumedMinutes),
  carryOverMeetings: z.number().int().min(0).max(50).default(DEFAULT_MEETING_SETTINGS.carryOverMeetings),
  screenFollowUp: z.enum(SCREEN_FOLLOW_UPS.map((f) => f.id) as ['none', 'series', 'attendees']),
  screenRotateSeconds: z.number().int().min(5).max(600),
  screenRowsPerPage: z.number().int().min(3).max(20),
  screenShowOwners: z.boolean(),
  screenHours: z.number().int().min(1).max(72),
});

/** Checks and saves the given settings of «صورت‌جلسات»; what is left out stays as it is. */
export async function saveMeetingSettings(viewer: SessionUser, body: unknown) {
  if (!canManageMeetings(viewer)) throw new HttpError(403, 'دسترسی ندارید.');
  const before = await loadMeetingSettings();
  // Merged before it is checked, since the schema fills in defaults for what is missing.
  const next = meetingSettings(parse(settingsSchema, { ...before, ...(body as object) }));
  await db.update(settings).set({ meetings: next }).where(eq(settings.id, 'global'));
  await recordScope(viewer, 'meetings', before, next);
  return next;
}

meetingsRouter.put(
  '/meetings/settings',
  route(async (req, res) => {
    const next = await saveMeetingSettings(currentUser(req), req.body);
    res.json({ settings: next, defaults: DEFAULT_MEETING_SETTINGS, ocr: await ocrStatus(next) });
  }),
);

// ── Series («کمیته») ────────────────────────────────────────────────────────────────────────────────

type SeriesRow = typeof meetingSeries.$inferSelect;

const seriesSchema = z.object({
  title: z.string().trim().min(1, 'نام سری را بنویسید.').max(MEETING_TITLE_MAX),
  kind: z.enum(MEETING_KINDS.map((k) => k.id) as ['internal', 'external']).default('internal'),
  hostDepartment: z.string().trim().max(200).default(''),
  location: z.string().trim().max(200).default(''),
  place: z.string().trim().max(300).default(''),
  party: z.string().trim().max(300).default(''),
  startTime: time.nullish(),
  endTime: time.nullish(),
  recurrence: z.enum(SERIES_RECURRENCES.map((r) => r.id) as ['none', 'weekly', 'biweekly', 'monthly']).default('none'),
  secretaryId: id.nullish(),
  chairId: id.nullish(),
  confidential: z.boolean().default(false),
  members: z.array(z.object({ employeeId: id, role: z.enum(MEETING_ROLES).default('attendee') })).max(SERIES_MEMBERS_MAX).default([]),
  agendaTemplate: z.string().trim().max(MEETING_TEXT_MAX).default(''),
  active: z.boolean().default(true),
});

const seriesEditor = (viewer: SessionUser, row: SeriesRow) =>
  canManageMeetings(viewer) || row.createdById === viewer.id || row.secretaryId === viewer.id || row.chairId === viewer.id;

const seriesVisible = (viewer: SessionUser, row: SeriesRow) =>
  seriesEditor(viewer, row) || row.members.some((m) => m.employeeId === viewer.id) || (canManageMeetings(viewer) && !row.confidential);

async function serializeSeries(rows: SeriesRow[], viewer: SessionUser) {
  const names = await namesOf(rows.flatMap((r) => [r.secretaryId, r.chairId]));
  const last = rows.length
    ? await db
        .select({ seriesId: meetings.seriesId, date: sql<string>`max(${meetings.date})`, count: sql<number>`count(*)` })
        .from(meetings)
        .where(and(inArray(meetings.seriesId, rows.map((r) => r.id)), ne(meetings.status, 'cancelled')))
        .groupBy(meetings.seriesId)
    : [];
  return rows.map((r) => {
    const l = last.find((x) => x.seriesId === r.id);
    return {
      id: r.id,
      title: r.title,
      kind: r.kind,
      hostDepartment: r.hostDepartment,
      location: r.location,
      place: r.place,
      party: r.party,
      startTime: r.startTime,
      endTime: r.endTime,
      recurrence: r.recurrence,
      secretary: r.secretaryId ? (names.get(r.secretaryId) ?? null) : null,
      chair: r.chairId ? (names.get(r.chairId) ?? null) : null,
      confidential: r.confidential,
      members: r.members,
      agendaTemplate: r.agendaTemplate,
      active: r.active,
      meetingCount: Number(l?.count ?? 0),
      lastDate: l?.date ?? null,
      nextDate: l?.date ? nextSeriesDate(l.date, r.recurrence) : null,
      canEdit: seriesEditor(viewer, r),
    };
  });
}

meetingsRouter.get(
  '/meetings/series',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const rows = await db.select().from(meetingSeries).orderBy(desc(meetingSeries.active), meetingSeries.title);
    res.json(await serializeSeries(rows.filter((r) => seriesVisible(viewer, r)), viewer));
  }),
);

async function checkSeries(input: z.infer<typeof seriesSchema>) {
  const named = [input.secretaryId, input.chairId, ...input.members.map((m) => m.employeeId)].filter((x): x is string => Boolean(x));
  const known = await namesOf(named);
  for (const pid of named) if (!known.has(pid)) throw new HttpError(400, 'یکی از همکاران انتخاب‌شده پیدا نشد.');
  if (input.endTime && input.startTime && input.endTime <= input.startTime) throw new HttpError(400, 'ساعت پایان باید بعد از ساعت شروع باشد.');
  const seen = new Set<string>();
  return input.members.filter((m) => (seen.has(m.employeeId) ? false : (seen.add(m.employeeId), true)));
}

const seriesColumns = (input: z.infer<typeof seriesSchema>, members: { employeeId: string; role: 'attendee' | 'informed' }[]) => ({
  title: input.title,
  kind: input.kind,
  hostDepartment: input.hostDepartment,
  location: input.location,
  place: input.place,
  party: input.kind === 'external' ? input.party : '',
  startTime: input.startTime ?? null,
  endTime: input.endTime ?? null,
  recurrence: input.recurrence,
  secretaryId: input.secretaryId ?? null,
  chairId: input.chairId ?? null,
  confidential: input.confidential,
  members,
  agendaTemplate: input.agendaTemplate,
  active: input.active,
  updatedAt: new Date(),
});

meetingsRouter.post(
  '/meetings/series',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const input = parse(seriesSchema, req.body);
    const members = await checkSeries(input);
    const seriesId = newId('mseries');
    await db.insert(meetingSeries).values({ id: seriesId, ...seriesColumns(input, members), secretaryId: input.secretaryId ?? viewer.id, createdById: viewer.id });
    await audit(viewer, { action: 'create', entity: 'meeting', id: seriesId, title: `سری جلسه: ${input.title}` });
    const [row] = await db.select().from(meetingSeries).where(eq(meetingSeries.id, seriesId));
    res.status(201).json((await serializeSeries([row], viewer))[0]);
  }),
);

meetingsRouter.put(
  '/meetings/series/:seriesId',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const [row] = await db.select().from(meetingSeries).where(eq(meetingSeries.id, String(req.params.seriesId)));
    if (!row || !seriesVisible(viewer, row)) throw new HttpError(404, 'سری جلسه پیدا نشد.');
    if (!seriesEditor(viewer, row)) throw new HttpError(403, 'فقط دبیر، رئیس یا سازندهٔ سری آن را تغییر می‌دهد.');
    const input = parse(seriesSchema, req.body);
    const members = await checkSeries(input);
    await db.update(meetingSeries).set(seriesColumns(input, members)).where(eq(meetingSeries.id, row.id));
    await audit(viewer, { action: 'update', entity: 'meeting', id: row.id, title: `سری جلسه: ${input.title}` });
    const [fresh] = await db.select().from(meetingSeries).where(eq(meetingSeries.id, row.id));
    res.json((await serializeSeries([fresh], viewer))[0]);
  }),
);

meetingsRouter.get(
  '/meetings/:id',
  route(async (req, res) => {
    const viewer = currentUser(req);
    res.json(await fullMeeting(viewer, await meetingOf(String(req.params.id))));
  }),
);

/** The words read from one attached file, for whoever sees the whole minutes. */
meetingsRouter.get(
  '/meetings/:id/files/text',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const meeting = await meetingOf(String(req.params.id));
    const { access } = await accessFor(viewer, meeting);
    // An invitation does not show the files of the draft, nor what was read from them.
    if (!access.full || access.invitation) throw new HttpError(404, 'جلسه پیدا نشد.');
    const url = parse(z.object({ url: z.string().min(1).max(500) }), req.query).url;
    const [row] = await db.select().from(meetingFileTexts).where(and(eq(meetingFileTexts.meetingId, meeting.id), eq(meetingFileTexts.fileUrl, url)));
    if (!row || !meeting.files.some((f) => f.url === url)) throw new HttpError(404, 'فایل پیدا نشد.');
    res.json({ url, name: row.fileName, status: row.status, source: row.source, pages: row.pages, error: row.error, text: row.text });
  }),
);

/** The secretary has one file read again (a better scan was not needed; the settings changed, say). */
meetingsRouter.post(
  '/meetings/:id/files/reread',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const meeting = await meetingOf(String(req.params.id));
    const { access } = await accessFor(viewer, meeting);
    if (!access.edit) throw new HttpError(403, 'فقط دبیر جلسه می‌تواند این کار را بکند.');
    const url = parse(z.object({ url: z.string().min(1).max(500) }), req.body).url;
    if (!meeting.files.some((f) => f.url === url)) throw new HttpError(404, 'فایل پیدا نشد.');
    await refreshSearchText(meeting.id);
    const [row] = await db.select({ id: meetingFileTexts.id }).from(meetingFileTexts).where(and(eq(meetingFileTexts.meetingId, meeting.id), eq(meetingFileTexts.fileUrl, url)));
    if (row) await requeueMeetingFileTexts({ id: row.id });
    res.json({ fileTexts: await fileTextStates(meeting.id) });
  }),
);

/**
 * Until the minutes are final, a meeting whose kind, year (its date moved to another year) or branch changed takes
 * the next number of its new run; a draft without a number only follows its date's year.
 */
async function renumberIfMoved(before: MeetingRow, after: MeetingRow) {
  if (after.status === 'final' || after.status === 'cancelled') return;
  const s = await loadMeetingSettings();
  const was = numberRun(before, s);
  const now = numberRun(after, s);
  if (after.seq === null) {
    if (after.year !== now.year) await db.update(meetings).set({ year: now.year }).where(eq(meetings.id, after.id));
    return;
  }
  if (was.key === now.key && after.year === now.year) return;
  const { year, seq, number } = await nextNumber(now, s);
  await db.update(meetings).set({ year, seq, number }).where(eq(meetings.id, after.id));
}

/** Anyone with the part may write a meeting; they are its secretary unless they name another. */
meetingsRouter.post(
  '/meetings',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const input = parse(meetingSchema, req.body);
    const year = Number(input.date.slice(0, 4)) || currentJalaliYear();
    // No number yet: it is given when the minutes are sent (ensureNumber).
    const meetingId = newId('meeting');
    await db.insert(meetings).values({ id: meetingId, kind: input.kind, year, seq: null, number: '', title: input.title, date: input.date, createdById: viewer.id, secretaryId: input.secretaryId ?? viewer.id });
    const meeting = await meetingOf(meetingId);
    try {
      await saveMinutes(meeting, input, viewer, { final: false });
    } catch (err) {
      await db.delete(meetings).where(eq(meetings.id, meetingId));
      throw err;
    }
    await audit(viewer, { action: 'create', entity: 'meeting', id: meetingId, title: `پیش‌نویس ${input.title}` });
    signalMeeting([viewer.id, input.secretaryId]);
    res.status(201).json(await fullMeeting(viewer, await meetingOf(meetingId)));
  }),
);

meetingsRouter.put(
  '/meetings/:id',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const meeting = await meetingOf(String(req.params.id));
    const { access } = await accessFor(viewer, meeting);
    if (!access.edit) throw new HttpError(403, 'فقط دبیر جلسه صورت‌جلسه را ویرایش می‌کند.');
    const input = parse(meetingSchema, req.body);
    if (input.kind !== meeting.kind && meeting.status !== 'draft') throw new HttpError(400, 'نوع جلسهٔ فرستاده‌شده را نمی‌توان عوض کرد.');
    const final = meeting.status === 'final';
    if (final && (!input.reason || input.reason.length < 3)) throw new HttpError(400, 'برای اصلاح صورت‌جلسهٔ نهایی، دلیل اصلاح را بنویسید.');
    // The version before the correction is kept with it, in the same transaction, so a refused correction
    // leaves no version behind.
    const review = meeting.status === 'review';
    const keep = review && Boolean(input.keepApprovals);
    const before = review ? await minutesFingerprint(meeting.id) : '';
    const revision =
      final || keep
        ? { reason: final ? (input.reason ?? '') : `اصلاح جزئی هنگام تأیید حاضران؛ تأییدها ماند${input.reason ? `: ${input.reason}` : ''}`, snapshot: await fullMeeting(viewer, meeting) }
        : undefined;
    const changes = await saveMinutes(meeting, input, viewer, { final, revision });
    await renumberIfMoved(meeting, await meetingOf(meeting.id));
    // Changed while the attendees approve it: what they approved is not what stands now, so everyone approves
    // again (with a fresh deadline), unless the secretary marked it a small correction.
    if (review && !keep && (await minutesFingerprint(meeting.id)) !== before) {
      const fresh = await meetingOf(meeting.id);
      const s = await loadMeetingSettings();
      const approvers = await approversOf(fresh);
      await db.update(meetingPeople).set({ approval: 'none', comment: '', answeredAt: null }).where(eq(meetingPeople.meetingId, meeting.id));
      if (approvers.length) await db.update(meetingPeople).set({ approval: 'pending' }).where(inArray(meetingPeople.id, approvers.map((a) => a.id)));
      const deadline = reviewDeadline(s);
      await db.update(meetings).set({ approvalDeadline: deadline, readyNotifiedAt: null }).where(eq(meetings.id, meeting.id));
      await notifyMeeting(approvers.map((a) => a.employeeId).filter((p) => p !== viewer.id), {
        title: `صورت‌جلسهٔ ${fresh.number} اصلاح شد؛ دوباره تأیید کنید`,
        message: `${fullName(viewer)} صورت‌جلسه را پس از فرستادن تغییر داد. نسخهٔ تازه را بخوانید و تأیید کنید یا نظرتان را بنویسید${s.approvalDays ? `؛ تا ${toPersianDigits(deadline)} پاسخی نیاید، تأییدشده به حساب می‌آید` : ''}.`,
        linkId: meeting.id,
      }, s);
    }
    if (final) {
      // Those who only received the minutes read the corrected version again.
      await db.update(meetingPeople).set({ readAt: null }).where(and(eq(meetingPeople.meetingId, meeting.id), eq(meetingPeople.role, 'informed')));
      const fresh = await meetingOf(meeting.id);
      const people = await db.select({ id: meetingPeople.employeeId }).from(meetingPeople).where(eq(meetingPeople.meetingId, meeting.id));
      await notifyMeeting(people.map((p) => p.id).filter((p) => p !== viewer.id), {
        title: `صورت‌جلسهٔ ${fresh.number} اصلاح شد`,
        message: `${fullName(viewer)}: ${noteOf(fresh, input.reason ?? '')}`,
        linkId: meeting.id,
      });
      const newOnes = changes.filter((c) => c.kind === 'new' || c.kind === 'changed').map((c) => c.responderId).filter((r) => r !== viewer.id);
      await notifyMeeting(newOnes, { title: `اقدامی از جلسهٔ ${fresh.number} به شما سپرده یا تغییر داده شد`, message: meetingName(fresh, 120), linkId: 'mine' });
      await audit(viewer, { action: 'update', entity: 'meeting', id: meeting.id, title: `${fresh.number} ${fresh.title}`, detail: `اصلاح صورت‌جلسهٔ نهایی: ${input.reason}` });
    }
    signalMeeting([viewer.id, meeting.secretaryId]);
    res.json(await fullMeeting(viewer, await meetingOf(meeting.id)));
  }),
);

/** What the attendees approve: everything written in the minutes, so a change of any of it can be told apart. */
async function minutesFingerprint(meetingId: string) {
  const [m] = await db.select().from(meetings).where(eq(meetings.id, meetingId));
  const [people, items, decisions, owners] = await Promise.all([
    db.select().from(meetingPeople).where(eq(meetingPeople.meetingId, meetingId)).orderBy(meetingPeople.order),
    db.select().from(meetingItems).where(eq(meetingItems.meetingId, meetingId)).orderBy(meetingItems.order),
    db.select().from(meetingDecisions).where(eq(meetingDecisions.meetingId, meetingId)).orderBy(meetingDecisions.order),
    db.select().from(meetingActionOwners).where(eq(meetingActionOwners.meetingId, meetingId)).orderBy(meetingActionOwners.createdAt),
  ]);
  return JSON.stringify([
    m ? [m.kind, m.title, m.date, m.startTime, m.endTime, m.location, m.place, m.hostDepartment, m.party, m.agenda, m.chairId, m.confidential, m.files.map((f) => f.url)] : null,
    people.map((p) => [p.employeeId, p.guestName, p.role, p.attendance]),
    items.map((i) => [i.title, i.discussion, decisions.filter((d) => d.itemId === i.id).map((d) => [d.text, d.followUp, d.tags, owners.filter((o) => o.decisionId === d.id).map((o) => [o.kind, o.label, o.employeeId, o.department, o.responderId, o.dueDate])])]),
  ]);
}

/** The attendees who approve the minutes: present colleagues other than the secretary. */
async function approversOf(meeting: MeetingRow) {
  const rows = await db.select().from(meetingPeople).where(and(eq(meetingPeople.meetingId, meeting.id), eq(meetingPeople.role, 'attendee'), eq(meetingPeople.attendance, 'present')));
  const visible = await meetingPeopleIds(rows.flatMap((r) => (r.employeeId ? [r.employeeId] : [])));
  return rows.filter((r) => r.employeeId && r.employeeId !== meeting.secretaryId && visible.has(r.employeeId));
}

/** Sends the minutes to the attendees for approval (again after a correction); with nobody to approve, they become final. */
meetingsRouter.post(
  '/meetings/:id/send',
  route(async (req, res) => {
    const viewer = currentUser(req);
    let meeting = await meetingOf(String(req.params.id));
    const { access } = await accessFor(viewer, meeting);
    if (!access.edit || (meeting.status !== 'draft' && meeting.status !== 'review')) throw new HttpError(403, 'این صورت‌جلسه را نمی‌توان برای تأیید فرستاد.');
    const s = await loadMeetingSettings();
    meeting = await ensureNumber(meeting, s);
    const approvers = await approversOf(meeting);
    if (approvers.length === 0) {
      await finalize(meeting, viewer, s);
      res.json(await fullMeeting(viewer, await meetingOf(meeting.id)));
      return;
    }
    const now = new Date();
    await db.update(meetingPeople).set({ approval: 'none', comment: '', answeredAt: null }).where(eq(meetingPeople.meetingId, meeting.id));
    await db.update(meetingPeople).set({ approval: 'pending' }).where(inArray(meetingPeople.id, approvers.map((a) => a.id)));
    const deadline = reviewDeadline(s, now);
    await db.update(meetings).set({ status: 'review', approvalDeadline: deadline, readyNotifiedAt: null, sentAt: now, updatedAt: now }).where(eq(meetings.id, meeting.id));
    await notifyMeeting(approvers.map((a) => a.employeeId), {
      title: `صورت‌جلسهٔ ${meeting.number} منتظر تأیید شماست`,
      message: `${meeting.confidential ? meetingName(meeting) : `«${shorten(meeting.title, 80)}»`} را بخوانید و تأیید کنید یا نظرتان را بنویسید${s.approvalDays ? `؛ تا ${toPersianDigits(deadline)} پاسخی نیاید، تأییدشده به حساب می‌آید` : ''}.`,
      linkId: meeting.id,
    }, s);
    await audit(viewer, { action: 'update', entity: 'meeting', id: meeting.id, title: `${meeting.number} ${meeting.title}`, detail: 'فرستادن برای تأیید حاضران' });
    signalMeeting([viewer.id]);
    res.json(await fullMeeting(viewer, await meetingOf(meeting.id)));
  }),
);

const approveSchema = z.object({ approve: z.boolean(), comment: z.string().trim().max(REASON_MAX * 2).default('') });

meetingsRouter.post(
  '/meetings/:id/approve',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const meeting = await meetingOf(String(req.params.id));
    if (meeting.status !== 'review') throw new HttpError(400, 'این صورت‌جلسه منتظر تأیید نیست.');
    const input = parse(approveSchema, req.body);
    const [row] = await db.select().from(meetingPeople).where(and(eq(meetingPeople.meetingId, meeting.id), eq(meetingPeople.employeeId, viewer.id), ne(meetingPeople.approval, 'none')));
    if (!row) throw new HttpError(403, 'شما در فهرست تأییدکنندگان این صورت‌جلسه نیستید.');
    if (!input.approve && input.comment.length < 3) throw new HttpError(400, 'نظرتان را بنویسید تا دبیر صورت‌جلسه را اصلاح کند.');
    await db
      .update(meetingPeople)
      .set({ approval: input.approve ? 'approved' : 'commented', comment: input.approve ? '' : input.comment, answeredAt: new Date() })
      .where(eq(meetingPeople.id, row.id));
    if (!input.approve) {
      await notifyMeeting([meeting.secretaryId], { title: `${fullName(viewer)} روی صورت‌جلسهٔ ${meeting.number} نظر داد`, message: noteOf(meeting, input.comment), linkId: meeting.id });
    } else {
      const left = await db.select({ id: meetingPeople.id }).from(meetingPeople).where(and(eq(meetingPeople.meetingId, meeting.id), inArray(meetingPeople.approval, ['pending', 'commented'])));
      if (left.length === 0) {
        await db.update(meetings).set({ readyNotifiedAt: new Date() }).where(eq(meetings.id, meeting.id));
        await notifyMeeting([meeting.secretaryId], { title: `همهٔ حاضران صورت‌جلسهٔ ${meeting.number} را تأیید کردند`, message: 'صورت‌جلسه را نهایی کنید تا اقدام‌ها به مسئولانشان برسد.', linkId: meeting.id });
      }
    }
    signalMeeting([viewer.id, meeting.secretaryId]);
    res.json(await fullMeeting(viewer, await meetingOf(meeting.id)));
  }),
);

/** Makes the minutes final: the actions reach the people responsible and their reminders start. */
async function finalize(draft: MeetingRow, viewer: SessionUser, s: MeetingSettings) {
  const meeting = await ensureNumber(draft, s);
  const now = new Date();
  // Claimed, so a second click (or two people at once) does not make it final twice and notify everyone again.
  const [claimed] = await db
    .update(meetings)
    .set({ status: 'final', finalizedAt: now, updatedAt: now })
    .where(and(eq(meetings.id, meeting.id), inArray(meetings.status, ['draft', 'review'])))
    .returning({ id: meetings.id });
  if (!claimed) throw new HttpError(409, 'این صورت‌جلسه پیش‌تر نهایی یا لغو شده است.');
  // An action whose date passed before the minutes became final starts from today plus the setting: nobody is
  // told it is late (nor their manager) for days it could not be done. The first date stays in its history.
  const today = toJalali(now);
  const newDue = addJalaliDays(today, s.lateFinalizeDays);
  const overdue = await db
    .select({ id: meetingActionOwners.id, dueDate: meetingActionOwners.dueDate })
    .from(meetingActionOwners)
    .where(and(eq(meetingActionOwners.meetingId, meeting.id), eq(meetingActionOwners.status, 'open'), sql`${meetingActionOwners.dueDate} < ${today}`));
  if (overdue.length) {
    await db.update(meetingActionOwners).set({ dueDate: newDue }).where(inArray(meetingActionOwners.id, overdue.map((o) => o.id)));
    await db.insert(meetingActionEvents).values(
      overdue.map((o) => ({ id: newId('me'), ownerId: o.id, actorId: viewer.id, kind: 'changed', reason: 'موعد پیش از نهایی شدن صورت‌جلسه گذشته بود.', oldDue: o.dueDate, newDue })),
    );
  }
  // Reminders already due today («today is the date») go out with the next round, not twice.
  await db.update(meetingActionOwners).set({ reminded: [], updatedAt: now }).where(and(eq(meetingActionOwners.meetingId, meeting.id), eq(meetingActionOwners.status, 'open')));
  const owners = await db
    .select({ responderId: meetingActionOwners.responderId, dueDate: meetingActionOwners.dueDate, text: meetingDecisions.text })
    .from(meetingActionOwners)
    .innerJoin(meetingDecisions, eq(meetingDecisions.id, meetingActionOwners.decisionId))
    .where(eq(meetingActionOwners.meetingId, meeting.id));
  const byResponder = new Map<string, typeof owners>();
  for (const o of owners) if (o.responderId) byResponder.set(o.responderId, [...(byResponder.get(o.responderId) ?? []), o]);
  for (const [userId, list] of byResponder) {
    const one = list.length === 1 ? list[0] : null;
    await notifyMeeting([userId], {
      title: one && !meeting.confidential ? `اقدام تازه از جلسهٔ ${meeting.number}: ${shorten(one.text, 50)}` : `${toPersianDigits(list.length)} اقدام تازه از جلسهٔ ${meeting.number} به شما سپرده شد`,
      message: list.map((o) => `${meeting.confidential ? 'اقدام' : shorten(o.text, 60)} (موعد ${toPersianDigits(o.dueDate ?? '')})`).join('، '),
      linkId: 'mine',
    }, s);
  }
  const people = await db.select({ id: meetingPeople.employeeId, role: meetingPeople.role }).from(meetingPeople).where(eq(meetingPeople.meetingId, meeting.id));
  const others = people.filter((p) => p.id && p.id !== viewer.id && !byResponder.has(p.id));
  await notifyMeeting(others.filter((p) => p.role === 'attendee').map((p) => p.id), {
    title: `صورت‌جلسهٔ ${meeting.number} نهایی شد`,
    message: meetingName(meeting, 120),
    linkId: meeting.id,
  }, s);
  // «رونوشت»: they read it and say so, like a circular.
  await notifyMeeting(others.filter((p) => p.role === 'informed').map((p) => p.id), {
    title: `رونوشت صورت‌جلسهٔ ${meeting.number} برای مطالعهٔ شما`,
    message: `${meetingName(meeting, 100)} را بخوانید و «خواندم» را بزنید.`,
    linkId: meeting.id,
  }, s);
  await audit(viewer, { action: 'update', entity: 'meeting', id: meeting.id, title: `${meeting.number} ${meeting.title}`, detail: 'نهایی شد' });
  signalMeeting([viewer.id, meeting.secretaryId, ...byResponder.keys()]);
}

meetingsRouter.post(
  '/meetings/:id/finalize',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const meeting = await meetingOf(String(req.params.id));
    const s = await loadMeetingSettings();
    const { access } = await accessFor(viewer, meeting, s);
    if (!access.finalize) throw new HttpError(403, 'فقط دبیر یا رئیس جلسه صورت‌جلسه را نهایی می‌کند.');
    if (meeting.status === 'draft' && (await approversOf(meeting)).length > 0) throw new HttpError(400, 'صورت‌جلسه باید اول برای تأیید حاضران فرستاده شود.');
    const rows = await db.select().from(meetingPeople).where(eq(meetingPeople.meetingId, meeting.id));
    const commented = rows.filter((r) => r.approval === 'commented');
    if (commented.length > 0) throw new HttpError(400, 'حاضرانی روی صورت‌جلسه نظر داده‌اند؛ آن را اصلاح کنید و دوباره برای تأیید بفرستید.');
    const pending = rows.filter((r) => r.approval === 'pending');
    const today = toJalali(new Date());
    if (pending.length > 0 && meeting.approvalDeadline && meeting.approvalDeadline >= today) {
      throw new HttpError(400, `${toPersianDigits(pending.length)} نفر از حاضران هنوز تأیید نکرده‌اند؛ تا ${toPersianDigits(meeting.approvalDeadline)} منتظر بمانید.`);
    }
    if (pending.length > 0) await db.update(meetingPeople).set({ approval: 'approved', answeredAt: new Date() }).where(inArray(meetingPeople.id, pending.map((p) => p.id)));
    await finalize(meeting, viewer, s);
    res.json(await fullMeeting(viewer, await meetingOf(meeting.id)));
  }),
);

meetingsRouter.post(
  '/meetings/:id/cancel',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const meeting = await meetingOf(String(req.params.id));
    const { access } = await accessFor(viewer, meeting);
    if (!access.edit) throw new HttpError(403, 'فقط دبیر جلسه آن را لغو می‌کند.');
    const why = parse(z.object({ reason }), req.body).reason;
    // The status it had is kept, so the cancelling can be taken back; the room's screens stop showing it.
    const [claimed] = await db
      .update(meetings)
      .set({ status: 'cancelled', cancelledFrom: meeting.status, updatedAt: new Date() })
      .where(and(eq(meetings.id, meeting.id), ne(meetings.status, 'cancelled')))
      .returning({ id: meetings.id });
    if (!claimed) throw new HttpError(409, 'این جلسه پیش‌تر لغو شده است.');
    await db.delete(eventScreens).where(eq(eventScreens.meetingId, meeting.id));
    const open = await db.select().from(meetingActionOwners).where(and(eq(meetingActionOwners.meetingId, meeting.id), inArray(meetingActionOwners.status, ['open', 'extension'])));
    if (open.length) {
      await db.update(meetingActionOwners).set({ status: 'cancelled', updatedAt: new Date() }).where(inArray(meetingActionOwners.id, open.map((o) => o.id)));
      await db.insert(meetingActionEvents).values(open.map((o) => ({ id: newId('me'), ownerId: o.id, actorId: viewer.id, kind: 'cancelled', reason: `لغو جلسه: ${why}` })));
    }
    if (meeting.status !== 'draft' || meeting.invitedAt) {
      const people = await db.select({ id: meetingPeople.employeeId }).from(meetingPeople).where(eq(meetingPeople.meetingId, meeting.id));
      await notifyMeeting([...people.map((p) => p.id), ...open.map((o) => o.responderId)].filter((p) => p !== viewer.id), {
        title: `جلسهٔ ${meeting.number} لغو شد`,
        message: meeting.confidential ? meetingName(meeting) : `${shorten(meeting.title, 80)}: ${why}`,
        linkId: meeting.id,
      });
    }
    await audit(viewer, { action: 'update', entity: 'meeting', id: meeting.id, title: `${meeting.number} ${meeting.title}`, detail: `لغو: ${why}` });
    signalMeeting([viewer.id]);
    res.json(await fullMeeting(viewer, await meetingOf(meeting.id)));
  }),
);

/**
 * Takes a cancelling back: the meeting returns to the status it had, and the actions the cancelling closed are open
 * again (one already past its date gets the same fresh date as late final minutes).
 */
meetingsRouter.post(
  '/meetings/:id/restore',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const meeting = await meetingOf(String(req.params.id));
    const { inv } = await accessFor(viewer, meeting);
    if (!(inv.secretary || (canManageMeetings(viewer) && !meeting.confidential))) throw new HttpError(403, 'جلسهٔ لغوشده را دبیر جلسه برمی‌گرداند.');
    const why = parse(z.object({ reason }), req.body).reason;
    const back = meeting.cancelledFrom ?? 'draft';
    const [claimed] = await db
      .update(meetings)
      .set({ status: back, cancelledFrom: null, updatedAt: new Date() })
      .where(and(eq(meetings.id, meeting.id), eq(meetings.status, 'cancelled')))
      .returning({ id: meetings.id });
    if (!claimed) throw new HttpError(400, 'این جلسه لغو نشده است.');
    const s = await loadMeetingSettings();
    const today = toJalali(new Date());
    const closed = await db.select().from(meetingActionOwners).where(and(eq(meetingActionOwners.meetingId, meeting.id), eq(meetingActionOwners.status, 'cancelled')));
    const events = closed.length ? await db.select().from(meetingActionEvents).where(inArray(meetingActionEvents.ownerId, closed.map((o) => o.id))).orderBy(meetingActionEvents.createdAt) : [];
    // Only those the cancelling closed: an action the secretary cancelled on its own stays cancelled.
    const byMeeting = closed.filter((o) => {
      const last = events.filter((e) => e.ownerId === o.id).at(-1);
      return last?.kind === 'cancelled' && last.reason.startsWith('لغو جلسه:');
    });
    const late = addJalaliDays(today, s.lateFinalizeDays);
    for (const o of byMeeting) {
      const due = back === 'final' && o.dueDate && o.dueDate < today ? late : o.dueDate;
      await db.update(meetingActionOwners).set({ status: 'open', dueDate: due, reminded: [], updatedAt: new Date() }).where(eq(meetingActionOwners.id, o.id));
      await db.insert(meetingActionEvents).values({ id: newId('me'), ownerId: o.id, actorId: viewer.id, kind: 'reopened', reason: `بازگشت جلسه از لغو: ${why}`, oldDue: o.dueDate, newDue: due });
    }
    if (back !== 'draft' || meeting.invitedAt) {
      const people = await db.select({ id: meetingPeople.employeeId }).from(meetingPeople).where(eq(meetingPeople.meetingId, meeting.id));
      await notifyMeeting([...people.map((p) => p.id), ...byMeeting.map((o) => o.responderId)].filter((p) => p !== viewer.id), {
        title: `جلسهٔ ${meeting.number} از لغو برگشت`,
        message: meeting.confidential ? meetingName(meeting) : `${shorten(meeting.title, 80)}: ${why}`,
        linkId: meeting.id,
      }, s);
    }
    await audit(viewer, { action: 'update', entity: 'meeting', id: meeting.id, title: `${meeting.number} ${meeting.title}`, detail: `بازگشت از لغو: ${why}` });
    signalMeeting([viewer.id, ...byMeeting.map((o) => o.responderId)]);
    res.json(await fullMeeting(viewer, await meetingOf(meeting.id)));
  }),
);

/** The secretary types the 4-digit code the room's TV shows (opened at #screen); from then on it shows this meeting. */
meetingsRouter.post(
  '/meetings/:id/screens/pair',
  route(async (req, res) => {
    const { viewer, meeting } = await screenAccess(req);
    const { code } = parse(z.object({ code: z.string().regex(/^\d{4}$/, 'کد ۴ رقمی روی صفحهٔ بزرگ را وارد کنید.') }), req.body);
    const s = await loadMeetingSettings();
    const now = new Date();
    const paired = await db
      .update(eventScreens)
      .set({ meetingId: meeting.id, eventId: null, pairedById: viewer.id, pairedAt: now, expiresAt: new Date(now.getTime() + s.screenHours * 3600_000) })
      .where(and(eq(eventScreens.code, code), isNull(eventScreens.pairedAt), gt(eventScreens.expiresAt, now)))
      .returning({ id: eventScreens.id });
    if (paired.length === 0) throw new HttpError(400, 'این کد پیدا نشد یا وقتش گذشته است؛ کدی را که الان روی صفحهٔ بزرگ است وارد کنید.');
    if (!meeting.screen) await db.update(meetings).set({ screen: { ...DEFAULT_MEETING_SCREEN } }).where(eq(meetings.id, meeting.id));
    await audit(viewer, { action: 'update', entity: 'meeting', id: meeting.id, title: `صفحهٔ بزرگ وصل شد: ${meeting.number} ${meeting.title}` });
    res.json({ ok: true, connected: await connectedScreens(meeting.id) });
  }),
);

/** What the room's screen shows: a scene and the topic being discussed. */
meetingsRouter.put(
  '/meetings/:id/screen',
  route(async (req, res) => {
    const { meeting } = await screenAccess(req);
    const input = parse(
      z.object({
        scene: z.enum(MEETING_SCREEN_SCENES.map((x) => x.id) as [MeetingScreenScene, ...MeetingScreenScene[]]),
        itemId: id.nullish(),
      }),
      req.body,
    );
    if (input.itemId) {
      const [item] = await db.select({ id: meetingItems.id }).from(meetingItems).where(and(eq(meetingItems.id, input.itemId), eq(meetingItems.meetingId, meeting.id)));
      if (!item) throw new HttpError(400, 'این موضوع در این جلسه نیست.');
    }
    const before = meeting.screen ?? DEFAULT_MEETING_SCREEN;
    const state = { scene: input.scene, itemId: input.itemId ?? null, version: before.version + 1 };
    await db.update(meetings).set({ screen: state }).where(eq(meetings.id, meeting.id));
    res.json({ state, connected: await connectedScreens(meeting.id) });
  }),
);

/** A version of the minutes from before a correction, as it stood then, for those who read the whole minutes. */
meetingsRouter.get(
  '/meetings/:id/revisions/:index',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const meeting = await meetingOf(String(req.params.id));
    const { access } = await accessFor(viewer, meeting);
    if (!access.view || !access.full || access.invitation) throw new HttpError(404, 'نسخه پیدا نشد.');
    const index = Number(req.params.index);
    const revision = Number.isInteger(index) ? meeting.revisions[index] : undefined;
    if (!revision) throw new HttpError(404, 'نسخه پیدا نشد.');
    const snap = (revision.snapshot ?? {}) as { title?: string; date?: string; agenda?: string; people?: unknown[]; items?: unknown[] };
    const names = await namesOf([revision.byId]);
    res.json({ at: revision.at, by: names.get(revision.byId)?.name ?? '', reason: revision.reason, title: snap.title ?? '', date: snap.date ?? null, agenda: snap.agenda ?? '', people: snap.people ?? [], items: snap.items ?? [] });
  }),
);

/** Disconnects every screen showing this meeting; each shows a new code. */
meetingsRouter.post(
  '/meetings/:id/screens/disconnect',
  route(async (req, res) => {
    const { viewer, meeting } = await screenAccess(req);
    const gone = await db.delete(eventScreens).where(eq(eventScreens.meetingId, meeting.id)).returning({ id: eventScreens.id });
    if (gone.length) await audit(viewer, { action: 'update', entity: 'meeting', id: meeting.id, title: `صفحهٔ بزرگ جدا شد: ${meeting.number} ${meeting.title}` });
    res.json({ ok: true, connected: 0 });
  }),
);

meetingsRouter.delete(
  '/meetings/:id',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const meeting = await meetingOf(String(req.params.id));
    const { inv } = await accessFor(viewer, meeting);
    if (meeting.status !== 'draft' || !(inv.secretary || inv.creator)) throw new HttpError(403, 'فقط پیش‌نویس را می‌توان پاک کرد؛ جلسهٔ فرستاده‌شده را لغو کنید.');
    await db.delete(meetings).where(eq(meetings.id, meeting.id));
    await audit(viewer, { action: 'delete', entity: 'meeting', id: meeting.id, title: `${meeting.number} ${meeting.title}` });
    signalMeeting([viewer.id]);
    res.json({ ok: true });
  }),
);

// ── Invitation, calendar and «رونوشت» ──────────────────────────────────────────────────────────────

/** The meeting as an .ics file for Outlook or a phone calendar. */
meetingsRouter.get(
  '/meetings/:id/ics',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const meeting = await meetingOf(String(req.params.id));
    const { access } = await accessFor(viewer, meeting);
    if (!access.view || !meeting.date) throw new HttpError(404, 'جلسه پیدا نشد.');
    const ics = eventToIcs({
      id: meeting.id,
      title: meeting.title,
      date: meeting.date,
      time: meeting.startTime,
      endTime: meeting.endTime,
      location: [meeting.place, meeting.location].filter(Boolean).join('، '),
      description: access.full ? meeting.agenda : '',
      url: `${config.appUrl.replace(/\/$/, '')}/#meetings/${meeting.id}`,
    });
    res.type('text/calendar; charset=utf-8');
    res.attachment(`${meeting.title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'meeting'}.ics`);
    res.send(ics);
  }),
);

/** Invites the attendees: the meeting goes on their calendars and they say whether they come. Sent again after a change. */
meetingsRouter.post(
  '/meetings/:id/invite',
  route(async (req, res) => {
    const viewer = currentUser(req);
    let meeting = await meetingOf(String(req.params.id));
    const { access } = await accessFor(viewer, meeting);
    if (!access.edit || meeting.status !== 'draft') throw new HttpError(403, 'فقط دبیر پیش از برگزاری جلسه دعوت می‌فرستد.');
    if (!meeting.date || meeting.date < toJalali(new Date())) throw new HttpError(400, 'دعوت فقط برای جلسه‌ای است که هنوز برگزار نشده؛ تاریخ را درست کنید.');
    const people = await db.select().from(meetingPeople).where(and(eq(meetingPeople.meetingId, meeting.id), eq(meetingPeople.role, 'attendee')));
    const invitees = people.filter((p) => p.employeeId && p.employeeId !== viewer.id);
    if (invitees.length === 0) throw new HttpError(400, 'شرکت‌کننده‌ای با حساب پرتال در فهرست نیست؛ اول حاضران را اضافه کنید.');
    const again = Boolean(meeting.invitedAt);
    const s = await loadMeetingSettings();
    // An invited meeting is a real one: it takes its number now, as the invitation and calendars show it.
    meeting = await ensureNumber(meeting, s);
    await db.update(meetings).set({ invitedAt: new Date(), updatedAt: new Date() }).where(eq(meetings.id, meeting.id));
    await notifyMeeting(invitees.map((p) => p.employeeId), {
      title: again ? `${meetingName(meeting, 50)} تغییر کرد` : `دعوت به جلسه: ${meeting.confidential ? meetingName(meeting) : shorten(meeting.title, 60)}`,
      message: `${meetingWhen(meeting)}. ${again ? 'زمان و دستور جلسه را دوباره ببینید و اگر لازم است پاسختان را عوض کنید.' : 'شرکت می‌کنید یا نه؟ جلسه به تقویم پرتال شما اضافه شد.'}`,
      linkId: meeting.id,
    }, s);
    await audit(viewer, { action: 'update', entity: 'meeting', id: meeting.id, title: `${meeting.number} ${meeting.title}`, detail: again ? 'دعوت دوباره' : 'دعوت حاضران' });
    signalMeeting([viewer.id, ...invitees.map((p) => p.employeeId)]);
    res.json(await fullMeeting(viewer, await meetingOf(meeting.id)));
  }),
);

meetingsRouter.post(
  '/meetings/:id/rsvp',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const meeting = await meetingOf(String(req.params.id));
    const { attending } = parse(z.object({ attending: z.boolean() }), req.body);
    const [row] = await db.select().from(meetingPeople).where(and(eq(meetingPeople.meetingId, meeting.id), eq(meetingPeople.employeeId, viewer.id), eq(meetingPeople.role, 'attendee')));
    if (!row || !meeting.invitedAt) throw new HttpError(403, 'شما به این جلسه دعوت نشده‌اید.');
    if (meeting.status === 'cancelled' || !meeting.date || meeting.date < toJalali(new Date())) throw new HttpError(400, 'زمان پاسخ به این دعوت گذشته است.');
    const answer = attending ? 'yes' : 'no';
    await db.update(meetingPeople).set({ rsvp: answer }).where(eq(meetingPeople.id, row.id));
    if (!attending && row.rsvp !== 'no') {
      await notifyMeeting([meeting.secretaryId].filter((x) => x !== viewer.id), { title: `${fullName(viewer)} در ${meetingName(meeting, 50)} شرکت نمی‌کند`, message: meetingWhen(meeting), linkId: meeting.id });
    }
    signalMeeting([viewer.id, meeting.secretaryId]);
    res.json(await fullMeeting(viewer, await meetingOf(meeting.id)));
  }),
);

/** «رونوشت»: the person who only received the minutes confirms they read them. */
meetingsRouter.post(
  '/meetings/:id/read',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const meeting = await meetingOf(String(req.params.id));
    if (meeting.status !== 'final') throw new HttpError(400, 'صورت‌جلسه هنوز نهایی نشده است.');
    const [row] = await db.select().from(meetingPeople).where(and(eq(meetingPeople.meetingId, meeting.id), eq(meetingPeople.employeeId, viewer.id), eq(meetingPeople.role, 'informed')));
    if (!row) throw new HttpError(403, 'رونوشت این صورت‌جلسه برای شما نیست.');
    if (!row.readAt) await db.update(meetingPeople).set({ readAt: new Date() }).where(eq(meetingPeople.id, row.id));
    signalMeeting([viewer.id, meeting.secretaryId]);
    res.json(await fullMeeting(viewer, await meetingOf(meeting.id)));
  }),
);

// ── Answering an action ─────────────────────────────────────────────────────────────────────────────

async function ownerWithMeeting(ownerId: string) {
  const [row] = await db
    .select({ owner: meetingActionOwners, meeting: meetings, decision: meetingDecisions.text })
    .from(meetingActionOwners)
    .innerJoin(meetings, eq(meetings.id, meetingActionOwners.meetingId))
    .innerJoin(meetingDecisions, eq(meetingDecisions.id, meetingActionOwners.decisionId))
    .where(eq(meetingActionOwners.id, ownerId));
  if (!row) throw new HttpError(404, 'اقدام پیدا نشد.');
  return row;
}

const answerSchema = z.discriminatedUnion('done', [
  z.object({ done: z.literal(true), note: z.string().trim().max(REASON_MAX * 2).default(''), evidence: files.default([]) }),
  z.object({ done: z.literal(false), reason, newDue: jalali }),
]);

meetingsRouter.post(
  '/meetings/actions/:ownerId/answer',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const { owner, meeting, decision } = await ownerWithMeeting(String(req.params.ownerId));
    if (owner.responderId !== viewer.id && meeting.secretaryId !== viewer.id) throw new HttpError(403, 'این اقدام به شما سپرده نشده است.');
    if (meeting.status !== 'final') throw new HttpError(400, 'صورت‌جلسهٔ این اقدام هنوز نهایی نشده است.');
    if (owner.status !== 'open') throw new HttpError(400, owner.status === 'extension' ? 'تاریخ تازهٔ این اقدام منتظر تأیید دبیر است.' : 'این اقدام دیگر باز نیست.');
    const input = parse(answerSchema, req.body);
    const s = await loadMeetingSettings();
    const today = toJalali(new Date());
    const now = new Date();
    if (input.done) {
      if (s.requireEvidence && input.evidence.length === 0) throw new HttpError(400, 'برای «انجام شد» فایل یا عکس مدرک را پیوست کنید.');
      await db.transaction(async (tx) => {
        const claimed = await claimMeetingFiles(input.evidence as MeetingFile[], { viewerId: viewer.id, meetingId: meeting.id, kept: owner.evidence, tx });
        // An action opened again keeps the proof of its earlier answer.
        const evidence = [...owner.evidence, ...claimed.filter((f) => !owner.evidence.some((e) => e.url === f.url))];
        await tx
          .update(meetingActionOwners)
          .set({ status: 'done', doneAt: today, doneOnTime: !owner.dueDate || today <= owner.dueDate, result: input.note, evidence, updatedAt: now })
          .where(eq(meetingActionOwners.id, owner.id));
      });
      await db.insert(meetingActionEvents).values({ id: newId('me'), ownerId: owner.id, actorId: viewer.id, kind: 'done', reason: input.note });
      if (meeting.secretaryId !== viewer.id) {
        await notifyMeeting([meeting.secretaryId], { title: `${fullName(viewer)} ${meeting.confidential ? actionName(meeting, decision) : `اقدام «${shorten(decision, 50)}»`} را انجام داد`, message: input.note ? noteOf(meeting, input.note) : `جلسهٔ ${meeting.number}`, linkId: `action:${owner.id}` }, s);
      }
    } else {
      if (input.newDue <= today) throw new HttpError(400, 'تاریخ تازه باید بعد از امروز باشد.');
      if (owner.extensions >= s.freeExtensions) {
        await db
          .update(meetingActionOwners)
          .set({ status: 'extension', requestedDue: input.newDue, requestReason: input.reason, updatedAt: now })
          .where(eq(meetingActionOwners.id, owner.id));
        await db.insert(meetingActionEvents).values({ id: newId('me'), ownerId: owner.id, actorId: viewer.id, kind: 'extension_requested', reason: input.reason, oldDue: owner.dueDate, newDue: input.newDue });
        const decider = extensionDeciderId(meeting, owner);
        if (decider !== viewer.id) await notifyMeeting([decider], {
          title: `درخواست تمدید: ${meeting.confidential ? actionName(meeting, decision) : shorten(decision, 50)}`,
          message: `${fullName(viewer)} تاریخ تازهٔ ${toPersianDigits(input.newDue)} را خواسته است (تمدید ${ordinalFa(owner.extensions + 1)}). دلیل: ${noteOf(meeting, input.reason)}`,
          linkId: `action:${owner.id}`,
        }, s);
      } else {
        await db
          .update(meetingActionOwners)
          .set({ dueDate: input.newDue, extensions: owner.extensions + 1, reminded: [], requestReason: '', requestedDue: null, updatedAt: now })
          .where(eq(meetingActionOwners.id, owner.id));
        await db.insert(meetingActionEvents).values({ id: newId('me'), ownerId: owner.id, actorId: viewer.id, kind: 'not_done', reason: input.reason, oldDue: owner.dueDate, newDue: input.newDue });
        if (meeting.secretaryId !== viewer.id) {
          await notifyMeeting([meeting.secretaryId], {
            title: `${meeting.confidential ? actionName(meeting, decision) : `اقدام «${shorten(decision, 50)}»`} انجام نشد`,
            message: `${fullName(viewer)}: ${noteOf(meeting, input.reason)}. تاریخ تازه: ${toPersianDigits(input.newDue)}`,
            linkId: `action:${owner.id}`,
          }, s);
        }
      }
    }
    // The secretary answered for the one responsible: tell them, so nobody learns of it only from the list.
    if (owner.responderId && owner.responderId !== viewer.id) {
      await notifyMeeting([owner.responderId], {
        title: `دبیر جلسه از طرف شما ${actionName(meeting, decision)} را ${input.done ? 'انجام‌شده' : 'انجام‌نشده'} ثبت کرد`,
        message: input.done ? (input.note ? noteOf(meeting, input.note) : `جلسهٔ ${meeting.number}`) : `${noteOf(meeting, input.reason)}. تاریخ تازه: ${toPersianDigits(input.newDue)}`,
        linkId: `action:${owner.id}`,
      }, s);
    }
    signalMeeting([viewer.id, owner.responderId, meeting.secretaryId, meeting.chairId]);
    res.json({ ok: true });
  }),
);

const decideSchema = z.object({ approve: z.boolean(), reason: z.string().trim().max(REASON_MAX).default('') });

/** The secretary approves or refuses a new date asked beyond the free extensions. */
meetingsRouter.post(
  '/meetings/actions/:ownerId/extension',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const { owner, meeting, decision } = await ownerWithMeeting(String(req.params.ownerId));
    if (!decidesExtension(viewer, meeting, owner)) {
      throw new HttpError(403, owner.responderId === meeting.secretaryId && meeting.chairId ? 'تمدید اقدامِ خودِ دبیر را رئیس جلسه تأیید می‌کند.' : 'تمدید را دبیر جلسه تأیید می‌کند.');
    }
    if (owner.status !== 'extension' || !owner.requestedDue) throw new HttpError(400, 'درخواست تمدیدی منتظر نیست.');
    const input = parse(decideSchema, req.body);
    if (!input.approve && input.reason.length < 3) throw new HttpError(400, 'دلیل رد تمدید را بنویسید.');
    const now = new Date();
    // Claimed on the waiting status, so two deciders pressing at once settle it only once.
    const claimed = await db
      .update(meetingActionOwners)
      .set(
        input.approve
          ? { status: 'open', dueDate: owner.requestedDue, extensions: owner.extensions + 1, reminded: [], requestedDue: null, updatedAt: now }
          : { status: 'open', requestedDue: null, updatedAt: now },
      )
      .where(and(eq(meetingActionOwners.id, owner.id), eq(meetingActionOwners.status, 'extension')))
      .returning({ id: meetingActionOwners.id });
    if (claimed.length === 0) throw new HttpError(409, 'این درخواست تمدید پیش‌تر بررسی شده است.');
    await db.insert(meetingActionEvents).values({
      id: newId('me'),
      ownerId: owner.id,
      actorId: viewer.id,
      kind: input.approve ? 'extension_approved' : 'extension_rejected',
      reason: input.reason,
      oldDue: owner.dueDate,
      newDue: owner.requestedDue,
    });
    await notifyMeeting([owner.responderId], {
      title: input.approve ? `تمدید ${actionName(meeting, decision)} تأیید شد` : `تمدید ${actionName(meeting, decision)} تأیید نشد`,
      message: input.approve ? `موعد تازه: ${toPersianDigits(owner.requestedDue)}` : `${noteOf(meeting, input.reason)}. موعد همان ${toPersianDigits(owner.dueDate ?? '')} است.`,
      linkId: `action:${owner.id}`,
    });
    signalMeeting([viewer.id, owner.responderId, meeting.secretaryId, meeting.chairId]);
    res.json({ ok: true });
  }),
);

const manageSchema = z.object({
  action: z.enum(['change', 'cancel', 'reopen']),
  dueDate: jalali.optional(),
  responderId: id.optional(),
  reason,
});

/** The secretary changes the date or who answers, cancels an action or opens a finished one again. */
meetingsRouter.post(
  '/meetings/actions/:ownerId/manage',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const { owner, meeting, decision } = await ownerWithMeeting(String(req.params.ownerId));
    if (meeting.secretaryId !== viewer.id && !(canManageMeetings(viewer) && !meeting.confidential)) throw new HttpError(403, 'فقط دبیر جلسه اقدام را تغییر می‌دهد.');
    if (meeting.status !== 'final') throw new HttpError(400, 'صورت‌جلسهٔ این اقدام هنوز نهایی نشده است؛ آن را در خود صورت‌جلسه تغییر دهید.');
    const input = parse(manageSchema, req.body);
    const now = new Date();
    if (input.responderId && !(await meetingPeopleIds([input.responderId])).has(input.responderId)) throw new HttpError(400, 'بخش «صورت‌جلسات» برای این همکار باز نیست یا حساب فعال ندارد.');
    if (input.action === 'cancel') {
      if (!actionOpen(owner.status)) throw new HttpError(400, 'این اقدام باز نیست.');
      await db.update(meetingActionOwners).set({ status: 'cancelled', requestedDue: null, updatedAt: now }).where(eq(meetingActionOwners.id, owner.id));
    } else if (input.action === 'reopen') {
      if (actionOpen(owner.status)) throw new HttpError(400, 'این اقدام باز است.');
      if (!input.dueDate || input.dueDate < toJalali(now)) throw new HttpError(400, 'برای باز کردن دوباره، موعد تازه‌ای از امروز به بعد بگذارید.');
      // The earlier answer goes into the history; its proof files stay on the action beside the new ones.
      await db
        .update(meetingActionOwners)
        .set({ status: 'open', dueDate: input.dueDate, reminded: [], doneAt: null, doneOnTime: null, result: '', updatedAt: now })
        .where(eq(meetingActionOwners.id, owner.id));
    } else {
      if (!actionOpen(owner.status)) throw new HttpError(400, 'این اقدام بسته است؛ برای تغییر، اول آن را دوباره باز کنید.');
      if (input.dueDate === owner.dueDate) input.dueDate = undefined;
      if (input.responderId === owner.responderId) input.responderId = undefined;
      if (!input.dueDate && !input.responderId) throw new HttpError(400, 'موعد یا مسئول تازه را انتخاب کنید.');
      if (input.dueDate && input.dueDate < toJalali(now)) throw new HttpError(400, 'موعد تازه نمی‌تواند پیش از امروز باشد.');
      await db
        .update(meetingActionOwners)
        .set({
          ...(input.dueDate ? { dueDate: input.dueDate, reminded: [] } : {}),
          ...(input.responderId ? { responderId: input.responderId, responderAuto: false, ...(owner.kind === 'person' ? { employeeId: input.responderId, label: (await namesOf([input.responderId])).get(input.responderId)?.name ?? owner.label } : {}) } : {}),
          updatedAt: now,
        })
        .where(eq(meetingActionOwners.id, owner.id));
    }
    const handoverNames = input.responderId ? await namesOf([owner.responderId, input.responderId]) : new Map();
    const handover = input.responderId ? `${(owner.responderId && handoverNames.get(owner.responderId)?.name) || 'بی‌پاسخ‌گو'} ← ${handoverNames.get(input.responderId)?.name ?? ''}` : '';
    await db.insert(meetingActionEvents).values({
      id: newId('me'),
      ownerId: owner.id,
      actorId: viewer.id,
      kind: input.action === 'change' ? 'changed' : input.action === 'cancel' ? 'cancelled' : 'reopened',
      reason:
        input.action === 'reopen' && owner.result
          ? `${input.reason} (پاسخ پیشین: ${owner.result})`
          : input.responderId
            ? `${input.reason} (پاسخ‌گو: ${handover})`
            : input.reason,
      oldDue: owner.dueDate,
      newDue: input.dueDate ?? null,
    });
    const told = [owner.responderId, input.responderId].filter((r) => r && r !== viewer.id);
    await notifyMeeting(told, {
      title: `${meeting.confidential ? actionName(meeting, decision) : `اقدام «${shorten(decision, 50)}»`} ${input.action === 'cancel' ? 'لغو شد' : input.action === 'reopen' ? 'دوباره باز شد' : 'تغییر کرد'}`,
      message: `${noteOf(meeting, input.reason)}${input.dueDate ? `. موعد: ${toPersianDigits(input.dueDate)}` : ''}`,
      linkId: `action:${owner.id}`,
    });
    signalMeeting([viewer.id, owner.responderId, input.responderId]);
    res.json({ ok: true });
  }),
);

const reassignSchema = z.object({ fromId: id, toId: id, reason });

/**
 * Hands every open action of one person on to another at once (someone left, moved or is away for long): in the
 * secretary's own meetings, or in every meeting that is not confidential for the person in charge.
 */
meetingsRouter.post(
  '/meetings/actions/reassign',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const input = parse(reassignSchema, req.body);
    if (input.fromId === input.toId) throw new HttpError(400, 'پاسخ‌گوی تازه باید کس دیگری باشد.');
    if (!(await meetingPeopleIds([input.toId])).has(input.toId)) throw new HttpError(400, 'بخش «صورت‌جلسات» برای این همکار باز نیست یا حساب فعال ندارد.');
    const reach = canManageMeetings(viewer) ? or(eq(meetings.confidential, false), eq(meetings.secretaryId, viewer.id)) : eq(meetings.secretaryId, viewer.id);
    const rows = await db
      .select({ owner: meetingActionOwners, meeting: meetings })
      .from(meetingActionOwners)
      .innerJoin(meetings, eq(meetings.id, meetingActionOwners.meetingId))
      .where(and(eq(meetingActionOwners.responderId, input.fromId), inArray(meetingActionOwners.status, ['open', 'extension']), eq(meetings.status, 'final'), reach));
    if (rows.length === 0) throw new HttpError(400, 'اقدام بازی برای واگذاری پیدا نشد.');
    const names = await namesOf([input.fromId, input.toId]);
    const from = names.get(input.fromId)?.name ?? '';
    const to = names.get(input.toId)?.name ?? '';
    const now = new Date();
    await db.transaction(async (tx) => {
      for (const { owner } of rows) {
        await tx
          .update(meetingActionOwners)
          .set({ responderId: input.toId, responderAuto: false, ...(owner.kind === 'person' ? { employeeId: input.toId, label: to } : {}), updatedAt: now })
          .where(eq(meetingActionOwners.id, owner.id));
      }
      await tx.insert(meetingActionEvents).values(
        rows.map(({ owner }) => ({ id: newId('me'), ownerId: owner.id, actorId: viewer.id, kind: 'changed', reason: `${input.reason} (پاسخ‌گو: ${from} ← ${to})` })),
      );
    });
    const confidential = rows.filter((r) => r.meeting.confidential).length;
    await notifyMeeting([input.toId], {
      title: `${toPersianDigits(rows.length)} اقدام صورت‌جلسه به شما سپرده شد`,
      message: `به جای ${from}${confidential ? '' : `. دلیل: ${input.reason}`}`,
      linkId: 'mine',
    });
    signalMeeting([viewer.id, input.fromId, input.toId, ...rows.map((r) => r.meeting.secretaryId)]);
    res.json({ moved: rows.length });
  }),
);

/** A note of progress on an open action, before its date. */
meetingsRouter.post(
  '/meetings/actions/:ownerId/note',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const { owner, meeting } = await ownerWithMeeting(String(req.params.ownerId));
    if (owner.responderId !== viewer.id && meeting.secretaryId !== viewer.id) throw new HttpError(403, 'این اقدام به شما سپرده نشده است.');
    if (meeting.status !== 'final') throw new HttpError(400, 'یادداشت پیشرفت از وقتی است که صورت‌جلسه نهایی شده باشد.');
    const text = parse(z.object({ text: z.string().trim().min(2).max(REASON_MAX) }), req.body).text;
    await db.insert(meetingActionEvents).values({ id: newId('me'), ownerId: owner.id, actorId: viewer.id, kind: 'note', reason: text });
    await db.update(meetingActionOwners).set({ updatedAt: new Date() }).where(eq(meetingActionOwners.id, owner.id));
    signalMeeting([viewer.id, owner.responderId, meeting.secretaryId]);
    res.json({ ok: true });
  }),
);

export { ACTION_STATUSES, MEETING_STATUSES, employees };
