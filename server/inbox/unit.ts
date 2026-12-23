import { and, asc, desc, eq, gte, inArray, lt, ne } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { HR_FORMS } from '../../shared/hrServices.js';
import { sortInbox, type UnitPart, type UnitRow, type UnitWork, type WorkSettings } from '../../shared/inbox.js';
import { jalaliToDate, toPersianDigits } from '../../shared/jalali.js';
import { shorten } from '../../shared/meetings.js';
import { addJalaliDays } from '../../shared/todos.js';
import type { SessionUser } from '../auth.js';
import { db } from '../db/index.js';
import { assignedTasks, employees, meetingActionOwners, meetingDecisions, meetings, trainingEnrollments, trainings } from '../db/schema.js';
import { accessOf, tripLine, unitRequestsOf } from '../routes/hr.js';
import { unitCasesOf } from '../routes/hrCases.js';
import { fullName } from '../serializers.js';
import { namesInShort } from './names.js';
import type { InboxContext } from './types.js';

// «واحد من»: for the head of a unit (or its deputy), how the work of the unit stands. It shows the tasks handed
// to its colleagues, the requests the head already reads, the actions of meetings that are not confidential,
// today's missions and courses. Private notes and moods are never read here, and nothing in it can be changed.

/** The units this person heads, then those under their deputyships. */
export async function unitsLedBy(viewer: SessionUser): Promise<string[]> {
  const { headed, deputyOf } = await accessOf(viewer);
  return [...new Set([...headed, ...deputyOf])];
}

const giver = alias(employees, 'unit_task_giver');
/** How far back a missed course is still named, and how far ahead a coming one. */
const MISSED_DAYS = 30;
const COMING_DAYS = 30;

export async function unitWork(c: InboxContext, unit: string, settings: Pick<WorkSettings, 'unitTasks'>): Promise<UnitWork> {
  const { viewer, today } = c;
  const people = await db
    .select({ id: employees.id, firstName: employees.firstName, lastName: employees.lastName })
    .from(employees)
    .where(and(eq(employees.department, unit), eq(employees.isActive, true), ne(employees.id, viewer.id)));
  const ids = people.map((p) => p.id);
  const name = new Map(people.map((p) => [p.id, fullName(p)]));

  const tasks = async (): Promise<UnitRow[]> => {
    const rows = await db
      .select({ t: assignedTasks, from: { id: giver.id, firstName: giver.firstName, lastName: giver.lastName } })
      .from(assignedTasks)
      .innerJoin(giver, eq(giver.id, assignedTasks.assignerId))
      .where(and(inArray(assignedTasks.assigneeId, ids), inArray(assignedTasks.status, ['new', 'accepted', 'in_progress'])));
    return rows.map(({ t, from }) => {
      const late = t.dueDate < today;
      return {
        key: `task:${t.id}`,
        module: 'tasks',
        kind: 'کار ارجاعی',
        title: t.title,
        // The note of a task stays between the two of them.
        detail: `از ${fullName(from)}`,
        who: name.get(t.assigneeId) ?? '',
        status: late ? 'عقب‌افتاده' : t.status === 'new' ? 'منتظر پاسخ' : 'در دست انجام',
        tone: late ? 'late' : t.status === 'new' ? 'wait' : 'busy',
        due: t.dueDate,
        since: t.createdAt.toISOString(),
        link: from.id === viewer.id ? { tab: 'tasks', id: t.groupId } : undefined,
      };
    });
  };

  const actions = async (): Promise<UnitRow[]> => {
    const rows = await db
      .select({ o: meetingActionOwners, decision: meetingDecisions.text, number: meetings.number, title: meetings.title })
      .from(meetingActionOwners)
      .innerJoin(meetings, eq(meetings.id, meetingActionOwners.meetingId))
      .innerJoin(meetingDecisions, eq(meetingDecisions.id, meetingActionOwners.decisionId))
      .where(and(eq(meetings.status, 'final'), eq(meetings.confidential, false), inArray(meetingActionOwners.responderId, ids), inArray(meetingActionOwners.status, ['open', 'extension'])));
    return rows.map(({ o, decision, number, title }) => {
      const late = o.status === 'open' && Boolean(o.dueDate && o.dueDate < today);
      return {
        key: `action:${o.id}`,
        module: 'meetings',
        kind: 'مصوبهٔ جلسه',
        title: decision,
        detail: `جلسهٔ ${toPersianDigits(number)}: ${shorten(title, 80)}`,
        who: name.get(o.responderId!) ?? '',
        status: o.status === 'extension' ? 'درخواست تمدید دارد' : late ? 'عقب‌افتاده' : 'در دست انجام',
        tone: o.status === 'extension' ? 'wait' : late ? 'late' : 'busy',
        due: o.dueDate,
        since: o.createdAt.toISOString(),
      };
    });
  };

  const training = async (): Promise<UnitRow[]> => {
    const rows = await db
      .select({ e: trainingEnrollments, id: trainings.id, title: trainings.title, date: trainings.date, time: trainings.time })
      .from(trainingEnrollments)
      .innerJoin(trainings, eq(trainings.id, trainingEnrollments.trainingId))
      .where(and(inArray(trainingEnrollments.userId, ids), gte(trainings.date, addJalaliDays(today, -MISSED_DAYS)), lt(trainings.date, addJalaliDays(today, COMING_DAYS))))
      .orderBy(asc(trainings.date), desc(trainingEnrollments.createdAt));
    return rows
      .filter(({ e, date }) => date >= today || (e.status === 'enrolled' && e.attended === false))
      .map(({ e, id, title, date, time }) => {
        const missed = date < today;
        return {
          key: `training:${id}:${e.userId}`,
          module: 'training',
          kind: 'دورهٔ آموزشی',
          title,
          detail: `${toPersianDigits(date)}${time ? `، ساعت ${toPersianDigits(time)}` : ''}`,
          who: name.get(e.userId) ?? '',
          status: missed ? 'شرکت نکرد' : e.status === 'waitlist' ? 'در لیست انتظار' : 'ثبت‌نام شده',
          tone: missed ? 'late' : e.status === 'waitlist' ? 'wait' : 'plain',
          due: missed ? null : date,
          since: (jalaliToDate(date) ?? c.now).toISOString(),
          link: { tab: 'training', id },
        };
      });
  };

  const hr = async (): Promise<{ requests: UnitRow[]; away: UnitRow[] }> => {
    const [{ open, away }, cases] = await Promise.all([accessOf(viewer).then((a) => unitRequestsOf(a, unit, today)), unitCasesOf(viewer, unit)]);
    const at = (r: { status: string; stuck: boolean; waitingOnMe: boolean; waitingOn: ({ name: string } | null)[] }) => ({
      status: r.stuck ? 'کسی برای این مرحله تعیین نشده است' : r.status === 'returned' ? 'برگشت برای اصلاح' : r.waitingOnMe ? 'منتظر شما' : `نزد ${namesInShort(r.waitingOn.map((p) => p?.name ?? ''))}`,
      tone: r.stuck ? ('late' as const) : r.status === 'returned' || r.waitingOnMe ? ('wait' as const) : ('plain' as const),
    });
    return {
      // Never an amount or a colleague's own papers: those are read in the request itself.
      requests: [
        ...open.map((r): UnitRow => ({ key: `hr:request:${r.id}`, module: 'hr', kind: `درخواست ${toPersianDigits(r.number)}`, title: HR_FORMS[r.form].label, who: r.subject.name, ...at(r), due: null, since: r.stepSince, link: { tab: 'hr', id: r.id } })),
        ...cases.map((r): UnitRow => ({ key: `hr:case:${r.id}`, module: 'hr', kind: `فرم مدیران ${toPersianDigits(r.number)}`, title: r.title, who: r.subject?.name ?? r.requester.name, ...at(r), due: null, since: r.stepSince, link: { tab: 'hr', id: `case-${r.id}` } })),
      ],
      away: away.map((r): UnitRow => ({ key: `away:${r.id}`, module: 'hr', kind: 'مأموریت', title: tripLine(r), who: r.name, status: 'در مأموریت', tone: 'plain', due: null, since: r.since, link: { tab: 'hr', id: r.id } })),
    };
  };

  const parts: Partial<Record<UnitPart, UnitRow[]>> = {};
  const put = (id: UnitPart, rows: UnitRow[]) => (parts[id] = sortInbox(rows, today));
  await Promise.all([
    !c.hidden.has('hrServices') && hr().then((r) => (put('away', r.away), put('requests', r.requests))),
    !c.hidden.has('tasks') && settings.unitTasks && tasks().then((r) => put('tasks', r)),
    !c.hidden.has('meetings') && actions().then((r) => put('actions', r)),
    !c.hidden.has('training') && training().then((r) => put('training', r)),
  ]);
  return { unit, people: people.length, parts };
}
