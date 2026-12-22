import { and, asc, desc, eq, inArray, ne } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { REASON_MAX, RESUME_GRADES, stageIndex, type Verdict, VERDICTS } from '../../shared/candidates.js';
import {
  type CandidateDecision,
  committeeLabel,
  COMMITTEES,
  type CommitteeId,
  CRITERIA,
  DECIDERS,
  DECISIONS_PER_MINUTES_MAX,
  emptyPlan,
  GUESTS_MAX,
  type HiringPlanData,
  MINUTES_TEXT_MAX,
  PANEL_ROLES,
  PLAN_FORM,
  PLAN_SHORT_MAX,
  PLAN_TEXT_MAX,
  type PlanAction,
  type PlanStatus,
  RESUME_CHANNELS,
} from '../../shared/hiring.js';
import { toJalali } from '../../shared/jalali.js';
import { COMMENT_MAX, committeePeople, type Grade } from '../../shared/recruitment.js';
import { INTERVIEWERS_MAX, PROBATION_MAX, PROBATION_MIN, SOURCE_MAX } from '../../shared/candidates.js';
import type { SessionUser } from '../auth.js';
import { db } from '../db/index.js';
import { applications, candidates, committeeMeetings, hiringPlans, interviews, recruitmentEvents, staffingRequests } from '../db/schema.js';
import { broadcastChange } from '../events.js';
import { approvedPlan } from '../hiringPlan.js';
import { currentUser, HttpError, newId, parse, route } from '../http.js';
import { createNotifications } from '../notify.js';
import { inPlaceOf, signsFor, standingNote, withStanding, withSubstitutes } from '../processEngine.js';
import { planSigners } from '../recruitmentWaiting.js';
import { fullName } from '../serializers.js';
import { handles, requireHandler } from './candidates.js';
import { applyDecision } from './interviews.js';
import { type Access, accessOf, activePeople, namedWaiting, type People, person, PLAN_RECORD, seesRequest, shorten, signedAs, signs, titleOf, visibleRequest } from './recruitment.js';

// «جذب و استخدام», phase 2.3: the hiring plan of a grade-1 post (F-HR-011), the minutes of the HR
// committees, and the tracker that replaces the F-HR-024 workbook. Every rule is checked here.

export const hiringRouter = Router();

type RequestRow = typeof staffingRequests.$inferSelect;
type PlanRow = typeof hiringPlans.$inferSelect;
type MeetingRow = typeof committeeMeetings.$inferSelect;

const gradeOf = (r: Pick<RequestRow, 'grade' | 'proposedGrade'>): Grade => r.grade ?? r.proposedGrade;

// ---- The hiring plan (F-HR-011) ----

/** Who the plan waits on now: those of its step who have yet to sign it, and their substitutes. */
const planWaitingOn = (access: Access, p: Pick<PlanRow, 'status' | 'stepApprovedBy'>) => withSubstitutes(access.engine, planSigners(access.settings, p));

/**
 * What an approval of the plan is written as: once, or, where every final approver must sign, once for each
 * of them this person signs for (their own, and the one they stand in for).
 */
function planSignatures(access: Access, p: PlanRow): string[] {
  const me = access.viewer.id;
  const holders = planSigners(access.settings, p);
  if (p.status !== 'final' || access.settings.finalRule !== 'all') return [standingNote(access.engine, me, holders)];
  return signsFor(access.engine, me, holders).map((id) => (id === me ? '' : inPlaceOf(access.engine, [id])));
}

async function addPlanEvent(requestId: string, actor: SessionUser, action: PlanAction, comment = '', step: string | null = null) {
  await db.insert(recruitmentEvents).values({
    recordType: PLAN_RECORD,
    recordId: requestId,
    action,
    actorId: actor.id,
    actorName: fullName(actor),
    actorPosition: actor.position,
    comment,
    value: step,
  });
}

/**
 * Moves a plan from `from` onwards: the chair's step, then the final step, signing on the way any step the
 * actor approves anyway (HR's manager who chairs the committee, a CEO who writes the plan). The update only
 * lands while the plan is still where `from` says, so two quick taps never move it twice.
 */
async function advance(plan: PlanRow, from: PlanStatus, actor: SessionUser, access: Access, people: People) {
  const finals = access.settings.finalApproverIds.filter((id) => people.has(id));
  const auto: PlanStatus[] = [];
  let status: PlanStatus;
  let approvedBy: string[] = [];
  if (from === 'draft' || from === 'returned') {
    // Sent by HR: the chair signs next, unless the sender chairs the committee.
    if (access.settings.committees.technical.chairId === actor.id) {
      auto.push('chair');
      status = 'final';
    } else {
      status = 'chair';
    }
  } else if (from === 'chair') {
    status = 'final';
  } else {
    status = 'final';
    // A substitute's signature is that of the one they stand in for.
    approvedBy = [...new Set([...plan.stepApprovedBy, ...signsFor(access.engine, actor.id, finals)])];
  }
  if (status === 'final' && from !== 'final' && finals.includes(actor.id)) {
    auto.push('final');
    approvedBy = [actor.id];
  }
  if (status === 'final') {
    const done = access.settings.finalRule === 'any' ? approvedBy.some((id) => finals.includes(id)) : finals.length > 0 && finals.every((id) => approvedBy.includes(id));
    if (done) status = 'approved';
  }
  const now = new Date();
  const [row] = await db
    .update(hiringPlans)
    .set({ status, stepApprovedBy: status === 'final' ? approvedBy : [], updatedAt: now, ...(from === 'draft' || from === 'returned' ? { submittedAt: now } : {}) })
    .where(and(eq(hiringPlans.id, plan.id), eq(hiringPlans.status, plan.status)))
    .returning();
  if (!row) throw new HttpError(409, 'وضعیت این طرح‌ریزی همین حالا عوض شد. صفحه را تازه کنید.');
  for (const step of auto) await addPlanEvent(plan.requestId, actor, 'plan_auto_approved', '', step);
  return row;
}

async function tellPlan(ids: string[], r: RequestRow, actorId: string, title: string, message: string, email = false) {
  await createNotifications(
    [...new Set(ids)].filter((id) => id !== actorId),
    { title, message, type: 'recruitment', linkTab: 'recruitment', linkId: r.id },
    { email },
  );
}

/** Tells whoever the plan waits on now, or HR and the requester once it is approved. */
async function announcePlan(plan: PlanRow, r: RequestRow, actor: SessionUser, access: Access) {
  if (plan.status === 'approved') {
    const authors = plan.createdById ? [plan.createdById] : [];
    await tellPlan([...authors, ...access.settings.hrApproverIds], r, actor.id, `طرح‌ریزی مسیر جذب تأیید شد: ${shorten(r.jobTitle)}`, `طرح‌ریزی ${titleOf(r)} همهٔ تأییدها را گرفت.`);
    return;
  }
  await tellPlan(
    planWaitingOn(access, plan),
    r,
    actor.id,
    `طرح‌ریزی مسیر جذب منتظر تأیید شما: ${shorten(r.jobTitle)}`,
    `${fullName(actor)} طرح‌ریزی مسیر جذب (F-HR-011) ${titleOf(r)} را فرستاده است.`,
    true,
  );
}

const personId = z.string().min(1).max(100);
const short = z.string().trim().max(PLAN_SHORT_MAX);
const long = z.string().trim().max(PLAN_TEXT_MAX);
const planSchema = z.object({
  salaryRange: short.default(''),
  workplace: short.default(''),
  jobStandard: z.enum(['exists', 'missing', '']).default(''),
  startTime: short.default(''),
  callMethods: z.array(z.string().trim().min(1).max(SOURCE_MAX)).max(30).default([]),
  callNotes: long.default(''),
  resumeChannels: z.array(z.enum(RESUME_CHANNELS.map((c) => c.id) as [string, ...string[]])).max(RESUME_CHANNELS.length).default([]),
  resumeChannelOther: short.default(''),
  requirements: long.default(''),
  criteria: z
    .object(Object.fromEntries(CRITERIA.map((c) => [c.id, z.object({ value: short.default(''), weight: z.enum([...RESUME_GRADES, '']).default('') })])))
    .partial()
    .default({}),
  interviewerIds: z.array(personId).max(INTERVIEWERS_MAX).default([]),
  interviewerNotes: short.default(''),
  panelNeeded: z.boolean().default(false),
  panelRoles: z.array(z.enum(PANEL_ROLES.map((p) => p.id) as [string, ...string[]])).max(PANEL_ROLES.length).default([]),
  psychologistIds: z.array(personId).max(INTERVIEWERS_MAX).default([]),
  psychNotes: short.default(''),
  decider: z.enum(DECIDERS.map((d) => d.id) as ['ceo', 'committee']).default('ceo'),
  probationMonths: z.number().int().min(PROBATION_MIN).max(PROBATION_MAX).default(3),
  onboardingMethod: long.default(''),
  onboardingOwnerId: personId.nullable().default(null),
  technicalEvaluatorId: personId.nullable().default(null),
  psychEvaluatorId: personId.nullable().default(null),
});

function planData(input: z.infer<typeof planSchema>, people: People): HiringPlanData {
  const base = emptyPlan();
  for (const id of [...input.interviewerIds, ...input.psychologistIds, input.onboardingOwnerId, input.technicalEvaluatorId, input.psychEvaluatorId]) {
    if (id && !people.has(id)) throw new HttpError(400, 'کسانی که در طرح‌ریزی نام می‌برید باید همکار فعال با حساب پرتال باشند. دیگران را با نام در توضیحات بنویسید.');
  }
  return {
    ...base,
    ...input,
    criteria: Object.fromEntries(CRITERIA.map((c) => [c.id, { ...base.criteria[c.id], ...(input.criteria[c.id] ?? {}) }])) as HiringPlanData['criteria'],
    resumeChannels: [...new Set(input.resumeChannels)] as HiringPlanData['resumeChannels'],
    panelRoles: input.panelNeeded ? ([...new Set(input.panelRoles)] as HiringPlanData['panelRoles']) : [],
    interviewerIds: [...new Set(input.interviewerIds)],
    psychologistIds: [...new Set(input.psychologistIds)],
    callMethods: [...new Set(input.callMethods)],
  };
}

async function planOf(requestId: string) {
  const [plan] = await db.select().from(hiringPlans).where(eq(hiringPlans.requestId, requestId));
  return plan;
}

/** F-HR-011 is for grade-1 posts (P-HR-001 5-7: grade 2 goes without the committee and the plan). */
function requirePlannable(r: RequestRow) {
  if (gradeOf(r) !== 1) throw new HttpError(409, 'طرح‌ریزی مسیر جذب (F-HR-011) فقط برای پست‌های ردهٔ ۱ است.');
  if (r.status !== 'approved') throw new HttpError(409, 'طرح‌ریزی فقط برای پستِ باز ثبت می‌شود.');
}

function serializePlan(p: PlanRow, access: Access, people: People) {
  const names = (ids: string[]) => ids.map((id) => person(people, id) ?? { id, name: 'همکار سابق' });
  return {
    id: p.id,
    status: p.status,
    data: p.data,
    people: {
      interviewers: names(p.data.interviewerIds),
      psychologists: names(p.data.psychologistIds),
      onboardingOwner: p.data.onboardingOwnerId ? names([p.data.onboardingOwnerId])[0] : null,
      technicalEvaluator: p.data.technicalEvaluatorId ? names([p.data.technicalEvaluatorId])[0] : null,
      psychEvaluator: p.data.psychEvaluatorId ? names([p.data.psychEvaluatorId])[0] : null,
    },
    waitingOn: namedWaiting(access, people, planSigners(access.settings, p)),
    stepApprovedBy: p.stepApprovedBy,
    formCode: p.formCode,
    formRevision: p.formRevision,
    submittedAt: p.submittedAt?.toISOString() ?? null,
    updatedAt: p.updatedAt.toISOString(),
  };
}

/** A post's hiring plan, its history, and what this viewer may do with it. */
hiringRouter.get(
  '/recruitment/requests/:id/plan',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const access = await accessOf(viewer);
    const r = await visibleRequest(access, req.params.id);
    const people = await activePeople();
    const plan = await planOf(r.id);
    const events = await db
      .select()
      .from(recruitmentEvents)
      .where(and(eq(recruitmentEvents.recordType, PLAN_RECORD), eq(recruitmentEvents.recordId, r.id)))
      .orderBy(asc(recruitmentEvents.createdAt), asc(recruitmentEvents.id));
    const handler = handles(viewer);
    const open = r.status === 'approved';
    const waiting = plan ? planWaitingOn(access, plan) : [];
    res.json({
      applies: gradeOf(r) === 1,
      plan: plan ? serializePlan(plan, access, people) : null,
      events: events.map((e) => ({ id: e.id, action: e.action, actorName: e.actorName, actorPosition: e.actorPosition, comment: e.comment, step: e.value, at: e.createdAt.toISOString() })),
      sources: access.settings.sources,
      chair: person(people, access.settings.committees.technical.chairId),
      can: {
        edit: handler && open && gradeOf(r) === 1 && (!plan || plan.status === 'draft' || plan.status === 'returned'),
        submit: handler && open && Boolean(plan) && (plan!.status === 'draft' || plan!.status === 'returned'),
        decide: open && waiting.includes(viewer.id),
        reopen: handler && open && plan?.status === 'approved',
      },
    });
  }),
);

/** HR writes (or corrects) the plan while it is a draft or sent back. */
hiringRouter.put(
  '/recruitment/requests/:id/plan',
  route(async (req, res) => {
    const viewer = currentUser(req);
    requireHandler(viewer);
    const access = await accessOf(viewer);
    const r = await visibleRequest(access, req.params.id);
    requirePlannable(r);
    const people = await activePeople();
    const data = planData(parse(planSchema, req.body), people);
    const existing = await planOf(r.id);
    let row: PlanRow | undefined;
    if (!existing) {
      [row] = await db
        .insert(hiringPlans)
        .values({ id: newId('plan'), requestId: r.id, data, status: 'draft', formCode: PLAN_FORM.code, formRevision: PLAN_FORM.revision, createdById: viewer.id })
        .onConflictDoNothing()
        .returning();
    } else {
      if (existing.status !== 'draft' && existing.status !== 'returned') throw new HttpError(409, 'طرح‌ریزی در گردش تأیید است و ویرایش نمی‌شود.');
      [row] = await db
        .update(hiringPlans)
        .set({ data, updatedAt: new Date() })
        .where(and(eq(hiringPlans.id, existing.id), eq(hiringPlans.status, existing.status)))
        .returning();
    }
    if (!row) throw new HttpError(409, 'طرح‌ریزی همین حالا تغییر کرد. صفحه را تازه کنید.');
    broadcastChange('recruitment');
    res.json(serializePlan(row, access, people));
  }),
);

/** HR sends the plan to the technical committee's chair (and from them to the CEO / deputy CEO). */
hiringRouter.post(
  '/recruitment/requests/:id/plan/submit',
  route(async (req, res) => {
    const viewer = currentUser(req);
    requireHandler(viewer);
    const access = await accessOf(viewer);
    const r = await visibleRequest(access, req.params.id);
    requirePlannable(r);
    const people = await activePeople();
    const plan = await planOf(r.id);
    if (!plan || (plan.status !== 'draft' && plan.status !== 'returned')) throw new HttpError(409, 'این طرح‌ریزی آمادهٔ ارسال نیست.');
    if (plan.data.interviewerIds.length === 0 && !plan.data.interviewerNotes) throw new HttpError(400, 'مصاحبه‌کنندگان (مرحلهٔ ششم) را تعیین کنید.');
    const chair = access.settings.committees.technical.chairId;
    if (!chair || !people.has(chair)) throw new HttpError(400, 'رئیس کمیتهٔ فنی منابع انسانی در تنظیمات جذب تعیین نشده است.');
    if (access.settings.finalApproverIds.filter((id) => people.has(id)).length === 0) throw new HttpError(400, 'تأییدکنندهٔ نهایی (مدیرعامل / قائم‌مقام) در تنظیمات جذب تعیین نشده است.');
    const { comment } = parse(z.object({ comment: z.string().trim().max(COMMENT_MAX).optional().default('') }), req.body ?? {});
    await addPlanEvent(r.id, viewer, 'plan_submitted', comment);
    const row = await advance(plan, plan.status, viewer, access, people);
    await announcePlan(row, r, viewer, access);
    broadcastChange('recruitment');
    res.json(serializePlan(row, access, people));
  }),
);

const planDecisionSchema = z.object({
  decision: z.enum(['approve', 'return']),
  comment: z.string().trim().max(COMMENT_MAX).optional().default(''),
});

/** The chair's, then the CEO's, signature on the plan; or sending it back to HR with what to correct. */
hiringRouter.post(
  '/recruitment/requests/:id/plan/decision',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const access = await accessOf(viewer);
    const r = await visibleRequest(access, req.params.id);
    const people = await activePeople();
    const plan = await planOf(r.id);
    if (!plan || r.status !== 'approved' || !planWaitingOn(access, plan).includes(viewer.id)) throw new HttpError(403, 'این طرح‌ریزی الان منتظر تأیید شما نیست.');
    const input = parse(planDecisionSchema, req.body);
    if (input.decision === 'return') {
      if (!input.comment) throw new HttpError(400, 'بنویسید چه چیزی باید اصلاح شود.');
      const [row] = await db
        .update(hiringPlans)
        .set({ status: 'returned', stepApprovedBy: [], updatedAt: new Date() })
        .where(and(eq(hiringPlans.id, plan.id), eq(hiringPlans.status, plan.status)))
        .returning();
      if (!row) throw new HttpError(409, 'وضعیت این طرح‌ریزی همین حالا عوض شد. صفحه را تازه کنید.');
      await addPlanEvent(r.id, viewer, 'plan_returned', withStanding(standingNote(access.engine, viewer.id, planSigners(access.settings, plan)), input.comment), plan.status);
      await tellPlan(
        [plan.createdById, ...access.settings.hrApproverIds].filter((id): id is string => Boolean(id)),
        r,
        viewer.id,
        `طرح‌ریزی مسیر جذب برای اصلاح برگشت: ${shorten(r.jobTitle)}`,
        `${fullName(viewer)}: «${shorten(input.comment, 200)}»`,
      );
      broadcastChange('recruitment');
      res.json(serializePlan(row, access, people));
      return;
    }
    for (const note of planSignatures(access, plan)) await addPlanEvent(r.id, viewer, 'plan_approved', withStanding(note, input.comment), plan.status);
    const row = await advance(plan, plan.status, viewer, access, people);
    if (row.status !== plan.status) await announcePlan(row, r, viewer, access);
    broadcastChange('recruitment');
    res.json(serializePlan(row, access, people));
  }),
);

/** HR reopens an approved plan to revise it; it goes through the approvals again. */
hiringRouter.post(
  '/recruitment/requests/:id/plan/reopen',
  route(async (req, res) => {
    const viewer = currentUser(req);
    requireHandler(viewer);
    const access = await accessOf(viewer);
    const r = await visibleRequest(access, req.params.id);
    requirePlannable(r);
    const { comment } = parse(z.object({ comment: z.string().trim().min(1, 'علت بازنگری را بنویسید.').max(COMMENT_MAX) }), req.body);
    const plan = await planOf(r.id);
    if (!plan || plan.status !== 'approved') throw new HttpError(409, 'فقط طرح‌ریزیِ تأییدشده بازنگری می‌شود.');
    const [row] = await db
      .update(hiringPlans)
      .set({ status: 'draft', stepApprovedBy: [], updatedAt: new Date() })
      .where(and(eq(hiringPlans.id, plan.id), eq(hiringPlans.status, 'approved')))
      .returning();
    if (!row) throw new HttpError(409, 'وضعیت این طرح‌ریزی همین حالا عوض شد. صفحه را تازه کنید.');
    await addPlanEvent(r.id, viewer, 'plan_reopened', comment);
    broadcastChange('recruitment');
    res.json(serializePlan(row, access, await activePeople()));
  }),
);

// ---- The committees' minutes (P-HR-001 5-4-2) ----

/** Who writes a committee's minutes: its secretary, chair or members, and recruitment's manager. */
const writesFor = (access: Access, committee: CommitteeId) => access.manage || committeePeople(access.settings.committees[committee]).includes(access.viewer.id);

/** Who reads a committee's minutes: the committee, its attendees, and those who see every post. */
const readsMinutes = (access: Access, m: Pick<MeetingRow, 'id' | 'committee' | 'attendeeIds' | 'approvedById'>) =>
  access.seesAll || access.committees.includes(m.committee) || m.attendeeIds.includes(access.viewer.id) || m.approvedById === access.viewer.id || access.covering.minutes.has(m.id);

const chairOf = (access: Access, committee: CommitteeId) => access.settings.committees[committee].chairId;

function serializeMeeting(m: MeetingRow, access: Access, people: People, names: Map<string, string>, request: Pick<RequestRow, 'id' | 'number' | 'jobTitle' | 'department'> | null) {
  const chair = chairOf(access, m.committee);
  const mine = m.createdById === access.viewer.id;
  const editable = m.status === 'draft' || m.status === 'returned';
  return {
    id: m.id,
    committee: m.committee,
    date: m.date,
    request: request ? { id: request.id, number: request.number, jobTitle: request.jobTitle, department: request.department } : null,
    attendees: m.attendeeIds.map((id) => person(people, id) ?? { id, name: 'همکار سابق' }),
    guests: m.guests,
    agenda: m.agenda,
    decisions: m.decisions,
    candidateDecisions: m.candidateDecisions.map((d) => ({ ...d, candidateName: names.get(d.applicationId) ?? 'متقاضی' })),
    status: m.status,
    returnNote: m.returnNote,
    createdBy: m.createdByName,
    approvedBy: m.approvedByName,
    approvedAt: m.approvedAt?.toISOString() ?? null,
    chair: person(people, chair),
    waitingOn: m.status === 'pending' ? namedWaiting(access, people, [chair]) : [],
    updatedAt: m.updatedAt.toISOString(),
    can: {
      edit: editable && (mine || access.manage),
      submit: editable && (mine || access.manage),
      decide: m.status === 'pending' && signs(access, [chair]),
      remove: editable && (mine || access.manage),
    },
  };
}

async function candidateNames(rows: MeetingRow[]) {
  const ids = [...new Set(rows.flatMap((m) => m.candidateDecisions.map((d) => d.applicationId)))];
  if (ids.length === 0) return new Map<string, string>();
  const found = await db
    .select({ id: applications.id, name: candidates.fullName })
    .from(applications)
    .innerJoin(candidates, eq(candidates.id, applications.candidateId))
    .where(inArray(applications.id, ids));
  return new Map(found.map((f) => [f.id, f.name]));
}

async function requestsOf(rows: MeetingRow[]) {
  const ids = [...new Set(rows.map((m) => m.requestId).filter((id): id is string => Boolean(id)))];
  if (ids.length === 0) return new Map<string, RequestRow>();
  return new Map((await db.select().from(staffingRequests).where(inArray(staffingRequests.id, ids))).map((r) => [r.id, r]));
}

/** The committees with their people, and the minutes this person may read, the newest first. */
hiringRouter.get(
  '/recruitment/committees',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const access = await accessOf(viewer);
    const people = await activePeople();
    const rows = (await db.select().from(committeeMeetings).orderBy(desc(committeeMeetings.date), desc(committeeMeetings.createdAt))).filter((m) => readsMinutes(access, m));
    const [names, requests] = await Promise.all([candidateNames(rows), requestsOf(rows)]);
    res.json({
      committees: COMMITTEES.map((c) => {
        const x = access.settings.committees[c.id];
        return {
          id: c.id,
          label: c.label,
          chair: person(people, x.chairId),
          secretary: person(people, x.secretaryId),
          members: x.memberIds.map((id) => person(people, id)).filter(Boolean),
          canWrite: writesFor(access, c.id),
        };
      }),
      meetings: rows.map((m) => serializeMeeting(m, access, people, names, m.requestId ? (requests.get(m.requestId) ?? null) : null)),
    });
  }),
);

const meetingSchema = z.object({
  committee: z.enum(COMMITTEES.map((c) => c.id) as ['technical', 'high']),
  date: z.string().regex(/^1[34]\d{2}\/\d{2}\/\d{2}$/, 'تاریخ جلسه را به شکل ۱۴۰۵/۱۰/۰۱ وارد کنید.'),
  requestId: z.string().min(1).max(100).nullable().optional().default(null),
  attendeeIds: z.array(personId).max(40).default([]),
  guests: z.string().trim().max(GUESTS_MAX).default(''),
  agenda: z.string().trim().max(MINUTES_TEXT_MAX).default(''),
  decisions: z.string().trim().max(MINUTES_TEXT_MAX).default(''),
  candidateDecisions: z
    .array(
      z.object({
        applicationId: z.string().min(1).max(100),
        verdict: z.enum(VERDICTS.map((v) => v.id) as [Verdict, ...Verdict[]]),
        comment: z.string().trim().max(REASON_MAX).default(''),
      }),
    )
    .max(DECISIONS_PER_MINUTES_MAX)
    .default([]),
});

/** Checks what minutes name: a post the writer sees, colleagues who can sign in, candidates of that post. */
async function checkedMeeting(access: Access, people: People, input: z.infer<typeof meetingSchema>) {
  if (!writesFor(access, input.committee)) throw new HttpError(403, `صورتجلسهٔ «${committeeLabel(input.committee)}» را دبیر، رئیس یا اعضای همان کمیته می‌نویسند.`);
  if (input.attendeeIds.some((id) => !people.has(id))) throw new HttpError(400, 'حاضران باید همکار فعال با حساب پرتال باشند. مهمانان بیرونی را با نام بنویسید.');
  let request: RequestRow | null = null;
  if (input.requestId) request = await visibleRequest(access, input.requestId);
  const decisions: CandidateDecision[] = [];
  const seen = new Set<string>();
  for (const d of input.candidateDecisions) {
    if (seen.has(d.applicationId)) continue;
    seen.add(d.applicationId);
    if (!request) throw new HttpError(400, 'برای نظر روی متقاضیان، پست مورد بحث را انتخاب کنید.');
    const [a] = await db.select({ id: applications.id, requestId: applications.requestId }).from(applications).where(eq(applications.id, d.applicationId));
    if (!a || a.requestId !== request.id) throw new HttpError(400, 'متقاضی انتخاب‌شده از همین پست نیست.');
    if (d.verdict === 'reject' && !d.comment) throw new HttpError(400, 'علت «عدم تأیید» هر متقاضی را بنویسید؛ در ممیزی لازم است.');
    decisions.push(d);
  }
  return { ...input, requestId: request?.id ?? null, attendeeIds: [...new Set(input.attendeeIds)], candidateDecisions: decisions };
}

async function meetingOf(access: Access, id: string) {
  const [m] = await db.select().from(committeeMeetings).where(eq(committeeMeetings.id, id));
  if (!m || !readsMinutes(access, m)) throw new HttpError(404, 'این صورتجلسه پیدا نشد.');
  return m;
}

async function respondMeeting(res: import('express').Response, m: MeetingRow, access: Access, status = 200) {
  const people = await activePeople();
  const [names, requests] = await Promise.all([candidateNames([m]), requestsOf([m])]);
  res.status(status).json(serializeMeeting(m, access, people, names, m.requestId ? (requests.get(m.requestId) ?? null) : null));
}

hiringRouter.post(
  '/recruitment/committee-meetings',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const access = await accessOf(viewer);
    const people = await activePeople();
    const input = await checkedMeeting(access, people, parse(meetingSchema, req.body));
    const [row] = await db
      .insert(committeeMeetings)
      .values({ id: newId('minutes'), ...input, createdById: viewer.id, createdByName: fullName(viewer) })
      .returning();
    broadcastChange('recruitment');
    await respondMeeting(res, row, access, 201);
  }),
);

hiringRouter.put(
  '/recruitment/committee-meetings/:id',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const access = await accessOf(viewer);
    const m = await meetingOf(access, req.params.id);
    if (!(m.createdById === viewer.id || access.manage) || (m.status !== 'draft' && m.status !== 'returned')) throw new HttpError(403, 'این صورتجلسه را نمی‌توانید ویرایش کنید.');
    const people = await activePeople();
    const input = await checkedMeeting(access, people, parse(meetingSchema, req.body));
    if (input.committee !== m.committee) throw new HttpError(400, 'کمیتهٔ صورتجلسه عوض نمی‌شود.');
    const [row] = await db
      .update(committeeMeetings)
      .set({ ...input, updatedAt: new Date() })
      .where(and(eq(committeeMeetings.id, m.id), eq(committeeMeetings.status, m.status)))
      .returning();
    if (!row) throw new HttpError(409, 'این صورتجلسه همین حالا تغییر کرد. صفحه را تازه کنید.');
    broadcastChange('recruitment');
    await respondMeeting(res, row, access);
  }),
);

hiringRouter.delete(
  '/recruitment/committee-meetings/:id',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const access = await accessOf(viewer);
    const m = await meetingOf(access, req.params.id);
    if (!(m.createdById === viewer.id || access.manage) || (m.status !== 'draft' && m.status !== 'returned')) throw new HttpError(403, 'صورتجلسهٔ تأییدشده یا در انتظار تأیید حذف نمی‌شود.');
    await db.delete(committeeMeetings).where(and(eq(committeeMeetings.id, m.id), ne(committeeMeetings.status, 'approved')));
    broadcastChange('recruitment');
    res.status(204).end();
  }),
);

/**
 * The high committee's opinion on candidates is their final decision where the post's approved plan says
 * the committee decides (F-HR-011 stage 9). Applied as the chair, for candidates still waiting for it.
 */
async function applyCommitteeDecisions(m: MeetingRow, chair: SessionUser, note = '') {
  if (m.committee !== 'high' || !m.requestId || m.candidateDecisions.length === 0) return 0;
  const plan = await approvedPlan(m.requestId);
  if (plan?.data.decider !== 'committee') return 0;
  const [r] = await db.select().from(staffingRequests).where(eq(staffingRequests.id, m.requestId));
  if (!r || r.status !== 'approved') return 0;
  let applied = 0;
  for (const d of m.candidateDecisions) {
    const [row] = await db
      .select({ a: applications, c: candidates })
      .from(applications)
      .innerJoin(candidates, eq(candidates.id, applications.candidateId))
      .where(eq(applications.id, d.applicationId));
    if (!row || row.a.stage !== 'decision' || row.a.status !== 'active' || row.a.finalDecision) continue;
    const comment = [`صورتجلسهٔ کمیتهٔ عالی ${toJalali(new Date(m.approvedAt ?? Date.now()))}`, d.comment].filter(Boolean).join(': ');
    if (await applyDecision(row.a, row.c, r, chair, d.verdict, d.verdict === 'reject' ? d.comment || comment : comment, note)) applied++;
  }
  return applied;
}

/** The secretary sends the minutes to the committee's chair; where the chair writes them, they are approved at once. */
hiringRouter.post(
  '/recruitment/committee-meetings/:id/submit',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const access = await accessOf(viewer);
    const m = await meetingOf(access, req.params.id);
    if (!(m.createdById === viewer.id || access.manage) || (m.status !== 'draft' && m.status !== 'returned')) throw new HttpError(403, 'این صورتجلسه آمادهٔ ارسال نیست.');
    const people = await activePeople();
    const chair = chairOf(access, m.committee);
    if (!chair || !people.has(chair)) throw new HttpError(400, `رئیس «${committeeLabel(m.committee)}» در تنظیمات جذب تعیین نشده است.`);
    const now = new Date();
    const self = chair === viewer.id;
    const [row] = await db
      .update(committeeMeetings)
      .set(
        self
          ? { status: 'approved', approvedById: viewer.id, approvedByName: fullName(viewer), approvedAt: now, returnNote: '', updatedAt: now }
          : { status: 'pending', returnNote: '', updatedAt: now },
      )
      .where(and(eq(committeeMeetings.id, m.id), eq(committeeMeetings.status, m.status)))
      .returning();
    if (!row) throw new HttpError(409, 'این صورتجلسه همین حالا تغییر کرد. صفحه را تازه کنید.');
    if (self) {
      await applyCommitteeDecisions(row, viewer);
    } else {
      await createNotifications(
        withSubstitutes(access.engine, [chair]).filter((id) => id !== viewer.id),
        {
          title: `صورتجلسهٔ ${committeeLabel(m.committee)} منتظر تأیید شما`,
          message: `${fullName(viewer)} صورتجلسهٔ جلسهٔ ${m.date} را فرستاده است.`,
          type: 'recruitment',
          linkTab: 'recruitment',
          linkId: 'committees',
        },
        { email: true },
      );
    }
    broadcastChange('recruitment');
    await respondMeeting(res, row, access);
  }),
);

/** The chair approves the minutes (they become final) or sends them back to the secretary. */
hiringRouter.post(
  '/recruitment/committee-meetings/:id/decision',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const access = await accessOf(viewer);
    const m = await meetingOf(access, req.params.id);
    const chair = chairOf(access, m.committee);
    if (m.status !== 'pending' || !signs(access, [chair])) throw new HttpError(403, 'این صورتجلسه منتظر تأیید شما نیست.');
    const input = parse(planDecisionSchema, req.body);
    if (input.decision === 'return' && !input.comment) throw new HttpError(400, 'بنویسید چه چیزی باید اصلاح شود.');
    const now = new Date();
    const note = standingNote(access.engine, viewer.id, [chair]);
    const [row] = await db
      .update(committeeMeetings)
      .set(
        input.decision === 'approve'
          ? { status: 'approved', approvedById: viewer.id, approvedByName: signedAs(viewer, note), approvedAt: now, updatedAt: now }
          : { status: 'returned', returnNote: input.comment, updatedAt: now },
      )
      .where(and(eq(committeeMeetings.id, m.id), eq(committeeMeetings.status, 'pending')))
      .returning();
    if (!row) throw new HttpError(409, 'این صورتجلسه همین حالا تغییر کرد. صفحه را تازه کنید.');
    if (input.decision === 'approve') await applyCommitteeDecisions(row, viewer, note);
    if (m.createdById) {
      await createNotifications(
        [m.createdById].filter((id) => id !== viewer.id),
        {
          title: input.decision === 'approve' ? `صورتجلسهٔ ${committeeLabel(m.committee)} تأیید شد` : `صورتجلسهٔ ${committeeLabel(m.committee)} برای اصلاح برگشت`,
          message: input.comment ? `${fullName(viewer)}: «${shorten(input.comment, 200)}»` : `${fullName(viewer)} صورتجلسهٔ جلسهٔ ${m.date} را تأیید کرد.`,
          type: 'recruitment',
          linkTab: 'recruitment',
          linkId: 'committees',
        },
      );
    }
    broadcastChange('recruitment');
    await respondMeeting(res, row, access);
  }),
);

// ---- The tracker (F-HR-024) ----

const reached = (stage: Parameters<typeof stageIndex>[0], at: Parameters<typeof stageIndex>[0]) => stageIndex(stage) >= stageIndex(at);

/**
 * The F-HR-024 tracker, built from the data instead of typed in: for each open or closed post the viewer
 * may see, by unit, how many resumes came and from where, how many reached each step, the interviewers,
 * and the hires. A unit's head sees their own units.
 */
hiringRouter.get(
  '/recruitment/tracker',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const access = await accessOf(viewer);
    const all = await db.select().from(staffingRequests).where(inArray(staffingRequests.status, ['approved', 'closed'])).orderBy(asc(staffingRequests.department), desc(staffingRequests.createdAt));
    const requests = all.filter((r) => seesRequest(access, r));
    if (requests.length === 0) {
      res.json({ rows: [], totals: { received: 0, sentToManager: 0, contacted: 0, firstInterview: 0, secondInterview: 0, hired: 0 } });
      return;
    }
    const ids = requests.map((r) => r.id);
    const [apps, opened, sessions] = await Promise.all([
      db.select().from(applications).where(inArray(applications.requestId, ids)),
      db
        .select({ recordId: recruitmentEvents.recordId, at: recruitmentEvents.createdAt })
        .from(recruitmentEvents)
        .where(and(eq(recruitmentEvents.recordType, 'staffing_request'), inArray(recruitmentEvents.recordId, ids), inArray(recruitmentEvents.action, ['approved', 'auto_approved']))),
      db
        .select({ applicationId: interviews.applicationId, interviewerIds: interviews.interviewerIds })
        .from(interviews)
        .innerJoin(applications, eq(applications.id, interviews.applicationId))
        .where(and(inArray(applications.requestId, ids), ne(interviews.status, 'cancelled'))),
    ]);
    const people = await activePeople();
    const openedAt = new Map<string, Date>();
    for (const e of opened) if (!openedAt.has(e.recordId) || openedAt.get(e.recordId)! < e.at) openedAt.set(e.recordId, e.at);
    const requestOfApp = new Map(apps.map((a) => [a.id, a.requestId]));
    const interviewersOf = new Map<string, Set<string>>();
    for (const s of sessions) {
      const rid = requestOfApp.get(s.applicationId);
      if (!rid) continue;
      const set = interviewersOf.get(rid) ?? new Set<string>();
      s.interviewerIds.forEach((id) => set.add(id));
      interviewersOf.set(rid, set);
    }
    const rows = requests.map((r) => {
      const own = apps.filter((a) => a.requestId === r.id);
      const sources = new Map<string, number>();
      for (const a of own) sources.set(a.source || 'نامشخص', (sources.get(a.source || 'نامشخص') ?? 0) + 1);
      const hired = own.filter((a) => a.status === 'hired');
      return {
        id: r.id,
        number: r.number,
        department: r.department,
        jobTitle: r.jobTitle,
        headcount: r.headcount,
        status: r.status,
        sources: [...sources.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
        received: own.length,
        sentToManager: own.filter((a) => a.managerReview !== 'none').length,
        contacted: own.filter((a) => reached(a.stage, 'contacted')).length,
        firstInterview: own.filter((a) => reached(a.stage, 'first_interview')).length,
        secondInterview: own.filter((a) => reached(a.stage, 'second_interview')).length,
        hired: hired.length,
        openedOn: openedAt.has(r.id) ? toJalali(openedAt.get(r.id)!) : r.requestDate,
        interviewers: [...(interviewersOf.get(r.id) ?? [])].map((id) => (people.get(id) ? fullName(people.get(id)!) : 'همکار سابق')),
        hireDates: hired.map((a) => a.hireStartDate).filter((d): d is string => Boolean(d)).sort(),
      };
    });
    const sum = (key: 'received' | 'sentToManager' | 'contacted' | 'firstInterview' | 'secondInterview' | 'hired') => rows.reduce((n, row) => n + row[key], 0);
    res.json({
      rows,
      totals: {
        received: sum('received'),
        sentToManager: sum('sentToManager'),
        contacted: sum('contacted'),
        firstInterview: sum('firstInterview'),
        secondInterview: sum('secondInterview'),
        hired: sum('hired'),
      },
    });
  }),
);
