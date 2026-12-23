import { and, arrayContains, asc, eq, inArray, like, ne, sql } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { toJalali, toPersianDigits } from '../../shared/jalali.js';
import {
  APPROVERS_MAX,
  COMMENT_MAX,
  DECISIONS,
  DEPUTIES_MAX,
  DEPUTY_TITLE_MAX,
  type EventAction,
  type Grade,
  gradeLabel,
  HEADCOUNT_MAX,
  JOB_TITLE_MAX,
  OPEN_STATUSES,
  originLabel,
  ORIGINS,
  committeePeople,
  type RecruitmentSettings,
  recruitmentSettings,
  REMIND_AFTER_WORKDAYS,
  REMIND_DAYS_MAX,
  REMIND_HOUR,
  requestNumber,
  requestNumberLabel,
  TEXT_MAX,
} from '../../shared/recruitment.js';
import { inPilotGroup } from '../../shared/features.js';
import { type CaseFormDef, stepApplies, stepDef } from '../../shared/hrCases.js';
import { SOURCE_MAX, SOURCES_MAX } from '../../shared/candidates.js';
import { COMMITTEE_MEMBERS_MAX, COMMITTEES, type CommitteeId, RETENTION_YEARS_MAX, RETENTION_YEARS_MIN } from '../../shared/hiring.js';
import { LINK_DAYS_MAX } from '../../shared/orgResume.js';
import { isPhase, ITEM_DETAILS_MAX, ITEM_TITLE_MAX, ITEMS_MAX, type Phase, type Responsible, RESPONSIBLES } from '../../shared/onboarding.js';
import { audit } from '../audit.js';
import { can, type SessionUser } from '../auth.js';
import { isDayOff } from '../dayWeek.js';
import { db } from '../db/index.js';
import { applications, interviewResults, interviews, onboardingPlans, recruitmentEvents, settings, staffingRequests } from '../db/schema.js';
import { broadcastChange } from '../events.js';
import { featureConfig } from '../features.js';
import { HttpError, currentUser, newId, parse, route } from '../http.js';
import { createNotifications } from '../notify.js';
import { activePeople, type People, person, shorten, workdaysBetween } from '../people.js';
import {
  currentDef,
  type Engine,
  loadEngine,
  missingSigner,
  nextStep,
  type OnItsWay,
  partsOf,
  passesItself,
  signerName,
  signParts,
  signsFor,
  standingFor,
  standsFor,
  stepSigners,
  stepsFor,
  waitingOn as engineWaitsOn,
  withStanding,
  withSubstitutes,
} from '../processEngine.js';
import type { FormBook } from '../processForms.js';
import { reviewPlansOf } from '../probationOpen.js';
import { unitHeads, unitReviewers, waitingItems, waitsOn } from '../recruitmentWaiting.js';
import { fullName } from '../serializers.js';
import { ensureSettings } from '../settings.js';
import { loadOrg, saveHolders } from '../org.js';
import { saveOrgStructure, structureOf } from '../orgStructure.js';

// «جذب و استخدام», phase 1: the staffing request (F-HR-010). Only managers and the people of a request
// see this part: unit heads (their own units), deputies (the units under them), the approvers named in
// the recruitment settings, and holders of «مدیریت جذب و استخدام» or «کارشناس جذب». Every rule is
// checked here; the pages only show what these answers allow.

export const recruitmentRouter = Router();

// The other parts of the portal take these from here.
export { activePeople, type People, person, shorten, workdaysBetween };

const RECORD = 'staffing_request';
/** The history of a post's hiring plan, kept under the post's own id. */
export const PLAN_RECORD = 'hiring_plan';
type RequestRow = typeof staffingRequests.$inferSelect;

/**
 * The recruitment settings. Whoever they name (the deputies, HR's manager, the CEO, the committees, who
 * prepares a newcomer's computer) comes from the organisation's roles (server/org.ts), which
 * «اداری و منابع انسانی» shares.
 */
export async function loadRecruitmentSettings(): Promise<RecruitmentSettings> {
  const [[row], org] = await Promise.all([db.select({ recruitment: settings.recruitment }).from(settings).where(eq(settings.id, 'global')), loadOrg()]);
  const structure = structureOf(org);
  const committee = (id: CommitteeId): RecruitmentSettings['committees'][CommitteeId] => ({
    chairId: org.holders(`${id}-chair`)[0] ?? null,
    secretaryId: org.holders(`${id}-secretary`)[0] ?? null,
    memberIds: org.holders(`${id}-member`),
  });
  return {
    ...recruitmentSettings(row?.recruitment),
    deputies: structure.deputies,
    hrApproverIds: structure.hrManagerIds,
    finalApproverIds: structure.ceoIds,
    committees: { technical: committee('technical'), high: committee('high') },
    itPersonId: org.holders('onboarding-it')[0] ?? null,
  };
}

/**
 * The process engine for the staffing request. Whether the CEO and the deputy CEO both sign its final step is
 * a setting of recruitment («یکی کافی است» or «همه»), not of the form.
 */
interface StaffingEngine extends Engine {
  book: FormBook;
}
export async function staffingEngine(recruitment: RecruitmentSettings, now = new Date()): Promise<StaffingEngine> {
  const { forms: book, ...engine } = await loadEngine(now);
  const everyone = recruitment.finalRule === 'all' || undefined;
  const of = (c: Parameters<FormBook['of']>[0]): CaseFormDef => {
    const def = book.of(c);
    return { ...def, steps: def.steps.map((s) => (s.key === 'final' && !s.parts ? { ...s, everyone } : s)) };
  };
  return { ...engine, book, forms: { roles: book.roles, of } };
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
  /** The staffing request's path and its people (server/processEngine.ts). */
  engine: StaffingEngine;
  /** In the pilot group: sends on a version of the form in pilot. */
  pilot: boolean;
  /** The HR committees this person sits on (chair, secretary or member); they read every post too. */
  committees: CommitteeId[];
  /** What this person reads only while standing in for someone today: posts, onboarding plans and minutes. */
  covering: { requests: Set<string>; onboarding: Set<string>; minutes: Set<string> };
}

export async function accessOf(viewer: SessionUser): Promise<Access> {
  const recruitment = await loadRecruitmentSettings();
  const [org, engine, features] = await Promise.all([
    loadOrg(),
    staffingEngine(recruitment),
    featureConfig(),
  ]);
  const manage = can(viewer, 'recruitment.manage');
  return {
    viewer,
    settings: recruitment,
    headed: org.headedBy(viewer.id),
    deputyOf: recruitment.deputies.filter((d) => d.personId === viewer.id).flatMap((d) => d.departments),
    manage,
    engine,
    pilot: inPilotGroup(features, viewer),
    seesAll:
      manage ||
      can(viewer, 'recruitment.view') ||
      recruitment.hrApproverIds.includes(viewer.id) ||
      recruitment.finalApproverIds.includes(viewer.id),
    committees: COMMITTEES.map((c) => c.id).filter((id) => committeePeople(recruitment.committees[id]).includes(viewer.id)),
    covering: await coveringOf(viewer.id, recruitment, engine),
  };
}

/** Whether this person acts on an approval of these people: their own, or as the substitute of one away today. */
export const signs = (access: Pick<Access, 'viewer' | 'engine'>, holders: (string | null | undefined)[]) => signsFor(access.engine, access.viewer.id, holders).length > 0;

/** The people of an approval and their substitutes, each substitute with whose place they take. */
export const namedWaiting = (access: Pick<Access, 'engine'>, people: People, holders: (string | null | undefined)[]) =>
  withSubstitutes(access.engine, holders).map((id) => {
    const away = signsFor(access.engine, id, holders);
    return { ...person(people, id)!, ...(away.includes(id) ? {} : { for: away.map((x) => person(people, x)?.name ?? '').join('، ') }) };
  });

/** Whose place this person takes in an approval; empty when it is their own, or not theirs at all. */
export function placeOf(access: Access, people: People, holders: (string | null | undefined)[]) {
  const away = signsFor(access.engine, access.viewer.id, holders);
  return away.includes(access.viewer.id) ? '' : away.map((id) => person(people, id)?.name ?? '').join('، ');
}

/** A signature's name on paper and on the page: «… (به جانشینی از …)» for a substitute's. */
export const signedAs = (actor: SessionUser, note: string) => (note ? `${fullName(actor)} (${note})` : fullName(actor));

/**
 * What waits on this person only as someone's substitute today. They read it for as long as it does, as the
 * one they stand in for would; candidates' contact details and the psychologist's result stay closed to them.
 */
async function coveringOf(viewerId: string, recruitment: RecruitmentSettings, engine: Engine): Promise<Access['covering']> {
  const covering: Access['covering'] = { requests: new Set(), onboarding: new Set(), minutes: new Set() };
  if (![...engine.substitutes.values()].includes(viewerId)) return covering;
  for (const w of await waitingItems(recruitment)) {
    if (w.holders.includes(viewerId) || !waitsOn(engine, w).includes(viewerId)) continue;
    if (w.kind === 'minutes') covering.minutes.add(w.id);
    else if (w.request) covering.requests.add(w.request.id);
    else covering.onboarding.add(w.id);
  }
  return covering;
}

/**
 * The units whose resumes this person reviews after HR accepted them: the units they head, the units under
 * their deputyship that have no head, and those of a manager they stand in for today.
 */
export async function reviewDepartments(access: Access) {
  const heads = await unitHeads();
  const units = new Set([...heads.keys(), ...access.settings.deputies.flatMap((d) => d.departments)]);
  return [...units].filter((d) => signs(access, unitReviewers(heads, access.settings, d)));
}

/** HR's drafts of onboarding plans, and those the CEO sent back. */
export async function draftsWaiting(access: Access) {
  if (!can(access.viewer, 'recruitment.manage') && !can(access.viewer, 'recruitment.view')) return 0;
  const rows = await db.select({ id: onboardingPlans.id }).from(onboardingPlans).where(inArray(onboardingPlans.status, ['draft', 'returned']));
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
  access.seesAll || access.committees.length > 0 || r.requesterId === access.viewer.id || access.headed.includes(r.department) || access.deputyOf.includes(r.department) || access.covering.requests.has(r.id);

export type Placed = Omit<OnItsWay, 'form'> & { form: 'staffing' };

export type PathRow = Pick<
  RequestRow,
  'formVersion' | 'department' | 'requesterId' | 'headcount' | 'grade' | 'proposedGrade' | 'origin' | 'status' | 'steps' | 'stepIndex' | 'stepApprovedBy' | 'signatures'
>;
/** Where a request stands before it is sent. */
const UNSENT = { status: 'pending', grade: null, steps: [], stepIndex: 0, stepApprovedBy: [], signatures: {} } satisfies Partial<PathRow>;

/** A request as the engine reads it. */
export function shapeOf(r: PathRow): Placed {
  // Who approved the last step before v3.38.0, where every approver must.
  const before = Object.fromEntries(r.stepApprovedBy.map((id) => [id, { id, name: '', position: '', at: '', comment: '' }]));
  return {
    form: 'staffing',
    formVersion: r.formVersion,
    department: r.department,
    subjectId: null,
    requesterId: r.requesterId,
    data: { headcount: r.headcount, grade: gradeLabel(r.grade ?? r.proposedGrade), origin: originLabel(r.origin) },
    status: r.status,
    steps: r.steps,
    stepIndex: r.stepIndex,
    signatures: { ...before, ...r.signatures },
  };
}

const currentStep = (access: Pick<Access, 'engine'>, r: RequestRow) => currentDef(access.engine, shapeOf(r));

/** Who the request waits on now: those of its step who have not approved it yet, or its requester. */
export const waitingOn = (access: Pick<Access, 'engine'>, r: RequestRow) => engineWaitsOn(access.engine, shapeOf(r));

export function serialize(r: RequestRow, access: Access, people: People, now = new Date()) {
  const { engine } = access;
  const shape = shapeOf(r);
  const def = engine.forms.of(shape);
  const step = currentStep(access, r);
  const waiting = waitingOn(access, r);
  const through = r.status === 'approved' || r.status === 'closed';
  // A substitute is named with whose place they take.
  const waits = (id: string) => {
    const p = person(people, id);
    const away = p && step ? standsFor(engine, id, shape, step.parts ? step.parts.flatMap((x) => x.who) : step.who) : [];
    return p && away.length ? { ...p, for: away.map((x) => person(people, x)?.name ?? '').join('، ') } : p;
  };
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
    steps: r.steps.map((key, i) => {
      const s = stepDef(def, key)!;
      const parts = partsOf(engine, shape, s);
      return {
        step: key,
        label: s.label,
        signer: s.signer,
        hint: s.hint ?? '',
        approveLabel: s.approveLabel ?? '',
        state: !stepApplies(def, s, shape.data) ? 'skipped' : through || i < r.stepIndex ? 'done' : i === r.stepIndex && r.status === 'pending' ? 'current' : 'later',
        approvers: [...new Set(parts ? parts.flatMap((p) => p.signers) : stepSigners(engine, shape, s))].map((id) => person(people, id)!),
        rule: parts ? 'all' : 'any',
        approvedBy: i === r.stepIndex ? Object.keys(shape.signatures) : [],
      };
    }),
    /** Every step of the form for the printed sheet, those this unit has nobody for included. */
    formSteps: def.steps.map((s) => ({ step: s.key, label: s.label, signer: s.signer, present: r.steps.includes(s.key) })),
    currentStep: step?.key ?? null,
    currentSigner: step?.signer ?? null,
    stepSince: r.stepSince.toISOString(),
    waitingOn: waiting.map(waits).filter(Boolean),
    waitingOnMe: waiting.includes(access.viewer.id),
    // A step nobody can act on (no approver set, or they left) is shown so it is fixed in the settings.
    stuck: r.status === 'pending' && waiting.length === 0,
    daysWaiting: Math.floor((now.getTime() - r.stepSince.getTime()) / 86_400_000),
    formCode: r.formCode,
    formRevision: r.formRevision,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

/** What the viewer may do with a request, beyond reading it. */
function allowed(access: Access, r: RequestRow) {
  const mine = r.requesterId === access.viewer.id;
  const step = currentStep(access, r);
  const decide = Boolean(step) && waitingOn(access, r).includes(access.viewer.id);
  return {
    decide,
    decisions: decide ? step!.decisions : [],
    setGrade: step?.sets === 'grade',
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
  // Whoever a step is with reads it for as long as it waits on them (a substitute, a role of the form's own).
  if (seesRequest(access, r) || waitingOn(access, r).includes(access.viewer.id)) return r;
  // Someone who once acted on it (e.g. a deputy since replaced) keeps reading what they signed.
  const [acted] = await db
    .select({ id: recruitmentEvents.id })
    .from(recruitmentEvents)
    .where(and(inArray(recruitmentEvents.recordType, [RECORD, PLAN_RECORD]), eq(recruitmentEvents.recordId, id), eq(recruitmentEvents.actorId, access.viewer.id)))
    .limit(1);
  if (!acted) throw new HttpError(404, 'این درخواست پیدا نشد.');
  return r;
}

async function addEvent(r: Pick<RequestRow, 'id'>, actor: SessionUser, action: EventAction, extra: { step?: string | null; comment?: string; grade?: Grade | null } = {}) {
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
  access: Access,
  r: RequestRow,
  index: number,
  actor: SessionUser,
  expected: { status: RequestRow['status']; stepIndex: number },
  extra: Partial<RequestRow> = {},
  /** The event that moved it (an approval, a resubmission), written before the steps signed with it. */
  lead?: { action: EventAction; step?: string | null; comment?: string; grade?: Grade | null },
) {
  const next = { ...r, ...extra, stepApprovedBy: [], signatures: {} };
  const { index: i, done, passed, signatures } = nextStep(access.engine, shapeOf(next), index, actor);
  // What the requester's sending signed; where every approver must sign, theirs is one of them.
  const auto = [...passed.filter((p) => p.how === 'self').map((p) => p.key), ...(Object.keys(signatures).length > 0 ? [next.steps[i]] : [])];
  const def = access.engine.forms.of(shapeOf(next));
  const setsGrade = (key: string) => stepDef(def, key)?.sets === 'grade';
  const now = new Date();
  const values: Partial<RequestRow> = {
    ...extra,
    status: done ? 'approved' : 'pending',
    stepIndex: i,
    signatures,
    stepApprovedBy: Object.values(signatures).map((s) => s.id),
    stepSince: now,
    remindedAt: null,
    updatedAt: now,
  };
  // HR settles the grade; where HR signed by sending the request, its grade is the one proposed.
  if (auto.some(setsGrade)) values.grade = next.proposedGrade;
  if (done) values.grade = values.grade ?? next.grade ?? next.proposedGrade;
  const [moved] = await db
    .update(staffingRequests)
    .set(values)
    .where(and(eq(staffingRequests.id, r.id), eq(staffingRequests.status, expected.status), eq(staffingRequests.stepIndex, expected.stepIndex)))
    .returning();
  if (!moved) throw new HttpError(409, 'وضعیت این درخواست همین حالا عوض شد. صفحه را تازه کنید.');
  if (lead) await addEvent(moved, actor, lead.action, lead);
  for (const step of auto) await addEvent(moved, actor, 'auto_approved', { step, grade: setsGrade(step) ? moved.proposedGrade : null });
  return moved;
}

/** Tells whoever the request now waits on, or everyone concerned once it is approved. */
async function announce(access: Access, r: RequestRow, actor: SessionUser) {
  if (r.status === 'approved') {
    await tell(
      [r.requesterId, ...access.settings.hrApproverIds],
      r,
      `درخواست نیرو تأیید شد: ${shorten(r.jobTitle)}`,
      `درخواست ${titleOf(r)} همهٔ تأییدها را گرفت و پست باز است.`,
      actor.id,
    );
    return;
  }
  if (!currentStep(access, r)) return;
  await tell(
    waitingOn(access, r),
    r,
    `درخواست نیرو منتظر تأیید شما: ${shorten(r.jobTitle)}`,
    `${r.requesterName} درخواست ${titleOf(r)} را فرستاده است. برای بررسی و تأیید، رد یا برگشت، «جذب و استخدام» را باز کنید.`,
    actor.id,
    true,
  );
}

/** Every step the request will need someone for has someone who can act on it before it is sent. */
function requireApprovers(access: Access, r: Parameters<typeof missingSigner>[1]) {
  const missing = missingSigner(access.engine, r);
  if (missing) throw new HttpError(400, `در تنظیمات جذب برای «${missing.name}» کسی تعیین نشده است. لطفاً به منابع انسانی خبر دهید.`);
}

/** The version of the form a new request is sent on; none while it is switched off in the form builder. */
const startable = (access: Access) => access.engine.book.startable('staffing', access.pilot);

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
  remindAfterDays: z.number().int().min(0).max(REMIND_DAYS_MAX).optional(),
});

/** Whether the person sees «جذب و استخدام» at all, what waits on them and what they may start. */
recruitmentRouter.get(
  '/recruitment/summary',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const access = await accessOf(viewer);
    const departments = await requestableDepartments(access);
    const open = await db.select().from(staffingRequests).where(inArray(staffingRequests.status, OPEN_STATUSES));
    const mine = await interviewsOf(viewer.id);
    const reviewing = await reviewPlansOf(viewer.id, access.settings, access.engine);
    const waiting =
      open.filter((r) => waitingOn(access, r).includes(viewer.id)).length +
      (await waitingItems(access.settings)).filter((w) => waitsOn(access.engine, w).includes(viewer.id)).length +
      mine.due +
      (await draftsWaiting(access));
    // Interviewers (a specialist, the psychologist from outside) see the candidates they interview.
    let canSee = access.seesAll || access.committees.length > 0 || access.headed.length > 0 || access.deputyOf.length > 0 || waiting > 0 || mine.count > 0;
    if (!canSee) {
      const [own] = await db.select({ id: staffingRequests.id }).from(staffingRequests).where(eq(staffingRequests.requesterId, viewer.id)).limit(1);
      canSee = Boolean(own);
    }
    res.json({
      canSee,
      canManage: access.manage,
      canCreate: departments.length > 0 && startable(access) !== null,
      waiting,
      interviews: mine.count,
      // The committees' minutes: their members and those who see every post.
      committees: access.seesAll || access.committees.length > 0 || access.covering.minutes.size > 0,
      // The F-HR-024 tracker: everyone who reads posts beyond their own requests.
      tracker: access.seesAll || access.committees.length > 0 || access.headed.length > 0 || access.deputyOf.length > 0,
      // Phase 3: the onboarding plans, for HR, the CEO and the units' heads and deputies.
      onboarding: access.seesAll || access.headed.length > 0 || access.deputyOf.length > 0 || access.covering.onboarding.size > 0 || reviewing.length > 0,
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
    const visible = rows.filter((r) => seesRequest(access, r) || waitingOn(access, r).includes(access.viewer.id)).map((r) => serialize(r, access, people));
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
        signer: signerName(access.engine, shapeOf(r), e.step),
        action: e.action,
        actorId: e.actorId,
        actorName: e.actorName,
        actorPosition: e.actorPosition,
        comment: e.comment,
        grade: e.grade,
        at: e.createdAt.toISOString(),
      })),
      can: allowed(access, r),
    });
  }),
);

/** Where a request of this unit would go, by name, before it is sent (or sent again, on its own version). */
recruitmentRouter.get(
  '/recruitment/preview',
  route(async (req, res) => {
    const access = await accessOf(currentUser(req));
    const q = parse(
      z.object({ id: z.string().max(100).optional(), department: z.string().min(1).max(100), grade: z.coerce.number().int().min(1).max(2).optional(), headcount: z.coerce.number().int().min(1).max(HEADCOUNT_MAX).optional(), origin: z.enum(['unit', 'committee']).optional() }),
      req.query,
    );
    const sent = q.id ? await visibleRequest(access, q.id) : null;
    const version = sent ? sent.formVersion : startable(access)?.version;
    if (version === undefined || (!sent && !(await requestableDepartments(access)).includes(q.department))) return void res.json({ steps: [] });
    const shape = shapeOf({
      ...UNSENT,
      department: q.department,
      requesterId: sent ? sent.requesterId : access.viewer.id,
      formVersion: version,
      headcount: q.headcount ?? 1,
      proposedGrade: q.grade === 1 ? 1 : 2,
      origin: q.origin ?? 'unit',
    });
    const def = access.engine.forms.of(shape);
    res.json({
      steps: stepsFor(access.engine, shape).flatMap((key) => {
        const s = stepDef(def, key)!;
        if (!stepApplies(def, s, shape.data)) return [];
        const parts = partsOf(access.engine, shape, s);
        const ids = parts ? [...new Set(parts.flatMap((p) => p.signers))] : stepSigners(access.engine, shape, s);
        return [{ step: key, signer: s.signer, approvers: ids.map((id) => person(access.engine.people, id)!), passes: passesItself(access.engine, shape, s) === 'self' }];
      }),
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
    const form = startable(access);
    if (!form) throw new HttpError(400, 'فرم درخواست نیرو فعلاً خاموش است و درخواست تازه نمی‌گیرد.');
    const unsent = shapeOf({ ...UNSENT, ...input, requesterId: viewer.id, formVersion: form.version });
    const steps = stepsFor(access.engine, unsent);
    requireApprovers(access, { ...unsent, steps });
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
            steps,
            stepIndex: 0,
            formVersion: form.version,
            formCode: form.def.code,
            formRevision: form.def.revision,
          })
          .returning();
      } catch (err) {
        const code = (err as { code?: string }).code ?? (err as { cause?: { code?: string } }).cause?.code;
        if (code !== '23505') throw err;
      }
    }
    if (!created) throw new HttpError(409, 'ثبت درخواست همین حالا ممکن نشد. دوباره بفرستید.');
    const moved = await enterStep(access, created, 0, viewer, { status: 'pending', stepIndex: 0 }, {}, { action: 'submitted' });
    await announce(access, moved, viewer);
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
    if (!allowed(access, r).edit) throw new HttpError(400, 'فقط درخواستی که برای اصلاح برگشته است ویرایش و دوباره فرستاده می‌شود.');
    if (input.department !== r.department && !(await requestableDepartments(access)).includes(input.department)) {
      throw new HttpError(403, 'برای این واحد نمی‌توانید درخواست نیرو بفرستید.');
    }
    const { comment, ...fields } = input;
    const base = { ...r, ...fields, grade: null };
    // The version it was first sent on, with the steps its unit has now.
    const steps = stepsFor(access.engine, shapeOf(base));
    requireApprovers(access, { ...shapeOf(base), steps });
    const moved = await enterStep(access, r, 0, viewer, { status: 'returned', stepIndex: r.stepIndex }, { ...fields, steps, grade: null }, { action: 'resubmitted', comment });
    await announce(access, moved, viewer);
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
    const step = currentStep(access, r);
    if (!step || !allowed(access, r).decide) throw new HttpError(403, 'این درخواست الان منتظر تصمیم شما نیست.');
    if (!step.decisions.includes(input.decision)) throw new HttpError(400, 'این تصمیم در این مرحله نیست.');
    if (input.decision !== 'approve' && !input.comment) {
      throw new HttpError(400, input.decision === 'reject' ? 'علت رد را بنویسید.' : 'بنویسید چه چیزی باید اصلاح شود.');
    }
    const expected = and(eq(staffingRequests.id, r.id), eq(staffingRequests.status, 'pending'), eq(staffingRequests.stepIndex, r.stepIndex));
    const now = new Date();
    let updated: RequestRow;

    const shape = shapeOf(r);
    const comment = withStanding(standingFor(access.engine, viewer.id, shape, step.who), input.comment);

    if (input.decision === 'approve') {
      const parts = partsOf(access.engine, shape, step);
      if (parts) {
        const mine = signParts(access.engine, shape, step, parts, viewer, input.comment);
        const add = Object.fromEntries(mine.map((p) => [p.key, p.signature]));
        const [row] = await db
          .update(staffingRequests)
          .set({
            signatures: sql`${staffingRequests.signatures} || ${JSON.stringify(add)}::jsonb`,
            stepApprovedBy: sql`array_append(${staffingRequests.stepApprovedBy}, ${viewer.id})`,
            updatedAt: now,
          })
          .where(expected)
          .returning();
        if (!row) throw new HttpError(409, 'وضعیت این درخواست همین حالا عوض شد. صفحه را تازه کنید.');
        updated = row;
        for (const p of mine) await addEvent(row, viewer, 'approved', { step: step.everyone ? step.key : `${step.key}:${p.key}`, comment: p.comment });
        const signed = shapeOf(row).signatures;
        if (parts.every((p) => signed[p.key])) {
          updated = await enterStep(access, row, row.stepIndex + 1, viewer, { status: 'pending', stepIndex: row.stepIndex });
          await announce(access, updated, viewer);
        }
      } else {
        const grade = step.sets === 'grade' ? (input.grade ?? r.proposedGrade) : null;
        updated = await enterStep(access, r, r.stepIndex + 1, viewer, { status: 'pending', stepIndex: r.stepIndex }, grade ? { grade } : {}, { action: 'approved', step: step.key, comment, grade });
        await announce(access, updated, viewer);
      }
    } else {
      const status = input.decision === 'reject' ? 'rejected' : 'returned';
      const [row] = await db.update(staffingRequests).set({ status, stepApprovedBy: [], signatures: {}, updatedAt: now }).where(expected).returning();
      if (!row) throw new HttpError(409, 'وضعیت این درخواست همین حالا عوض شد. صفحه را تازه کنید.');
      updated = row;
      await addEvent(updated, viewer, status, { step: step.key, comment });
      await tell(
        [r.requesterId],
        r,
        status === 'rejected' ? `درخواست نیرو رد شد: ${shorten(r.jobTitle)}` : `درخواست نیرو برای اصلاح برگشت: ${shorten(r.jobTitle)}`,
        `${fullName(viewer)} (${step.signer}): «${shorten(input.comment, 200)}»`,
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
    if (!allowed(access, r).cancel) throw new HttpError(403, 'این درخواست را نمی‌توانید لغو کنید.');
    const waiting = waitingOn(access, r);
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
    if (!allowed(access, r).close) throw new HttpError(403, 'فقط پستِ تأییدشده را مدیر جذب می‌بندد.');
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
      remindAfterDays: input.remindAfterDays ?? previous.remindAfterDays,
    };
    await saveOrgStructure(viewer, { deputies: next.deputies, hrManagerIds: next.hrApproverIds, ceoIds: next.finalApproverIds });
    const one = (id: string | null) => (id ? [id] : []);
    await saveHolders(viewer, {
      ...Object.fromEntries(
        COMMITTEES.flatMap(({ id }) => [
          [`${id}-chair`, one(next.committees[id].chairId)],
          [`${id}-secretary`, one(next.committees[id].secretaryId)],
          [`${id}-member`, next.committees[id].memberIds],
        ]),
      ),
      'onboarding-it': one(next.itPersonId),
    });
    // The people named live in the organisation's roles; the rest are this part's own settings.
    const { deputies: _deputies, hrApproverIds: _hr, finalApproverIds: _final, committees: _committees, itPersonId: _it, ...own } = next;
    await db.update(settings).set({ recruitment: own }).where(eq(settings.id, 'global'));
    broadcastChange('hr');
    broadcastChange('org');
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
        `یادآوری مرحله‌های پس از درخواست نیرو: ${next.remindAfterDays ? `هر ${next.remindAfterDays} روز کاری` : 'خاموش'}`,
      ].join(' | '),
    });
    broadcastChange('recruitment');
    res.json({ settings: await loadRecruitmentSettings(), departments: portal.departments, canManage: true });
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
  const access = { engine: await staffingEngine(await loadRecruitmentSettings(), now) };
  const cache = new Map<string, boolean>();
  let reminded = 0;
  for (const r of pending) {
    const since = r.remindedAt ?? r.stepSince;
    const after = access.engine.forms.of(shapeOf(r)).remindAfter ?? REMIND_AFTER_WORKDAYS;
    if (after === 0 || (await workdaysBetween(since, now, cache)) < after) continue;
    const [claimed] = await db
      .update(staffingRequests)
      .set({ remindedAt: now })
      .where(and(eq(staffingRequests.id, r.id), eq(staffingRequests.stepIndex, r.stepIndex), eq(staffingRequests.status, 'pending')))
      .returning({ id: staffingRequests.id });
    if (!claimed) continue;
    const days = await workdaysBetween(r.stepSince, now, cache);
    await tell(
      waitingOn(access, r),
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
