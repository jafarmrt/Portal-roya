import { and, arrayContains, asc, eq, inArray, isNotNull, isNull, like, ne, sql } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { toJalali, toPersianDigits } from '../../shared/jalali.js';
import {
  type ApprovalStep,
  approvalChain,
  APPROVERS_MAX,
  COMMENT_MAX,
  DECISIONS,
  DEPUTIES_MAX,
  DEPUTY_TITLE_MAX,
  type EventAction,
  type Grade,
  HEADCOUNT_MAX,
  JOB_TITLE_MAX,
  OPEN_STATUSES,
  ORIGINS,
  committeePeople,
  type RecruitmentSettings,
  recruitmentSettings,
  REMIND_AFTER_WORKDAYS,
  REMIND_HOUR,
  requestNumber,
  requestNumberLabel,
  STAFFING_FORM,
  STEP_SIGNERS,
  stepApprovers,
  stepRule,
  TEXT_MAX,
} from '../../shared/recruitment.js';
import { SOURCE_MAX, SOURCES_MAX } from '../../shared/candidates.js';
import { COMMITTEE_MEMBERS_MAX, COMMITTEES, type CommitteeId, RETENTION_YEARS_MAX, RETENTION_YEARS_MIN } from '../../shared/hiring.js';
import { LINK_DAYS_MAX } from '../../shared/orgResume.js';
import { isPhase, ITEM_DETAILS_MAX, ITEM_TITLE_MAX, ITEMS_MAX, type Phase, type Responsible, RESPONSIBLES } from '../../shared/onboarding.js';
import { audit } from '../audit.js';
import { can, type SessionUser } from '../auth.js';
import { isDayOff } from '../dayWeek.js';
import { db } from '../db/index.js';
import { applications, committeeMeetings, departmentPages, employees, hiringPlans, interviewResults, interviews, onboardingPlans, recruitmentEvents, settings, staffingRequests } from '../db/schema.js';
import { broadcastChange } from '../events.js';
import { HttpError, currentUser, newId, parse, route } from '../http.js';
import { createNotifications } from '../notify.js';
import { reviewsFor } from '../probationOpen.js';
import { fullName } from '../serializers.js';
import { ensureSettings } from '../settings.js';
import { saveOrgStructure } from '../orgStructure.js';
import { orgStructure } from '../../shared/hrServices.js';

// «جذب و استخدام», phase 1: the staffing request (F-HR-010). Only managers and the people of a request
// see this part: unit heads (their own units), deputies (the units under them), the approvers named in
// the recruitment settings, and holders of «مدیریت جذب و استخدام» or «کارشناس جذب». Every rule is
// checked here; the pages only show what these answers allow.

export const recruitmentRouter = Router();

const RECORD = 'staffing_request';
type RequestRow = typeof staffingRequests.$inferSelect;

/**
 * The recruitment settings. The deputyships, the HR manager and the CEO come from the organisation's
 * structure (server/orgStructure.ts), which «اداری و منابع انسانی» shares.
 */
export async function loadRecruitmentSettings(): Promise<RecruitmentSettings> {
  const [row] = await db.select({ recruitment: settings.recruitment, org: settings.orgStructure }).from(settings).where(eq(settings.id, 'global'));
  const own = recruitmentSettings(row?.recruitment);
  const org = orgStructure(row?.org, row?.recruitment);
  return { ...own, deputies: org.deputies, hrApproverIds: org.hrManagerIds, finalApproverIds: org.ceoIds };
}

/** What one person may do in this part, worked out once per request. */
export interface Access {
  viewer: SessionUser;
  settings: RecruitmentSettings;
  /** Units the person heads (the «مسئول واحد» of the unit's page). */
  headed: string[];
  /** Units under the person's deputyships. */
  deputyOf: string[];
  /** «مدیریت جذب و استخدام». */
  manage: boolean;
  /** Sees every request: the managers of recruitment, its experts and the HR and final approvers. */
  seesAll: boolean;
  /** The HR committees this person sits on (chair, secretary or member); they read every post too. */
  committees: CommitteeId[];
}

export async function accessOf(viewer: SessionUser): Promise<Access> {
  const recruitment = await loadRecruitmentSettings();
  const pages = await db.select({ department: departmentPages.department }).from(departmentPages).where(eq(departmentPages.headId, viewer.id));
  const manage = can(viewer, 'recruitment.manage');
  return {
    viewer,
    settings: recruitment,
    headed: pages.map((p) => p.department),
    deputyOf: recruitment.deputies.filter((d) => d.personId === viewer.id).flatMap((d) => d.departments),
    manage,
    seesAll:
      manage ||
      can(viewer, 'recruitment.view') ||
      recruitment.hrApproverIds.includes(viewer.id) ||
      recruitment.finalApproverIds.includes(viewer.id),
    committees: COMMITTEES.map((c) => c.id).filter((id) => committeePeople(recruitment.committees[id]).includes(viewer.id)),
  };
}

/**
 * The units whose resumes this person reviews after HR accepted them: the units they head, and the units
 * under their deputyship that have no head.
 */
export async function reviewDepartments(access: Access) {
  if (access.deputyOf.length === 0) return access.headed;
  const headed = await db.select({ department: departmentPages.department }).from(departmentPages).where(isNotNull(departmentPages.headId));
  const withHead = new Set(headed.map((p) => p.department));
  return [...new Set([...access.headed, ...access.deputyOf.filter((d) => !withHead.has(d))])];
}

/** Resumes waiting on this person's review. */
async function reviewsWaiting(access: Access) {
  const departments = await reviewDepartments(access);
  if (departments.length === 0) return 0;
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(applications)
    .innerJoin(staffingRequests, eq(staffingRequests.id, applications.requestId))
    .where(
      and(
        eq(applications.managerReview, 'pending'),
        eq(applications.status, 'active'),
        eq(staffingRequests.status, 'approved'),
        inArray(staffingRequests.department, departments),
      ),
    );
  return row?.count ?? 0;
}

/** Candidates waiting on this person's final decision (grade 1: the final approvers, grade 2: the HR manager). */
async function decisionsWaiting(access: Access) {
  const me = access.viewer.id;
  const final = access.settings.finalApproverIds.includes(me);
  const hr = access.settings.hrApproverIds.includes(me);
  if (!final && !hr) return 0;
  const rows = await db
    .select({ grade: staffingRequests.grade, proposedGrade: staffingRequests.proposedGrade })
    .from(applications)
    .innerJoin(staffingRequests, eq(staffingRequests.id, applications.requestId))
    .where(and(eq(applications.stage, 'decision'), eq(applications.status, 'active'), isNull(applications.finalDecision), eq(staffingRequests.status, 'approved')));
  return rows.filter((r) => ((r.grade ?? r.proposedGrade) === 1 ? final : hr)).length;
}

/** Hiring plans (F-HR-011) waiting on this person's signature: as the technical committee's chair, or a final approver. */
async function plansWaiting(access: Access, people: People) {
  const me = access.viewer.id;
  const chair = access.settings.committees.technical.chairId === me;
  const final = access.settings.finalApproverIds.includes(me);
  if (!chair && !final) return 0;
  const rows = await db
    .select({ status: hiringPlans.status, stepApprovedBy: hiringPlans.stepApprovedBy })
    .from(hiringPlans)
    .innerJoin(staffingRequests, eq(staffingRequests.id, hiringPlans.requestId))
    .where(and(inArray(hiringPlans.status, ['chair', 'final']), eq(staffingRequests.status, 'approved')));
  return rows.filter((p) => (p.status === 'chair' ? chair && people.has(me) : final && !p.stepApprovedBy.includes(me))).length;
}

/** Committee minutes waiting on this person's approval as the committee's chair. */
async function minutesWaiting(access: Access) {
  const chaired = COMMITTEES.map((c) => c.id).filter((id) => access.settings.committees[id].chairId === access.viewer.id);
  if (chaired.length === 0) return 0;
  const rows = await db
    .select({ id: committeeMeetings.id })
    .from(committeeMeetings)
    .where(and(eq(committeeMeetings.status, 'pending'), inArray(committeeMeetings.committee, chaired)));
  return rows.length;
}

/** Onboarding plans waiting on this person: the CEO's approvals, and HR's drafts and returned plans. */
async function onboardingWaiting(access: Access) {
  const statuses = [
    ...(access.settings.finalApproverIds.includes(access.viewer.id) ? ['pending' as const] : []),
    ...(can(access.viewer, 'recruitment.manage') || can(access.viewer, 'recruitment.view') ? (['draft', 'returned'] as const) : []),
  ];
  if (statuses.length === 0) return 0;
  const rows = await db.select({ id: onboardingPlans.id }).from(onboardingPlans).where(inArray(onboardingPlans.status, statuses));
  return rows.length;
}

/** This person's interviews: how many there are, and how many results are due from them (from the interview's day). */
async function interviewsOf(viewerId: string) {
  const rows = await db
    .select({ id: interviews.id, date: interviews.date, finalDecision: applications.finalDecision, stage: applications.stage, requestStatus: staffingRequests.status })
    .from(interviews)
    .innerJoin(applications, eq(applications.id, interviews.applicationId))
    .innerJoin(staffingRequests, eq(staffingRequests.id, applications.requestId))
    .where(and(arrayContains(interviews.interviewerIds, [viewerId]), ne(interviews.status, 'cancelled')));
  if (rows.length === 0) return { count: 0, due: 0 };
  const done = new Set(
    (
      await db
        .select({ interviewId: interviewResults.interviewId })
        .from(interviewResults)
        .where(and(eq(interviewResults.interviewerId, viewerId), inArray(interviewResults.interviewId, rows.map((r) => r.id))))
    ).map((r) => r.interviewId),
  );
  const today = toJalali(new Date());
  const due = rows.filter((r) => !done.has(r.id) && r.date <= today && !r.finalDecision && r.stage !== 'hired' && r.requestStatus === 'approved').length;
  return { count: rows.length, due };
}

/** The units this person may ask staff for: their own (as head or deputy), or any unit for recruitment's managers. */
async function requestableDepartments(access: Access) {
  if (access.manage) return (await ensureSettings()).departments;
  return [...new Set([...access.headed, ...access.deputyOf])];
}

export const seesRequest = (access: Access, r: RequestRow) =>
  access.seesAll || access.committees.length > 0 || r.requesterId === access.viewer.id || access.headed.includes(r.department) || access.deputyOf.includes(r.department);

/** Active colleagues who can sign in; an approver who left cannot hold up a request. */
export async function activePeople() {
  const rows = await db
    .select({ id: employees.id, firstName: employees.firstName, lastName: employees.lastName, position: employees.position })
    .from(employees)
    .where(and(eq(employees.isActive, true), eq(employees.hasAccount, true)));
  return new Map(rows.map((r) => [r.id, r]));
}
export type People = Awaited<ReturnType<typeof activePeople>>;

const currentStep = (r: Pick<RequestRow, 'status' | 'steps' | 'stepIndex'>): ApprovalStep | null =>
  r.status === 'pending' ? (r.steps[r.stepIndex] ?? null) : null;

/** Who acts on a step of this request now: the people the settings name, if they can still sign in. */
const approversOf = (recruitment: RecruitmentSettings, people: People, r: Pick<RequestRow, 'department'>, step: ApprovalStep) =>
  stepApprovers(recruitment, step, r.department).filter((id) => people.has(id));

/** Who the request waits on now: the approvers of its step who have not approved it yet, or its requester. */
function waitingOn(recruitment: RecruitmentSettings, people: People, r: RequestRow): string[] {
  if (r.status === 'returned') return r.requesterId ? [r.requesterId] : [];
  const step = currentStep(r);
  if (!step) return [];
  return approversOf(recruitment, people, r, step).filter((id) => !r.stepApprovedBy.includes(id));
}

/** Working days after `from`'s day, up to and including `to`'s day (Fridays and holidays left out). */
export async function workdaysBetween(from: Date, to: Date, cache = new Map<string, boolean>()) {
  const start = toJalali(from);
  let count = 0;
  const day = new Date(to);
  // A month back is plenty: the reminder goes every couple of working days.
  for (let i = 0; i < 31 && toJalali(day) > start; i++) {
    const key = toJalali(day);
    if (!cache.has(key)) cache.set(key, await isDayOff(day));
    if (!cache.get(key)) count++;
    day.setDate(day.getDate() - 1);
  }
  return count;
}

export const person = (people: People, id: string | null) => {
  const p = id ? people.get(id) : undefined;
  return p ? { id: p.id, name: fullName(p) } : null;
};

export function serialize(r: RequestRow, access: Access, people: People, now = new Date()) {
  const step = currentStep(r);
  const waiting = waitingOn(access.settings, people, r);
  return {
    id: r.id,
    number: r.number,
    department: r.department,
    requester: { id: r.requesterId, name: r.requesterName },
    requestDate: r.requestDate,
    jobTitle: r.jobTitle,
    headcount: r.headcount,
    jobNotes: r.jobNotes,
    reason: r.reason,
    origin: r.origin,
    proposedGrade: r.proposedGrade,
    grade: r.grade,
    status: r.status,
    steps: r.steps.map((s, i) => ({
      step: s,
      state: r.status === 'approved' || r.status === 'closed' || i < r.stepIndex ? 'done' : i === r.stepIndex && r.status === 'pending' ? 'current' : 'later',
      approvers: approversOf(access.settings, people, r, s).map((id) => person(people, id)!),
      rule: stepRule(access.settings, s),
      approvedBy: i === r.stepIndex ? r.stepApprovedBy : [],
    })),
    currentStep: step,
    stepSince: r.stepSince.toISOString(),
    waitingOn: waiting.map((id) => person(people, id)).filter(Boolean),
    waitingOnMe: waiting.includes(access.viewer.id),
    // A step nobody can act on (no approver set, or they left) is shown so it is fixed in the settings.
    stuck: r.status === 'pending' && waiting.length === 0 && step !== null,
    daysWaiting: Math.floor((now.getTime() - r.stepSince.getTime()) / 86_400_000),
    formCode: r.formCode,
    formRevision: r.formRevision,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

/** What the viewer may do with a request, beyond reading it. */
function allowed(access: Access, people: People, r: RequestRow) {
  const mine = r.requesterId === access.viewer.id;
  const step = currentStep(r);
  return {
    decide: step !== null && waitingOn(access.settings, people, r).includes(access.viewer.id),
    setGrade: step === 'hr',
    edit: r.status === 'returned' && (mine || access.manage),
    cancel: (OPEN_STATUSES.includes(r.status) && mine) || (access.manage && [...OPEN_STATUSES, 'approved'].includes(r.status)),
    close: access.manage && r.status === 'approved',
  };
}

async function requestOf(id: string) {
  const [row] = await db.select().from(staffingRequests).where(eq(staffingRequests.id, id));
  return row;
}

/** The request if this viewer may read it; otherwise «not found», so its existence is not given away. */
export async function visibleRequest(access: Access, id: string) {
  const r = await requestOf(id);
  if (!r) throw new HttpError(404, 'این درخواست پیدا نشد.');
  if (seesRequest(access, r)) return r;
  // Someone who once acted on it (e.g. a deputy since replaced) keeps reading what they signed.
  const [acted] = await db
    .select({ id: recruitmentEvents.id })
    .from(recruitmentEvents)
    .where(and(eq(recruitmentEvents.recordType, RECORD), eq(recruitmentEvents.recordId, id), eq(recruitmentEvents.actorId, access.viewer.id)))
    .limit(1);
  if (!acted) throw new HttpError(404, 'این درخواست پیدا نشد.');
  return r;
}

async function addEvent(r: Pick<RequestRow, 'id'>, actor: SessionUser, action: EventAction, extra: { step?: ApprovalStep | null; comment?: string; grade?: Grade | null } = {}) {
  await db.insert(recruitmentEvents).values({
    recordType: RECORD,
    recordId: r.id,
    step: extra.step ?? null,
    action,
    actorId: actor.id,
    actorName: fullName(actor),
    actorPosition: actor.position,
    comment: extra.comment ?? '',
    grade: extra.grade ?? null,
  });
}

export const shorten = (text: string, max = 50) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
export const titleOf = (r: Pick<RequestRow, 'jobTitle' | 'department' | 'number'>) =>
  `«${shorten(r.jobTitle)}» برای ${r.department} (شمارهٔ ${requestNumberLabel(r.number)})`;

async function tell(ids: (string | null | undefined)[], r: RequestRow, title: string, message: string, actorId?: string, email = false) {
  const to = [...new Set(ids.filter((id): id is string => Boolean(id) && id !== actorId))];
  await createNotifications(to, { title, message, type: 'recruitment', linkTab: 'recruitment', linkId: r.id }, { email });
}

/**
 * Moves a request into step `index` (or past the last step, which approves it). Steps where the requester
 * is an approver count as signed by the request itself, like the unit's own box on the paper form.
 * The update only lands while the request is still where `expected` says, so two quick taps never move it twice.
 */
async function enterStep(
  r: RequestRow,
  index: number,
  actor: SessionUser,
  recruitment: RecruitmentSettings,
  people: People,
  expected: { status: RequestRow['status']; stepIndex: number },
  extra: Partial<RequestRow> = {},
  /** The event that moved it (an approval, a resubmission), written before the steps signed with it. */
  lead?: { action: EventAction; step?: ApprovalStep | null; comment?: string; grade?: Grade | null },
) {
  let i = index;
  let approvedBy: string[] = [];
  const auto: ApprovalStep[] = [];
  const requesterId = r.requesterId;
  while (i < r.steps.length && requesterId) {
    const step = r.steps[i];
    const approvers = approversOf(recruitment, people, r, step);
    if (!approvers.includes(requesterId)) break;
    auto.push(step);
    // Where every approver must sign, the requester's own signature is one of them.
    if (stepRule(recruitment, step) === 'all' && approvers.some((id) => id !== requesterId)) {
      approvedBy = [requesterId];
      break;
    }
    i++;
  }
  const done = i >= r.steps.length;
  const now = new Date();
  const values: Partial<RequestRow> = {
    ...extra,
    status: done ? 'approved' : 'pending',
    stepIndex: done ? r.steps.length : i,
    stepApprovedBy: approvedBy,
    stepSince: now,
    remindedAt: null,
    updatedAt: now,
  };
  // HR settles the grade; where HR signed by sending the request, its grade is the one proposed.
  if (auto.includes('hr')) values.grade = r.proposedGrade;
  if (done) values.grade = values.grade ?? r.grade ?? r.proposedGrade;
  const [moved] = await db
    .update(staffingRequests)
    .set(values)
    .where(and(eq(staffingRequests.id, r.id), eq(staffingRequests.status, expected.status), eq(staffingRequests.stepIndex, expected.stepIndex)))
    .returning();
  if (!moved) throw new HttpError(409, 'وضعیت این درخواست همین حالا عوض شد. صفحه را تازه کنید.');
  if (lead) await addEvent(moved, actor, lead.action, lead);
  for (const step of auto) {
    await addEvent(moved, actor, 'auto_approved', { step, grade: step === 'hr' ? moved.proposedGrade : null });
  }
  return moved;
}

/** Tells whoever the request now waits on, or everyone concerned once it is approved. */
async function announce(r: RequestRow, actor: SessionUser, recruitment: RecruitmentSettings, people: People) {
  if (r.status === 'approved') {
    await tell(
      [r.requesterId, ...recruitment.hrApproverIds],
      r,
      `درخواست نیرو تأیید شد: ${shorten(r.jobTitle)}`,
      `درخواست ${titleOf(r)} همهٔ تأییدها را گرفت و پست باز است.`,
      actor.id,
    );
    return;
  }
  const step = currentStep(r);
  if (!step) return;
  await tell(
    waitingOn(recruitment, people, r),
    r,
    `درخواست نیرو منتظر تأیید شما: ${shorten(r.jobTitle)}`,
    `${r.requesterName} درخواست ${titleOf(r)} را فرستاده است. برای بررسی و تأیید، رد یا برگشت، «جذب و استخدام» را باز کنید.`,
    actor.id,
    true,
  );
}

/** Every step of the chain needs someone who can act on it before a request is sent. */
function requireApprovers(recruitment: RecruitmentSettings, people: People, department: string) {
  for (const step of approvalChain(recruitment, department)) {
    const approvers = stepApprovers(recruitment, step, department).filter((id) => people.has(id));
    if (approvers.length === 0) {
      throw new HttpError(400, `در تنظیمات جذب برای «${STEP_SIGNERS[step]}» کسی تعیین نشده است. لطفاً به منابع انسانی خبر دهید.`);
    }
  }
}

const requestFields = z.object({
  department: z.string().trim().min(1, 'واحد را انتخاب کنید.').max(100),
  jobTitle: z.string().trim().min(1, 'شغل مورد نیاز را بنویسید.').max(JOB_TITLE_MAX),
  headcount: z.number({ error: 'تعداد نیروی مورد نیاز را بنویسید.' }).int().min(1).max(HEADCOUNT_MAX),
  jobNotes: z.string().trim().max(TEXT_MAX).optional().default(''),
  reason: z.string().trim().min(1, 'علت درخواست نیرو را بنویسید.').max(TEXT_MAX),
  origin: z.enum(ORIGINS.map((o) => o.id) as ['unit', 'committee']).optional().default('unit'),
  proposedGrade: z.union([z.literal(1), z.literal(2)], { error: 'ردهٔ پیشنهادی را انتخاب کنید.' }),
});

const resubmitSchema = requestFields.extend({ comment: z.string().trim().max(COMMENT_MAX).optional().default('') });

const decisionSchema = z.object({
  decision: z.enum(DECISIONS),
  comment: z.string().trim().max(COMMENT_MAX).optional().default(''),
  grade: z.union([z.literal(1), z.literal(2)]).optional(),
});

const reasonSchema = z.object({ comment: z.string().trim().min(1, 'علت را بنویسید.').max(COMMENT_MAX) });

const idList = z.array(z.string().min(1).max(100)).max(APPROVERS_MAX);
const settingsSchema = z.object({
  deputies: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(60),
        title: z.string().trim().min(1, 'نام معاونت را بنویسید.').max(DEPUTY_TITLE_MAX),
        personId: z.string().min(1).max(100).nullable(),
        departments: z.array(z.string().trim().min(1).max(100)).max(100),
      }),
    )
    .max(DEPUTIES_MAX),
  hrApproverIds: idList,
  finalApproverIds: idList,
  finalRule: z.enum(['any', 'all']),
  sources: z.array(z.string().trim().min(1).max(SOURCE_MAX)).max(SOURCES_MAX).optional(),
  committees: z
    .object(
      Object.fromEntries(
        COMMITTEES.map((c) => [
          c.id,
          z.object({ chairId: z.string().min(1).max(100).nullable(), secretaryId: z.string().min(1).max(100).nullable(), memberIds: z.array(z.string().min(1).max(100)).max(COMMITTEE_MEMBERS_MAX) }),
        ]),
      ) as Record<CommitteeId, z.ZodObject<{ chairId: z.ZodNullable<z.ZodString>; secretaryId: z.ZodNullable<z.ZodString>; memberIds: z.ZodArray<z.ZodString> }>>,
    )
    .optional(),
  retentionYears: z.number().int().min(RETENTION_YEARS_MIN).max(RETENTION_YEARS_MAX).optional(),
  publicUrl: z.union([z.literal(''), z.string().trim().url('آدرس اینترنتی پرتال را کامل بنویسید، مثل https://portal.example.com').max(200).refine((u) => /^https?:\/\//.test(u), 'آدرس باید با https:// شروع شود.')]).optional(),
  linkDays: z.number().int().min(1).max(LINK_DAYS_MAX).optional(),
  itPersonId: z.string().min(1).max(100).nullable().optional(),
  onboardingTemplate: z
    .array(
      z.object({
        title: z.string().trim().min(1, 'عنوان هر آیتم الگو را بنویسید.').max(ITEM_TITLE_MAX),
        details: z.string().trim().max(ITEM_DETAILS_MAX).optional().default(''),
        phase: z.string().refine(isPhase, 'زمان آیتم الگو درست نیست.'),
        responsible: z.enum(RESPONSIBLES.map((r) => r.id) as [Responsible, ...Responsible[]]),
        gradeOneOnly: z.boolean().optional(),
      }),
    )
    .max(ITEMS_MAX)
    .optional(),
});

/** Whether the person sees «جذب و استخدام» at all, what waits on them and what they may start. */
recruitmentRouter.get(
  '/recruitment/summary',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const access = await accessOf(viewer);
    const departments = await requestableDepartments(access);
    const people = await activePeople();
    const open = await db.select().from(staffingRequests).where(inArray(staffingRequests.status, OPEN_STATUSES));
    const mine = await interviewsOf(viewer.id);
    const reviews = await reviewsFor(viewer.id, access.settings);
    const waiting =
      open.filter((r) => waitingOn(access.settings, people, r).includes(viewer.id)).length +
      (await reviewsWaiting(access)) +
      (await decisionsWaiting(access)) +
      mine.due +
      (await plansWaiting(access, people)) +
      (await minutesWaiting(access)) +
      (await onboardingWaiting(access)) +
      reviews.waiting;
    // Interviewers (a specialist, the psychologist from outside) see the candidates they interview.
    let canSee = access.seesAll || access.committees.length > 0 || access.headed.length > 0 || access.deputyOf.length > 0 || waiting > 0 || mine.count > 0;
    if (!canSee) {
      const [own] = await db.select({ id: staffingRequests.id }).from(staffingRequests).where(eq(staffingRequests.requesterId, viewer.id)).limit(1);
      canSee = Boolean(own);
    }
    res.json({
      canSee,
      canManage: access.manage,
      canCreate: departments.length > 0,
      waiting,
      interviews: mine.count,
      // The committees' minutes: their members and those who see every post.
      committees: access.seesAll || access.committees.length > 0,
      // The F-HR-024 tracker: everyone who reads posts beyond their own requests.
      tracker: access.seesAll || access.committees.length > 0 || access.headed.length > 0 || access.deputyOf.length > 0,
      // Phase 3: the onboarding plans, for HR, the CEO and the units' heads and deputies.
      onboarding: access.seesAll || access.headed.length > 0 || access.deputyOf.length > 0 || reviews.planIds.length > 0,
    });
  }),
);

/** The requests this person may read, the ones waiting on them first. */
recruitmentRouter.get(
  '/recruitment/requests',
  route(async (req, res) => {
    const access = await accessOf(currentUser(req));
    const people = await activePeople();
    const rows = await db.select().from(staffingRequests).orderBy(sql`${staffingRequests.createdAt} desc`);
    const visible = rows.filter((r) => seesRequest(access, r)).map((r) => serialize(r, access, people));
    res.json({ requests: visible, departments: await requestableDepartments(access), canManage: access.manage });
  }),
);

recruitmentRouter.get(
  '/recruitment/requests/:id',
  route(async (req, res) => {
    const access = await accessOf(currentUser(req));
    const r = await visibleRequest(access, req.params.id);
    const people = await activePeople();
    const events = await db
      .select()
      .from(recruitmentEvents)
      .where(and(eq(recruitmentEvents.recordType, RECORD), eq(recruitmentEvents.recordId, r.id)))
      .orderBy(asc(recruitmentEvents.createdAt), asc(recruitmentEvents.id));
    res.json({
      ...serialize(r, access, people),
      events: events.map((e) => ({
        id: e.id,
        step: e.step,
        action: e.action,
        actorId: e.actorId,
        actorName: e.actorName,
        actorPosition: e.actorPosition,
        comment: e.comment,
        grade: e.grade,
        at: e.createdAt.toISOString(),
      })),
      can: allowed(access, people, r),
    });
  }),
);

async function nextNumber(year: string) {
  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(staffingRequests)
    .where(like(staffingRequests.number, `${year}/%`));
  return requestNumber(year, count + 1);
}

/** A unit head (or deputy, or recruitment's manager) sends a new request; it goes straight into its chain. */
recruitmentRouter.post(
  '/recruitment/requests',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const input = parse(requestFields, req.body);
    const access = await accessOf(viewer);
    if (!(await requestableDepartments(access)).includes(input.department)) {
      throw new HttpError(403, 'فقط مسئول همین واحد، معاون آن یا مدیر جذب می‌تواند برای این واحد درخواست نیرو بفرستد.');
    }
    const people = await activePeople();
    requireApprovers(access.settings, people, input.department);
    const now = new Date();
    const year = toJalali(now, 'jYYYY');
    let created: RequestRow | undefined;
    // Two requests sent in the same moment could take the same number; the second simply takes the next.
    for (let attempt = 0; attempt < 5 && !created; attempt++) {
      try {
        [created] = await db
          .insert(staffingRequests)
          .values({
            id: newId('staffreq'),
            number: await nextNumber(year),
            department: input.department,
            requesterId: viewer.id,
            requesterName: fullName(viewer),
            requestDate: toJalali(now),
            jobTitle: input.jobTitle,
            headcount: input.headcount,
            jobNotes: input.jobNotes,
            reason: input.reason,
            origin: input.origin,
            proposedGrade: input.proposedGrade,
            steps: approvalChain(access.settings, input.department),
            stepIndex: 0,
            formCode: STAFFING_FORM.code,
            formRevision: STAFFING_FORM.revision,
          })
          .returning();
      } catch (err) {
        const code = (err as { code?: string }).code ?? (err as { cause?: { code?: string } }).cause?.code;
        if (code !== '23505') throw err;
      }
    }
    if (!created) throw new HttpError(409, 'ثبت درخواست همین حالا ممکن نشد. دوباره بفرستید.');
    const moved = await enterStep(created, 0, viewer, access.settings, people, { status: 'pending', stepIndex: 0 }, {}, { action: 'submitted' });
    await announce(moved, viewer, access.settings, people);
    broadcastChange('recruitment');
    res.status(201).json(serialize(moved, access, people));
  }),
);

/** A returned request, corrected and sent again from the first step (the chain as the settings say now). */
recruitmentRouter.put(
  '/recruitment/requests/:id',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const input = parse(resubmitSchema, req.body);
    const access = await accessOf(viewer);
    const r = await visibleRequest(access, req.params.id);
    const people = await activePeople();
    if (!allowed(access, people, r).edit) throw new HttpError(400, 'فقط درخواستی که برای اصلاح برگشته است ویرایش و دوباره فرستاده می‌شود.');
    if (input.department !== r.department && !(await requestableDepartments(access)).includes(input.department)) {
      throw new HttpError(403, 'برای این واحد نمی‌توانید درخواست نیرو بفرستید.');
    }
    requireApprovers(access.settings, people, input.department);
    const { comment, ...fields } = input;
    const base = { ...r, ...fields, steps: approvalChain(access.settings, input.department), grade: null };
    const moved = await enterStep(
      base,
      0,
      viewer,
      access.settings,
      people,
      { status: 'returned', stepIndex: r.stepIndex },
      { ...fields, steps: base.steps, grade: null },
      { action: 'resubmitted', comment },
    );
    await announce(moved, viewer, access.settings, people);
    broadcastChange('recruitment');
    res.json(serialize(moved, access, people));
  }),
);

/** An approver's decision on the step that waits on them: approve, reject, or return for correction. */
recruitmentRouter.post(
  '/recruitment/requests/:id/decision',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const input = parse(decisionSchema, req.body);
    const access = await accessOf(viewer);
    const r = await visibleRequest(access, req.params.id);
    const people = await activePeople();
    const step = currentStep(r);
    if (!step || !allowed(access, people, r).decide) throw new HttpError(403, 'این درخواست الان منتظر تصمیم شما نیست.');
    if (input.decision !== 'approve' && !input.comment) {
      throw new HttpError(400, input.decision === 'reject' ? 'علت رد را بنویسید.' : 'بنویسید چه چیزی باید اصلاح شود.');
    }
    const expected = and(eq(staffingRequests.id, r.id), eq(staffingRequests.status, 'pending'), eq(staffingRequests.stepIndex, r.stepIndex));
    const now = new Date();
    let updated: RequestRow;

    if (input.decision === 'approve') {
      const grade = step === 'hr' ? (input.grade ?? r.proposedGrade) : null;
      const approvers = approversOf(access.settings, people, r, step);
      const approvedBy = [...new Set([...r.stepApprovedBy, viewer.id])];
      const complete = stepRule(access.settings, step) === 'any' || approvers.every((id) => approvedBy.includes(id));
      const lead = { action: 'approved' as const, step, comment: input.comment, grade };
      if (complete) {
        updated = await enterStep(r, r.stepIndex + 1, viewer, access.settings, people, { status: 'pending', stepIndex: r.stepIndex }, grade ? { grade } : {}, lead);
        await announce(updated, viewer, access.settings, people);
      } else {
        const [row] = await db.update(staffingRequests).set({ stepApprovedBy: approvedBy, updatedAt: now }).where(expected).returning();
        if (!row) throw new HttpError(409, 'وضعیت این درخواست همین حالا عوض شد. صفحه را تازه کنید.');
        updated = row;
        await addEvent(updated, viewer, 'approved', lead);
      }
    } else {
      const status = input.decision === 'reject' ? 'rejected' : 'returned';
      const [row] = await db.update(staffingRequests).set({ status, stepApprovedBy: [], updatedAt: now }).where(expected).returning();
      if (!row) throw new HttpError(409, 'وضعیت این درخواست همین حالا عوض شد. صفحه را تازه کنید.');
      updated = row;
      await addEvent(updated, viewer, status, { step, comment: input.comment });
      await tell(
        [r.requesterId],
        r,
        status === 'rejected' ? `درخواست نیرو رد شد: ${shorten(r.jobTitle)}` : `درخواست نیرو برای اصلاح برگشت: ${shorten(r.jobTitle)}`,
        `${fullName(viewer)} (${STEP_SIGNERS[step]}): «${shorten(input.comment, 200)}»`,
        viewer.id,
      );
    }
    broadcastChange('recruitment');
    res.json(serialize(updated, access, people));
  }),
);

/** The requester withdraws a request still in its chain; recruitment's manager can also cancel an open post. */
recruitmentRouter.post(
  '/recruitment/requests/:id/cancel',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const { comment } = parse(reasonSchema, req.body);
    const access = await accessOf(viewer);
    const r = await visibleRequest(access, req.params.id);
    const people = await activePeople();
    if (!allowed(access, people, r).cancel) throw new HttpError(403, 'این درخواست را نمی‌توانید لغو کنید.');
    const waiting = waitingOn(access.settings, people, r);
    const [row] = await db
      .update(staffingRequests)
      .set({ status: 'cancelled', updatedAt: new Date() })
      .where(and(eq(staffingRequests.id, r.id), eq(staffingRequests.status, r.status)))
      .returning();
    if (!row) throw new HttpError(409, 'وضعیت این درخواست همین حالا عوض شد. صفحه را تازه کنید.');
    await addEvent(row, viewer, 'cancelled', { comment });
    await tell([r.requesterId, ...waiting], r, `درخواست نیرو لغو شد: ${shorten(r.jobTitle)}`, `${fullName(viewer)}: «${shorten(comment, 200)}»`, viewer.id);
    broadcastChange('recruitment');
    res.json(serialize(row, access, people));
  }),
);

/** Recruitment's manager closes an approved post by hand (later phases close it when someone is hired). */
recruitmentRouter.post(
  '/recruitment/requests/:id/close',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const { comment } = parse(reasonSchema, req.body);
    const access = await accessOf(viewer);
    const r = await visibleRequest(access, req.params.id);
    const people = await activePeople();
    if (!allowed(access, people, r).close) throw new HttpError(403, 'فقط پستِ تأییدشده را مدیر جذب می‌بندد.');
    const [row] = await db
      .update(staffingRequests)
      .set({ status: 'closed', updatedAt: new Date() })
      .where(and(eq(staffingRequests.id, r.id), eq(staffingRequests.status, 'approved')))
      .returning();
    if (!row) throw new HttpError(409, 'وضعیت این درخواست همین حالا عوض شد. صفحه را تازه کنید.');
    await addEvent(row, viewer, 'closed', { comment });
    await tell([r.requesterId], r, `پست بسته شد: ${shorten(r.jobTitle)}`, `${fullName(viewer)}: «${shorten(comment, 200)}»`, viewer.id);
    broadcastChange('recruitment');
    res.json(serialize(row, access, people));
  }),
);

/** The deputyships and approvers; read by everyone who works in this part, so the form can show the chain. */
recruitmentRouter.get(
  '/recruitment/settings',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const access = await accessOf(viewer);
    if (!access.manage && !access.seesAll && access.committees.length === 0 && access.headed.length === 0 && access.deputyOf.length === 0) {
      throw new HttpError(404, 'مسیر یافت نشد.');
    }
    res.json({ settings: access.settings, departments: (await ensureSettings()).departments, canManage: access.manage });
  }),
);

recruitmentRouter.put(
  '/recruitment/settings',
  route(async (req, res) => {
    const viewer = currentUser(req);
    if (!can(viewer, 'recruitment.manage')) throw new HttpError(403, 'فقط مدیر جذب و استخدام تنظیمات جذب را تغییر می‌دهد.');
    const input = parse(settingsSchema, req.body);
    const portal = await ensureSettings();
    const people = await activePeople();
    const seen = new Map<string, string>();
    for (const deputy of input.deputies) {
      if (deputy.personId && !people.has(deputy.personId)) throw new HttpError(400, `معاون «${deputy.title}» باید همکار فعال با حساب پرتال باشد.`);
      for (const department of deputy.departments) {
        if (!portal.departments.includes(department)) throw new HttpError(400, `واحد «${department}» در فهرست واحدهای پرتال نیست.`);
        const other = seen.get(department);
        if (other) throw new HttpError(400, `واحد «${department}» هم زیر «${other}» است و هم زیر «${deputy.title}». هر واحد فقط زیر یک معاونت است.`);
        seen.set(department, deputy.title);
      }
    }
    if (new Set(input.deputies.map((d) => d.id)).size !== input.deputies.length) throw new HttpError(400, 'دو معاونت با یک شناسه ثبت شده است.');
    for (const id of [...input.hrApproverIds, ...input.finalApproverIds]) {
      if (!people.has(id)) throw new HttpError(400, 'تأییدکننده‌ها باید همکار فعال با حساب پرتال باشند.');
    }
    const previous = await loadRecruitmentSettings();
    const committees = input.committees
      ? (Object.fromEntries(
          COMMITTEES.map((c) => {
            const x = input.committees![c.id];
            return [c.id, { chairId: x.chairId, secretaryId: x.secretaryId, memberIds: [...new Set(x.memberIds)] }];
          }),
        ) as RecruitmentSettings['committees'])
      : previous.committees;
    for (const c of COMMITTEES) {
      for (const id of committeePeople(committees[c.id])) {
        if (!people.has(id)) throw new HttpError(400, `اعضای «${c.label}» باید همکار فعال با حساب پرتال باشند.`);
      }
    }
    const itPersonId = input.itPersonId !== undefined ? input.itPersonId : previous.itPersonId;
    if (itPersonId && !people.has(itPersonId)) throw new HttpError(400, 'مسئول انفورماتیک باید همکار فعال با حساب پرتال باشد.');
    const next: RecruitmentSettings = {
      deputies: input.deputies.map((d) => ({ ...d, departments: [...new Set(d.departments)] })),
      hrApproverIds: [...new Set(input.hrApproverIds)],
      finalApproverIds: [...new Set(input.finalApproverIds)],
      finalRule: input.finalRule,
      sources: input.sources?.length ? [...new Set(input.sources)] : previous.sources,
      committees,
      retentionYears: input.retentionYears ?? previous.retentionYears,
      publicUrl: input.publicUrl !== undefined ? input.publicUrl.replace(/\/+$/, '') : previous.publicUrl,
      linkDays: input.linkDays ?? previous.linkDays,
      itPersonId,
      onboardingTemplate: input.onboardingTemplate
        ? input.onboardingTemplate.map((t) => ({ title: t.title, details: t.details, phase: t.phase as Phase, responsible: t.responsible, ...(t.gradeOneOnly ? { gradeOneOnly: true } : {}) }))
        : previous.onboardingTemplate,
    };
    await db.update(settings).set({ recruitment: next }).where(eq(settings.id, 'global'));
    await saveOrgStructure({ deputies: next.deputies, hrManagerIds: next.hrApproverIds, ceoIds: next.finalApproverIds });
    broadcastChange('hr');
    const names = (ids: string[]) => ids.map((id) => fullName(people.get(id)!)).join('، ') || 'هیچ‌کس';
    await audit(viewer, {
      action: 'update',
      entity: 'settings',
      title: 'تنظیمات جذب و استخدام',
      detail: [
        ...next.deputies.map((d) => `${d.title}: ${d.personId ? fullName(people.get(d.personId)!) : 'بدون معاون'} (${d.departments.join('، ') || 'بدون واحد'})`),
        `مدیر منابع انسانی: ${names(next.hrApproverIds)}`,
        `تأیید نهایی: ${names(next.finalApproverIds)} (${next.finalRule === 'all' ? 'همه' : 'یکی کافی است'})`,
        `منابع رزومه: ${next.sources.join('، ')}`,
        ...COMMITTEES.map((c) => `${c.label}: رئیس ${next.committees[c.id].chairId ? fullName(people.get(next.committees[c.id].chairId!)!) : 'تعیین نشده'}، دبیر ${next.committees[c.id].secretaryId ? fullName(people.get(next.committees[c.id].secretaryId!)!) : 'تعیین نشده'}، اعضا ${names(next.committees[c.id].memberIds)}`),
        `نگهداری اطلاعات متقاضیان: ${next.retentionYears} سال`,
        `آدرس اینترنتی برای لینک متقاضی: ${next.publicUrl || 'تعیین نشده'} (اعتبار ${next.linkDays} روز)`,
        `مسئول انفورماتیک جامعه‌پذیری: ${next.itPersonId ? fullName(people.get(next.itPersonId)!) : 'تعیین نشده'}`,
        `الگوی جامعه‌پذیری: ${next.onboardingTemplate.length} آیتم`,
      ].join(' | '),
    });
    broadcastChange('recruitment');
    res.json({ settings: next, departments: portal.departments, canManage: true });
  }),
);

/**
 * On a working morning, approvers are reminded of a request that has waited on them for
 * REMIND_AFTER_WORKDAYS working days, and again every as many days after. Returns how many were reminded.
 */
export async function processRecruitmentReminders(now = new Date()) {
  if (now.getHours() < REMIND_HOUR) return 0;
  const pending = await db.select().from(staffingRequests).where(eq(staffingRequests.status, 'pending'));
  if (pending.length === 0 || (await isDayOff(now))) return 0;
  const recruitment = await loadRecruitmentSettings();
  const people = await activePeople();
  const cache = new Map<string, boolean>();
  let reminded = 0;
  for (const r of pending) {
    const since = r.remindedAt ?? r.stepSince;
    if ((await workdaysBetween(since, now, cache)) < REMIND_AFTER_WORKDAYS) continue;
    const [claimed] = await db
      .update(staffingRequests)
      .set({ remindedAt: now })
      .where(and(eq(staffingRequests.id, r.id), eq(staffingRequests.stepIndex, r.stepIndex), eq(staffingRequests.status, 'pending')))
      .returning({ id: staffingRequests.id });
    if (!claimed) continue;
    const days = await workdaysBetween(r.stepSince, now, cache);
    await tell(
      waitingOn(recruitment, people, r),
      r,
      `یادآوری: درخواست نیرو منتظر تأیید شما است`,
      `درخواست ${titleOf(r)} ${toPersianDigits(days)} روز کاری است منتظر تصمیم شما است.`,
      undefined,
      true,
    );
    reminded++;
  }
  return reminded;
}
