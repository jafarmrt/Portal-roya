import { and, eq, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import type { GivenItem, InboxItem } from '../../shared/inbox.js';
import { toPersianDigits } from '../../shared/jalali.js';
import { shorten } from '../../shared/meetings.js';
import { db } from '../db/index.js';
import { employees, meetingActionOwners, meetingDecisions, meetingPeople, meetings } from '../db/schema.js';
import { extensionDeciderId, loadMeetingSettings } from '../meetings.js';
import { deskOf } from '../routes/meetings.js';
import { fullName } from '../serializers.js';
import type { InboxSource } from './types.js';

const about = (m: { number: string; title: string }) => `جلسهٔ ${toPersianDigits(m.number)}: ${shorten(m.title, 80)}`;

const MEETING = { id: meetings.id, number: meetings.number, title: meetings.title, date: meetings.date, startTime: meetings.startTime, secretaryId: meetings.secretaryId, chairId: meetings.chairId, updatedAt: meetings.updatedAt };

/** The actions of final minutes, with their decision's text. */
const actions = (where: ReturnType<typeof and>) =>
  db
    .select({ o: meetingActionOwners, decision: meetingDecisions.text, m: MEETING })
    .from(meetingActionOwners)
    .innerJoin(meetings, eq(meetings.id, meetingActionOwners.meetingId))
    .innerJoin(meetingDecisions, eq(meetingDecisions.id, meetingActionOwners.decisionId))
    .where(and(eq(meetings.status, 'final'), where));

async function namesOf(ids: (string | null)[]) {
  const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (wanted.length === 0) return new Map<string, string>();
  const rows = await db.select({ id: employees.id, firstName: employees.firstName, lastName: employees.lastName }).from(employees).where(inArray(employees.id, wanted));
  return new Map(rows.map((r) => [r.id, fullName(r)]));
}

export const meetingsInbox: InboxSource = {
  module: 'meetings',

  async waiting({ viewer, today }) {
    const me = viewer.id;
    const place = (where: ReturnType<typeof and>) =>
      db
        .select({ m: { ...MEETING, approvalDeadline: meetings.approvalDeadline, sentAt: meetings.sentAt, finalizedAt: meetings.finalizedAt, invitedAt: meetings.invitedAt } })
        .from(meetingPeople)
        .innerJoin(meetings, eq(meetings.id, meetingPeople.meetingId))
        .where(and(eq(meetingPeople.employeeId, me), where));
    const [s, mine, toDecide, approvals, toRead, invitations, desk] = await Promise.all([
      loadMeetingSettings(),
      actions(and(eq(meetingActionOwners.responderId, me), eq(meetingActionOwners.status, 'open'))),
      actions(and(or(eq(meetings.secretaryId, me), eq(meetings.chairId, me)), eq(meetingActionOwners.status, 'extension'))),
      place(and(eq(meetings.status, 'review'), eq(meetingPeople.approval, 'pending'))),
      place(and(eq(meetings.status, 'final'), eq(meetingPeople.role, 'informed'), isNull(meetingPeople.readAt))),
      place(
        and(eq(meetingPeople.role, 'attendee'), eq(meetingPeople.rsvp, 'none'), isNotNull(meetings.invitedAt), ne(meetings.status, 'cancelled'), ne(meetings.secretaryId, me), sql`${meetings.date} >= ${today}`),
      ),
      deskOf(viewer, today),
    ]);
    const extensions = toDecide.filter((x) => extensionDeciderId(x.m, x.o) === me);
    const names = await namesOf(extensions.map((x) => x.o.responderId));
    const items: InboxItem[] = [];
    for (const { o, decision, m } of mine) {
      items.push({
        key: `action:${o.id}`,
        module: 'meetings',
        kind: 'مصوبهٔ جلسه',
        title: decision,
        detail: about(m),
        due: o.dueDate,
        since: o.createdAt.toISOString(),
        link: { tab: 'meetings', id: `action:${o.id}` },
        open: s.requireEvidence ? 'ثبت نتیجه' : 'انجام نشد',
        // With evidence asked for, the answer needs a file, so it is given on its own page.
        actions: s.requireEvidence ? [] : [{ id: 'done', label: 'انجام شد', primary: true, wait: true, call: { path: `/meetings/actions/${o.id}/answer`, body: { done: true } }, done: 'اقدام انجام‌شده ثبت شد.' }],
      });
    }
    for (const { o, decision, m } of extensions) {
      items.push({
        key: `extension:${o.id}`,
        module: 'meetings',
        kind: 'درخواست تمدید مصوبه',
        title: decision,
        detail: `تا ${toPersianDigits(o.requestedDue ?? '')}: ${shorten(o.requestReason, 120)}`,
        from: names.get(o.responderId ?? ''),
        due: null,
        since: o.updatedAt.toISOString(),
        link: { tab: 'meetings', id: `action:${o.id}` },
        open: 'جزئیات',
        actions: [{ id: 'approve', label: 'موافقم', primary: true, wait: true, call: { path: `/meetings/actions/${o.id}/extension`, body: { approve: true } }, done: `تاریخ تازه برای «${shorten(m.title, 40)}» ثبت شد.` }],
      });
    }
    for (const { m } of approvals) {
      items.push({
        key: `minutes:${m.id}`,
        module: 'meetings',
        kind: 'تأیید صورت‌جلسه',
        title: m.title,
        detail: `جلسهٔ ${toPersianDigits(m.number)}`,
        due: m.approvalDeadline,
        since: (m.sentAt ?? m.updatedAt).toISOString(),
        link: { tab: 'meetings', id: m.id },
        open: 'خواندن و تأیید',
        actions: [],
      });
    }
    for (const { m } of toRead) {
      items.push({
        key: `copy:${m.id}`,
        module: 'meetings',
        kind: 'رونوشت صورت‌جلسه',
        title: m.title,
        detail: `جلسهٔ ${toPersianDigits(m.number)}`,
        due: null,
        since: (m.finalizedAt ?? m.updatedAt).toISOString(),
        link: { tab: 'meetings', id: m.id },
        open: 'باز کردن',
        actions: [{ id: 'read', label: 'خواندم', primary: true, call: { path: `/meetings/${m.id}/read` }, done: 'خواندن صورت‌جلسه ثبت شد.' }],
      });
    }
    for (const { m } of invitations) {
      const answer = (attending: boolean) => ({ path: `/meetings/${m.id}/rsvp`, body: { attending } });
      items.push({
        key: `invitation:${m.id}`,
        module: 'meetings',
        kind: 'دعوت به جلسه',
        title: m.title,
        detail: m.startTime ? `ساعت ${toPersianDigits(m.startTime)}` : undefined,
        due: m.date,
        since: m.invitedAt!.toISOString(),
        link: { tab: 'meetings', id: m.id },
        open: 'جزئیات',
        actions: [
          { id: 'yes', label: 'می‌آیم', primary: true, wait: true, call: answer(true), done: 'حضور شما ثبت شد.' },
          { id: 'no', label: 'نمی‌آیم', wait: true, call: answer(false), done: 'نیامدن شما به دبیر جلسه گفته شد.' },
        ],
      });
    }
    // «کارتابل دبیر»: minutes to correct, to make final and to write.
    const own = async (kind: string, prefix: string, open: string, rows: typeof desk.toFix) => {
      if (rows.length === 0) return;
      const at = new Map((await db.select({ id: meetings.id, updatedAt: meetings.updatedAt }).from(meetings).where(inArray(meetings.id, rows.map((r) => r.id)))).map((r) => [r.id, r.updatedAt]));
      for (const r of rows) {
        items.push({ key: `${prefix}:${r.id}`, module: 'meetings', kind, title: r.title, detail: r.note, due: null, since: (at.get(r.id) ?? new Date()).toISOString(), link: { tab: 'meetings', id: r.id }, open, actions: [] });
      }
    };
    await own('اصلاح صورت‌جلسه', 'fix', 'دیدن نظرها', desk.toFix);
    await own('نهایی کردن صورت‌جلسه', 'ready', 'باز کردن', desk.ready);
    await own('نوشتن صورت‌جلسه', 'draft', 'نوشتن', desk.drafts);
    if (desk.noResponder > 0) {
      items.push({
        key: 'no-responder',
        module: 'meetings',
        kind: 'مصوبهٔ بی‌پاسخ‌گو',
        title: `${toPersianDigits(desk.noResponder)} اقدام باز کسی را ندارد`,
        detail: 'همکارش رفته یا تعیین نشده است؛ آن را به کس دیگری واگذار کنید.',
        due: null,
        since: new Date(0).toISOString(),
        link: { tab: 'meetings', id: 'followup' },
        open: 'واگذاری',
        actions: [],
      });
    }
    return items;
  },

  /** The open actions of the meetings this person runs or chairs, which are with others. */
  async given({ viewer, today }) {
    const rows = await actions(and(or(eq(meetings.secretaryId, viewer.id), eq(meetings.chairId, viewer.id)), inArray(meetingActionOwners.status, ['open', 'extension'])));
    const others = rows.filter((r) => r.o.responderId && r.o.responderId !== viewer.id);
    const names = await namesOf(others.map((r) => r.o.responderId));
    return others.map(({ o, decision, m }): GivenItem => {
      const late = o.status === 'open' && Boolean(o.dueDate && o.dueDate < today);
      return {
        key: `action:${o.id}`,
        module: 'meetings',
        kind: 'مصوبهٔ جلسه',
        title: decision,
        detail: about(m),
        to: names.get(o.responderId!) ?? o.label,
        status: o.status === 'extension' ? 'درخواست تمدید دارد' : late ? 'عقب‌افتاده' : 'در دست انجام',
        tone: o.status === 'extension' ? 'wait' : late ? 'late' : 'busy',
        due: o.dueDate,
        since: o.createdAt.toISOString(),
        link: { tab: 'meetings', id: `action:${o.id}` },
      };
    });
  },

  /** New dates this person asked for, until the secretary (or the chair) decides. */
  async requests({ viewer }) {
    const rows = await actions(and(eq(meetingActionOwners.responderId, viewer.id), eq(meetingActionOwners.status, 'extension')));
    const names = await namesOf(rows.map((r) => extensionDeciderId(r.m, r.o)));
    return rows.map(({ o, decision, m }) => {
      const decider = names.get(extensionDeciderId(m, o) ?? '') ?? '';
      return {
        key: `extension:${o.id}`,
        module: 'meetings' as const,
        kind: 'تمدید مصوبه',
        title: decision,
        detail: about(m),
        with: decider,
        step: `تأیید تاریخ ${toPersianDigits(o.requestedDue ?? '')}`,
        returned: false,
        stuck: !decider,
        due: null,
        since: o.updatedAt.toISOString(),
        link: { tab: 'meetings' as const, id: `action:${o.id}` },
      };
    });
  },
};
