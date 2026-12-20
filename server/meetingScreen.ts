import { and, asc, eq, inArray, ne, or } from 'drizzle-orm';
import { toJalali } from '../shared/jalali.js';
import {
  actionOpen,
  DEFAULT_MEETING_SCREEN,
  meetingSeriesKey,
  SCREEN_FOLLOW_UP_MAX,
  type MeetingSettings,
} from '../shared/meetings.js';
import { db } from './db/index.js';
import { meetingActionOwners, meetingDecisions, meetingItems, meetingPeople, meetings } from './db/schema.js';
import { daysBetween, loadMeetingSettings, namesOf, type MeetingRow, type OwnerRow } from './meetings.js';

// What the TV of the meeting room shows once the secretary paired it with a meeting: the agenda, the topic
// being discussed, this meeting's actions and the open actions of earlier meetings. It is read by a screen
// with no account, so nothing here is more than the people in the room would see on the printed minutes:
// no discussion of other meetings, no history, no files, nothing of a confidential meeting but its own.

type Names = Awaited<ReturnType<typeof namesOf>>;

const lateDays = (o: OwnerRow, meeting: Pick<MeetingRow, 'status'>, today: string) =>
  meeting.status === 'final' && o.dueDate && actionOpen(o.status) ? Math.max(0, daysBetween(o.dueDate, today)) : 0;

function ownerLine(o: OwnerRow, meeting: Pick<MeetingRow, 'status'>, today: string, names: Names, s: MeetingSettings) {
  return {
    id: o.id,
    // Who is responsible, unless the setting keeps names off the screen.
    label: s.screenShowOwners ? o.label || (o.employeeId ? (names.get(o.employeeId)?.name ?? '') : o.department) : '',
    dueDate: o.dueDate,
    status: o.status,
    extensions: o.extensions,
    lateDays: lateDays(o, meeting, today),
  };
}

/**
 * A screen asks every few seconds; the earlier meetings' actions change slowly and are the costly part, so
 * they are kept for a short while per meeting (and for the same attendees and setting).
 */
const EARLIER_FRESH_MS = 30_000;
const earlierCache = new Map<string, { at: number; key: string; rows: Awaited<ReturnType<typeof earlierOpenActions>> }>();
async function earlierCached(meeting: MeetingRow, presentIds: string[], s: MeetingSettings) {
  const key = `${s.screenFollowUp}|${meeting.seriesId ?? ''}|${meeting.kind}|${meeting.date ?? ''}|${meeting.title}|${[...presentIds].sort().join(',')}`;
  const hit = earlierCache.get(meeting.id);
  if (hit && hit.key === key && Date.now() - hit.at < EARLIER_FRESH_MS) return hit.rows;
  const rows = await earlierOpenActions(meeting, presentIds, s);
  if (earlierCache.size > 200) earlierCache.clear();
  earlierCache.set(meeting.id, { at: Date.now(), key, rows });
  return rows;
}

/** The open actions of earlier meetings the setting asks for, oldest due date first. */
async function earlierOpenActions(meeting: MeetingRow, presentIds: string[], s: MeetingSettings) {
  if (s.screenFollowUp === 'none') return [];
  // Only final minutes have running actions; a confidential meeting stays off every screen but its own.
  const shown = and(ne(meetings.id, meeting.id), eq(meetings.status, 'final'), eq(meetings.confidential, false));
  let where;
  if (s.screenFollowUp === 'series') {
    // A meeting of a series («سری جلسات») follows its own series; otherwise meetings of the same title.
    const key = meetingSeriesKey(meeting.title);
    if (!key && !meeting.seriesId) return [];
    const candidates = await db
      .select({ id: meetings.id, title: meetings.title, date: meetings.date })
      .from(meetings)
      .where(and(shown, meeting.seriesId ? eq(meetings.seriesId, meeting.seriesId) : eq(meetings.kind, meeting.kind)));
    const ids = candidates.filter((c) => (meeting.seriesId || meetingSeriesKey(c.title) === key) && (!meeting.date || !c.date || c.date <= meeting.date)).map((c) => c.id);
    if (ids.length === 0) return [];
    where = and(inArray(meetingActionOwners.meetingId, ids), inArray(meetingActionOwners.status, ['open', 'extension']));
  } else {
    if (presentIds.length === 0) return [];
    where = and(
      shown,
      inArray(meetingActionOwners.status, ['open', 'extension']),
      or(inArray(meetingActionOwners.responderId, presentIds), inArray(meetingActionOwners.employeeId, presentIds)),
    );
  }
  return db
    .select({ owner: meetingActionOwners, decision: meetingDecisions.text, meeting: { id: meetings.id, number: meetings.number, title: meetings.title, date: meetings.date, status: meetings.status } })
    .from(meetingActionOwners)
    .innerJoin(meetings, eq(meetings.id, meetingActionOwners.meetingId))
    .innerJoin(meetingDecisions, eq(meetingDecisions.id, meetingActionOwners.decisionId))
    .where(where)
    .orderBy(asc(meetingActionOwners.dueDate), asc(meetingActionOwners.createdAt))
    .limit(SCREEN_FOLLOW_UP_MAX);
}

/** Everything the meeting room's screen shows, read fresh on every poll. */
export async function meetingScreenView(meetingId: string) {
  const [meeting] = await db.select().from(meetings).where(eq(meetings.id, meetingId));
  if (!meeting) return null;
  const s = await loadMeetingSettings();
  const [people, items, decisions, owners] = await Promise.all([
    db.select().from(meetingPeople).where(eq(meetingPeople.meetingId, meeting.id)).orderBy(meetingPeople.order),
    db.select().from(meetingItems).where(eq(meetingItems.meetingId, meeting.id)).orderBy(meetingItems.order),
    db.select().from(meetingDecisions).where(eq(meetingDecisions.meetingId, meeting.id)).orderBy(meetingDecisions.order),
    db.select().from(meetingActionOwners).where(eq(meetingActionOwners.meetingId, meeting.id)).orderBy(meetingActionOwners.createdAt),
  ]);
  const attendees = people.filter((p) => p.role === 'attendee');
  const presentIds = attendees.filter((p) => p.attendance === 'present' && p.employeeId).map((p) => p.employeeId!);
  const earlier = await earlierCached(meeting, presentIds, s);
  const names = await namesOf([meeting.secretaryId, meeting.chairId, ...attendees.map((p) => p.employeeId), ...owners.map((o) => o.employeeId), ...earlier.map((r) => r.owner.employeeId)]);
  const today = toJalali(new Date());
  const screen = meeting.screen ?? DEFAULT_MEETING_SCREEN;
  return {
    kind: 'meeting' as const,
    serverNow: new Date().toISOString(),
    today,
    screen: { ...screen, itemId: screen.itemId && items.some((i) => i.id === screen.itemId) ? screen.itemId : null },
    settings: { rotateSeconds: s.screenRotateSeconds, rowsPerPage: s.screenRowsPerPage, showOwners: s.screenShowOwners, followUp: s.screenFollowUp },
    meeting: {
      id: meeting.id,
      kind: meeting.kind,
      number: meeting.number,
      title: meeting.title,
      date: meeting.date,
      startTime: meeting.startTime,
      endTime: meeting.endTime,
      location: meeting.location,
      place: meeting.place,
      hostDepartment: meeting.hostDepartment,
      party: meeting.party,
      agenda: meeting.agenda,
      status: meeting.status,
      secretary: meeting.secretaryId ? (names.get(meeting.secretaryId)?.name ?? '') : '',
      chair: meeting.chairId ? (names.get(meeting.chairId)?.name ?? '') : '',
    },
    attendees: attendees.map((p) => ({ name: p.employeeId ? (names.get(p.employeeId)?.name ?? '') : p.guestName, attendance: p.attendance })).filter((p) => p.name),
    items: items.map((item, index) => ({
      id: item.id,
      no: index + 1,
      title: item.title,
      discussion: item.discussion,
      decisions: decisions
        .filter((d) => d.itemId === item.id)
        .map((d) => ({ id: d.id, text: d.text, followUp: d.followUp, owners: owners.filter((o) => o.decisionId === d.id).map((o) => ownerLine(o, meeting, today, names, s)) })),
    })),
    followUps: earlier.map((r) => ({
      ...ownerLine(r.owner, r.meeting, today, names, s),
      decision: r.decision,
      meeting: { number: r.meeting.number, title: r.meeting.title, date: r.meeting.date },
    })),
  };
}

export type MeetingScreenView = NonNullable<Awaited<ReturnType<typeof meetingScreenView>>>;
