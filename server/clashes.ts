import { and, eq, inArray, isNotNull, isNull, ne, or } from 'drizzle-orm';
import { inAudience } from '../shared/audience.js';
import { type Clash, type ClashReason, hoursOverlap } from '../shared/clashes.js';
import { audienceOfRow, withOrgRoles } from './audience.js';
import { db } from './db/index.js';
import { calendarEvents, calendarRsvps, employees, meetingPeople, meetings } from './db/schema.js';
import { loadMeetingSettings } from './meetings.js';
import { approvedTrips } from './missions.js';
import { fullName } from './serializers.js';

export interface ClashQuery {
  date: string;
  startTime: string;
  endTime: string;
  personIds: string[];
  /** The invitation itself, when it is there already. */
  exceptMeeting?: string;
  exceptEvent?: string;
}

/**
 * Which of these colleagues are taken at that time: on an approved mission that day, or in another meeting
 * («صورت‌جلسات» or the calendar) at that hour. Whoever said they are not coming to it is free.
 */
export async function clashesOf(q: ClashQuery, look: { missions: boolean; meetings: boolean }): Promise<Clash[]> {
  const people = q.personIds.length
    ? await withOrgRoles(
        await db
          .select({ id: employees.id, firstName: employees.firstName, lastName: employees.lastName, department: employees.department, location: employees.location, role: employees.role })
          .from(employees)
          .where(and(inArray(employees.id, [...new Set(q.personIds)]), eq(employees.isActive, true))),
      )
    : [];
  if (people.length === 0) return [];
  const ids = people.map((p) => p.id);
  const found = new Map<string, Set<ClashReason>>();
  const add = (id: string | null, reason: ClashReason) => {
    if (id) found.set(id, (found.get(id) ?? new Set()).add(reason));
  };

  if (look.missions) for (const t of await approvedTrips(ids, { from: q.date, to: q.date })) add(t.personId, 'mission');

  if (q.startTime) {
    const { assumedMinutes } = await loadMeetingSettings();
    const sameHour = (start: string | null, end: string | null) => hoursOverlap({ start: q.startTime, end: q.endTime }, { start, end }, assumedMinutes);

    if (look.meetings) {
      // A draft nobody is invited to yet is still its writer's own plan.
      const others = (
        await db
          .select({ id: meetings.id, startTime: meetings.startTime, endTime: meetings.endTime, secretaryId: meetings.secretaryId, chairId: meetings.chairId })
          .from(meetings)
          .where(
            and(
              eq(meetings.date, q.date),
              ne(meetings.status, 'cancelled'),
              isNull(meetings.importId),
              or(ne(meetings.status, 'draft'), isNotNull(meetings.invitedAt)),
              q.exceptMeeting ? ne(meetings.id, q.exceptMeeting) : undefined,
            ),
          )
      ).filter((m) => sameHour(m.startTime, m.endTime));
      const listed = others.length
        ? await db
            .select({ meetingId: meetingPeople.meetingId, id: meetingPeople.employeeId, role: meetingPeople.role, rsvp: meetingPeople.rsvp, attendance: meetingPeople.attendance })
            .from(meetingPeople)
            .where(inArray(meetingPeople.meetingId, others.map((m) => m.id)))
        : [];
      for (const m of others) {
        const rows = listed.filter((p) => p.meetingId === m.id);
        const away = new Set(rows.filter((p) => p.rsvp === 'no' || p.attendance !== 'present').map((p) => p.id));
        for (const p of rows) if (p.role === 'attendee' && !away.has(p.id)) add(p.id, 'meeting');
        for (const id of [m.secretaryId, m.chairId]) if (!away.has(id)) add(id, 'meeting');
      }
    }

    const events = (
      await db
        .select()
        .from(calendarEvents)
        .where(and(eq(calendarEvents.date, q.date), eq(calendarEvents.type, 'meeting'), q.exceptEvent ? ne(calendarEvents.id, q.exceptEvent) : undefined))
    ).filter((e) => sameHour(e.time, e.endTime));
    const declined = events.length
      ? await db
          .select({ eventId: calendarRsvps.eventId, userId: calendarRsvps.userId })
          .from(calendarRsvps)
          .where(and(inArray(calendarRsvps.eventId, events.map((e) => e.id)), eq(calendarRsvps.attending, false)))
      : [];
    for (const e of events) {
      const audience = audienceOfRow(e);
      for (const p of people) if (inAudience(p, audience) && !declined.some((d) => d.eventId === e.id && d.userId === p.id)) add(p.id, 'meeting');
    }
  }

  return people
    .filter((p) => found.has(p.id))
    .map((p) => ({ id: p.id, name: fullName(p), reasons: [...found.get(p.id)!] }))
    .sort((a, b) => a.name.localeCompare(b.name, 'fa'));
}
