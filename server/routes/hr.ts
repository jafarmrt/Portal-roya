import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, like, or, type SQL, sql } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { isValidJalaliDate, jalaliToDate, toJalali, toPersianDigits } from '../../shared/jalali.js';
import {
  AMOUNT_MAX,
  type AdvanceData,
  type BatchStatus,
  balanceLabel,
  BULK_FORMS,
  COMMENT_MAX,
  type Delegation,
  DELEGATION_DAYS_MAX,
  delegationCurrent,
  DELEGATIONS_MAX,
  delegationsOf,
  batchLabel,
  FINISHED_PAGE,
  formatRial,
  HR_DECISIONS,
  HR_FORMS,
  type HrAction,
  type HrFormId,
  hrNumber,
  type HrSettings,
  hrSettings,
  type HrStatus,
  IDENTITY_FORMS,
  type OrgStructure,
  inProbation,
  isListDay,
  JALALI_MONTH_RE,
  LIST_DAY_MAX,
  LIST_DAYS_MAX,
  MAX_PER_MONTH_LIMIT,
  MISSION_COSTS_MAX,
  type MissionData,
  type MissionSettlement,
  missionTotal,
  nextListDay,
  NOTE_MAX,
  ORG_ROLE_MAX,
  ORG_ROLES,
  PROBATION_MONTHS_MAX,
  REFERENCE_MAX,
  REMIND_AFTER_WORKDAYS,
  REMIND_HOUR,
  requestSearchText,
  settlementBalance,
  SHORT_MAX,
  VIEW_VISIT_MINUTES,
  VIEWS_SHOWN,
} from '../../shared/hrServices.js';
import {
  INSURANCE_DEPENDENTS_MAX,
  INSURANCE_PLANS_MAX,
  INSURANCE_RELATIONS,
  INSURANCE_TEXT_MAX,
  type InsuranceData,
  isValidNationalId,
  isValidSheba,
  normalizeSheba,
  plainDigits,
} from '../../shared/hrInsurance.js';
import { normalizeForSearch } from '../../shared/search.js';
import { DEPUTIES_MAX, DEPUTY_TITLE_MAX } from '../../shared/recruitment.js';
import { isSettlement } from '../../shared/codedForms.js';
import { inPilotGroup } from '../../shared/features.js';
import { type CaseFormDef, type CaseStepDef, stepApplies, stepDef } from '../../shared/hrCases.js';
import { audit } from '../audit.js';
import { can, type SessionUser } from '../auth.js';
import { isDayOff } from '../dayWeek.js';
import { type Db, db } from '../db/index.js';
import { employees, hrBatches, hrEvents, hrRequests, hrRequestViews, settings } from '../db/schema.js';
import { broadcastChange } from '../events.js';
import { HttpError, currentUser, newId, parse, route } from '../http.js';
import { createNotifications } from '../notify.js';
import { loadOrg } from '../org.js';
import { recordOrg } from '../orgHistory.js';
import { saveOrgStructure, structureOf } from '../orgStructure.js';
import { featureConfig } from '../features.js';
import { activePeople, person, shorten, workdaysBetween } from '../people.js';
import {
  currentDef,
  type Engine,
  holdersOf,
  loadEngine,
  missingSigner,
  nextStep,
  type OnItsWay,
  ownerOf,
  partsOf,
  passesItself,
  type Shape,
  signerName,
  signParts,
  standingFor,
  standsFor as standsForWhom,
  stepPeople,
  stepSigners,
  stepsFor,
  waitingOn as engineWaitsOn,
} from '../processEngine.js';
import type { FormBook } from '../processForms.js';
import { fullName } from '../serializers.js';
import { ensureSettings } from '../settings.js';
import { recordScope } from '../settingsHistory.js';
import { caseWaitingItems } from './hrCases.js';
import { loadRecruitmentSettings } from './recruitment.js';

// «اداری و منابع انسانی»: the forms colleagues send, their approval chains, and the advance list HR sends
// to finance. Everyone who sees the part may send its forms; a request is read only by the people it is
// for, the people of its chain and HR. Every rule is checked here; the pages only show what these answers allow.

export const hrRouter = Router();

export type RequestRow = typeof hrRequests.$inferSelect;
export type BatchRow = typeof hrBatches.$inferSelect;

export async function loadHrSettings(): Promise<HrSettings & { lastListReminder?: string; delegations: Delegation[] }> {
  const [row] = await db.select({ hr: settings.hrServices }).from(settings).where(eq(settings.id, 'global'));
  return { ...hrSettings(row?.hr), lastListReminder: row?.hr?.lastListReminder, delegations: delegationsOf(row?.hr?.delegations) };
}

/** What one person may do in this part, worked out once per request. */
export interface Access extends Engine {
  forms: FormBook;
  viewer: SessionUser;
  hr: HrSettings & { delegations: Delegation[] };
  /** In the pilot group: sends on a form's version in pilot. */
  pilot: boolean;
  /** «مدیریت اداری و منابع انسانی». */
  manage: boolean;
  hrManager: boolean;
  financeManager: boolean;
  payer: boolean;
  /** Reads every request: HR's managers and the holders of «مدیریت اداری و منابع انسانی». */
  seesAll: boolean;
  /** Reads every request, files for every unit and closes the advance list, HR's specialists («hr.prepare») included; signs nothing by it. */
  prepares: boolean;
  /** Units the person heads, and units under their deputyships. */
  headed: string[];
  deputyOf: string[];
  /** The approvers the viewer stands in for today. */
  standsFor: string[];
}

export async function accessOf(viewer: SessionUser): Promise<Access> {
  const [engine, hr, features] = await Promise.all([loadEngine(), loadHrSettings(), featureConfig()]);
  const { org, heads, substitutes } = engine;
  const manage = can(viewer, 'hr.manage');
  const standsFor = [...substitutes.entries()].filter(([, sub]) => sub === viewer.id).map(([person]) => person);
  // A substitute holds the away approver's roles for the days of the delegation.
  const holds = (ids: string[]) => ids.includes(viewer.id) || ids.some((id) => standsFor.includes(id));
  const hrManager = holds(org.hrManagerIds);
  return {
    ...engine,
    viewer,
    hr,
    pilot: inPilotGroup(features, viewer),
    manage,
    hrManager,
    financeManager: holds(org.financeManagerIds),
    payer: holds(org.paymentIds),
    seesAll: manage || hrManager,
    prepares: manage || hrManager || can(viewer, 'hr.prepare'),
    headed: [...heads.entries()].filter(([, id]) => id === viewer.id).map(([d]) => d),
    deputyOf: org.deputies.filter((d) => d.personId === viewer.id).flatMap((d) => d.departments),
    standsFor,
  };
}

/** The ids with the substitutes of whoever among them is away today. */
export function withSubstitutes(access: Pick<Access, 'substitutes' | 'people'>, ids: string[]) {
  const all = [...ids];
  for (const id of ids) {
    const sub = access.substitutes.get(id);
    if (sub && access.people.has(sub)) all.push(sub);
  }
  return [...new Set(all)];
}

/**
 * «به جانشینی از …» when the viewer acts on a step only as someone's substitute, else ''. Written on what they
 * sign, so the history and the printed form say whose place they took.
 */
export function onBehalf(access: Access, direct: string[]) {
  if (direct.includes(access.viewer.id)) return '';
  const forWhom = direct.filter((id) => access.substitutes.get(id) === access.viewer.id);
  return forWhom.length ? `به جانشینی از ${forWhom.map((id) => person(access.people, id)?.name ?? '').join('، ')}` : '';
}
export const withBehalf = (behalf: string, comment = '') => [behalf, comment].filter(Boolean).join(' · ');

type PathRow = Pick<RequestRow, 'form' | 'formVersion' | 'department' | 'subjectId' | 'requesterId' | 'amount' | 'data' | 'paidAt'>;

/** A request's path as the engine reads it: whose it is, and the answers a condition may look at. */
function pathOf(r: PathRow): Shape {
  const { fromDate, toDate, dependents } = r.data as Partial<MissionData & InsuranceData>;
  const [from, to] = [fromDate, toDate].map((d) => (d ? jalaliToDate(d) : null));
  return {
    form: r.form,
    formVersion: r.formVersion,
    department: r.department,
    subjectId: r.subjectId,
    requesterId: r.requesterId,
    data: {
      amount: r.amount,
      // Nothing to settle when it is zero; not known (null) until the trip's costs are reported.
      balance: balanceOf(r),
      days: from && to ? Math.round((to.getTime() - from.getTime()) / 86_400_000) + 1 : null,
      people: dependents?.length ?? 0,
    },
  };
}
export const shapeOf = (r: RequestRow): OnItsWay => ({ ...pathOf(r), status: r.status, steps: r.steps, stepIndex: r.stepIndex, signatures: r.signatures });

const defOf = (access: Pick<Access, 'forms'>, r: Pick<RequestRow, 'form' | 'formVersion'>) => access.forms.of(r);
export const currentStep = (access: Pick<Access, 'forms'>, r: RequestRow) => currentDef(access, r);
const inSettlement = (access: Pick<Access, 'forms'>, r: RequestRow, step: CaseStepDef) => isSettlement(defOf(access, r), step.key);
/** Everyone who holds a step, the parts of one signed by several people included. */
const whoOf = (step: CaseStepDef) => (step.parts ? step.parts.flatMap((p) => p.who) : step.who);

/** Whether a mission's last day is behind (its return date, Jalali); the settlement report is asked for after it. */
const tripOver = (r: Pick<RequestRow, 'data'>, today = toJalali(new Date())) => {
  const toDate = (r.data as Partial<MissionData>).toDate;
  return !toDate || toDate < today;
};

/** Who the request waits on now: the signers of its step, or its requester when it came back for correction. */
export const waitingOn = (access: Engine, r: RequestRow) => engineWaitsOn(access, shapeOf(r));

/** The settlement a mission's colleague reported after the trip, if they have. */
export const settlementOf = (r: Pick<RequestRow, 'form'> & { data?: RequestRow['data'] }) =>
  r.form === 'mission' ? ((r.data as Partial<MissionData> | undefined)?.settlement ?? null) : null;

/** The advance the colleague really received: only once finance recorded the payment. */
const advancePaid = (r: Pick<RequestRow, 'amount'> & { paidAt?: Date | null }) => (r.paidAt ? r.amount : 0);

/** What finance settles after the trip: the approved costs less the advance received. */
type MoneyShape = Pick<RequestRow, 'form' | 'amount'> & { data?: RequestRow['data']; paidAt?: Date | null };
export const balanceOf = (r: MoneyShape) => {
  const settlement = settlementOf(r);
  return settlement ? settlementBalance(settlement.approvedTotal, advancePaid(r)) : null;
};

const isMine = (access: Access, r: Pick<RequestRow, 'requesterId' | 'subjectId'>) => r.requesterId === access.viewer.id || r.subjectId === access.viewer.id;

/**
 * Whether the viewer reads a request: the people it is for, HR, whoever its chain reached (unit head,
 * deputy, finance), finance for the advances in a list, and anyone who once acted on it.
 */
function sees(access: Access, r: RequestRow, acted: Set<string>) {
  if (access.prepares || isMine(access, r) || acted.has(r.id)) return true;
  const me = access.viewer.id;
  // The steps it got to: all of them once it is through, up to the one it stopped at otherwise.
  const reached = r.status === 'approved' || r.status === 'done' ? r.steps : r.steps.slice(0, r.stepIndex + 1);
  const def = defOf(access, r);
  const shape = pathOf(r);
  if (
    reached.some((key) => {
      const step = stepDef(def, key);
      return step && stepApplies(def, step, shape.data) && stepPeople(access, shape, step).includes(me);
    })
  )
    return true;
  return Boolean(r.batchId) && (access.financeManager || access.payer);
}

async function actedOn(viewerId: string) {
  const rows = await db
    .selectDistinct({ id: hrEvents.recordId })
    .from(hrEvents)
    .where(and(eq(hrEvents.recordType, 'request'), eq(hrEvents.actorId, viewerId)));
  return new Set(rows.map((r) => r.id));
}

export const daysSince = (from: Date, now = new Date()) => Math.max(0, Math.floor((now.getTime() - from.getTime()) / 86_400_000));

/** Who finished a step of a request and on which day, for the tracker of «درخواست‌های من». */
type StepMarks = Map<string, Map<string, { by: string; at: string }>>;
const STEP_DONE_ACTIONS: HrAction[] = ['approved', 'auto_approved', 'paid', 'received', 'reported', 'settled'];

/** The last time each step of these requests was done (a step done again after a return counts once more). */
async function stepMarksOf(ids: string[]): Promise<StepMarks> {
  const marks: StepMarks = new Map();
  if (ids.length === 0) return marks;
  const rows = await db
    .select({ recordId: hrEvents.recordId, step: hrEvents.step, action: hrEvents.action, actorName: hrEvents.actorName, createdAt: hrEvents.createdAt })
    .from(hrEvents)
    .where(and(eq(hrEvents.recordType, 'request'), inArray(hrEvents.recordId, ids), isNotNull(hrEvents.step), inArray(hrEvents.action, STEP_DONE_ACTIONS)))
    .orderBy(asc(hrEvents.createdAt), asc(hrEvents.id));
  for (const e of rows) {
    if (!e.step) continue;
    const own = marks.get(e.recordId) ?? new Map();
    own.set(e.step.split(':')[0], { by: e.actorName, at: toJalali(e.createdAt) });
    marks.set(e.recordId, own);
  }
  return marks;
}

/** The national IDs and the account are read only by opening the request, which is recorded; elsewhere just how many people it is for. */
const withoutIdentity = (r: RequestRow) =>
  IDENTITY_FORMS.includes(r.form) ? { dependents: ((r.data as Partial<InsuranceData>).dependents ?? []).map(() => ({})) } : r.data;

/** Records that someone opened a request with national IDs or an account; the people it is for are not recorded. */
async function recordView(access: Access, r: RequestRow) {
  if (!IDENTITY_FORMS.includes(r.form) || isMine(access, r)) return;
  const now = new Date();
  const { viewer } = access;
  const [again] = await db
    .update(hrRequestViews)
    .set({ lastAt: now })
    .where(and(eq(hrRequestViews.requestId, r.id), eq(hrRequestViews.viewerId, viewer.id), gte(hrRequestViews.lastAt, new Date(now.getTime() - VIEW_VISIT_MINUTES * 60_000))))
    .returning({ id: hrRequestViews.id });
  if (!again) await db.insert(hrRequestViews).values({ requestId: r.id, viewerId: viewer.id, viewerName: fullName(viewer), viewerPosition: viewer.position, viewedAt: now, lastAt: now });
}

/** Who opened it, latest first: for HR and the administrator only; null for everyone else and for other forms. */
async function viewsOf(access: Access, r: RequestRow) {
  if (!IDENTITY_FORMS.includes(r.form) || !access.seesAll || isMine(access, r)) return null;
  const rows = await db.select().from(hrRequestViews).where(eq(hrRequestViews.requestId, r.id)).orderBy(desc(hrRequestViews.viewedAt), desc(hrRequestViews.id)).limit(VIEWS_SHOWN);
  return rows.map((v) => ({ id: v.id, name: v.viewerName, position: v.viewerPosition, at: v.viewedAt.toISOString() }));
}

export function serialize(r: RequestRow, access: Access, batches: Map<string, BatchRow>, now = new Date(), marks?: StepMarks) {
  const def = defOf(access, r);
  const shape = pathOf(r);
  const step = currentStep(access, r);
  const waiting = waitingOn(access, r);
  // A substitute is named with whose place they take: «… (جانشین …)».
  const named = (id: string, s: CaseStepDef) => {
    const p = person(access.people, id);
    if (!p) return null;
    const away = standsForWhom(access, id, shape, whoOf(s));
    return away.length ? { ...p, for: away.map((d) => person(access.people, d)?.name ?? '').join('، ') } : p;
  };
  const batch = r.batchId ? batches.get(r.batchId) : undefined;
  const finished = r.status === 'approved' || r.status === 'done';
  return {
    id: r.id,
    form: r.form,
    number: r.number,
    requester: { id: r.requesterId, name: r.requesterName },
    subject: { id: r.subjectId, name: r.subjectName, code: r.subjectCode, position: r.subjectPosition },
    department: r.department,
    requestDate: r.requestDate,
    data: isMine(access, r) ? r.data : withoutIdentity(r),
    requestedAmount: r.requestedAmount,
    amount: r.amount,
    status: r.status,
    steps: r.steps.map((key, i) => {
      const s = stepDef(def, key)!;
      const state = !stepApplies(def, s, shape.data) ? 'skipped' : finished || i < r.stepIndex ? 'done' : i === r.stepIndex && r.status === 'pending' ? 'current' : 'later';
      const done = state === 'done' ? marks?.get(r.id)?.get(key) : undefined;
      const parts = partsOf(access, shape, s);
      return {
        step: key,
        label: s.label,
        signer: s.signer,
        /** A job of its own (paying, receiving, the trip's report, settling), or an approval. */
        task: s.task ?? null,
        settlement: isSettlement(def, key),
        finance: atFinance(s),
        setsAmount: s.sets === 'amount',
        hint: s.hint ?? '',
        approveLabel: s.approveLabel ?? '',
        state,
        approvers: [...new Set(parts ? parts.flatMap((p) => p.signers) : stepSigners(access, shape, s))].map((id) => named(id, s)!),
        ...(done ? { doneBy: done.by, doneAt: done.at } : {}),
      };
    }),
    currentStep: step?.key ?? null,
    stepSince: r.stepSince.toISOString(),
    waitingOn: step ? waiting.map((id) => named(id, step)).filter(Boolean) : waiting.map((id) => person(access.people, id)).filter(Boolean),
    waitingOnMe: waiting.includes(access.viewer.id),
    mine: isMine(access, r),
    // A step nobody can act on (no one set, or they left) is shown so it is fixed in the settings.
    stuck: r.status === 'pending' && waiting.length === 0,
    daysWaiting: daysSince(r.stepSince, now),
    batch: batch ? { id: batch.id, number: batch.number, status: batch.status, listDate: batch.listDate, paidDate: batch.paidDate } : null,
    // An approved advance not yet in a list goes in the next one.
    nextListDate: r.form === 'advance' && r.status === 'approved' && !r.batchId ? nextListDay(access.hr.listDays, toJalali(now)) : null,
    paymentRef: r.paymentRef,
    paidAt: r.paidAt?.toISOString() ?? null,
    paidDate: r.paidDate || (r.paidAt ? toJalali(r.paidAt) : ''),
    // After the trip: the advance received and what finance settles (null until the colleague reported).
    advancePaid: advancePaid(r),
    balance: balanceOf(r),
    formCode: r.formCode,
    formRevision: r.formRevision,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

/** What the viewer may do with a request, beyond reading it. */
function allowed(access: Access, r: RequestRow) {
  const step = currentStep(access, r);
  const waitsOnMe = waitingOn(access, r).includes(access.viewer.id);
  const mine = r.requesterId === access.viewer.id;
  // Once money went out (or the costs were reported) a mission is not cancelled: it is settled, with a report
  // of no costs if the trip did not happen.
  const settlement = Boolean(step && inSettlement(access, r, step));
  const settling = settlement && step?.task !== 'report';
  const decide = Boolean(step && !step.task && waitsOnMe);
  const cancellable =
    ((r.status === 'pending' || r.status === 'returned') && !r.paidAt && !settling) || (r.form === 'advance' && r.status === 'approved' && !r.batchId);
  return {
    decide,
    decisions: decide ? step!.decisions : [],
    setAmount: decide && !settlement && step!.sets === 'amount',
    /** Lower the approved costs of the settlement. */
    setApproved: decide && settlement && step!.sets === 'amount',
    pay: step?.task === 'pay' && waitsOnMe,
    receive: step?.task === 'receive' && waitsOnMe,
    report: step?.task === 'report' && waitsOnMe,
    settle: step?.task === 'settle' && waitsOnMe,
    edit: r.status === 'returned' && mine,
    cancel: cancellable && (mine || access.manage),
  };
}

async function batchMap(ids: (string | null)[]) {
  const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (wanted.length === 0) return new Map<string, BatchRow>();
  const rows = await db.select().from(hrBatches).where(inArray(hrBatches.id, wanted));
  return new Map(rows.map((b) => [b.id, b]));
}

/** The events that say whether the money of a request went out, and who said so. */
const PAYMENT_ACTIONS: HrAction[] = ['paid', 'list_paid', 'settled', 'pay_failed', 'payment_undone'];
export type PaymentPart = 'payment' | 'settlement';
export interface PaymentMark {
  action: HrAction;
  actorId: string | null;
  comment: string;
}

/** The last such event of each request, for its payment and for a mission's settlement apart. */
export async function paymentMarksOf(ids: string[], part: PaymentPart = 'payment', on: Writer = db) {
  if (ids.length === 0) return new Map<string, PaymentMark>();
  const rows = await on
    .select({ recordId: hrEvents.recordId, action: hrEvents.action, actorId: hrEvents.actorId, comment: hrEvents.comment })
    .from(hrEvents)
    .where(and(eq(hrEvents.recordType, 'request'), inArray(hrEvents.recordId, ids), eq(hrEvents.step, part === 'payment' ? 'payment' : 'settle'), inArray(hrEvents.action, PAYMENT_ACTIONS)))
    .orderBy(asc(hrEvents.id));
  return new Map(rows.map((e) => [e.recordId, e]));
}

/** Whoever recorded a payment corrects it while they still record payments; the finance manager corrects any. */
export const fixesPayment = (access: Access, mark: PaymentMark | undefined) =>
  access.financeManager || (access.payer && Boolean(mark) && mark!.actorId === access.viewer.id);

/** What the viewer may correct on a mission: the advance's payment, and the final settlement. */
async function paymentFixes(access: Access, r: RequestRow) {
  const none = { correct: false, undo: false };
  if (r.form !== 'mission') return { payment: none, settlement: none };
  const [paid, settled] = await Promise.all([paymentMarksOf([r.id]), paymentMarksOf([r.id], 'settlement')]);
  const fixes = (part: PaymentPart, mark: PaymentMark | undefined) => {
    const recorded = part === 'payment' ? Boolean(r.paidAt) : Boolean(settlementOf(r)?.settledAt);
    const correct = recorded && fixesPayment(access, mark);
    return { correct, undo: correct && undoable(access, r, part) };
  };
  return { payment: fixes('payment', paid.get(r.id)), settlement: fixes('settlement', settled.get(r.id)) };
}

/** A payment goes back only until the colleague says they received it; a settlement, while nothing came after it. */
export const undoable = (access: Pick<Access, 'forms'>, r: RequestRow, part: PaymentPart) =>
  part === 'payment' ? r.status === 'pending' && currentStep(access, r)?.task === 'receive' : r.status === 'done' && Boolean(settlementOf(r)?.settledAt);

/** Where the step that records it is in the request's path. */
export const paymentStepAt = (access: Pick<Access, 'forms'>, r: RequestRow, part: PaymentPart) =>
  r.steps.findIndex((key) => stepDef(defOf(access, r), key)?.task === (part === 'payment' ? 'pay' : 'settle'));

async function requestOf(id: string) {
  const [row] = await db.select().from(hrRequests).where(eq(hrRequests.id, id));
  return row;
}

/** The request if this viewer may read it; otherwise «not found», so its existence is not given away. */
export async function visibleRequest(access: Access, id: string) {
  const r = await requestOf(id);
  if (!r || !sees(access, r, await actedOn(access.viewer.id))) throw new HttpError(404, 'این درخواست پیدا نشد.');
  return r;
}

/** A plain connection, or the transaction a change and its history are written in together. */
export type Writer = Db | Parameters<Parameters<Db['transaction']>[0]>[0];

export async function addEvent(
  recordType: 'request' | 'batch',
  recordId: string,
  actor: Pick<SessionUser, 'id' | 'firstName' | 'lastName' | 'position'>,
  action: HrAction,
  extra: { step?: string | null; comment?: string; amount?: number | null },
  on: Writer,
) {
  await on.insert(hrEvents).values({
    recordType,
    recordId,
    step: extra.step ?? null,
    action,
    actorId: actor.id,
    actorName: fullName(actor),
    actorPosition: actor.position,
    comment: extra.comment ?? '',
    amount: extra.amount ?? null,
  });
}

export const titleOf = (r: Pick<RequestRow, 'form' | 'subjectName' | 'number'>) => `${HR_FORMS[r.form].label} ${r.subjectName} (شمارهٔ ${toPersianDigits(r.number)})`;

export async function tell(ids: (string | null | undefined)[], linkId: string, title: string, message: string, actorId?: string, email = false) {
  const to = [...new Set(ids.filter((id): id is string => Boolean(id) && id !== actorId))];
  await createNotifications(to, { title, message, type: 'hr', linkTab: 'hr', linkId }, { email });
}

export const conflict = () => new HttpError(409, 'وضعیت این درخواست همین حالا عوض شد. صفحه را تازه کنید.');

/**
 * Moves a request into step `index`, passing over the steps it does not need: money steps when there is
 * no money, and approval steps only the requester (or the person it is for) could sign. Past the last step
 * an advance is approved (it waits for the list) and a mission is done. The update only lands while the
 * request is still where `expected` says, so two quick taps never move it twice. The move and its history are
 * written together or not at all: in a transaction of its own, or in the caller's (`on`).
 */
async function enterStep(
  r: RequestRow,
  index: number,
  actor: SessionUser,
  access: Access,
  expected: { status: HrStatus; stepIndex: number },
  extra: Partial<RequestRow> = {},
  lead?: { action: HrAction; step?: string | null; comment?: string; amount?: number | null },
  on?: Writer,
): Promise<RequestRow> {
  if (!on) return db.transaction((tx) => enterStep(r, index, actor, access, expected, extra, lead, tx));
  const next = { ...r, ...extra };
  const { index: i, done, passed, signatures } = nextStep(access, { ...pathOf(next), steps: next.steps }, index, actor);
  const now = new Date();
  const [moved] = await on
    .update(hrRequests)
    .set({
      ...extra,
      status: done ? (next.form === 'advance' ? 'approved' : 'done') : 'pending',
      stepIndex: i,
      signatures,
      stepSince: now,
      remindedAt: null,
      updatedAt: now,
    })
    .where(and(eq(hrRequests.id, r.id), eq(hrRequests.status, expected.status), eq(hrRequests.stepIndex, expected.stepIndex)))
    .returning();
  if (!moved) throw conflict();
  if (lead) {
    // A substitute's signature says whose place they took.
    const by = lead.step ? stepDef(defOf(access, r), lead.step) : undefined;
    await addEvent('request', moved.id, actor, lead.action, { ...lead, comment: withBehalf(by ? standingFor(access, actor.id, pathOf(r), by.who) : '', lead.comment) }, on);
  }
  for (const p of passed) if (p.how === 'self') await addEvent('request', moved.id, actor, 'auto_approved', { step: p.key }, on);
  return moved;
}

/** Changes a request that is still as `where` says, and writes what happened in its history, together. */
async function changeRequest(set: Partial<RequestRow>, where: SQL | undefined, actor: SessionUser, action: HrAction, event: { step?: string; comment: string }) {
  return db.transaction(async (tx) => {
    const [row] = await tx.update(hrRequests).set(set).where(where).returning();
    if (!row) throw conflict();
    await addEvent('request', row.id, actor, action, event, tx);
    return row;
  });
}

/** Tells whoever the request now waits on, or the people it is for once it is through. */
async function announce(r: RequestRow, actor: SessionUser, access: Access) {
  const label = HR_FORMS[r.form].label;
  if (r.status === 'approved') {
    const listDate = nextListDay(access.hr.listDays, toJalali(new Date()));
    await tell(
      [r.requesterId, r.subjectId],
      r.id,
      `${label} شما تأیید شد`,
      `درخواست ${titleOf(r)} به مبلغ ${formatRial(r.amount)} ریال تأیید شد و در فهرست مساعدهٔ ${toPersianDigits(listDate)} برای مالی فرستاده می‌شود.`,
      actor.id,
    );
    return;
  }
  if (r.status === 'done') {
    const settlement = settlementOf(r);
    await tell(
      [r.requesterId, r.subjectId],
      r.id,
      settlement ? `${label} تسویه شد` : `${label} انجام شد`,
      settlement
        ? `${titleOf(r)} تسویه شد: هزینه‌های تأییدشده ${formatRial(settlement.approvedTotal)} ریال؛ ${balanceLabel(balanceOf(r) ?? 0)}.`
        : `درخواست ${titleOf(r)} همهٔ مرحله‌ها را گذراند.`,
      actor.id,
    );
    return;
  }
  const step = currentStep(access, r);
  if (!step) return;
  const waiting = waitingOn(access, r);
  if (step.task === 'report') {
    // Asked for once the trip is over; before that the reminders wait for the return date.
    if (!tripOver(r)) return;
    await tell(waiting, r.id, 'گزارش تسویهٔ مأموریت را بفرستید', `هزینه‌های واقعی ${titleOf(r)} را با مستندهایشان بنویسید تا مأموریت تسویه شود.`, actor.id);
    return;
  }
  if (step.task === 'settle') {
    await tell(
      waiting,
      r.id,
      `منتظر تسویه: ${label} ${r.subjectName}`,
      `هزینه‌های ${titleOf(r)} تصویب شد؛ ${balanceLabel(balanceOf(r) ?? 0)}. بعد از تسویه، «تسویه شد» را با شمارهٔ سند بزنید.`,
      actor.id,
      true,
    );
    return;
  }
  if (inSettlement(access, r, step)) {
    const settlement = settlementOf(r);
    await tell(
      waiting,
      r.id,
      `منتظر تأیید شما: تسویهٔ ${label} ${r.subjectName}`,
      `${r.subjectName} هزینه‌های ${titleOf(r)} را ${formatRial(settlement?.reportedTotal ?? 0)} ریال گزارش کرده است. برای تأیید یا برگشت، «اداری و منابع انسانی» را باز کنید.`,
      actor.id,
      true,
    );
    return;
  }
  if (step.task === 'receive') {
    await tell(waiting, r.id, 'مساعدهٔ مأموریت پرداخت شد', `مبلغ ${formatRial(r.amount)} ریال برای ${titleOf(r)} پرداخت شد. وقتی آن را گرفتید «دریافت شد» را بزنید.`);
    return;
  }
  await tell(
    waiting,
    r.id,
    step.task === 'pay' ? `منتظر پرداخت: ${label} ${r.subjectName}` : `منتظر تأیید شما: ${label} ${r.subjectName}`,
    step.task === 'pay'
      ? `مساعدهٔ ${titleOf(r)} به مبلغ ${formatRial(r.amount)} ریال برای پرداخت تأیید شد. بعد از پرداخت، «پرداخت شد» را با شمارهٔ سند بزنید.`
      : `${r.requesterName} درخواست ${titleOf(r)} را فرستاده است. برای تأیید، برگشت یا رد، «اداری و منابع انسانی» را باز کنید.`,
    actor.id,
    true,
  );
}

/** The roles of the steps these forms came with, as «ساختار سازمانی» names them. */
const ROLE_NAMES: Record<string, string> = {
  unitHead: 'مسئول واحد',
  hr: 'مدیر اداری و منابع انسانی',
  reportHead: 'مسئول واحد',
  reportHr: 'مدیر اداری و منابع انسانی',
  payment: 'ثبت پرداخت در مالی',
  settle: 'ثبت پرداخت در مالی',
};

/**
 * Every step a request will need someone for has someone before it is sent. The colleague's own steps need
 * nobody, and the final settlement of a mission without an advance may never be needed (when it is stuck,
 * the request shows it so the settings are fixed).
 */
function requireApprovers(access: Access, r: PathRow & Pick<RequestRow, 'steps'>) {
  const shape = pathOf(r);
  const def = defOf(access, r);
  const missing = missingSigner(access, { ...shape, steps: r.steps.filter((key) => r.amount > 0 || stepDef(def, key)?.task !== 'settle') });
  let name = missing && (ROLE_NAMES[missing.step.key] ?? missing.name);
  // An advance goes to finance in the list, so finance must be there too.
  if (!name && r.form === 'advance') {
    const nobody = (['finance', 'payment'] as const).find((who) => holdersOf(access, shape, [who]).length === 0);
    if (nobody) name = nobody === 'finance' ? 'مدیر مالی' : ROLE_NAMES.payment;
  }
  if (name) throw new HttpError(400, `در «ساختار سازمانی» برای «${name}» کسی تعیین نشده است. لطفاً به منابع انسانی خبر دهید.`);
}

/** The version of a form a new request is sent on; none while it is switched off in the form builder. */
function startable(access: Access, form: HrFormId): { version: number; def: CaseFormDef } | null {
  return access.forms.startable(form, access.pilot);
}
const SWITCHED_OFF = 'این فرم فعلاً خاموش است و درخواست تازه نمی‌گیرد.';
const switchedOff = (access: Access, form: HrFormId) => (startable(access, form) ? null : SWITCHED_OFF);

// ——— The forms' fields ———

const amountField = z.number({ error: 'مبلغ را به ریال بنویسید.' }).int('مبلغ باید عدد صحیح ریال باشد.').min(0).max(AMOUNT_MAX, 'مبلغ بیش از حد بزرگ است.');
const monthField = z.string().regex(JALALI_MONTH_RE, 'ماه را درست انتخاب کنید.');
export const dateField = z.string().refine(isValidJalaliDate, 'تاریخ را درست وارد کنید.');

const advanceSchema = z.object({
  form: z.literal('advance'),
  amount: amountField.min(1, 'مبلغ مساعده را بنویسید.'),
  month: monthField,
  deductMonth: monthField,
  note: z.string().trim().max(NOTE_MAX).optional().default(''),
});

const missionSchema = z.object({
  form: z.literal('mission'),
  /** A unit head (or deputy, or HR) may send a mission for a colleague of their unit. */
  subjectId: z.string().min(1).max(100).optional(),
  destination: z.string().trim().min(1, 'شهرستان یا کشور مقصد را بنویسید.').max(SHORT_MAX),
  purpose: z.string().trim().min(1, 'بنویسید مأموریت برای چیست.').max(NOTE_MAX),
  fromDate: dateField,
  toDate: dateField,
  costs: z
    .array(
      z.object({
        title: z.string().trim().min(1, 'شرح هر هزینه را بنویسید.').max(SHORT_MAX),
        basis: z.string().trim().max(SHORT_MAX).optional().default(''),
        amount: amountField,
        note: z.string().trim().max(SHORT_MAX).optional().default(''),
      }),
    )
    .max(MISSION_COSTS_MAX),
});

const insuranceText = (message: string) => z.string().trim().min(1, message).max(INSURANCE_TEXT_MAX);
const nationalIdField = z
  .string()
  .transform(plainDigits)
  .refine(isValidNationalId, 'کد ملی درست نیست؛ ده رقم آن را دوباره ببینید.');
const insuredFields = {
  fatherName: insuranceText('نام پدر را بنویسید.'),
  nationalId: nationalIdField,
  issuePlace: insuranceText('محل صدور شناسنامه را بنویسید.'),
  idNumber: z
    .string()
    .transform(plainDigits)
    .refine((v) => /^\d{1,10}$/.test(v), 'شمارهٔ شناسنامه را با رقم بنویسید.'),
  birthDate: dateField,
  plan: z.string().trim().max(INSURANCE_TEXT_MAX).optional().default(''),
};

/** F-HR-032: the colleague, the people they support, the account their share is settled from, and the authorisation. */
const insuranceSchema = z.object({
  form: z.literal('insurance'),
  ...insuredFields,
  accountNumber: z
    .string()
    .transform(plainDigits)
    .refine((v) => /^[\d.]{4,30}$/.test(v), 'شمارهٔ حساب را با رقم بنویسید.'),
  sheba: z
    .string()
    .transform(normalizeSheba)
    .refine(isValidSheba, 'شمارهٔ شبا درست نیست؛ IR و ۲۴ رقم آن را دوباره ببینید.'),
  dependents: z
    .array(z.object({ name: insuranceText('نام هر فرد تحت تکفل را بنویسید.'), relation: z.enum(INSURANCE_RELATIONS, { error: 'نسبت هر فرد را انتخاب کنید.' }), ...insuredFields }))
    .max(INSURANCE_DEPENDENTS_MAX, `حداکثر ${toPersianDigits(INSURANCE_DEPENDENTS_MAX)} نفر تحت تکفل در یک فرم ثبت می‌شود.`),
  consent: z.literal(true, { error: 'برای ثبت، متن وکالت کسر حق بیمه را بخوانید و بپذیرید.' }),
});

const formSchema = z.discriminatedUnion('form', [advanceSchema, missionSchema, insuranceSchema]);
type FormInput = z.infer<typeof formSchema>;
const resubmitSchema = z.intersection(formSchema, z.object({ comment: z.string().trim().max(COMMENT_MAX).optional().default('') }));

const decisionSchema = z.object({
  decision: z.enum(HR_DECISIONS),
  comment: z.string().trim().max(COMMENT_MAX).optional().default(''),
  amount: amountField.optional(),
});
export const reasonSchema = z.object({ comment: z.string().trim().min(1, 'علت را بنویسید.').max(COMMENT_MAX) });
const paidSchema = z.object({ date: dateField.optional(), reference: z.string().trim().max(REFERENCE_MAX).optional().default(''), comment: z.string().trim().max(COMMENT_MAX).optional().default('') });
const receivedSchema = z.object({ comment: z.string().trim().max(COMMENT_MAX).optional().default('') });
const bulkSchema = z.object({ ids: z.array(z.string().min(1).max(100)).min(1).max(200) });

/** The units whose colleagues this person may send a mission for. */
function fileForDepartments(access: Access, departments: string[]) {
  if (access.prepares) return departments;
  return [...new Set([...access.headed, ...access.deputyOf])];
}

const ADVANCE_WAITING = 'درخواست مساعدهٔ قبلی شما هنوز به فهرست مساعده نرفته است. اگر مبلغ را می‌خواهید عوض کنید، همان را لغو کنید و دوباره بفرستید.';
const unlisted = (r: Pick<RequestRow, 'status' | 'batchId'>) => r.status === 'pending' || r.status === 'returned' || (r.status === 'approved' && !r.batchId);

/** The reason a colleague cannot ask for another advance yet: the last one has not gone in a list. */
async function advanceWaiting(subjectId: string) {
  const rows = await db
    .select({ status: hrRequests.status, batchId: hrRequests.batchId })
    .from(hrRequests)
    .where(and(eq(hrRequests.form, 'advance'), eq(hrRequests.subjectId, subjectId), inArray(hrRequests.status, ['pending', 'returned', 'approved'])));
  return rows.some(unlisted) ? ADVANCE_WAITING : null;
}

/** Advances a colleague already asked for against a month, and the one still waiting for the list. */
async function advanceLimits(access: Access, subjectId: string, month: string, except?: string) {
  const rows = await db
    .select({ id: hrRequests.id, status: hrRequests.status, batchId: hrRequests.batchId, data: hrRequests.data })
    .from(hrRequests)
    .where(and(eq(hrRequests.form, 'advance'), eq(hrRequests.subjectId, subjectId)));
  const live = rows.filter((r) => r.id !== except && r.status !== 'rejected' && r.status !== 'cancelled');
  if (live.some(unlisted)) throw new HttpError(400, ADVANCE_WAITING);
  const sameMonth = live.filter((r) => (r.data as Partial<AdvanceData>).month === month).length;
  if (sameMonth >= access.hr.maxPerMonth) {
    throw new HttpError(400, `از حقوق هر ماه حداکثر ${toPersianDigits(access.hr.maxPerMonth)} بار مساعده داده می‌شود.`);
  }
}

/** Why this person cannot ask for an advance now, or null. */
function advanceBlocked(access: Access, subject: Pick<SessionUser, 'hireDate'>) {
  if (inProbation(subject.hireDate, toJalali(new Date()), access.hr.probationMonths)) {
    return `در ${toPersianDigits(access.hr.probationMonths)} ماه اول همکاری (دورهٔ آزمایشی) مساعده داده نمی‌شود.`;
  }
  return null;
}

interface Built {
  subject: { id: string; firstName: string; lastName: string; position: string; department: string; employeeCode: string };
  data: AdvanceData | MissionData | InsuranceData;
  amount: number;
}

const INSURANCE_WAITING = 'فرم بیمهٔ تکمیلی قبلی شما هنوز در جریان است. اگر چیزی را می‌خواهید عوض کنید، همان را لغو کنید و دوباره بفرستید.';

/** The reason a colleague cannot send another insurance form yet: the last one is still on its way. */
async function insuranceWaiting(subjectId: string, except?: string) {
  const rows = await db
    .select({ id: hrRequests.id })
    .from(hrRequests)
    .where(and(eq(hrRequests.form, 'insurance'), eq(hrRequests.subjectId, subjectId), inArray(hrRequests.status, ['pending', 'returned'])));
  return rows.some((r) => r.id !== except) ? INSURANCE_WAITING : null;
}

/** F-HR-032's fields checked together: the plans HR offers, and no one insured twice. */
async function buildInsurance(access: Access, input: z.infer<typeof insuranceSchema>, except?: RequestRow): Promise<Built> {
  const viewer = access.viewer;
  if (except?.subjectId && except.subjectId !== viewer.id) throw new HttpError(403, 'فرم بیمهٔ تکمیلی را فقط خود همکار می‌فرستد.');
  const waiting = await insuranceWaiting(viewer.id, except?.id);
  if (waiting) throw new HttpError(400, waiting);
  const plans = access.hr.insurancePlans;
  const people = [{ ...input, label: 'خودتان' }, ...input.dependents.map((d) => ({ ...d, label: d.name }))];
  for (const p of people) {
    if (plans.length > 0 && !plans.includes(p.plan)) throw new HttpError(400, `طرح بیمهٔ ${p.label} را از فهرست طرح‌ها انتخاب کنید.`);
    if (plans.length === 0 && !p.plan) throw new HttpError(400, `طرح انتخابی ${p.label} را بنویسید.`);
  }
  if (new Set(people.map((p) => p.nationalId)).size !== people.length) throw new HttpError(400, 'یک کد ملی دو بار در فرم آمده است.');
  for (const parent of ['پدر', 'مادر'] as const) {
    if (input.dependents.filter((d) => d.relation === parent).length > 1) throw new HttpError(400, `«${parent}» فقط یک بار ثبت می‌شود.`);
  }
  const { form: _form, consent: _consent, ...fields } = input;
  return { subject: viewer, data: { ...fields, consentAt: new Date().toISOString() }, amount: 0 };
}

/** Checks a form's fields and works out whom it is for and its amount. */
async function build(access: Access, input: FormInput, except?: RequestRow): Promise<Built> {
  const viewer = access.viewer;
  if (input.form === 'insurance') return buildInsurance(access, input, except);
  if (input.form === 'advance') {
    const subject = except?.subjectId && except.subjectId !== viewer.id ? undefined : viewer;
    if (!subject) throw new HttpError(403, 'مساعده را فقط خود همکار درخواست می‌کند.');
    const blocked = advanceBlocked(access, subject);
    if (blocked) throw new HttpError(400, blocked);
    await advanceLimits(access, subject.id, input.month, except?.id);
    return {
      subject,
      data: { month: input.month, deductMonth: input.deductMonth, note: input.note },
      amount: input.amount,
    };
  }
  if (input.toDate < input.fromDate) throw new HttpError(400, 'تاریخ پایان مأموریت پیش از تاریخ شروع آن است.');
  let subject: Built['subject'] = viewer;
  if (input.subjectId && input.subjectId !== viewer.id) {
    const [other] = await db.select().from(employees).where(eq(employees.id, input.subjectId));
    if (!other?.isActive) throw new HttpError(400, 'همکار مأموریت پیدا نشد.');
    const units = fileForDepartments(access, (await ensureSettings()).departments);
    if (!units.includes(other.department)) throw new HttpError(403, 'فقط برای همکاران واحد خودتان می‌توانید مأموریت بفرستید.');
    subject = other;
  }
  const costs = input.costs.filter((c) => c.amount > 0 || c.basis || c.note);
  return {
    subject,
    data: { destination: input.destination, purpose: input.purpose, fromDate: input.fromDate, toDate: input.toDate, costs },
    amount: missionTotal(costs),
  };
}

async function nextNumber(form: HrFormId, year: string) {
  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(hrRequests)
    .where(and(eq(hrRequests.form, form), like(hrRequests.number, `${year}/%`)));
  return hrNumber(year, count + 1);
}

export interface WaitingItem {
  id: string;
  kind: 'request' | 'batch';
  title: string;
  detail: string;
  since: string;
  returned: boolean;
  /** Finance's part of it: approving, paying or settling money. */
  payment: boolean;
  /** Whose place the viewer takes, when it is with them only as a substitute. */
  standingFor: string;
  /** An approval with no amount and no personal papers: «کار من» may take it without opening the request. */
  plain: { about: string } | null;
}

/** Requests that wait on this person, and lists of advances that do; for the menu badge, the dashboard and «کار من». */
export async function waitingItems(access: Access) {
  const open = await db.select().from(hrRequests).where(inArray(hrRequests.status, ['pending', 'returned']));
  const items: WaitingItem[] = [];
  const names = (ids: string[]) => ids.map((id) => person(access.people, id)?.name ?? '').join('، ');
  for (const r of open) {
    if (!waitingOn(access, r).includes(access.viewer.id)) continue;
    const step = currentStep(access, r);
    // The settlement report waits on nobody while the colleague is still on the trip.
    if (step?.task === 'report' && !tripOver(r)) continue;
    items.push({
      id: r.id,
      kind: 'request',
      title: `${HR_FORMS[r.form].label} ${r.subjectName}`,
      detail:
        r.status === 'returned'
          ? 'برگشت برای اصلاح'
          : step?.task === 'receive'
            ? 'تأیید دریافت مساعده'
            : step?.task === 'pay'
              ? 'منتظر پرداخت'
              : step?.task === 'report'
                ? 'گزارش تسویهٔ مأموریت'
                : step?.task === 'settle'
                  ? 'منتظر تسویهٔ نهایی'
                  : step && inSettlement(access, r, step)
                    ? 'تأیید هزینه‌های مأموریت'
                    : 'منتظر تأیید شما',
      since: r.stepSince.toISOString(),
      returned: r.status === 'returned',
      payment: atFinance(step),
      standingFor: step ? names(standsForWhom(access, access.viewer.id, pathOf(r), whoOf(step))) : '',
      plain: step && !step.task && !inSettlement(access, r, step) && r.form === 'mission' && r.amount === 0 && step.decisions.includes('approve') ? { about: tripLine(r) } : null,
    });
  }
  if (access.financeManager || access.payer) {
    const lists = await db.select().from(hrBatches).where(inArray(hrBatches.status, ['finance', 'payment']));
    for (const b of lists) {
      if (!batchWaitingOn(access, b).includes(access.viewer.id)) continue;
      items.push({
        id: b.id,
        kind: 'batch',
        title: `${batchLabel(b.number)} مساعده`,
        detail: b.status === 'finance' ? 'منتظر تأیید شما' : 'منتظر واریز',
        since: b.stepSince.toISOString(),
        returned: false,
        payment: true,
        standingFor: batchHolders(access, b).includes(access.viewer.id) ? '' : names(batchHolders(access, b).filter((id) => access.substitutes.get(id) === access.viewer.id)),
        plain: null,
      });
    }
  }
  return items.sort((a, b) => a.since.localeCompare(b.since));
}

/** Whether a request's step is finance's: the finance manager's order, the payment or the settlement. */
export const atFinance = (step: CaseStepDef | undefined | null) => Boolean(step && whoOf(step).some((w) => w === 'finance' || w === 'payment'));

/** «اصفهان، ۱۴۰۵/۱۰/۰۵ تا ۱۴۰۵/۱۰/۰۷: بازدید نمایندگی». */
export function tripLine(r: { data: unknown }) {
  const { destination, fromDate, toDate, purpose } = r.data as Partial<MissionData>;
  return toPersianDigits(`${destination ?? ''}، ${fromDate ?? ''}${toDate && toDate !== fromDate ? ` تا ${toDate}` : ''}${purpose ? `: ${shorten(purpose, 120)}` : ''}`);
}

/** Who a list waits on: the finance manager to approve it, then finance to pay it. */
const batchHolders = (access: Pick<Access, 'org' | 'people'>, b: Pick<BatchRow, 'status'>) =>
  (b.status === 'finance' ? access.org.financeManagerIds : b.status === 'payment' ? access.org.paymentIds : []).filter((id) => access.people.has(id));
export const batchWaitingOn = (access: Pick<Access, 'org' | 'people' | 'substitutes'>, b: Pick<BatchRow, 'status'>) => withSubstitutes(access, batchHolders(access, b));

/** This person's own requests still on their way, for «درخواست‌های من» in «کار من». */
export async function openRequestsOf(access: Access) {
  const me = access.viewer.id;
  const rows = await db
    .select()
    .from(hrRequests)
    .where(and(or(eq(hrRequests.requesterId, me), eq(hrRequests.subjectId, me)), inArray(hrRequests.status, ['pending', 'returned', 'approved'])));
  const batches = await batchMap(rows.map((r) => r.batchId));
  // An approved advance is still on its way until finance pays it; any other approved request is through.
  return rows.filter((r) => r.status !== 'approved' || (r.form === 'advance' && !r.paidAt)).map((r) => serialize(r, access, batches));
}

/**
 * For «واحد من»: the open requests of a unit its head reads (and no others), and its colleagues' missions of
 * today. The head's own are left out; they are in «درخواست‌های من».
 */
export async function unitRequestsOf(access: Access, department: string, today: string) {
  const [rows, acted] = await Promise.all([
    db.select().from(hrRequests).where(and(eq(hrRequests.department, department), inArray(hrRequests.status, ['pending', 'returned', 'approved', 'done']))),
    actedOn(access.viewer.id),
  ]);
  const seen = rows.filter((r) => r.subjectId !== access.viewer.id && sees(access, r, acted));
  const open = seen.filter((r) => r.status === 'pending' || r.status === 'returned');
  const away = seen.filter((r) => {
    const { fromDate, toDate } = r.data as Partial<MissionData>;
    // Past the approvals: what is left of its path (paying, the report) does not say whether they travel.
    const settled = r.status === 'approved' || r.status === 'done' || (r.status === 'pending' && Boolean(currentStep(access, r)?.task));
    return r.form === 'mission' && settled && Boolean(fromDate && fromDate <= today && (toDate ?? fromDate) >= today);
  });
  return { open: open.map((r) => serialize(r, access, new Map())), away: away.map((r) => ({ id: r.id, name: r.subjectName, data: r.data as Partial<MissionData>, since: r.createdAt.toISOString() })) };
}

/** Approved advances not in a list yet, for HR to close the next one. */
const advancePool = () =>
  db
    .select()
    .from(hrRequests)
    .where(and(eq(hrRequests.form, 'advance'), eq(hrRequests.status, 'approved'), isNull(hrRequests.batchId)))
    .orderBy(asc(hrRequests.updatedAt));

/** Whether this person sees the advance lists: HR (who closes them), finance (who approves and pays them). */
const seesLists = (access: Access) => access.prepares || access.financeManager || access.payer;

hrRouter.get(
  '/hr/summary',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const access = await accessOf(viewer);
    // The managers' forms («ویژهٔ مدیران», routes/hrCases.ts) that wait on this person count here too.
    const items = [...(await waitingItems(access)), ...(await caseWaitingItems(viewer))].sort((a, b) => a.since.localeCompare(b.since));
    const today = toJalali(new Date());
    const portal = await ensureSettings();
    // Approvers of recruitment's stages name their substitute in the same inbox.
    const { committees } = await loadRecruitmentSettings();
    const approves = [...access.org.ceoIds, committees.technical.chairId, committees.high.chairId].includes(viewer.id);
    // The person's own requests still on their way, for the dashboard card.
    const own = await db
      .select()
      .from(hrRequests)
      .where(and(or(eq(hrRequests.requesterId, viewer.id), eq(hrRequests.subjectId, viewer.id)), inArray(hrRequests.status, ['pending', 'returned', 'approved'])))
      .orderBy(desc(hrRequests.createdAt))
      .limit(5);
    const ownBatches = await batchMap(own.map((r) => r.batchId));
    res.json({
      canManage: access.manage,
      canPrepareList: access.prepares,
      seesRatings: access.seesAll,
      canBuildForms: can(viewer, 'forms.manage') || access.hrManager,
      seesLists: seesLists(access),
      approver: approves || access.hrManager || access.financeManager || access.payer || access.headed.length > 0 || access.deputyOf.length > 0 || access.standsFor.length > 0,
      waiting: items.length,
      /** Finance reads its payments in one list; how many of them wait on this person. */
      finance: access.financeManager || access.payer,
      paymentsWaiting: items.filter((i) => 'payment' in i && i.payment).length,
      items: items.slice(0, 20),
      forms: {
        advance: { blocked: switchedOff(access, 'advance') ?? advanceBlocked(access, viewer) ?? (await advanceWaiting(viewer.id)) },
        mission: { blocked: switchedOff(access, 'mission') },
        insurance: { blocked: switchedOff(access, 'insurance') ?? (await insuranceWaiting(viewer.id)) },
      },
      insurancePlans: access.hr.insurancePlans,
      fileFor: fileForDepartments(access, portal.departments),
      listDays: access.hr.listDays,
      nextListDate: nextListDay(access.hr.listDays, today),
      pool: access.prepares ? (await advancePool()).length : 0,
      attendanceUrl: access.hr.attendanceUrl,
      mine: own.map((r) => serialize(r, access, ownBatches)),
    });
  }),
);

/**
 * The requests this person may read, newest first (the inbox and «درخواست‌های من» are made from it): their own
 * and every one still on its way, whatever their number, and the latest finished ones of others. `finished` asks
 * for more of those, and `q` looks through all of them; `older` is how many are left.
 */
hrRouter.get(
  '/hr/requests',
  route(async (req, res) => {
    const access = await accessOf(currentUser(req));
    const acted = await actedOn(access.viewer.id);
    const q = normalizeForSearch(typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '');
    const limit = Math.max(Number(req.query.finished) || FINISHED_PAGE, 1);
    const rows = await db.select().from(hrRequests).orderBy(desc(hrRequests.createdAt));
    let finished = 0;
    const visible = rows.filter((r) => {
      if (!sees(access, r, acted)) return false;
      if (isMine(access, r) || r.status === 'pending' || r.status === 'returned' || r.status === 'approved') return true;
      if (q && !normalizeForSearch(requestSearchText(r)).includes(q)) return false;
      return ++finished <= limit;
    });
    const batches = await batchMap(visible.map((r) => r.batchId));
    const marks = await stepMarksOf(visible.map((r) => r.id));
    const now = new Date();
    res.json({ requests: visible.map((r) => serialize(r, access, batches, now, marks)), older: Math.max(0, finished - limit) });
  }),
);

hrRouter.get(
  '/hr/requests/:id',
  route(async (req, res) => {
    const access = await accessOf(currentUser(req));
    const r = await visibleRequest(access, req.params.id);
    // Written before the answer goes out: nobody reads these without a trace.
    await recordView(access, r);
    const events = await db
      .select()
      .from(hrEvents)
      .where(and(eq(hrEvents.recordType, 'request'), eq(hrEvents.recordId, r.id)))
      .orderBy(asc(hrEvents.createdAt), asc(hrEvents.id));
    res.json({
      ...serialize(r, access, await batchMap([r.batchId])),
      data: r.data,
      views: await viewsOf(access, r),
      events: events.map((e) => ({
        id: e.id,
        step: e.step,
        signer: signerName(access, r, e.step),
        action: e.action,
        actorName: e.actorName,
        actorPosition: e.actorPosition,
        comment: e.comment,
        amount: e.amount,
        at: e.createdAt.toISOString(),
      })),
      can: { ...allowed(access, r), fix: await paymentFixes(access, r) },
    });
  }),
);

/** The chain a form would go through for this person, with names, before it is sent. */
hrRouter.get(
  '/hr/preview',
  route(async (req, res) => {
    const access = await accessOf(currentUser(req));
    const form = req.query.form === 'mission' ? 'mission' : req.query.form === 'insurance' ? 'insurance' : 'advance';
    const subjectId = typeof req.query.subjectId === 'string' && req.query.subjectId ? req.query.subjectId : access.viewer.id;
    const [subject] = await db.select().from(employees).where(eq(employees.id, subjectId));
    if (!subject) throw new HttpError(404, 'همکار پیدا نشد.');
    // The amount is not written yet: the steps that hang on it are shown, and the form says so.
    const current = startable(access, form);
    if (!current) return void res.json({ steps: [] });
    const amount = Number(req.query.amount) || 0;
    const shape = pathOf({ form, formVersion: current.version, department: subject.department, subjectId: subject.id, requesterId: access.viewer.id, amount, data: {}, paidAt: null });
    res.json({
      steps: stepsFor(access, shape).map((key) => {
        const s = stepDef(current.def, key)!;
        const parts = partsOf(access, shape, s);
        return {
          step: key,
          label: s.label,
          task: s.task ?? null,
          settlement: isSettlement(current.def, key),
          approvers: [...new Set(parts ? parts.flatMap((p) => p.signers) : stepSigners(access, shape, s))].map((id) => person(access.people, id)!),
          passes: passesItself(access, shape, s) === 'self',
          when: s.when ?? null,
        };
      }),
    });
  }),
);

hrRouter.post(
  '/hr/requests',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const input = parse(formSchema, req.body);
    const access = await accessOf(viewer);
    const current = startable(access, input.form);
    if (!current) throw new HttpError(400, SWITCHED_OFF);
    const built = await build(access, input);
    const unsent = {
      form: input.form,
      formVersion: current.version,
      department: built.subject.department,
      subjectId: built.subject.id,
      requesterId: viewer.id,
      amount: built.amount,
      data: built.data as unknown as Record<string, unknown>,
      paidAt: null,
    };
    const steps = stepsFor(access, pathOf(unsent));
    requireApprovers(access, { ...unsent, steps });
    const now = new Date();
    const year = toJalali(now, 'jYYYY');
    let moved: RequestRow | undefined;
    // Two requests sent in the same moment could take the same number; the second simply takes the next.
    for (let attempt = 0; attempt < 5 && !moved; attempt++) {
      const number = await nextNumber(input.form, year);
      try {
        moved = await db.transaction(async (tx) => {
          const [created] = await tx
            .insert(hrRequests)
            .values({
              id: newId('hrreq'),
              form: input.form,
              number,
              requesterId: viewer.id,
              requesterName: fullName(viewer),
              subjectId: built.subject.id,
              subjectName: fullName(built.subject),
              subjectCode: built.subject.employeeCode,
              subjectPosition: built.subject.position,
              department: built.subject.department,
              requestDate: toJalali(now),
              data: built.data as unknown as Record<string, unknown>,
              requestedAmount: built.amount,
              amount: built.amount,
              steps,
              stepIndex: 0,
              formVersion: current.version,
              formCode: current.def.code,
              formRevision: current.def.revision,
            })
            .returning();
          return enterStep(created, 0, viewer, access, { status: 'pending', stepIndex: 0 }, {}, { action: 'submitted', amount: built.amount }, tx);
        });
      } catch (err) {
        const code = (err as { code?: string }).code ?? (err as { cause?: { code?: string } }).cause?.code;
        if (code !== '23505') throw err;
      }
    }
    if (!moved) throw new HttpError(409, 'ثبت درخواست همین حالا ممکن نشد. دوباره بفرستید.');
    await announce(moved, viewer, access);
    broadcastChange('hr');
    res.status(201).json(serialize(moved, access, new Map()));
  }),
);

/** A returned request, corrected and sent again from the first step (the chain as the settings say now). */
hrRouter.put(
  '/hr/requests/:id',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const input = parse(resubmitSchema, req.body);
    const access = await accessOf(viewer);
    const r = await visibleRequest(access, req.params.id);
    if (!allowed(access, r).edit) throw new HttpError(400, 'فقط درخواستی که برای اصلاح برگشته است ویرایش و دوباره فرستاده می‌شود.');
    if (input.form !== r.form) throw new HttpError(400, 'نوع فرم عوض نمی‌شود.');
    const built = await build(access, input, r);
    const fields: Partial<RequestRow> = {
      subjectId: built.subject.id,
      subjectName: fullName(built.subject),
      subjectCode: built.subject.employeeCode,
      subjectPosition: built.subject.position,
      department: built.subject.department,
      data: built.data as unknown as Record<string, unknown>,
      requestedAmount: built.amount,
      amount: built.amount,
    };
    // The version it was first sent on, with the steps its unit has now.
    fields.steps = stepsFor(access, pathOf({ ...r, ...fields } as RequestRow));
    requireApprovers(access, { ...r, ...fields } as RequestRow);
    const moved = await enterStep(r, 0, viewer, access, { status: 'returned', stepIndex: r.stepIndex }, fields, { action: 'resubmitted', comment: input.comment, amount: built.amount });
    await announce(moved, viewer, access);
    broadcastChange('hr');
    res.json(serialize(moved, access, new Map()));
  }),
);

/**
 * Signs a step and moves the request on. Where several people sign, it stays until the last of them has.
 */
async function approve(access: Access, r: RequestRow, step: CaseStepDef, comment: string, extra: Partial<RequestRow> = {}, amount: number | null = null) {
  const viewer = access.viewer;
  const parts = partsOf(access, pathOf(r), step);
  const expected = { status: 'pending' as const, stepIndex: r.stepIndex };
  if (!parts) {
    const moved = await enterStep(r, r.stepIndex + 1, viewer, access, expected, extra, { action: 'approved', step: step.key, comment, amount });
    await announce(moved, viewer, access);
    return moved;
  }
  const mine = signParts(access, shapeOf(r), step, parts, viewer, comment);
  const add = Object.fromEntries(mine.map((p) => [p.key, p.signature]));
  const { row, through } = await db.transaction(async (tx) => {
    const [signed] = await tx
      .update(hrRequests)
      .set({ signatures: sql`${hrRequests.signatures} || ${JSON.stringify(add)}::jsonb`, updatedAt: new Date() })
      .where(and(eq(hrRequests.id, r.id), eq(hrRequests.status, 'pending'), eq(hrRequests.stepIndex, r.stepIndex)))
      .returning();
    if (!signed) throw conflict();
    for (const p of mine) await addEvent('request', r.id, viewer, 'approved', { step: step.everyone ? step.key : `${step.key}:${p.key}`, comment: p.comment }, tx);
    if (!parts.every((p) => signed.signatures[p.key])) return { row: signed, through: false };
    return { row: await enterStep(signed, r.stepIndex + 1, viewer, access, expected, extra, undefined, tx), through: true };
  });
  if (through) await announce(row, viewer, access);
  return row;
}

/** An approval: approve (with the amount where this step may change it), return for correction, or reject. */
async function decide(access: Access, r: RequestRow, input: z.infer<typeof decisionSchema>) {
  const viewer = access.viewer;
  const step = currentStep(access, r);
  const can = allowed(access, r);
  if (!step || !can.decide) throw new HttpError(403, 'این درخواست الان منتظر تصمیم شما نیست.');
  const settling = inSettlement(access, r, step);
  if (!settling && !step.decisions.includes(input.decision)) throw new HttpError(400, 'این تصمیم در این مرحله نیست.');
  if (input.decision !== 'approve' && !input.comment) {
    throw new HttpError(400, input.decision === 'reject' ? 'علت رد را بنویسید.' : 'بنویسید چه چیزی باید اصلاح شود.');
  }
  if (settling) return decideSettlement(access, r, step, input);
  if (input.decision === 'approve') {
    const changed = input.amount !== undefined && input.amount !== r.amount;
    if (changed && !can.setAmount) throw new HttpError(403, 'در این مرحله مبلغ عوض نمی‌شود.');
    if (changed && r.form === 'advance' && input.amount! <= 0) throw new HttpError(400, 'مبلغ مساعده باید بیشتر از صفر باشد. برای نپذیرفتن، درخواست را رد کنید.');
    const amount = changed ? input.amount! : r.amount;
    return approve(access, r, step, input.comment, changed ? { amount } : {}, changed ? amount : null);
  }
  const status = input.decision === 'reject' ? 'rejected' : 'returned';
  const now = new Date();
  const row = await changeRequest(
    { status, signatures: {}, updatedAt: now, stepSince: now, remindedAt: null },
    and(eq(hrRequests.id, r.id), eq(hrRequests.status, 'pending'), eq(hrRequests.stepIndex, r.stepIndex)),
    viewer,
    status,
    { step: step.key, comment: withBehalf(standingFor(access, viewer.id, pathOf(r), whoOf(step)), input.comment) },
  );
  await tell(
    [r.requesterId, r.subjectId],
    r.id,
    status === 'rejected' ? `${HR_FORMS[r.form].label} رد شد` : `${HR_FORMS[r.form].label} برای اصلاح برگشت`,
    `${fullName(viewer)} (${step.signer}): «${shorten(input.comment, 200)}»`,
    viewer.id,
  );
  return row;
}

/**
 * A decision on a mission's settlement: the costs are approved (lowered where an approver thinks so), or go
 * back to the colleague to correct the report. The trip happened, so a settlement is never rejected.
 */
async function decideSettlement(access: Access, r: RequestRow, step: CaseStepDef, input: z.infer<typeof decisionSchema>) {
  const viewer = access.viewer;
  const settlement = settlementOf(r);
  if (!settlement) throw conflict();
  if (input.decision === 'reject') throw new HttpError(400, 'گزارش تسویه رد نمی‌شود؛ اگر چیزی درست نیست آن را برای اصلاح برگردانید یا مبلغ تأییدشده را کم کنید.');
  if (!step.decisions.includes(input.decision)) throw new HttpError(400, 'این تصمیم در این مرحله نیست.');
  if (input.decision === 'return') {
    const reportAt = r.steps.findIndex((key) => stepDef(defOf(access, r), key)?.task === 'report');
    const now = new Date();
    const row = await changeRequest(
      { stepIndex: reportAt, signatures: {}, stepSince: now, remindedAt: null, updatedAt: now },
      and(eq(hrRequests.id, r.id), eq(hrRequests.status, 'pending'), eq(hrRequests.stepIndex, r.stepIndex)),
      viewer,
      'returned',
      { step: step.key, comment: withBehalf(standingFor(access, viewer.id, pathOf(r), whoOf(step)), input.comment) },
    );
    await tell(
      [ownerOf(access, r)],
      r.id,
      'گزارش تسویهٔ مأموریت برای اصلاح برگشت',
      `${fullName(viewer)} (${step.signer}): «${shorten(input.comment, 200)}»`,
      viewer.id,
    );
    return row;
  }
  const changed = input.amount !== undefined && input.amount !== settlement.approvedTotal;
  if (changed && step.sets !== 'amount') throw new HttpError(403, 'در این مرحله مبلغ عوض نمی‌شود.');
  if (changed && input.amount! > settlement.reportedTotal) {
    throw new HttpError(400, `هزینه‌های تأییدشده از هزینه‌های گزارش‌شده (${formatRial(settlement.reportedTotal)} ریال) بیشتر نمی‌شود.`);
  }
  const approvedTotal = changed ? input.amount! : settlement.approvedTotal;
  return approve(access, r, step, input.comment, changed ? { data: { ...r.data, settlement: { ...settlement, approvedTotal } } } : {}, changed ? approvedTotal : null);
}

hrRouter.post(
  '/hr/requests/:id/decision',
  route(async (req, res) => {
    const input = parse(decisionSchema, req.body);
    const access = await accessOf(currentUser(req));
    const r = await visibleRequest(access, req.params.id);
    const row = await decide(access, r, input);
    broadcastChange('hr');
    res.json(serialize(row, access, await batchMap([row.batchId])));
  }),
);

/** Approves several requests that wait on this person at once (only forms that allow it, e.g. advances). */
hrRouter.post(
  '/hr/decisions',
  route(async (req, res) => {
    const { ids } = parse(bulkSchema, req.body);
    const access = await accessOf(currentUser(req));
    let approved = 0;
    const failed: string[] = [];
    for (const id of [...new Set(ids)]) {
      const r = await requestOf(id);
      if (!r || !BULK_FORMS.includes(r.form) || !allowed(access, r).decide) {
        failed.push(id);
        continue;
      }
      try {
        await decide(access, r, { decision: 'approve', comment: '' });
        approved++;
      } catch {
        failed.push(id);
      }
    }
    if (approved > 0) broadcastChange('hr');
    res.json({ approved, failed });
  }),
);

/** Finance records the payment of a mission's advance, with the payment's reference. */
hrRouter.post(
  '/hr/requests/:id/paid',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const input = parse(paidSchema, req.body);
    const access = await accessOf(viewer);
    const r = await visibleRequest(access, req.params.id);
    if (!allowed(access, r).pay) throw new HttpError(403, 'این درخواست الان منتظر پرداخت از طرف شما نیست.');
    const moved = await enterStep(
      r,
      r.stepIndex + 1,
      viewer,
      access,
      { status: 'pending', stepIndex: r.stepIndex },
      { paymentRef: input.reference, paidAt: new Date(), paidDate: input.date ?? toJalali(new Date()) },
      { action: 'paid', step: 'payment', comment: [input.date && `تاریخ پرداخت ${input.date}`, input.reference && `سند پرداخت ${input.reference}`, input.comment].filter(Boolean).join(' · '), amount: r.amount },
    );
    await announce(moved, viewer, access);
    broadcastChange('hr');
    res.json(serialize(moved, access, new Map()));
  }),
);

/** The colleague confirms they received the advance (F-HR-009: «… دریافت شد»). */
hrRouter.post(
  '/hr/requests/:id/received',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const input = parse(receivedSchema, req.body);
    const access = await accessOf(viewer);
    const r = await visibleRequest(access, req.params.id);
    if (!allowed(access, r).receive) throw new HttpError(403, 'این درخواست منتظر تأیید دریافت شما نیست.');
    const moved = await enterStep(r, r.stepIndex + 1, viewer, access, { status: 'pending', stepIndex: r.stepIndex }, {}, { action: 'received', step: 'receipt', comment: input.comment, amount: r.amount });
    await announce(moved, viewer, access);
    broadcastChange('hr');
    res.json(serialize(moved, access, new Map()));
  }),
);

const costLine = z.object({
  title: z.string().trim().min(1, 'شرح هر هزینه را بنویسید.').max(SHORT_MAX),
  basis: z.string().trim().max(SHORT_MAX).optional().default(''),
  amount: amountField,
  note: z.string().trim().max(SHORT_MAX).optional().default(''),
});
const reportSchema = z.object({
  costs: z.array(costLine).max(MISSION_COSTS_MAX),
  note: z.string().trim().max(NOTE_MAX).optional().default(''),
});

/**
 * Back from the trip, the colleague reports what it really cost (F-HR-009: «گزارش تسویه مأموریت»), line by
 * line with its voucher; with no costs at all, the advance simply comes back. Sent again after a return.
 */
hrRouter.post(
  '/hr/requests/:id/report',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const input = parse(reportSchema, req.body);
    const access = await accessOf(viewer);
    const r = await visibleRequest(access, req.params.id);
    if (!allowed(access, r).report) throw new HttpError(403, 'این مأموریت منتظر گزارش تسویهٔ شما نیست.');
    const costs = input.costs.filter((c) => c.amount > 0 || c.basis || c.note);
    const total = missionTotal(costs);
    const before = settlementOf(r);
    const settlement: MissionSettlement = { costs, note: input.note, reportedTotal: total, approvedTotal: total, reportedAt: new Date().toISOString() };
    const moved = await enterStep(
      r,
      r.stepIndex + 1,
      viewer,
      access,
      { status: 'pending', stepIndex: r.stepIndex },
      { data: { ...r.data, settlement } },
      { action: 'reported', step: 'report', comment: [before ? 'گزارش اصلاح‌شده' : '', input.note].filter(Boolean).join(' · '), amount: total },
    );
    await announce(moved, viewer, access);
    broadcastChange('hr');
    res.json(serialize(moved, access, new Map()));
  }),
);

/** Finance records how the difference was settled: paid to the colleague, or returned by them. */
hrRouter.post(
  '/hr/requests/:id/settled',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const input = parse(paidSchema, req.body);
    const access = await accessOf(viewer);
    const r = await visibleRequest(access, req.params.id);
    const settlement = settlementOf(r);
    if (!allowed(access, r).settle || !settlement) throw new HttpError(403, 'این مأموریت منتظر تسویه از طرف شما نیست.');
    const balance = balanceOf(r) ?? 0;
    const moved = await enterStep(
      r,
      r.stepIndex + 1,
      viewer,
      access,
      { status: 'pending', stepIndex: r.stepIndex },
      { data: { ...r.data, settlement: { ...settlement, reference: input.reference, settledAt: new Date().toISOString(), settledDate: input.date ?? toJalali(new Date()) } } },
      {
        action: 'settled',
        step: 'settle',
        comment: [balanceLabel(balance), input.date && `تاریخ ${input.date}`, input.reference && `سند ${input.reference}`, input.comment].filter(Boolean).join(' · '),
        amount: Math.abs(balance),
      },
    );
    await announce(moved, viewer, access);
    broadcastChange('hr');
    res.json(serialize(moved, access, new Map()));
  }),
);

hrRouter.post(
  '/hr/requests/:id/cancel',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const { comment } = parse(reasonSchema, req.body);
    const access = await accessOf(viewer);
    const r = await visibleRequest(access, req.params.id);
    if (!allowed(access, r).cancel) throw new HttpError(403, 'این درخواست را نمی‌توانید لغو کنید.');
    const waiting = waitingOn(access, r);
    // An advance cancelled while HR closes the list goes one way or the other, never both.
    const row = await changeRequest(
      { status: 'cancelled', updatedAt: new Date() },
      and(eq(hrRequests.id, r.id), eq(hrRequests.status, r.status), r.batchId ? eq(hrRequests.batchId, r.batchId) : isNull(hrRequests.batchId)),
      viewer,
      'cancelled',
      { comment },
    );
    await tell([r.requesterId, r.subjectId, ...waiting], r.id, `${HR_FORMS[r.form].label} لغو شد`, `${fullName(viewer)}: «${shorten(comment, 200)}»`, viewer.id);
    broadcastChange('hr');
    res.json(serialize(row, access, new Map()));
  }),
);

// ——— The advance list (F-FI-007) ———

function serializeBatch(b: BatchRow, access: Access, items: RequestRow[], now = new Date()) {
  const live = items.filter((r) => r.status !== 'rejected' && r.status !== 'cancelled');
  const waiting = batchWaitingOn(access, b);
  return {
    id: b.id,
    number: b.number,
    listDate: b.listDate,
    status: b.status,
    preparedBy: { id: b.preparedById, name: b.preparedByName },
    count: live.length,
    /** Rows still to be paid: fewer than all of them once a part of the list was paid. */
    unpaid: live.filter((r) => r.status === 'approved').length,
    total: live.reduce((sum, r) => sum + r.amount, 0),
    waitingOn: waiting.map((id) => person(access.people, id)).filter(Boolean),
    waitingOnMe: waiting.includes(access.viewer.id),
    daysWaiting: daysSince(b.stepSince, now),
    paidDate: b.paidDate,
    paymentRef: b.paymentRef,
    createdAt: b.createdAt.toISOString(),
  };
}

async function batchItems(batchIds: string[]) {
  if (batchIds.length === 0) return new Map<string, RequestRow[]>();
  const rows = await db.select().from(hrRequests).where(inArray(hrRequests.batchId, batchIds)).orderBy(asc(hrRequests.subjectName));
  const map = new Map<string, RequestRow[]>();
  for (const r of rows) map.set(r.batchId!, [...(map.get(r.batchId!) ?? []), r]);
  return map;
}

hrRouter.get(
  '/hr/advances',
  route(async (req, res) => {
    const access = await accessOf(currentUser(req));
    if (!seesLists(access)) throw new HttpError(404, 'مسیر یافت نشد.');
    const pool = access.prepares ? await advancePool() : [];
    const lists = await db.select().from(hrBatches).orderBy(desc(hrBatches.createdAt));
    const items = await batchItems(lists.map((b) => b.id));
    res.json({
      canPrepare: access.prepares,
      nextListDate: nextListDay(access.hr.listDays, toJalali(new Date())),
      pool: pool.map((r) => serialize(r, access, new Map())),
      batches: lists.map((b) => serializeBatch(b, access, items.get(b.id) ?? [])),
    });
  }),
);

export async function visibleBatch(access: Access, id: string) {
  if (!seesLists(access)) throw new HttpError(404, 'این فهرست پیدا نشد.');
  const [b] = await db.select().from(hrBatches).where(eq(hrBatches.id, id));
  if (!b) throw new HttpError(404, 'این فهرست پیدا نشد.');
  return b;
}

export async function batchDetail(access: Access, b: BatchRow) {
  const items = (await batchItems([b.id])).get(b.id) ?? [];
  const events = await db
    .select()
    .from(hrEvents)
    .where(and(eq(hrEvents.recordType, 'batch'), eq(hrEvents.recordId, b.id)))
    .orderBy(asc(hrEvents.createdAt), asc(hrEvents.id));
  const batches = new Map([[b.id, b]]);
  const waiting = batchWaitingOn(access, b).includes(access.viewer.id);
  const marks = await paymentMarksOf(items.map((r) => r.id));
  // The rows paid together (one day, one document) are corrected together.
  const payments = new Map<string, { date: string; reference: string; ids: string[]; total: number; canFix: boolean }>();
  for (const r of items) {
    if (r.status !== 'done') continue;
    const key = `${r.paidDate}|${r.paymentRef}`;
    const paid = payments.get(key) ?? { date: r.paidDate, reference: r.paymentRef, ids: [], total: 0, canFix: true };
    payments.set(key, { ...paid, ids: [...paid.ids, r.id], total: paid.total + r.amount, canFix: paid.canFix && fixesPayment(access, marks.get(r.id)) });
  }
  return {
    ...serializeBatch(b, access, items),
    items: items.map((r) => {
      const mark = marks.get(r.id);
      return {
        ...serialize(r, access, batches),
        /** Why a row that had its turn is not paid. */
        unpaidReason: r.status === 'approved' && (mark?.action === 'pay_failed' || mark?.action === 'payment_undone') ? mark.comment : null,
        canUndo: r.status === 'done' && fixesPayment(access, mark),
      };
    }),
    payments: [...payments.values()].sort((x, y) => x.date.localeCompare(y.date)),
    events: events.map((e) => ({ id: e.id, action: e.action, actorName: e.actorName, actorPosition: e.actorPosition, comment: e.comment, amount: e.amount, at: e.createdAt.toISOString() })),
    can: { approve: b.status === 'finance' && waiting, pay: b.status === 'payment' && waiting, remove: b.status === 'payment' && access.financeManager },
  };
}

hrRouter.get(
  '/hr/batches/:id',
  route(async (req, res) => {
    const access = await accessOf(currentUser(req));
    res.json(await batchDetail(access, await visibleBatch(access, req.params.id)));
  }),
);

/** HR closes the list: the approved advances (all, or those chosen) go to the finance manager together. */
hrRouter.post(
  '/hr/batches',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const { ids } = parse(z.object({ ids: z.array(z.string().min(1).max(100)).max(500).optional() }), req.body);
    const access = await accessOf(viewer);
    if (!access.prepares) throw new HttpError(403, 'فهرست مساعده را منابع انسانی می‌بندد.');
    const pool = (await advancePool()).filter((r) => !ids || ids.includes(r.id));
    if (pool.length === 0) throw new HttpError(400, 'مساعدهٔ تأییدشده‌ای برای این فهرست نیست.');
    if (access.org.financeManagerIds.filter((id) => access.people.has(id)).length === 0) {
      throw new HttpError(400, 'در «ساختار سازمانی» مدیر مالی تعیین نشده است.');
    }
    const now = new Date();
    const month = toJalali(now, 'jYYYY/jMM');
    let closed: { batch: BatchRow; taken: RequestRow[]; total: number } | undefined;
    for (let attempt = 0; attempt < 5 && !closed; attempt++) {
      const [{ count }] = await db.select({ count: sql<number>`count(*)::int` }).from(hrBatches).where(like(hrBatches.number, `${month}-%`));
      try {
        closed = await db.transaction(async (tx) => {
          const [batch] = await tx
            .insert(hrBatches)
            .values({ id: newId('hrlist'), number: `${month}-${count + 1}`, listDate: toJalali(now), preparedById: viewer.id, preparedByName: fullName(viewer) })
            .returning();
          const taken = await tx
            .update(hrRequests)
            .set({ batchId: batch.id, updatedAt: now })
            .where(and(inArray(hrRequests.id, pool.map((r) => r.id)), eq(hrRequests.status, 'approved'), isNull(hrRequests.batchId)))
            .returning();
          if (taken.length === 0) throw conflict();
          for (const r of taken) await addEvent('request', r.id, viewer, 'listed', { comment: batchLabel(batch.number) }, tx);
          const total = taken.reduce((sum, r) => sum + r.amount, 0);
          await addEvent('batch', batch.id, viewer, 'list_closed', { amount: total, comment: `${toPersianDigits(taken.length)} درخواست` }, tx);
          return { batch, taken, total };
        });
      } catch (err) {
        const code = (err as { code?: string }).code ?? (err as { cause?: { code?: string } }).cause?.code;
        if (code !== '23505') throw err;
      }
    }
    if (!closed) throw new HttpError(409, 'بستن فهرست همین حالا ممکن نشد. دوباره امتحان کنید.');
    const { batch, taken, total } = closed;
    await tell(
      withSubstitutes(access, access.org.financeManagerIds),
      `list-${batch.id}`,
      `فهرست مساعده منتظر تأیید شما: ${batchLabel(batch.number)}`,
      `${fullName(viewer)} ${batchLabel(batch.number)} مساعده را با ${toPersianDigits(taken.length)} درخواست و جمع ${formatRial(total)} ریال فرستاده است.`,
      viewer.id,
      true,
    );
    broadcastChange('hr');
    res.status(201).json(await batchDetail(access, batch));
  }),
);

/** The finance manager approves the list; rows they take out are rejected with their reason. */
hrRouter.post(
  '/hr/batches/:id/approve',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const input = parse(
      z.object({
        removed: z.array(z.object({ id: z.string().min(1).max(100), comment: z.string().trim().min(1, 'علت حذف هر ردیف را بنویسید.').max(COMMENT_MAX) })).max(500).optional().default([]),
        comment: z.string().trim().max(COMMENT_MAX).optional().default(''),
      }),
      req.body,
    );
    const access = await accessOf(viewer);
    const b = await visibleBatch(access, req.params.id);
    if (b.status !== 'finance' || !batchWaitingOn(access, b).includes(viewer.id)) throw new HttpError(403, 'این فهرست منتظر تأیید شما نیست.');
    const items = ((await batchItems([b.id])).get(b.id) ?? []).filter((r) => r.status === 'approved');
    const behalf = onBehalf(access, access.org.financeManagerIds);
    const removed = new Map(input.removed.map((x) => [x.id, x.comment]));
    for (const id of removed.keys()) if (!items.some((r) => r.id === id)) throw new HttpError(400, 'ردیفی که حذف شد در این فهرست نیست.');
    const left = items.filter((r) => !removed.has(r.id));
    const status: BatchStatus = left.length === 0 ? 'closed' : 'payment';
    const now = new Date();
    const out = items.filter((r) => removed.has(r.id));
    const total = left.reduce((sum, r) => sum + r.amount, 0);
    const moved = await db.transaction(async (tx) => {
      const [moved] = await tx
        .update(hrBatches)
        .set({ status, stepSince: now, remindedAt: null, updatedAt: now })
        .where(and(eq(hrBatches.id, b.id), eq(hrBatches.status, 'finance')))
        .returning();
      if (!moved) throw conflict();
      for (const r of out) {
        await tx.update(hrRequests).set({ status: 'rejected', updatedAt: now }).where(eq(hrRequests.id, r.id));
        await addEvent('request', r.id, viewer, 'list_removed', { step: 'finance', comment: withBehalf(behalf, removed.get(r.id)) }, tx);
      }
      // Each advance keeps the finance manager's approval in its own history (and on its printed form).
      for (const r of left) await addEvent('request', r.id, viewer, 'list_approved', { step: 'finance', comment: withBehalf(behalf, batchLabel(b.number)) }, tx);
      await addEvent('batch', b.id, viewer, 'list_approved', { step: 'finance', comment: withBehalf(behalf, input.comment), amount: total }, tx);
      return moved;
    });
    for (const r of out) {
      await tell([r.subjectId], r.id, 'مساعدهٔ شما در مالی تأیید نشد', `${fullName(viewer)} (مدیر مالی): «${shorten(removed.get(r.id)!, 200)}»`, viewer.id);
    }
    if (status === 'payment') {
      await tell(
        withSubstitutes(access, access.org.paymentIds),
        `list-${b.id}`,
        `فهرست مساعده برای واریز: ${batchLabel(b.number)}`,
        `${fullName(viewer)} ${batchLabel(b.number)} مساعده را با ${toPersianDigits(left.length)} درخواست و جمع ${formatRial(total)} ریال برای واریز تأیید کرد.`,
        viewer.id,
        true,
      );
    }
    await tell([b.preparedById, ...withSubstitutes(access, access.org.hrManagerIds)], `list-${b.id}`, `${batchLabel(b.number)} مساعده در مالی تأیید شد`, removed.size > 0 ? `${toPersianDigits(removed.size)} ردیف از فهرست حذف شد.` : 'همهٔ ردیف‌ها تأیید شد.', viewer.id);
    broadcastChange('hr');
    res.json(await batchDetail(access, moved));
  }),
);

/**
 * A list's state after its rows changed: it waits for payment while a row of it is unpaid, and carries the last
 * day and the documents of what was paid. `again` starts its waiting time over (rows came back to be paid).
 */
export async function syncBatch(on: Writer, id: string, now: Date, again = false) {
  const rows = await on.select().from(hrRequests).where(eq(hrRequests.batchId, id));
  const paid = rows.filter((r) => r.status === 'done');
  const status: BatchStatus = rows.some((r) => r.status === 'approved') ? 'payment' : paid.length > 0 ? 'paid' : 'closed';
  const [row] = await on
    .update(hrBatches)
    .set({
      status,
      paidDate: paid.map((r) => r.paidDate).sort().at(-1) ?? '',
      paymentRef: [...new Set(paid.map((r) => r.paymentRef).filter(Boolean))].join('، '),
      ...(again ? { stepSince: now, remindedAt: null } : {}),
      updatedAt: now,
    })
    .where(eq(hrBatches.id, id))
    .returning();
  return row;
}

/** The list, held until the change is written, so two people never record the same rows twice. */
export async function lockBatch(on: Writer, id: string, status?: BatchStatus) {
  const [row] = await on.select().from(hrBatches).where(eq(hrBatches.id, id)).for('update');
  if (!row || (status && row.status !== status)) throw conflict();
  return row;
}

/** Those told when money that should have gone out did not: who prepared the list, HR and the finance manager. */
export const listWatchers = (access: Access, b: BatchRow) => [b.preparedById, ...withSubstitutes(access, access.org.hrManagerIds), ...withSubstitutes(access, access.org.financeManagerIds)];

export const tellUnpaid = (r: RequestRow, reason: string, actorId: string) =>
  tell([r.subjectId], r.id, 'واریز مساعدهٔ شما انجام نشد', `مبلغ ${formatRial(r.amount)} ریال هنوز به حساب شما واریز نشده است: «${shorten(reason, 200)}». بعد از رفع آن دوباره واریز می‌شود.`, actorId);

/** Finance records that the list was paid, all of it or without the rows that did not go through; those wait on. */
hrRouter.post(
  '/hr/batches/:id/paid',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const input = parse(
      z.object({
        date: z.string().refine(isValidJalaliDate, 'تاریخ واریز را درست وارد کنید.'),
        reference: z.string().trim().max(REFERENCE_MAX).optional().default(''),
        failed: z
          .array(z.object({ id: z.string().min(1).max(100), comment: z.string().trim().min(1, 'علت واریز نشدن هر ردیف را بنویسید.').max(COMMENT_MAX) }))
          .max(500)
          .optional()
          .default([]),
      }),
      req.body,
    );
    const access = await accessOf(viewer);
    const b = await visibleBatch(access, req.params.id);
    if (b.status !== 'payment' || !batchWaitingOn(access, b).includes(viewer.id)) throw new HttpError(403, 'این فهرست منتظر واریز از طرف شما نیست.');
    const behalf = onBehalf(access, access.org.paymentIds);
    const reasons = new Map(input.failed.map((x) => [x.id, x.comment]));
    const now = new Date();
    const { moved, paid, failed } = await db.transaction(async (tx) => {
      await lockBatch(tx, b.id, 'payment');
      const due = await tx.select().from(hrRequests).where(and(eq(hrRequests.batchId, b.id), eq(hrRequests.status, 'approved')));
      for (const id of reasons.keys()) if (!due.some((r) => r.id === id)) throw new HttpError(400, 'ردیفی که واریز نشد در این فهرست منتظر واریز نیست.');
      const failed = due.filter((r) => reasons.has(r.id));
      const ids = due.filter((r) => !reasons.has(r.id)).map((r) => r.id);
      const paid = ids.length
        ? await tx.update(hrRequests).set({ status: 'done', paymentRef: input.reference, paidDate: input.date, paidAt: now, updatedAt: now }).where(inArray(hrRequests.id, ids)).returning()
        : [];
      const note = withBehalf(behalf, [`تاریخ واریز ${input.date}`, input.reference && `سند ${input.reference}`].filter(Boolean).join(' · '));
      for (const r of paid) await addEvent('request', r.id, viewer, 'list_paid', { step: 'payment', comment: note, amount: r.amount }, tx);
      if (paid.length) await addEvent('batch', b.id, viewer, 'list_paid', { step: 'payment', comment: note, amount: paid.reduce((sum, r) => sum + r.amount, 0) }, tx);
      for (const r of failed) {
        const comment = withBehalf(behalf, reasons.get(r.id));
        await addEvent('request', r.id, viewer, 'pay_failed', { step: 'payment', comment }, tx);
        await addEvent('batch', b.id, viewer, 'pay_failed', { step: 'payment', comment: `${r.subjectName}: ${comment}`, amount: r.amount }, tx);
      }
      return { moved: await syncBatch(tx, b.id, now, true), paid, failed };
    });
    for (const r of paid) {
      await tell([r.subjectId], r.id, 'مساعدهٔ شما واریز شد', `مبلغ ${formatRial(r.amount)} ریال مساعده در تاریخ ${toPersianDigits(input.date)} به حساب شما واریز شد.`, viewer.id);
    }
    for (const r of failed) await tellUnpaid(r, reasons.get(r.id)!, viewer.id);
    if (failed.length) {
      await tell(listWatchers(access, b), `list-${b.id}`, `${batchLabel(b.number)}: ${toPersianDigits(failed.length)} ردیف واریز نشد`, failed.map((r) => `${r.subjectName}: «${shorten(reasons.get(r.id)!, 100)}»`).join('، '), viewer.id);
    } else {
      await tell([b.preparedById, ...withSubstitutes(access, access.org.hrManagerIds)], `list-${b.id}`, `${batchLabel(b.number)} مساعده واریز شد`, `واریز در تاریخ ${toPersianDigits(input.date)} ثبت شد.`, viewer.id);
    }
    broadcastChange('hr');
    res.json(await batchDetail(access, moved));
  }),
);

// ——— Settings ———

const idList = z.array(z.string().min(1).max(100)).max(ORG_ROLE_MAX);
// ——— Delegation («جانشین») ———

const delegationSchema = z.object({
  /** Whom the delegation is for; another person's only for HR. */
  personId: z.string().min(1).max(100).optional(),
  substituteId: z.string().min(1, 'جانشین را انتخاب کنید.').max(100),
  from: dateField,
  to: dateField,
  note: z.string().trim().max(SHORT_MAX).optional().default(''),
});

/** Keeps the delegations still in force now or later (the past ones are dropped). */
async function saveDelegations(list: Delegation[]) {
  const today = toJalali(new Date());
  const kept = list.filter((d) => delegationCurrent(d, today)).slice(-DELEGATIONS_MAX);
  await ensureSettings();
  await db
    .update(settings)
    .set({ hrServices: sql`jsonb_set(${settings.hrServices}, '{delegations}', ${JSON.stringify(kept)}::jsonb, true)` })
    .where(eq(settings.id, 'global'));
}

/** HR (not a substitute standing in for HR) sets and cancels anyone's delegation. */
const runsDelegations = (access: Access) => access.manage || access.org.hrManagerIds.includes(access.viewer.id);

function serializeDelegation(d: Delegation, access: Access, today = toJalali(new Date())) {
  const viewer = access.viewer.id;
  return {
    id: d.id,
    person: person(access.people, d.personId) ?? { id: d.personId, name: '—' },
    substitute: person(access.people, d.substituteId) ?? { id: d.substituteId, name: '—' },
    from: d.from,
    to: d.to,
    note: d.note,
    active: d.from <= today && today <= d.to,
    mine: d.personId === viewer,
    standing: d.substituteId === viewer,
    canCancel: d.personId === viewer || d.createdBy === viewer || runsDelegations(access),
  };
}

/** The delegations this person is part of (all of them for HR), now and ahead. */
hrRouter.get(
  '/hr/delegations',
  route(async (req, res) => {
    const access = await accessOf(currentUser(req));
    const today = toJalali(new Date());
    const viewer = access.viewer.id;
    const current = access.hr.delegations.filter((d) => delegationCurrent(d, today));
    const visible = access.seesAll ? current : current.filter((d) => d.personId === viewer || d.substituteId === viewer);
    res.json({
      delegations: visible.sort((a, b) => a.from.localeCompare(b.from)).map((d) => serializeDelegation(d, access, today)),
      canSetForOthers: runsDelegations(access),
    });
  }),
);

/**
 * An approver names a substitute for the days they are away (HR may do it for anyone). It replaces the same
 * person's delegation for overlapping days, and the substitute is told.
 */
hrRouter.post(
  '/hr/delegations',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const input = parse(delegationSchema, req.body);
    const access = await accessOf(viewer);
    const personId = input.personId ?? viewer.id;
    if (personId !== viewer.id && !runsDelegations(access)) throw new HttpError(403, 'جانشین هر کس را خودش یا منابع انسانی تعیین می‌کند.');
    if (!access.people.has(personId)) throw new HttpError(400, 'همکار پیدا نشد.');
    if (!access.people.has(input.substituteId)) throw new HttpError(400, 'جانشین باید همکار فعال با حساب پرتال باشد.');
    if (input.substituteId === personId) throw new HttpError(400, 'هر کس جانشین خودش نمی‌شود.');
    const today = toJalali(new Date());
    if (input.to < input.from) throw new HttpError(400, 'تاریخ پایان پیش از تاریخ شروع است.');
    if (input.to < today) throw new HttpError(400, 'این روزها گذشته است.');
    const start = jalaliToDate(input.from);
    const end = jalaliToDate(input.to);
    if (start && end && (end.getTime() - start.getTime()) / 86_400_000 >= DELEGATION_DAYS_MAX) {
      throw new HttpError(400, `جانشینی حداکثر ${toPersianDigits(DELEGATION_DAYS_MAX)} روز است.`);
    }
    const made: Delegation = {
      id: newId('hrdel'),
      personId,
      substituteId: input.substituteId,
      from: input.from,
      to: input.to,
      note: input.note,
      createdBy: viewer.id,
      createdAt: new Date().toISOString(),
    };
    const overlaps = (d: Delegation) => d.personId === personId && d.from <= made.to && made.from <= d.to;
    await saveDelegations([...access.hr.delegations.filter((d) => !overlaps(d)), made]);
    const away = person(access.people, personId)!.name;
    const sub = person(access.people, input.substituteId)!.name;
    await tell(
      [input.substituteId],
      'inbox',
      `جانشین ${away} هستید`,
      `از ${toPersianDigits(made.from)} تا ${toPersianDigits(made.to)} درخواست‌ها و فهرست‌هایی که منتظر ${away} است در کارتابل شما هم می‌آید و می‌توانید به جانشینی از او تصمیم بگیرید.${made.note ? ` «${shorten(made.note, 150)}»` : ''}`,
      viewer.id,
      true,
    );
    if (personId !== viewer.id) await tell([personId], 'inbox', `جانشین شما: ${sub}`, `از ${toPersianDigits(made.from)} تا ${toPersianDigits(made.to)}.`, viewer.id);
    await audit(viewer, {
      action: 'create',
      entity: 'settings',
      id: made.id,
      title: `جانشین ${away} در اداری و منابع انسانی`,
      detail: `${sub} از ${made.from} تا ${made.to}${made.note ? ` · ${made.note}` : ''}`,
    });
    broadcastChange('hr');
    res.status(201).json(serializeDelegation(made, access, today));
  }),
);

hrRouter.delete(
  '/hr/delegations/:id',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const access = await accessOf(viewer);
    const d = access.hr.delegations.find((x) => x.id === req.params.id);
    if (!d) throw new HttpError(404, 'این جانشینی پیدا نشد.');
    if (!serializeDelegation(d, access).canCancel) throw new HttpError(403, 'این جانشینی را نمی‌توانید لغو کنید.');
    await saveDelegations(access.hr.delegations.filter((x) => x.id !== d.id));
    const away = person(access.people, d.personId)?.name ?? '';
    await tell([d.substituteId], 'inbox', `جانشینی ${away} لغو شد`, `از این پس کارهای ${away} در کارتابل شما نمی‌آید.`, viewer.id);
    await audit(viewer, {
      action: 'delete',
      entity: 'settings',
      id: d.id,
      title: `لغو جانشین ${away} در اداری و منابع انسانی`,
      detail: `${person(access.people, d.substituteId)?.name ?? ''} از ${d.from} تا ${d.to}`,
    });
    broadcastChange('hr');
    res.json({ ok: true });
  }),
);

const settingsSchema = z.object({
  org: z.object({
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
    hrManagerIds: idList,
    financeManagerIds: idList,
    paymentIds: idList,
    ceoIds: idList,
  }),
  hr: z.object({
    attendanceUrl: z.union([z.literal(''), z.string().trim().max(300).refine((u) => /^https?:\/\/\S+$/.test(u), 'آدرس سامانهٔ حضور و غیاب باید با http:// یا https:// شروع شود.')]),
    listDays: z.array(z.number().int().min(1).max(LIST_DAY_MAX)).min(1, 'دست‌کم یک روز برای بستن فهرست مساعده بگذارید.').max(LIST_DAYS_MAX),
    maxPerMonth: z.number().int().min(1).max(MAX_PER_MONTH_LIMIT),
    probationMonths: z.number().int().min(0).max(PROBATION_MONTHS_MAX),
    insurancePlans: z.array(z.string().trim().min(1).max(INSURANCE_TEXT_MAX)).max(INSURANCE_PLANS_MAX),
  }),
});
const settingsChangeSchema = z.object({ org: settingsSchema.shape.org.partial(), hr: settingsSchema.shape.hr.partial() }).partial();

hrRouter.get(
  '/hr/settings',
  route(async (req, res) => {
    const access = await accessOf(currentUser(req));
    if (!access.manage && !access.seesAll) throw new HttpError(404, 'مسیر یافت نشد.');
    const { lastListReminder: _ignored, ...hr } = access.hr as HrSettings & { lastListReminder?: string };
    res.json({ org: access.org, hr, departments: (await ensureSettings()).departments, canManage: access.manage });
  }),
);

/** Checks and saves the given parts of «ساختار سازمانی» and the section's own settings; what is left out stays. */
export async function saveHrSettings(viewer: SessionUser, body: unknown) {
  if (!can(viewer, 'hr.manage')) throw new HttpError(403, 'فقط مدیر اداری و منابع انسانی تنظیمات این بخش را تغییر می‌دهد.');
  const input = parse(settingsChangeSchema, body);
  const portal = await ensureSettings();
  const people = await activePeople();
  const [orgBefore, previous] = await Promise.all([loadOrg(), loadHrSettings()]);
  let org = structureOf(orgBefore);
  if (input.org) {
    const seen = new Map<string, string>();
    for (const deputy of input.org.deputies ?? []) {
      if (deputy.personId && !people.has(deputy.personId)) throw new HttpError(400, `معاون «${deputy.title}» باید همکار فعال با حساب پرتال باشد.`);
      for (const department of deputy.departments) {
        if (!portal.departments.includes(department)) throw new HttpError(400, `واحد «${department}» در فهرست واحدهای پرتال نیست.`);
        const other = seen.get(department);
        if (other) throw new HttpError(400, `واحد «${department}» هم زیر «${other}» است و هم زیر «${deputy.title}». هر واحد فقط زیر یک معاونت است.`);
        seen.set(department, deputy.title);
      }
    }
    if (input.org.deputies && new Set(input.org.deputies.map((d) => d.id)).size !== input.org.deputies.length) throw new HttpError(400, 'دو معاونت با یک شناسه ثبت شده است.');
    const changes: Partial<OrgStructure> = {};
    if (input.org.deputies) changes.deputies = input.org.deputies.map((d) => ({ ...d, departments: [...new Set(d.departments)] }));
    for (const role of ORG_ROLES) {
      const ids = input.org[role.key];
      if (!ids) continue;
      for (const id of ids) if (!people.has(id)) throw new HttpError(400, `«${role.label}» باید همکار فعال با حساب پرتال باشد.`);
      changes[role.key] = [...new Set(ids)];
    }
    if (Object.keys(changes).length > 0) {
      org = await saveOrgStructure(viewer, changes);
      await recordOrg(viewer, orgBefore, await loadOrg());
      broadcastChange('org');
    }
  }
  const { lastListReminder, delegations, ...hrBefore } = previous;
  let hr: HrSettings = hrBefore;
  if (input.hr && Object.keys(input.hr).length > 0) {
    hr = hrSettings({ ...hrBefore, ...input.hr });
    await db
      .update(settings)
      .set({ hrServices: { ...hr, ...(lastListReminder ? { lastListReminder } : {}), delegations } })
      .where(eq(settings.id, 'global'));
  }
  await recordScope(viewer, 'hr', hrBefore, hr);
  broadcastChange('hr');
  broadcastChange('recruitment');
  return { org, hr, departments: portal.departments, canManage: true };
}

hrRouter.put(
  '/hr/settings',
  route(async (req, res) => {
    res.json(await saveHrSettings(currentUser(req), req.body));
  }),
);

/**
 * On a working morning: approvers are reminded of requests and lists that have waited on them for
 * REMIND_AFTER_WORKDAYS working days (and again every as many days after), and on a list day HR is told
 * how many approved advances wait for the list. Returns how many reminders went out.
 */
export async function processHrReminders(now = new Date()) {
  if (now.getHours() < REMIND_HOUR) return 0;
  const pending = await db.select().from(hrRequests).where(eq(hrRequests.status, 'pending'));
  const lists = await db.select().from(hrBatches).where(inArray(hrBatches.status, ['finance', 'payment']));
  const hr = await loadHrSettings();
  const today = toJalali(now);
  const listDay = isListDay(hr.listDays, today) && hr.lastListReminder !== today;
  if ((pending.length === 0 && lists.length === 0 && !listDay) || (await isDayOff(now))) return 0;
  // The substitutes of those away today are reminded too.
  const access = await loadEngine(now);
  const { org } = access;
  const cache = new Map<string, boolean>();
  let reminded = 0;
  for (const r of pending) {
    // The settlement report is asked for only after the trip's last day.
    const step = currentStep(access, r);
    if (step?.task === 'report' && !tripOver(r, today)) continue;
    const after = defOf(access, r).remindAfter ?? REMIND_AFTER_WORKDAYS;
    if (after === 0 || (await workdaysBetween(r.remindedAt ?? r.stepSince, now, cache)) < after) continue;
    const [claimed] = await db
      .update(hrRequests)
      .set({ remindedAt: now })
      .where(and(eq(hrRequests.id, r.id), eq(hrRequests.stepIndex, r.stepIndex), eq(hrRequests.status, 'pending')))
      .returning({ id: hrRequests.id });
    if (!claimed) continue;
    const days = await workdaysBetween(r.stepSince, now, cache);
    await tell(
      waitingOn(access, r),
      r.id,
      step?.task === 'receive'
        ? 'یادآوری: دریافت مساعدهٔ مأموریت را تأیید کنید'
        : step?.task === 'report'
          ? 'یادآوری: گزارش تسویهٔ مأموریت را بفرستید'
          : `یادآوری: ${HR_FORMS[r.form].label} منتظر شما است`,
      step?.task === 'report'
        ? `مأموریت ${titleOf(r)} تمام شده است؛ هزینه‌های واقعی را بنویسید تا تسویه شود.`
        : `درخواست ${titleOf(r)} ${toPersianDigits(days)} روز کاری است منتظر شما است.`,
      undefined,
      step?.task !== 'receive' && step?.task !== 'report',
    );
    reminded++;
  }
  for (const b of lists) {
    if ((await workdaysBetween(b.remindedAt ?? b.stepSince, now, cache)) < REMIND_AFTER_WORKDAYS) continue;
    const [claimed] = await db
      .update(hrBatches)
      .set({ remindedAt: now })
      .where(and(eq(hrBatches.id, b.id), eq(hrBatches.status, b.status)))
      .returning({ id: hrBatches.id });
    if (!claimed) continue;
    await tell(
      batchWaitingOn(access, b),
      `list-${b.id}`,
      `یادآوری: ${batchLabel(b.number)} مساعده`,
      `${batchLabel(b.number)} مساعده ${toPersianDigits(await workdaysBetween(b.stepSince, now, cache))} روز کاری است ${b.status === 'finance' ? 'منتظر تأیید' : 'منتظر واریز'} است.`,
      undefined,
      true,
    );
    reminded++;
  }
  if (listDay) {
    const [row] = await db.select({ hr: settings.hrServices }).from(settings).where(eq(settings.id, 'global'));
    if (row?.hr?.lastListReminder !== today) {
      await db.update(settings).set({ hrServices: { ...(row?.hr ?? {}), lastListReminder: today } }).where(eq(settings.id, 'global'));
      const pool = await advancePool();
      if (pool.length > 0) {
        await tell(
          withSubstitutes(access, org.hrManagerIds),
          'list',
          'امروز روز بستن فهرست مساعده است',
          `${toPersianDigits(pool.length)} مساعدهٔ تأییدشده با جمع ${formatRial(pool.reduce((sum, r) => sum + r.amount, 0))} ریال منتظر فهرست است. فهرست را ببندید و برای مالی بفرستید.`,
        );
        reminded++;
      }
    }
  }
  return reminded;
}
