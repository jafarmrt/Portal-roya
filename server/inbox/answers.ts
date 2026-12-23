import { and, eq, gt, gte, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import type { InboxItem } from '../../shared/inbox.js';
import { jalaliToDate, toJalali, toPersianDigits } from '../../shared/jalali.js';
import { boxNames, SUGGESTION_BOXES } from '../../shared/suggestions.js';
import { addJalaliDays } from '../../shared/todos.js';
import { audienceIncludes } from '../audience.js';
import { can } from '../auth.js';
import { db } from '../db/index.js';
import { calendarEvents, calendarRsvps, pollResponses, polls, settings, suggestions, trainingEnrollments, trainingFeedback, trainings } from '../db/schema.js';
import type { InboxSource } from './types.js';

// The parts that ask a colleague one short thing: a poll, whether they come to an event, how a course was,
// and the messages of the suggestion boxes for their readers.

export const pollsInbox: InboxSource = {
  module: 'polls',

  async waiting({ viewer, now }) {
    const forMe = audienceIncludes({ departments: polls.targetDepartments, locations: polls.targetLocations, roles: polls.targetRoles, userIds: polls.targetUserIds }, viewer);
    const rows = await db
      .select({ id: polls.id, title: polls.title, anonymous: polls.anonymous, expiresAt: polls.expiresAt, createdAt: polls.createdAt })
      .from(polls)
      .leftJoin(pollResponses, and(eq(pollResponses.pollId, polls.id), eq(pollResponses.userId, viewer.id)))
      .where(and(eq(polls.isActive, true), or(isNull(polls.expiresAt), gt(polls.expiresAt, now)), isNull(pollResponses.id), forMe));
    return rows.map((p) => ({
      key: `poll:${p.id}`,
      module: 'polls',
      kind: 'نظرسنجی',
      title: p.title,
      detail: p.anonymous ? 'پاسخ شما بی‌نام می‌ماند.' : undefined,
      due: p.expiresAt ? toJalali(p.expiresAt) : null,
      since: p.createdAt.toISOString(),
      link: { tab: 'polls', id: p.id },
      open: 'پاسخ دادن',
      actions: [],
    }));
  },
};

/** How long after a course its feedback is asked for. */
const FEEDBACK_DAYS = 14;

export const trainingInbox: InboxSource = {
  module: 'training',

  async waiting({ viewer, today }) {
    const rows = await db
      .select({ id: trainings.id, title: trainings.title, date: trainings.date })
      .from(trainingEnrollments)
      .innerJoin(trainings, eq(trainings.id, trainingEnrollments.trainingId))
      .leftJoin(trainingFeedback, and(eq(trainingFeedback.trainingId, trainings.id), eq(trainingFeedback.userId, viewer.id)))
      .where(
        and(
          eq(trainingEnrollments.userId, viewer.id),
          eq(trainingEnrollments.status, 'enrolled'),
          or(isNull(trainingEnrollments.attended), eq(trainingEnrollments.attended, true)),
          lt(trainings.date, today),
          gte(trainings.date, addJalaliDays(today, -FEEDBACK_DAYS)),
          isNull(trainingFeedback.userId),
        ),
      );
    return rows.map((t) => ({
      key: `feedback:${t.id}`,
      module: 'training',
      kind: 'نظر دربارهٔ دوره',
      title: t.title,
      due: addJalaliDays(t.date, FEEDBACK_DAYS),
      since: (jalaliToDate(t.date) ?? new Date()).toISOString(),
      link: { tab: 'training', id: t.id },
      open: 'نوشتن نظر',
      actions: [],
    }));
  },
};

export const calendarInbox: InboxSource = {
  module: 'calendar',

  async waiting({ viewer, today }) {
    const forMe = audienceIncludes(
      { departments: calendarEvents.targetDepartments, locations: calendarEvents.targetLocations, roles: calendarEvents.targetRoles, userIds: calendarEvents.targetUserIds },
      viewer,
    );
    const rows = await db
      .select({ id: calendarEvents.id, title: calendarEvents.title, date: calendarEvents.date, time: calendarEvents.time, location: calendarEvents.location, createdAt: calendarEvents.createdAt })
      .from(calendarEvents)
      .leftJoin(calendarRsvps, and(eq(calendarRsvps.eventId, calendarEvents.id), eq(calendarRsvps.userId, viewer.id)))
      .where(and(eq(calendarEvents.rsvp, true), isNull(calendarEvents.trainingId), gte(calendarEvents.date, today), isNull(calendarRsvps.userId), forMe));
    return rows.map((e) => {
      const answer = (attending: boolean) => ({ path: `/calendar_events/${e.id}/rsvp`, body: { attending } });
      return {
        key: `event:${e.id}`,
        module: 'calendar',
        kind: 'اعلام حضور در رویداد',
        title: e.title,
        detail: [e.time && `ساعت ${toPersianDigits(e.time)}`, e.location].filter(Boolean).join('، ') || undefined,
        due: e.date,
        since: e.createdAt.toISOString(),
        link: { tab: 'calendar', id: e.id },
        open: 'جزئیات',
        actions: [
          { id: 'yes', label: 'می‌آیم', primary: true, wait: true, call: answer(true), done: 'حضور شما ثبت شد.' },
          { id: 'no', label: 'نمی‌آیم', wait: true, call: answer(false), done: 'نیامدن شما ثبت شد.' },
        ],
      };
    });
  },
};

export const suggestionsInbox: InboxSource = {
  module: 'suggestions',

  async waiting({ viewer }) {
    const boxes = SUGGESTION_BOXES.filter((b) => can(viewer, b.permission)).map((b) => b.id);
    if (boxes.length === 0) return [];
    const [rows, [row]] = await Promise.all([
      db
        .select({ box: suggestions.box, count: sql<number>`count(*)::int`, first: sql<string>`min(${suggestions.createdAt})` })
        .from(suggestions)
        .where(and(inArray(suggestions.box, boxes), eq(suggestions.released, true), isNull(suggestions.readAt), eq(suggestions.isClosed, false)))
        .groupBy(suggestions.box),
      db.select({ names: settings.suggestionBoxNames }).from(settings).where(eq(settings.id, 'global')),
    ]);
    return rows.map(
      (r): InboxItem => ({
        key: `suggestions:${r.box}`,
        module: 'suggestions',
        kind: 'انتقادات و پیشنهادات',
        title: `${toPersianDigits(r.count)} پیام نخوانده در «${boxNames(row?.names, r.box).label}»`,
        due: null,
        since: new Date(r.first).toISOString(),
        link: { tab: 'suggestions', id: r.box },
        open: 'خواندن',
        actions: [],
      }),
    );
  },
};
