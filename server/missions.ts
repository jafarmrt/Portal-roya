import { and, eq, gte, inArray, lte, type SQL, sql } from 'drizzle-orm';
import { isSettlement } from '../shared/codedForms.js';
import type { MissionData } from '../shared/hrServices.js';
import { managerOf } from '../shared/profile.js';
import { db } from './db/index.js';
import { employees, hrRequests } from './db/schema.js';
import { loadOrg } from './org.js';
import { currentDef } from './processEngine.js';
import { loadForms } from './processForms.js';
import { fullName } from './serializers.js';

// The trips colleagues are on, for the calendar: only whose, where and which days. What a trip costs stays in
// «اداری و منابع انسانی».

export interface Trip {
  id: string;
  personId: string;
  personName: string;
  destination: string;
  fromDate: string;
  toDate: string;
  createdAt: Date;
}

const fromDate = sql<string>`${hrRequests.data}->>'fromDate'`;
const toDate = sql<string>`coalesce(nullif(${hrRequests.data}->>'toDate', ''), ${hrRequests.data}->>'fromDate')`;

/**
 * The missions of these colleagues that have every approval, whatever is left of their path (the payment, the
 * report after the trip). With `days`, only those that share a day with them.
 */
export async function approvedTrips(personIds: string[], days?: { from: string; to: string }): Promise<Trip[]> {
  if (personIds.length === 0) return [];
  const when: SQL[] = days ? [lte(fromDate, days.to), gte(toDate, days.from)] : [];
  const rows = await db
    .select()
    .from(hrRequests)
    .where(and(eq(hrRequests.form, 'mission'), inArray(hrRequests.subjectId, [...new Set(personIds)]), inArray(hrRequests.status, ['pending', 'approved', 'done']), ...when));
  if (rows.length === 0) return [];
  const forms = await loadForms();
  return rows
    .filter((r) => {
      if (r.status !== 'pending') return true;
      const step = currentDef({ forms }, r);
      return Boolean(step && (step.task || isSettlement(forms.of(r), step.key)));
    })
    .flatMap((r) => {
      const trip = r.data as Partial<MissionData>;
      if (!r.subjectId || !trip.fromDate) return [];
      return [{ id: r.id, personId: r.subjectId, personName: r.subjectName, destination: trip.destination ?? '', fromDate: trip.fromDate, toDate: trip.toDate || trip.fromDate, createdAt: r.createdAt }];
    });
}

/** The active colleagues who report to this person (shared/profile.ts `managerOf`). */
async function reportsOf(managerId: string) {
  const [org, people] = await Promise.all([
    loadOrg(),
    db
      .select({ id: employees.id, firstName: employees.firstName, lastName: employees.lastName, directManagerId: employees.directManagerId, department: employees.department })
      .from(employees)
      .where(eq(employees.isActive, true)),
  ]);
  const heads = org.heads();
  return people.filter((p) => p.id !== managerId && managerOf(p, heads)?.id === managerId);
}

/** The person's own approved missions and those of the colleagues who report to them, as entries of their calendar. */
export async function calendarTripsFor(viewerId: string) {
  const reports = new Map((await reportsOf(viewerId)).map((p) => [p.id, fullName(p)]));
  const trips = await approvedTrips([viewerId, ...reports.keys()]);
  return trips.map((t) => {
    const own = t.personId === viewerId;
    const where = t.destination ? ` ${t.destination}` : '';
    return {
      id: `mission:${t.id}`,
      // The name comes first: it is what a manager looks for, and all a cell of the month has room for.
      title: own ? `مأموریت${where}` : `${reports.get(t.personId) ?? t.personName}: مأموریت${where}`,
      date: t.fromDate,
      endDate: t.toDate,
      type: 'mission' as const,
      description: '',
      // The request opens for the colleague themselves; their manager may not be one of its approvers.
      missionId: own ? t.id : undefined,
      createdAt: t.createdAt.toISOString(),
      targetDepartments: [],
      targetLocations: [],
      targetRoles: [],
      targetUserIds: [],
      targetUserCount: 0,
      notify: false,
      rsvp: false,
      // It asks nothing of anyone, so it stays on the calendar and out of the lists of the day's plans.
      forMe: false,
      myRsvp: null,
    };
  });
}
