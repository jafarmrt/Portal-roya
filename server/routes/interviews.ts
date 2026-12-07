import { and, arrayContains, asc, desc, eq, inArray, isNull, ne } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import {
  decidersOf,
  DURATION_MAX,
  DURATION_MIN,
  givesVerdict,
  INTERVIEW_KINDS,
  INTERVIEW_RATINGS,
  type InterviewKind,
  INTERVIEWERS_MAX,
  interviewKindLabel,
  LOCATION_MAX,
  OPINION_MAX,
  PROBATION_MAX,
  PROBATION_MIN,
  REASON_MAX,
  stageIndex,
  stageOfInterview,
  type Verdict,
  verdictLabel,
  VERDICTS,
} from '../../shared/candidates.js';
import { todayJalali, toPersianDigits } from '../../shared/jalali.js';
import { db } from '../db/index.js';
import { applications, calendarEvents, candidates, departmentPages, interviewResults, interviews, recruitmentEvents, staffingRequests } from '../db/schema.js';
import { broadcastChange } from '../events.js';
import { currentUser, HttpError, newId, parse, route } from '../http.js';
import { createNotifications } from '../notify.js';
import type { SessionUser } from '../auth.js';
import { fullName } from '../serializers.js';
import { addEvent, handles, requireHandler, requireOpenPost, serializeAll, visibleApplication } from './candidates.js';
import { planDecider, planDefaults } from '../hiringPlan.js';
import { type Access, accessOf, activePeople, type People, shorten, titleOf } from './recruitment.js';
import { createPlanForHire } from './onboarding.js';

// «جذب و استخدام», phase 2.2: the interviews of a candidate (on the portal calendar of their interviewers),
// each interviewer's result (F-HR-003), the final decision and the hire. Interviewers see the candidates
// they interview; each sees the others' results only after recording their own, and the psychologist's
// result is only for HR's manager and the CEO / deputy CEO.

export const interviewsRouter = Router();

type RequestRow = typeof staffingRequests.$inferSelect;
type ApplicationRow = typeof applications.$inferSelect;
type InterviewRow = typeof interviews.$inferSelect;
type ResultRow = typeof interviewResults.$inferSelect;

export { decidersOf };

/** The psychologist's result is for HR's manager and the CEO / deputy CEO, besides the psychologist. */
const seesPsych = (access: Access) =>
  access.manage || access.settings.hrApproverIds.includes(access.viewer.id) || access.settings.finalApproverIds.includes(access.viewer.id);

const plusMinutes = (time: string, minutes: number) => {
  const [h, m] = time.split(':').map(Number);
  const end = Math.min(h * 60 + m + minutes, 23 * 60 + 59);
  return `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}`;
};

/** The calendar entry of an interview: only its interviewers see it, and it names the post, not the candidate. */
const calendarEntry = (i: Pick<InterviewRow, 'kind' | 'date' | 'time' | 'durationMinutes' | 'location' | 'interviewerIds'>, r: RequestRow) => ({
  title: `${interviewKindLabel(i.kind)}: ${shorten(r.jobTitle, 60)}`,
  date: i.date,
  type: 'meeting',
  description: `مصاحبهٔ استخدامی برای ${r.department}. نام متقاضی و رزومه در «جذب و استخدام ← مصاحبه‌های من».`,
  time: i.time,
  endTime: plusMinutes(i.time, i.durationMinutes),
  location: i.location || null,
  badgeColor: 'bg-violet-600',
  targetDepartments: [],
  targetLocations: [],
  targetRoles: [],
  targetUserIds: i.interviewerIds,
  // The calendar reminds the interviewers the day before; recruitment tells them when it is set or moved.
  notify: true,
});

const when = (i: Pick<InterviewRow, 'date' | 'time' | 'location'>) => toPersianDigits(`${i.date} ساعت ${i.time}${i.location ? `، ${i.location}` : ''}`);

async function tellInterviewers(ids: string[], actorId: string, title: string, message: string) {
  await createNotifications(
    ids.filter((id) => id !== actorId),
    { title, message, type: 'recruitment', linkTab: 'recruitment', linkId: 'interviews' },
    { email: true },
  );
}

const interviewFields = z.object({
  kind: z.enum(INTERVIEW_KINDS.map((k) => k.id) as [InterviewKind, ...InterviewKind[]]),
  date: z.string().regex(/^1[34]\d{2}\/\d{2}\/\d{2}$/, 'تاریخ را به شکل ۱۴۰۵/۰۹/۲۰ وارد کنید.'),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'ساعت را به شکل ۱۰:۳۰ وارد کنید.'),
  durationMinutes: z.number().int().min(DURATION_MIN).max(DURATION_MAX).optional().default(45),
  location: z.string().trim().max(LOCATION_MAX).optional().default(''),
  interviewerIds: z.array(z.string().min(1).max(100)).min(1, 'دست‌کم یک مصاحبه‌کننده انتخاب کنید.').max(INTERVIEWERS_MAX),
});

function checkInterviewers(ids: string[], people: People) {
  for (const id of ids) if (!people.has(id)) throw new HttpError(400, 'مصاحبه‌کننده‌ها باید همکار فعال با حساب پرتال باشند.');
  return [...new Set(ids)];
}

/** A candidate the unit approved, still in the selection, can be interviewed. */
function requireInterviewable(a: ApplicationRow) {
  if (a.status !== 'active' || a.managerReview !== 'approved') throw new HttpError(409, 'فقط متقاضیانی که مسئول واحد تأیید کرده و هنوز در جریان‌اند مصاحبه می‌شوند.');
  if (a.stage === 'decision' || a.stage === 'hired') throw new HttpError(409, 'این پرونده به تصمیم نهایی رسیده است.');
}

interviewsRouter.post(
  '/recruitment/applications/:id/interviews',
  route(async (req, res) => {
    const viewer = currentUser(req);
    requireHandler(viewer);
    const access = await accessOf(viewer);
    const { a, c, r } = await visibleApplication(access, req.params.id);
    requireOpenPost(r);
    requireInterviewable(a);
    const input = parse(interviewFields, req.body);
    if (input.date < todayJalali()) throw new HttpError(400, 'تاریخ مصاحبه گذشته است.');
    const interviewerIds = checkInterviewers(input.interviewerIds, await activePeople());
    const id = newId('intv');
    const eventId = newId('evt');
    const values = { ...input, interviewerIds };
    await db.transaction(async (tx) => {
      await tx.insert(calendarEvents).values({ id: eventId, createdById: viewer.id, ...calendarEntry(values, r) });
      await tx.insert(interviews).values({ id, applicationId: a.id, ...values, calendarEventId: eventId, createdById: viewer.id });
      // The candidate moves on to the stage of this interview (the F-HR-024 columns), never back.
      const stage = stageOfInterview(input.kind);
      if (stageIndex(stage) > stageIndex(a.stage)) await tx.update(applications).set({ stage, updatedAt: new Date() }).where(eq(applications.id, a.id));
    });
    await addEvent(a.id, viewer, 'interview_scheduled', { value: input.kind, comment: `${interviewKindLabel(input.kind)}، ${when(values)}` });
    await tellInterviewers(
      interviewerIds,
      viewer.id,
      `${interviewKindLabel(input.kind)}: ${shorten(c.fullName, 40)}`,
      `برای ${titleOf(r)}، ${when(values)}. رزومه و ثبت نتیجه در «جذب و استخدام ← مصاحبه‌های من».`,
    );
    broadcastChange('recruitment');
    broadcastChange('calendar');
    res.status(201).json({ id });
  }),
);

async function interviewOf(access: Access, id: string) {
  const [row] = await db.select().from(interviews).where(eq(interviews.id, id));
  if (!row) throw new HttpError(404, 'این مصاحبه پیدا نشد.');
  const found = await visibleApplication(access, row.applicationId);
  return { i: row, ...found };
}

/** Moves an interview, or changes who takes it; its calendar entry follows. */
interviewsRouter.put(
  '/recruitment/interviews/:id',
  route(async (req, res) => {
    const viewer = currentUser(req);
    requireHandler(viewer);
    const access = await accessOf(viewer);
    const { i, a, c, r } = await interviewOf(access, req.params.id);
    requireOpenPost(r);
    if (i.status !== 'scheduled') throw new HttpError(409, 'این مصاحبه انجام شده یا لغو شده است.');
    const input = parse(interviewFields, req.body);
    if (input.kind !== i.kind) throw new HttpError(400, 'نوع مصاحبه عوض نمی‌شود؛ آن را لغو کنید و مصاحبهٔ تازه بگذارید.');
    const interviewerIds = checkInterviewers(input.interviewerIds, await activePeople());
    const values = { ...input, interviewerIds };
    await db.transaction(async (tx) => {
      await tx.update(interviews).set({ ...values, updatedAt: new Date() }).where(eq(interviews.id, i.id));
      if (i.calendarEventId) await tx.update(calendarEvents).set({ ...calendarEntry(values, r), remindedAt: null }).where(eq(calendarEvents.id, i.calendarEventId));
    });
    await addEvent(a.id, viewer, 'interview_moved', { value: i.kind, comment: `${interviewKindLabel(i.kind)}، ${when(values)}` });
    await tellInterviewers(
      [...new Set([...i.interviewerIds, ...interviewerIds])],
      viewer.id,
      `تغییر ${interviewKindLabel(i.kind)}: ${shorten(c.fullName, 40)}`,
      `زمان تازه: ${when(values)}. مصاحبه‌کننده‌ها: ${interviewerIds.length.toLocaleString('fa-IR')} نفر.`,
    );
    broadcastChange('recruitment');
    broadcastChange('calendar');
    res.json({ id: i.id });
  }),
);

interviewsRouter.post(
  '/recruitment/interviews/:id/cancel',
  route(async (req, res) => {
    const viewer = currentUser(req);
    requireHandler(viewer);
    const access = await accessOf(viewer);
    const { i, a, c } = await interviewOf(access, req.params.id);
    if (i.status !== 'scheduled') throw new HttpError(409, 'این مصاحبه انجام شده یا لغو شده است.');
    const comment = z.string().trim().max(REASON_MAX).catch('').parse(req.body?.comment);
    await db.transaction(async (tx) => {
      await tx.update(interviews).set({ status: 'cancelled', calendarEventId: null, updatedAt: new Date() }).where(eq(interviews.id, i.id));
      if (i.calendarEventId) await tx.delete(calendarEvents).where(eq(calendarEvents.id, i.calendarEventId));
    });
    await addEvent(a.id, viewer, 'interview_cancelled', { value: i.kind, comment });
    await tellInterviewers(i.interviewerIds, viewer.id, `لغو ${interviewKindLabel(i.kind)}: ${shorten(c.fullName, 40)}`, `مصاحبهٔ ${when(i)} لغو شد.${comment ? ` «${shorten(comment, 200)}»` : ''}`);
    broadcastChange('recruitment');
    broadcastChange('calendar');
    res.json({ id: i.id });
  }),
);

const resultSchema = z.object({
  opinion: z.string().trim().min(1, 'نظر خود را بنویسید.').max(OPINION_MAX),
  rating: z.enum(INTERVIEW_RATINGS.map((x) => x.id) as ['A', 'B', 'C', 'D']).nullable().optional(),
  verdict: z.enum(VERDICTS.map((x) => x.id) as [Verdict, ...Verdict[]]).nullable().optional(),
});

/** An interviewer records (or corrects, until the final decision) their own result. */
interviewsRouter.post(
  '/recruitment/interviews/:id/result',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const access = await accessOf(viewer);
    const { i, a, r } = await interviewOf(access, req.params.id);
    if (!i.interviewerIds.includes(viewer.id)) throw new HttpError(403, 'نتیجه را فقط مصاحبه‌کننده‌های همین مصاحبه ثبت می‌کنند.');
    if (i.status === 'cancelled') throw new HttpError(409, 'این مصاحبه لغو شده است.');
    if (a.finalDecision || a.stage === 'hired') throw new HttpError(409, 'تصمیم نهایی گرفته شده و نتیجهٔ مصاحبه دیگر عوض نمی‌شود.');
    requireOpenPost(r);
    const input = parse(resultSchema, req.body);
    const verdictKind = givesVerdict(i.kind);
    if (verdictKind && !input.verdict) throw new HttpError(400, 'نظر خود را انتخاب کنید: تأیید، عدم تأیید یا لیست انتظار.');
    if (!verdictKind && !input.rating) throw new HttpError(400, 'ارزیابی کلی (A تا D) را انتخاب کنید.');
    const values = {
      interviewerName: fullName(viewer),
      opinion: input.opinion,
      rating: verdictKind ? null : (input.rating ?? null),
      verdict: verdictKind ? (input.verdict ?? null) : null,
    };
    const [existing] = await db.select({ id: interviewResults.id }).from(interviewResults).where(and(eq(interviewResults.interviewId, i.id), eq(interviewResults.interviewerId, viewer.id)));
    if (existing) await db.update(interviewResults).set({ ...values, updatedAt: new Date() }).where(eq(interviewResults.id, existing.id));
    else await db.insert(interviewResults).values({ id: newId('ires'), interviewId: i.id, interviewerId: viewer.id, ...values });
    // Done once every interviewer has recorded a result.
    const results = await db.select({ interviewerId: interviewResults.interviewerId }).from(interviewResults).where(eq(interviewResults.interviewId, i.id));
    const done = i.interviewerIds.every((id) => results.some((x) => x.interviewerId === id));
    if (done && i.status !== 'done') await db.update(interviews).set({ status: 'done', updatedAt: new Date() }).where(eq(interviews.id, i.id));
    // The history says that a result came in, never what it says.
    if (!existing) await addEvent(a.id, viewer, 'result', { value: i.kind, comment: interviewKindLabel(i.kind) });
    if (!existing && done && i.createdById && i.createdById !== viewer.id) {
      await createNotifications([i.createdById], {
        title: `نتیجهٔ ${interviewKindLabel(i.kind)} کامل شد`,
        message: `همهٔ مصاحبه‌کننده‌ها نتیجهٔ خود را برای ${titleOf(r)} ثبت کردند.`,
        type: 'recruitment',
        linkTab: 'recruitment',
        linkId: r.id,
      });
    }
    broadcastChange('recruitment');
    res.json({ ok: true });
  }),
);

/** A result as this viewer may see it: their own, the others' once they recorded theirs, the psychologist's only for HR's manager and the CEO. */
function visibleResults(access: Access, i: InterviewRow, results: ResultRow[], seesUnit: boolean) {
  const me = access.viewer.id;
  const mine = results.find((x) => x.interviewerId === me);
  if (i.kind === 'psych' && !seesPsych(access)) return { shown: mine ? [mine] : [], hidden: results.length - (mine ? 1 : 0) };
  if (i.interviewerIds.includes(me) && !mine) return { shown: [], hidden: results.length };
  if (seesUnit || mine) return { shown: results, hidden: 0 };
  return { shown: [], hidden: results.length };
}

const serializeResult = (x: ResultRow) => ({
  id: x.id,
  interviewerId: x.interviewerId,
  interviewerName: x.interviewerName,
  opinion: x.opinion,
  rating: x.rating,
  verdict: x.verdict,
  updatedAt: x.updatedAt.toISOString(),
});

/** Whether the viewer sees the request itself (not only the candidates they interview). */
const seesUnit = (access: Access, r: RequestRow) =>
  access.seesAll || access.committees.length > 0 || r.requesterId === access.viewer.id || access.headed.includes(r.department) || access.deputyOf.includes(r.department);

/** A candidate's interviews with the results this viewer may read, the final decision and the hire. */
interviewsRouter.get(
  '/recruitment/applications/:id/interviews',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const access = await accessOf(viewer);
    const { a, r } = await visibleApplication(access, req.params.id);
    const people = await activePeople();
    const rows = await db.select().from(interviews).where(eq(interviews.applicationId, a.id)).orderBy(asc(interviews.date), asc(interviews.time));
    const results = rows.length
      ? await db.select().from(interviewResults).where(inArray(interviewResults.interviewId, rows.map((i) => i.id))).orderBy(asc(interviewResults.createdAt))
      : [];
    const unit = seesUnit(access, r);
    const [decided] = await db
      .select()
      .from(recruitmentEvents)
      .where(and(eq(recruitmentEvents.recordType, 'application'), eq(recruitmentEvents.recordId, a.id), eq(recruitmentEvents.action, 'decided')))
      .orderBy(desc(recruitmentEvents.id))
      .limit(1);
    const handler = handles(viewer);
    const deciders = (await decidersFor(access, r)).filter((id) => people.has(id));
    const open = r.status === 'approved';
    const interviewable = open && a.status === 'active' && a.managerReview === 'approved' && a.stage !== 'decision' && a.stage !== 'hired';
    res.json({
      interviews: rows.map((i) => {
        const mine = results.filter((x) => x.interviewId === i.id);
        const { shown, hidden } = visibleResults(access, i, mine, unit);
        return {
          id: i.id,
          kind: i.kind,
          date: i.date,
          time: i.time,
          durationMinutes: i.durationMinutes,
          location: i.location,
          status: i.status,
          interviewers: i.interviewerIds.map((id) => ({ id, name: people.get(id) ? fullName(people.get(id)!) : 'همکار سابق', submitted: mine.some((x) => x.interviewerId === id) })),
          results: shown.map(serializeResult),
          hiddenResults: hidden,
          mine: i.interviewerIds.includes(viewer.id),
          canResult: i.interviewerIds.includes(viewer.id) && i.status !== 'cancelled' && !a.finalDecision && a.stage !== 'hired' && open,
          canEdit: handler && i.status === 'scheduled' && open,
        };
      }),
      decision: a.finalDecision
        ? { verdict: a.finalDecision, label: verdictLabel(a.finalDecision), by: decided?.actorName ?? '', at: a.decidedAt?.toISOString() ?? null, comment: unit ? (decided?.comment ?? '') : '' }
        : null,
      hire: a.status === 'hired' ? { startDate: a.hireStartDate, probationMonths: a.probationMonths, degreeVerified: a.degreeVerified } : null,
      deciders: deciders.map((id) => ({ id, name: fullName(people.get(id)!) })),
      grade: r.grade ?? r.proposedGrade,
      /** The approved hiring plan's interviewers, psychologist and probation, offered as defaults. */
      plan: handler ? await planDefaults(r.id) : null,
      can: {
        schedule: handler && interviewable,
        toDecision: handler && interviewable && rows.some((i) => i.status === 'done'),
        decide: deciders.includes(viewer.id) && open && a.stage === 'decision' && a.status === 'active' && !a.finalDecision,
        hire: handler && open && a.status === 'active' && a.finalDecision === 'approve',
      },
    });
  }),
);

/** The interviews this person takes, today's and the coming ones first, with whether they recorded a result. */
interviewsRouter.get(
  '/recruitment/interviews/mine',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const rows = await db
      .select({ i: interviews, a: applications, c: candidates, r: staffingRequests })
      .from(interviews)
      .innerJoin(applications, eq(applications.id, interviews.applicationId))
      .innerJoin(candidates, eq(candidates.id, applications.candidateId))
      .innerJoin(staffingRequests, eq(staffingRequests.id, applications.requestId))
      .where(and(arrayContains(interviews.interviewerIds, [viewer.id]), ne(interviews.status, 'cancelled')))
      .orderBy(desc(interviews.date), desc(interviews.time));
    const results = rows.length
      ? await db
          .select({ interviewId: interviewResults.interviewId })
          .from(interviewResults)
          .where(and(eq(interviewResults.interviewerId, viewer.id), inArray(interviewResults.interviewId, rows.map((x) => x.i.id))))
      : [];
    const done = new Set(results.map((x) => x.interviewId));
    const today = todayJalali();
    res.json(
      rows.map(({ i, a, c, r }) => ({
        id: i.id,
        applicationId: a.id,
        kind: i.kind,
        date: i.date,
        time: i.time,
        location: i.location,
        candidate: c.fullName,
        request: { id: r.id, number: r.number, jobTitle: r.jobTitle, department: r.department },
        submitted: done.has(i.id),
        // A result is due from the day of the interview, until the final decision.
        due: !done.has(i.id) && i.date <= today && !a.finalDecision && a.stage !== 'hired' && r.status === 'approved',
      })),
    );
  }),
);

/** HR sends a candidate with their interview results to the final decision. */
interviewsRouter.post(
  '/recruitment/applications/:id/to-decision',
  route(async (req, res) => {
    const viewer = currentUser(req);
    requireHandler(viewer);
    const access = await accessOf(viewer);
    const { a, c, r } = await visibleApplication(access, req.params.id);
    requireOpenPost(r);
    requireInterviewable(a);
    const [done] = await db.select({ id: interviews.id }).from(interviews).where(and(eq(interviews.applicationId, a.id), eq(interviews.status, 'done'))).limit(1);
    if (!done) throw new HttpError(409, 'دست‌کم یک مصاحبه باید با نتیجهٔ کامل انجام شده باشد.');
    const people = await activePeople();
    const reachable = (await decidersFor(access, r)).filter((id) => people.has(id));
    if (reachable.length === 0) {
      throw new HttpError(400, (r.grade ?? r.proposedGrade) === 1 ? 'تأییدکنندهٔ نهایی (مدیرعامل / قائم‌مقام) در تنظیمات جذب تعیین نشده است.' : 'مدیر منابع انسانی در تنظیمات جذب تعیین نشده است.');
    }
    const [row] = await db
      .update(applications)
      .set({ stage: 'decision', updatedAt: new Date() })
      .where(and(eq(applications.id, a.id), eq(applications.stage, a.stage), eq(applications.status, 'active')))
      .returning();
    if (!row) throw new HttpError(409, 'وضعیت این متقاضی همین حالا عوض شد. صفحه را تازه کنید.');
    await addEvent(a.id, viewer, 'to_decision', { value: 'decision' });
    await createNotifications(
      reachable.filter((id) => id !== viewer.id),
      {
        title: `تصمیم نهایی: ${shorten(c.fullName, 40)}`,
        message: `نتایج مصاحبهٔ ${c.fullName} برای ${titleOf(r)} آماده است و منتظر تصمیم شماست.`,
        type: 'recruitment',
        linkTab: 'recruitment',
        linkId: r.id,
      },
      { email: true },
    );
    broadcastChange('recruitment');
    const [out] = await serializeAll(access, [{ a: row, c, r }]);
    res.json(out);
  }),
);

const decideSchema = z.object({
  decision: z.enum(VERDICTS.map((x) => x.id) as [Verdict, ...Verdict[]]),
  comment: z.string().trim().max(REASON_MAX).optional().default(''),
});

/**
 * Records the final decision on a candidate waiting for it, tells HR and the requester, and returns the
 * updated application, or null when it is no longer waiting (decided meanwhile, withdrawn, …).
 */
export async function applyDecision(a: ApplicationRow, c: { fullName: string }, r: RequestRow, actor: SessionUser, decision: Verdict, comment: string) {
  const now = new Date();
  const [row] = await db
    .update(applications)
    .set({
      finalDecision: decision,
      decidedById: actor.id,
      decidedAt: now,
      updatedAt: now,
      ...(decision === 'reject' ? { status: 'rejected' as const, rejectReason: comment, closedAt: now } : {}),
      ...(decision === 'waitlist' ? { status: 'waitlist' as const } : {}),
    })
    .where(and(eq(applications.id, a.id), eq(applications.stage, 'decision'), eq(applications.status, 'active'), isNull(applications.finalDecision)))
    .returning();
  if (!row) return null;
  await addEvent(a.id, actor, 'decided', { value: decision, comment });
  const [sent] = await db
    .select({ actorId: recruitmentEvents.actorId })
    .from(recruitmentEvents)
    .where(and(eq(recruitmentEvents.recordType, 'application'), eq(recruitmentEvents.recordId, a.id), eq(recruitmentEvents.action, 'to_decision')))
    .orderBy(desc(recruitmentEvents.id))
    .limit(1);
  await createNotifications(
    [sent?.actorId, r.requesterId].filter((id): id is string => Boolean(id) && id !== actor.id),
    {
      title: `تصمیم نهایی برای ${shorten(c.fullName, 40)}: ${verdictLabel(decision)}`,
      message: `${fullName(actor)} برای ${titleOf(r)}${comment ? `: «${shorten(comment, 200)}»` : ''}`,
      type: 'recruitment',
      linkTab: 'recruitment',
      linkId: r.id,
    },
  );
  return row;
}

/** Who may take the final decision on this post: by its grade, and the high committee's chair where its plan says so. */
export async function decidersFor(access: Access, r: RequestRow) {
  const ids = [...decidersOf(access.settings, r)];
  const chair = access.settings.committees.high.chairId;
  if (chair && (await planDecider(r.id)) === 'committee') ids.push(chair);
  return [...new Set(ids)];
}

/** F-HR-003 «نظر نهایی»: hire, do not hire, or the waiting list. */
interviewsRouter.post(
  '/recruitment/applications/:id/decide',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const access = await accessOf(viewer);
    const { a, c, r } = await visibleApplication(access, req.params.id);
    requireOpenPost(r);
    if (!(await decidersFor(access, r)).includes(viewer.id)) throw new HttpError(403, 'تصمیم نهایی با مدیرعامل / قائم‌مقام (ردهٔ ۱) یا مدیر منابع انسانی (ردهٔ ۲) است.');
    if (a.stage !== 'decision' || a.status !== 'active' || a.finalDecision) throw new HttpError(409, 'این پرونده منتظر تصمیم نهایی نیست.');
    const input = parse(decideSchema, req.body);
    if (input.decision === 'reject' && !input.comment) throw new HttpError(400, 'علت را بنویسید؛ در ممیزی لازم است.');
    const row = await applyDecision(a, c, r, viewer, input.decision, input.comment);
    if (!row) throw new HttpError(409, 'وضعیت این متقاضی همین حالا عوض شد. صفحه را تازه کنید.');
    broadcastChange('recruitment');
    const [out] = await serializeAll(access, [{ a: row, c, r }]);
    res.json(out);
  }),
);

const hireSchema = z.object({
  startDate: z.string().regex(/^1[34]\d{2}\/\d{2}\/\d{2}$/, 'تاریخ شروع را به شکل ۱۴۰۵/۱۰/۰۱ وارد کنید.'),
  probationMonths: z.number().int().min(PROBATION_MIN).max(PROBATION_MAX),
  degreeVerified: z.boolean().optional().default(false),
  comment: z.string().trim().max(REASON_MAX).optional().default(''),
});

/**
 * The hire (P-HR-001 5-5): first working day, probation and the check of the degrees. When the post has
 * as many hires as it asked for, it closes by itself.
 */
interviewsRouter.post(
  '/recruitment/applications/:id/hire',
  route(async (req, res) => {
    const viewer = currentUser(req);
    requireHandler(viewer);
    const access = await accessOf(viewer);
    const { a, c, r } = await visibleApplication(access, req.params.id);
    requireOpenPost(r);
    if (a.status !== 'active' || a.finalDecision !== 'approve') throw new HttpError(409, 'فقط متقاضی‌ای که تصمیم نهایی‌اش «تأیید» است استخدام می‌شود.');
    const input = parse(hireSchema, req.body);
    const now = new Date();
    const [row] = await db
      .update(applications)
      .set({
        status: 'hired',
        stage: 'hired',
        hireStartDate: input.startDate,
        probationMonths: input.probationMonths,
        degreeVerified: input.degreeVerified,
        closedAt: now,
        updatedAt: now,
      })
      .where(and(eq(applications.id, a.id), eq(applications.status, 'active')))
      .returning();
    if (!row) throw new HttpError(409, 'وضعیت این متقاضی همین حالا عوض شد. صفحه را تازه کنید.');
    await addEvent(a.id, viewer, 'hired', {
      value: input.startDate,
      comment: [`شروع ${toPersianDigits(input.startDate)}`, `دورهٔ آزمایشی ${input.probationMonths.toLocaleString('fa-IR')} ماه`, input.degreeVerified ? 'مدارک تحصیلی استعلام شد' : '', input.comment]
        .filter(Boolean)
        .join('، '),
    });

    // Phase 3: the draft onboarding plan (F-HR-033), for HR to finish and the CEO to approve.
    const onboardingId = await createPlanForHire(viewer, {
      applicationId: a.id,
      requestId: r.id,
      personName: c.fullName,
      department: r.department,
      jobTitle: r.jobTitle,
      grade: r.grade ?? r.proposedGrade,
      startDate: input.startDate,
      probationMonths: input.probationMonths,
    });

    const hired = await db.select({ id: applications.id }).from(applications).where(and(eq(applications.requestId, r.id), eq(applications.status, 'hired')));
    let closed = false;
    if (hired.length >= r.headcount) {
      const [done] = await db
        .update(staffingRequests)
        .set({ status: 'closed', updatedAt: now })
        .where(and(eq(staffingRequests.id, r.id), eq(staffingRequests.status, 'approved')))
        .returning({ id: staffingRequests.id });
      if (done) {
        closed = true;
        await db.insert(recruitmentEvents).values({
          recordType: 'staffing_request',
          recordId: r.id,
          action: 'closed',
          actorId: viewer.id,
          actorName: fullName(viewer),
          actorPosition: viewer.position,
          comment: `هر ${r.headcount.toLocaleString('fa-IR')} نیروی درخواستی استخدام شد.`,
        });
      }
    }
    const unitHeads = await unitHeadOf(r);
    await createNotifications(
      [...new Set([r.requesterId, ...unitHeads])].filter((id): id is string => Boolean(id) && id !== viewer.id),
      {
        title: `استخدام: ${shorten(c.fullName, 40)}`,
        message: `${c.fullName} برای ${titleOf(r)} از ${toPersianDigits(input.startDate)} شروع می‌کند.${closed ? ' پست بسته شد.' : ''}`,
        type: 'recruitment',
        linkTab: 'recruitment',
        linkId: r.id,
      },
      { email: true },
    );
    broadcastChange('recruitment');
    const [out] = await serializeAll(access, [{ a: row, c, r }]);
    res.json({ ...out, requestClosed: closed, onboardingId });
  }),
);

/** The unit's head, told of a hire for their unit. */
async function unitHeadOf(r: RequestRow) {
  const [page] = await db.select({ headId: departmentPages.headId }).from(departmentPages).where(eq(departmentPages.department, r.department));
  return page?.headId ? [page.headId] : [];
}
