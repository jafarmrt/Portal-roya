import { and, asc, desc, eq, inArray, like, or, sql } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { toJalali, toPersianDigits } from '../../shared/jalali.js';
import { REMIND_AFTER_WORKDAYS, REMIND_HOUR } from '../../shared/hrServices.js';
import {
  CASE_ROLE_MAX,
  CASE_ROLES,
  caseAbout,
  type CaseFormDef,
  caseNumber,
  type CaseRoles,
  type CaseStatus,
  type CaseStepDef,
  type CaseValues,
  checkValues,
  formFields,
  groupFields,
  isConfidential,
  isExecution,
  startersOf,
  startsOn,
  stepApplies,
  stepDef,
  versionKey,
} from '../../shared/hrCases.js';
import { isCodedForm } from '../../shared/codedForms.js';
import { inPilotGroup } from '../../shared/features.js';
import { can, type SessionUser } from '../auth.js';
import { checkRoom, fileName, receiveFiles } from '../candidateFiles.js';
import { preparedMove } from '../employeeMove.js';
import { isDayOff } from '../dayWeek.js';
import { db } from '../db/index.js';
import { employees, hrCases, hrEvents } from '../db/schema.js';
import { CASE_ROLE_IDS } from '../../shared/orgPaths.js';
import { loadOrg, saveHolders } from '../org.js';
import { recordOrg } from '../orgHistory.js';
import { caseRolesOf } from '../orgStructure.js';
import { broadcastChange } from '../events.js';
import { featureConfig } from '../features.js';
import { HttpError, currentUser, newId, parse, route } from '../http.js';
import { createNotifications } from '../notify.js';
import { caseFile, caseFilesDir, claimCaseFiles, storeCaseFile } from '../processFiles.js';
import { activePeople, person, shorten, workdaysBetween } from '../people.js';
import {
  approversOf,
  currentDef,
  type Engine,
  loadEngine,
  missingSigner,
  nextStep,
  partsOf,
  passesItself,
  type Shape,
  signParts,
  standingFor,
  standsFor,
  stepSigners,
  waitingOn,
  waitingSince,
  waitsFor,
  withStanding,
} from '../processEngine.js';
import type { FormBook } from '../processForms.js';
import { fullName } from '../serializers.js';
import { ensureSettings } from '../settings.js';


// «ویژهٔ مدیران»: the HR forms a manager or HR starts about a unit or a colleague. What a form asks and whom
// it goes past is read from the version of it the case started with (processForms.ts). They live apart from the
// colleagues' own requests (routes/hr.ts) and share its history table and notifications.
// Every rule is checked here; the pages only show what these answers allow.

export const hrCasesRouter = Router();

type CaseRow = typeof hrCases.$inferSelect;

export interface Access extends Engine {
  forms: FormBook;
  viewer: SessionUser;
  manage: boolean;
  /** HR's managers and the holders of «مدیریت اداری و منابع انسانی» read every case and start any. */
  seesAll: boolean;
  /** «کارشناس اداری و منابع انسانی»: reads and sends every form but the confidential ones, and signs or cancels none. */
  prepares: boolean;
  ceo: boolean;
  payer: boolean;
  finance: boolean;
  /** In the pilot group: starts on a form's version in pilot. */
  pilot: boolean;
  headed: string[];
  deputyOf: string[];
  departments: string[];
}

export async function accessOf(viewer: SessionUser): Promise<Access> {
  const [engine, portal, features] = await Promise.all([loadEngine(), ensureSettings(), featureConfig()]);
  const { org, heads } = engine;
  const manage = can(viewer, 'hr.manage');
  return {
    ...engine,
    viewer,
    manage,
    seesAll: manage || org.hrManagerIds.includes(viewer.id),
    prepares: can(viewer, 'hr.prepare'),
    ceo: org.ceoIds.includes(viewer.id),
    payer: org.paymentIds.includes(viewer.id),
    finance: org.financeManagerIds.includes(viewer.id),
    pilot: inPilotGroup(features, viewer),
    headed: [...heads.entries()].filter(([, id]) => id === viewer.id).map(([d]) => d),
    deputyOf: org.deputies.filter((d) => d.personId === viewer.id).flatMap((d) => d.departments),
    departments: portal.departments,
  };
}

const isMine = (access: Access, c: Pick<CaseRow, 'requesterId'>) => c.requesterId === access.viewer.id;

/** People named in the case who read it: the colleague (where the form says so) and, e.g., a handover's receiver. */
function namedReaders(access: Access, c: Shape): string[] {
  const def = access.forms.of(c);
  const ids = def.subjectSees && c.subjectId ? [c.subjectId] : [];
  for (const f of formFields(def)) if (f.type === 'person' && f.sees && typeof c.data[f.key] === 'string') ids.push(c.data[f.key] as string);
  return ids;
}

/** Whether the viewer reads a case: who sent it, HR, whoever its chain reached, and anyone who acted on it. */
function sees(access: Access, c: CaseRow, acted: Set<string>) {
  const me = access.viewer.id;
  if (access.seesAll || (access.prepares && !isConfidential(access.forms.of(c)))) return true;
  if (isMine(access, c) || acted.has(c.id) || namedReaders(access, c).includes(me)) return true;
  // Whoever is told once it is approved reads it from then on, whether it is carried out yet or not.
  const approved = c.status === 'done' || isExecution(currentDef(access, c));
  const reached = c.status === 'done' ? c.steps : c.steps.slice(0, c.stepIndex + 1);
  for (const key of reached) {
    const def = stepDef(access.forms.of(c), key);
    // A step the case did not need gives its people no sight of it.
    if (!def || !stepApplies(access.forms.of(c), def, c.data)) continue;
    const parts = partsOf(access, c, def);
    if (parts ? parts.some((p) => p.ids.includes(me)) : approversOf(access, c, def.who).includes(me)) return true;
  }
  const told = access.forms.of(c).notifyDone ?? [];
  return approved && ((told.includes('payment') && access.payer) || (told.includes('finance') && access.finance));
}

async function actedOn(viewerId: string) {
  const rows = await db
    .selectDistinct({ id: hrEvents.recordId })
    .from(hrEvents)
    .where(and(eq(hrEvents.recordType, 'case'), eq(hrEvents.actorId, viewerId)));
  return new Set(rows.map((r) => r.id));
}

const daysSince = (from: Date, now = new Date()) => Math.max(0, Math.floor((now.getTime() - from.getTime()) / 86_400_000));

/** A person field's colleague by name, as it was when the case was sent. */
const personNames = (c: Pick<CaseRow, 'data'>) => {
  const names: Record<string, string> = {};
  for (const [k, v] of Object.entries(c.data)) if (k.endsWith('Name') && typeof v === 'string') names[k.slice(0, -4)] = v;
  return names;
};

export function serialize(access: Access, c: CaseRow, now = new Date()) {
  const def = currentDef(access, c);
  const waiting = waitingOn(access, c);
  const startsLater = waitsFor(access, c);
  const finished = c.status === 'done';
  const named = (ids: string[]) => ids.map((id) => person(access.people, id)!).filter(Boolean);
  return {
    id: c.id,
    form: c.form,
    formVersion: c.formVersion,
    number: c.number,
    requester: { id: c.requesterId, name: c.requesterName },
    subject: c.subjectId || c.subjectName ? { id: c.subjectId, name: c.subjectName, code: c.subjectCode, position: c.subjectPosition } : null,
    department: c.department,
    requestDate: c.requestDate,
    data: c.data,
    names: personNames(c),
    stepData: c.stepData,
    status: c.status,
    steps: c.steps.map((key, i) => {
      const s = stepDef(access.forms.of(c), key)!;
      const current = i === c.stepIndex && c.status === 'pending';
      const parts = current ? partsOf(access, c, s) : null;
      return {
        step: key,
        label: s.label,
        signer: s.signer,
        execution: isExecution(s),
        skipped: !stepApplies(access.forms.of(c), s, c.data),
        state: finished || i < c.stepIndex ? 'done' : current ? 'current' : 'later',
        approvers: named(stepSigners(access, c, s)),
        parts: parts?.map((p) => ({ key: p.key, label: p.label, approvers: named(p.signers), signed: c.signatures[p.key] ?? null })) ?? null,
      };
    }),
    currentStep: def?.key ?? null,
    stepSince: c.stepSince.toISOString(),
    waitingOn: named(waiting),
    waitingOnMe: waiting.includes(access.viewer.id),
    mine: isMine(access, c),
    stuck: c.status === 'pending' && waiting.length === 0 && !(def && startsLater && stepSigners(access, c, def).length > 0),
    /** Every approval is there; what is left is to carry it out, from this day on when it is still to come. */
    executing: isExecution(def),
    startsLater,
    daysWaiting: daysSince(waitingSince(access, c), now),
    formCode: c.formCode,
    formRevision: c.formRevision,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}

function allowed(access: Access, c: CaseRow) {
  const def = currentDef(access, c);
  // «اجرا» may be done ahead of its day, by whoever it will wait on.
  const waitsOnMe = waitingOn(access, c).includes(access.viewer.id) || Boolean(def && isExecution(def) && stepSigners(access, c, def).includes(access.viewer.id));
  return {
    decide: Boolean(def && waitsOnMe),
    decisions: def && waitsOnMe ? def.decisions : [],
    edit: c.status === 'returned' && isMine(access, c),
    // What everyone approved is no longer its sender's to take back.
    cancel: isExecution(def) ? access.seesAll : (c.status === 'pending' || c.status === 'returned') && (isMine(access, c) || access.manage),
  };
}

async function caseOf(id: string) {
  const [row] = await db.select().from(hrCases).where(eq(hrCases.id, id));
  return row;
}

export async function visibleCase(access: Access, id: string) {
  const c = await caseOf(id);
  if (!c || !sees(access, c, await actedOn(access.viewer.id))) throw new HttpError(404, 'این فرم پیدا نشد.');
  return c;
}

type Action = 'submitted' | 'resubmitted' | 'approved' | 'executed' | 'auto_approved' | 'rejected' | 'returned' | 'cancelled';

/** The database, or a transaction in it: a case's new state and its line of history are written together. */
type Runner = Pick<typeof db, 'insert' | 'update'>;

async function addEvent(on: Runner, id: string, actor: Pick<SessionUser, 'id' | 'firstName' | 'lastName' | 'position'>, action: Action, step: string | null = null, comment = '') {
  await on.insert(hrEvents).values({
    recordType: 'case',
    recordId: id,
    step: step as never,
    action,
    actorId: actor.id,
    actorName: fullName(actor),
    actorPosition: actor.position,
    comment,
  });
}

type Named = Pick<CaseRow, 'form' | 'formVersion' | 'subjectName' | 'requesterName' | 'department' | 'number'>;
/** «آموزش واحدی فروش», «جابه‌جایی علی رضایی». */
const nameOf = (access: Engine, c: Named) => `${access.forms.of(c).label} ${caseAbout(access.forms.of(c), { subject: c.subjectName, requester: c.requesterName, department: c.department })}`;
const titleOf = (access: Engine, c: Named) =>
  `${nameOf(access, c)} (شمارهٔ ${toPersianDigits(c.number)})`;

async function tell(ids: (string | null | undefined)[], c: CaseRow, title: string, message: string, actorId?: string, email = false) {
  const to = [...new Set(ids.filter((id): id is string => Boolean(id) && id !== actorId))];
  await createNotifications(to, { title, message, type: 'hr', linkTab: 'hr', linkId: `case-${c.id}` }, { email });
}

const conflict = () => new HttpError(409, 'وضعیت این فرم همین حالا عوض شد. صفحه را تازه کنید.');

/**
 * Moves a case into step `index`, passing over the steps it does not need (see passesItself). Past the last
 * step it is done. The update lands only while the case is still where `expected` says; `on` is a transaction,
 * so the case never moves without its history.
 */
async function enterStep(
  on: Runner,
  access: Access,
  c: CaseRow,
  index: number,
  actor: SessionUser,
  expected: { status: CaseStatus; stepIndex: number },
  extra: Partial<CaseRow> = {},
  lead?: { action: Action; step?: string | null; comment?: string },
) {
  const next = { ...c, ...extra };
  const { index: i, done, passed, signatures } = nextStep(access, next, index, actor);
  const now = new Date();
  const [moved] = await on
    .update(hrCases)
    .set({ ...extra, signatures, status: done ? 'done' : 'pending', stepIndex: done ? next.steps.length : i, stepSince: now, remindedAt: null, updatedAt: now })
    .where(and(eq(hrCases.id, c.id), eq(hrCases.status, expected.status), eq(hrCases.stepIndex, expected.stepIndex)))
    .returning();
  if (!moved) throw conflict();
  if (lead) await addEvent(on, moved.id, actor, lead.action, lead.step ?? null, lead.comment ?? '');
  for (const step of passed) await addEvent(on, moved.id, actor, 'auto_approved', step.key);
  return moved;
}

/** Tells whoever carries a case out that it is theirs now. */
const askToExecute = (access: Engine, c: CaseRow, step: CaseStepDef, ids: string[], actorId?: string) =>
  tell(ids, c, `منتظر شما: ${nameOf(access, c)}`, `${titleOf(access, c)} تأیید شده و «${step.label}» با شماست. پس از انجام، «${step.approveLabel ?? 'انجام شد'}» را بزنید.`, actorId, true);

/** Tells whoever the case now waits on, or its people once it is through; `acted` is the step just signed. */
async function announce(access: Access, c: CaseRow, actor: SessionUser, acted?: CaseStepDef) {
  const def = access.forms.of(c);
  const people = [c.requesterId, ...namedReaders(access, c)];
  if (c.status === 'done' && isExecution(acted)) {
    // Someone whose account was closed by it has nobody to read this.
    await tell(people.filter((id) => id && access.people.has(id) && !(def.id === 'exit' && id === c.subjectId)), c, `${def.label} اجرا شد`, `${titleOf(access, c)}: ${def.doneText}`, actor.id);
    return;
  }
  const extra = (def.notifyDone ?? []).flatMap((r) => (r === 'payment' ? access.org.paymentIds : r === 'finance' ? access.org.financeManagerIds : access.org.hrManagerIds));
  if (c.status === 'done') {
    await tell([...people, ...extra], c, `${def.label} تأیید شد`, `${titleOf(access, c)}: ${def.doneText}`, actor.id);
    return;
  }
  const step = currentDef(access, c);
  if (!step) return;
  if (isExecution(step)) {
    const signers = stepSigners(access, c, step);
    const later = waitsFor(access, c);
    if (!isExecution(acted)) {
      const next = `«${step.label}» ${later ? `از ${toPersianDigits(later)} ` : ''}با ${step.signer} است${later ? '' : ' و پس از انجام خبر می‌گیرید'}.`;
      await tell([...people, ...extra].filter((id) => later || !id || !signers.includes(id)), c, `${def.label} تأیید شد`, `${titleOf(access, c)} همهٔ تأییدها را گرفت. ${next}`, actor.id);
    }
    // Before its day it asks nobody; processCaseReminders does on that morning.
    if (!later) await askToExecute(access, c, step, signers, actor.id);
    return;
  }
  await tell(
    waitingOn(access, c),
    c,
    `منتظر شما: ${nameOf(access, c)}`,
    `${c.requesterName} ${titleOf(access, c)} را فرستاده است و «${step.label}» با شماست. «اداری و منابع انسانی» را باز کنید.`,
    actor.id,
    true,
  );
}

/** Every step the case will need someone for has someone before it is sent. */
function requireApprovers(access: Access, c: Shape & { steps: string[] }) {
  const missing = missingSigner(access, c);
  if (missing) throw new HttpError(400, `برای «${missing.name}» در تنظیمات «اداری و منابع انسانی» کسی تعیین نشده است. لطفاً به منابع انسانی خبر دهید.`);
}

// ——— Who may start what ———

/**
 * The units whose colleagues (or whose training) this person files for: their own, or all for HR and the CEO.
 * HR's specialists file for all of them too, except a confidential form.
 */
function unitsOf(access: Access, def?: CaseFormDef) {
  if (access.seesAll || access.ceo || (access.prepares && !(def && isConfidential(def)))) return access.departments;
  return [...new Set([...access.headed, ...access.deputyOf])];
}

/** The units this person may send a given form for: those they manage, and their own where anyone may send it. */
function unitsFor(access: Access, def: CaseFormDef) {
  const starters = startersOf(def);
  const managed = unitsOf(access, def);
  if (starters.who === 'managers') return managed;
  const own = access.viewer.department;
  if (starters.who === 'everyone') return [...new Set([own, ...managed])];
  return [...new Set([own, ...managed])].filter((d) => starters.units.includes(d));
}

/** Whether this person starts this form at all. */
const mayStart = (access: Access, def: CaseFormDef) => unitsFor(access, def).length > 0;

const formSchema = z.object({
  form: z.string().min(1).max(100),
  subjectId: z.string().min(1).max(100).optional(),
  data: z.record(z.string(), z.unknown()).optional().default({}),
  comment: z.string().trim().max(1500).optional().default(''),
});

interface Built {
  form: string;
  version: number;
  def: CaseFormDef;
  subject: { id: string; firstName: string; lastName: string; position: string; department: string; employeeCode: string } | null;
  department: string;
  data: CaseValues;
}

/** The version of a form a new case starts on. */
function startable(access: Access, form: string) {
  const current = isCodedForm(form) ? null : access.forms.startable(form, access.pilot);
  if (!current) throw new HttpError(400, 'این فرم در پرتال نیست.');
  return current;
}

/** Checks a form's fields and whom it is about, and that this person may send it. */
async function build(access: Access, input: z.infer<typeof formSchema>, { version, def }: { version: number; def: CaseFormDef }): Promise<Built> {
  const form = input.form;
  const units = unitsFor(access, def);
  if (units.length === 0) {
    throw new HttpError(403, startersOf(def).who === 'managers' ? 'این فرم را مدیران واحدها و منابع انسانی می‌فرستند.' : 'این فرم برای واحد شما نیست.');
  }
  const people = await db
    .select({ id: employees.id, department: employees.department, firstName: employees.firstName, lastName: employees.lastName })
    .from(employees)
    .where(eq(employees.isActive, true));
  const byId = new Map(people.map((p) => [p.id, p]));
  const checked = checkValues(formFields(def), input.data, { departments: access.departments, hasPerson: (id) => byId.has(id) });
  if ('error' in checked) throw new HttpError(400, checked.error);
  const data = checked.values;
  // A person field keeps the colleague's name and unit as they were, for the printed form and the chain.
  for (const f of formFields(def)) {
    if (f.type !== 'person' || typeof data[f.key] !== 'string') continue;
    const p = byId.get(data[f.key] as string)!;
    data[`${f.key}Name`] = fullName(p);
    data[`${f.key}Department`] = p.department;
  }
  if (def.subject === 'none') {
    // Without a field for it, the unit is the sender's own.
    const asks = formFields(def).some((f) => f.key === 'department');
    const department = asks ? String(data.department ?? '') : units.includes(access.viewer.department) ? access.viewer.department : units[0];
    if (!units.includes(department)) throw new HttpError(403, 'این فرم را فقط برای واحد خودتان می‌توانید بفرستید.');
    return { form, version, def, subject: null, department, data };
  }
  if (!input.subjectId) throw new HttpError(400, `${def.subjectLabel ?? 'همکار'} را انتخاب کنید.`);
  const [subject] = await db.select().from(employees).where(eq(employees.id, input.subjectId));
  // Rahkaran's sync may have closed the account of someone who left before their clearance was sent.
  if (!subject || (!subject.isActive && form !== 'exit')) throw new HttpError(400, 'همکار پیدا نشد.');
  if (subject.id === access.viewer.id && form !== 'handover') throw new HttpError(400, 'این فرم را برای خودتان نمی‌توانید بفرستید.');
  const toDepartment = typeof data.toDepartment === 'string' ? data.toDepartment : '';
  if (form === 'transfer' && toDepartment === subject.department) throw new HttpError(400, 'واحد مقصد همان واحد فعلی همکار است.');
  if (form === 'handover' && data.receiverId === subject.id) throw new HttpError(400, 'تحویل‌دهنده و تحویل‌گیرنده یک نفرند.');
  // The destination's manager may propose a transfer too.
  if (!units.includes(subject.department) && !(toDepartment && units.includes(toDepartment))) {
    throw new HttpError(403, 'فقط برای همکاران واحد خودتان می‌توانید این فرم را بفرستید.');
  }
  return { form, version, def, subject, department: subject.department, data };
}

async function nextNumber(form: string, year: string) {
  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(hrCases)
    .where(and(eq(hrCases.form, form), like(hrCases.number, `${year}/%`)));
  return caseNumber(year, count + 1);
}

/** Cases that wait on this person, for the menu badge, the dashboard and the inbox. */
export async function caseWaitingItems(viewer: SessionUser) {
  const open = await db.select().from(hrCases).where(inArray(hrCases.status, ['pending', 'returned']));
  if (open.length === 0) return [];
  const access = await accessOf(viewer);
  return open
    .filter((c) => waitingOn(access, c).includes(viewer.id))
    .map((c) => ({
      id: `case-${c.id}`,
      kind: 'case' as const,
      title: nameOf(access, c),
      detail: c.status === 'returned' ? 'برگشت برای اصلاح' : (currentDef(access, c)?.label ?? ''),
      since: c.stepSince.toISOString(),
      returned: c.status === 'returned',
      requester: c.requesterName,
      standingFor: standingNames(access, c),
    }));
}

/** Whose place the viewer takes on a case that is with them only as a substitute. */
function standingNames(access: Access, c: CaseRow) {
  const step = currentDef(access, c);
  if (!step) return '';
  const who = step.parts ? step.parts.filter((p) => !c.signatures[p.key]).flatMap((p) => p.who) : step.who;
  return standsFor(access, access.viewer.id, c, who).map((id) => person(access.people, id)?.name ?? '').join('، ');
}

/** The cases this person sent that are still on their way, for «درخواست‌های من» in «کار من». */
export async function openCasesOf(viewer: SessionUser) {
  const rows = await db.select().from(hrCases).where(and(eq(hrCases.requesterId, viewer.id), inArray(hrCases.status, ['pending', 'returned'])));
  if (rows.length === 0) return [];
  const access = await accessOf(viewer);
  return rows.map((c) => ({ ...serialize(access, c), title: nameOf(access, c) }));
}

/** The open forms of a unit its head reads, for «واحد من». */
export async function unitCasesOf(viewer: SessionUser, department: string) {
  const [access, acted, rows] = await Promise.all([
    accessOf(viewer),
    actedOn(viewer.id),
    db.select().from(hrCases).where(and(eq(hrCases.department, department), inArray(hrCases.status, ['pending', 'returned']))),
  ]);
  return rows.filter((c) => c.subjectId !== viewer.id && !isMine(access, c) && sees(access, c, acted)).map((c) => ({ ...serialize(access, c), title: nameOf(access, c) }));
}

/** What this person may start, and the units they start it for. */
hrCasesRouter.get(
  '/hr/cases/summary',
  route(async (req, res) => {
    const access = await accessOf(currentUser(req));
    const units = unitsOf(access);
    const roles = Object.values(access.roles).some((ids) => ids.includes(access.viewer.id));
    res.json({
      units,
      canStart: units.length > 0,
      approver: units.length > 0 || roles || access.org.financeManagerIds.includes(access.viewer.id),
      canManage: access.manage,
      forms: access.forms.ids().flatMap((id) => {
        // The forms in code have pages of their own.
        const def = isCodedForm(id) ? undefined : access.forms.startable(id, access.pilot)?.def;
        return def && mayStart(access, def) ? [{ ...def, units: unitsFor(access, def) }] : [];
      }),
    });
  }),
);

hrCasesRouter.get(
  '/hr/cases',
  route(async (req, res) => {
    const access = await accessOf(currentUser(req));
    const acted = await actedOn(access.viewer.id);
    const rows = await db.select().from(hrCases).orderBy(desc(hrCases.createdAt));
    const cases = rows.filter((c) => sees(access, c, acted));
    // The versions those cases are on, once each: the pages draw every case from its own.
    const forms = Object.fromEntries(cases.map((c) => [versionKey(c.form, c.formVersion), access.forms.of(c)]));
    res.json({ cases: cases.map((c) => serialize(access, c)), forms });
  }),
);

/** Each step of a form for one sender and these answers, with who would sign it and which steps it passes by. */
export async function chainOf(
  access: Access,
  form: Pick<Shape, 'form' | 'formVersion'>,
  def: CaseFormDef,
  requester: { id: string; department: string },
  input: { subjectId?: string; data: CaseValues },
) {
  const asks = formFields(def).some((f) => f.key === 'department');
  let department = asks || def.subject === 'colleague' ? String(input.data.department ?? '') : requester.department;
  let subjectId: string | null = null;
  const data: CaseValues = { ...input.data };
  const chosen = formFields(def).filter((f) => f.type === 'person' && typeof data[f.key] === 'string' && data[f.key]);
  const ids = [input.subjectId, ...chosen.map((f) => data[f.key] as string)].filter((id): id is string => Boolean(id));
  const units = new Map(ids.length ? (await db.select({ id: employees.id, department: employees.department }).from(employees).where(inArray(employees.id, ids))).map((e) => [e.id, e.department]) : []);
  if (input.subjectId && units.has(input.subjectId)) {
    department = units.get(input.subjectId)!;
    subjectId = input.subjectId;
  }
  for (const f of chosen) data[`${f.key}Department`] = units.get(data[f.key] as string) ?? '';
  const shape: Shape = { ...form, department, subjectId, requesterId: requester.id, data };
  return def.steps.map((step) => {
    const parts = partsOf(access, shape, step);
    return {
      step: step.key,
      label: step.label,
      approvers: stepSigners(access, shape, step).map((id) => person(access.people, id)!),
      parts: parts?.map((p) => ({ key: p.key, label: p.label, approvers: p.signers.map((id) => person(access.people, id)!) })) ?? null,
      passes: passesItself(access, shape, step),
      applies: stepApplies(def, step, data),
      optional: Boolean(step.optional),
    };
  });
}

/** The chain a form would go through, with names, before it is sent. */
hrCasesRouter.post(
  '/hr/cases/preview',
  route(async (req, res) => {
    const access = await accessOf(currentUser(req));
    const input = parse(z.object({ form: z.string().min(1).max(100), subjectId: z.string().max(100).optional(), data: z.record(z.string(), z.unknown()).optional().default({}) }), req.body);
    const { version, def } = startable(access, input.form);
    res.json({ steps: await chainOf(access, { form: input.form, formVersion: version }, def, access.viewer, input) });
  }),
);

hrCasesRouter.get(
  '/hr/cases/settings',
  route(async (req, res) => {
    const access = await accessOf(currentUser(req));
    if (!access.seesAll) throw new HttpError(404, 'مسیر یافت نشد.');
    res.json({ roles: access.roles, canManage: access.manage });
  }),
);

const rolesSchema = z.object(Object.fromEntries(CASE_ROLES.map((r) => [r.key, z.array(z.string().min(1).max(100)).max(CASE_ROLE_MAX)])) as Record<keyof CaseRoles, z.ZodArray<z.ZodString>>);

/** Checks and saves the given roles of the managers' forms; a role left out keeps its people. */
export async function saveCaseRoles(viewer: SessionUser, body: unknown) {
  if (!can(viewer, 'hr.manage')) throw new HttpError(403, 'فقط مدیر اداری و منابع انسانی تنظیمات این بخش را تغییر می‌دهد.');
  const input = parse(rolesSchema.partial(), body);
  const people = await activePeople();
  for (const role of CASE_ROLES) {
    for (const id of input[role.key] ?? []) if (!people.has(id)) throw new HttpError(400, `«${role.label}» باید همکار فعال با حساب پرتال باشد.`);
  }
  const before = await loadOrg();
  await saveHolders(viewer, Object.fromEntries(CASE_ROLES.map((r) => [CASE_ROLE_IDS[r.key], input[r.key]])));
  const after = await loadOrg();
  await recordOrg(viewer, before, after);
  const roles = caseRolesOf(after);
  broadcastChange('org');
  broadcastChange('hr');
  return { roles, canManage: true };
}

hrCasesRouter.put(
  '/hr/cases/settings',
  route(async (req, res) => {
    res.json(await saveCaseRoles(currentUser(req), req.body));
  }),
);

/** A file for a form being filled in; it belongs to its uploader alone until the form is sent. */
hrCasesRouter.post(
  '/hr/cases/files',
  receiveFiles,
  checkRoom,
  route(async (req, res) => {
    const viewer = currentUser(req);
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    if (files.length === 0) throw new HttpError(400, 'فایلی انتخاب نشده است.');
    const stored = [];
    for (const f of files) stored.push(await storeCaseFile(viewer.id, fileName(f), f.buffer));
    res.status(201).json({ files: stored });
  }),
);

/** A form's file, for whoever reads the form itself. PDFs and pictures can open in the browser. */
hrCasesRouter.get(
  '/hr/cases/files/:id',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const file = await caseFile(req.params.id);
    if (!file || (!file.caseId && file.uploadedById !== viewer.id)) throw new HttpError(404, 'این فایل پیدا نشد.');
    if (file.caseId) await visibleCase(await accessOf(viewer), file.caseId);
    const inline = req.query.view === '1' && (file.mimeType === 'application/pdf' || file.mimeType.startsWith('image/'));
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
    res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.name)}`);
    res.sendFile(file.storedName, { root: caseFilesDir(), dotfiles: 'deny' }, (err) => {
      if (err && !res.headersSent) res.status(404).json({ error: 'فایل روی سرور پیدا نشد.' });
    });
  }),
);

hrCasesRouter.get(
  '/hr/cases/:id',
  route(async (req, res) => {
    const access = await accessOf(currentUser(req));
    const c = await visibleCase(access, req.params.id);
    const events = await db
      .select()
      .from(hrEvents)
      .where(and(eq(hrEvents.recordType, 'case'), eq(hrEvents.recordId, c.id)))
      .orderBy(asc(hrEvents.createdAt), asc(hrEvents.id));
    // A clearance shows the colleague's handover (and the other way round), so the unit head signs knowing it.
    const def = access.forms.of(c);
    const related = def.related && c.subjectId ? (await casesAbout(c.subjectId, def.related)).filter((r) => r.id !== c.id) : [];
    res.json({
      ...serialize(access, c),
      def,
      related: related.map((r) => ({ id: r.id, form: r.form, label: access.forms.of(r).label, number: r.number, status: r.status })),
      events: events.map((e) => ({ id: e.id, step: e.step, action: e.action, actorName: e.actorName, actorPosition: e.actorPosition, comment: e.comment, at: e.createdAt.toISOString() })),
      can: allowed(access, c),
      execution: await executionOf(access, c),
    });
  }),
);

hrCasesRouter.post(
  '/hr/cases',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const input = parse(formSchema, req.body);
    const access = await accessOf(viewer);
    const built = await build(access, input, startable(access, input.form));
    const def = built.def;
    const steps = def.steps.map((s) => s.key);
    const shape = { form: built.form, formVersion: built.version, department: built.department, subjectId: built.subject?.id ?? null, requesterId: viewer.id, data: built.data, steps };
    requireApprovers(access, shape);
    const files = await claimCaseFiles(formFields(def), built.data, viewer.id, null);
    const now = new Date();
    const year = toJalali(now, 'jYYYY');
    const id = newId('case');
    let moved: CaseRow | undefined;
    for (let attempt = 0; attempt < 5 && !moved; attempt++) {
      const number = await nextNumber(built.form, year);
      try {
        // Its number, its files, where it goes first and the history of it, all at once or not at all.
        moved = await db.transaction(async (tx) => {
          const [created] = await tx
            .insert(hrCases)
            .values({
              id,
              form: built.form,
              formVersion: built.version,
              number,
              requesterId: viewer.id,
              requesterName: fullName(viewer),
              subjectId: built.subject?.id ?? null,
              subjectName: built.subject ? fullName(built.subject) : '',
              subjectCode: built.subject?.employeeCode ?? '',
              subjectPosition: built.subject?.position ?? '',
              department: built.department,
              requestDate: toJalali(now),
              data: built.data,
              status: 'pending',
              steps,
              stepIndex: -1,
              formCode: def.code,
              formRevision: def.revision,
            })
            .returning();
          await files.bind(id, tx);
          return enterStep(tx, access, created, 0, viewer, { status: 'pending', stepIndex: -1 }, {}, { action: 'submitted', comment: input.comment });
        });
      } catch (err) {
        // Someone else took the number at the same moment: the next one.
        const code = (err as { code?: string }).code ?? (err as { cause?: { code?: string } }).cause?.code;
        if (code !== '23505' || attempt === 4) throw err;
      }
    }
    await announce(access, moved!, viewer);
    broadcastChange('hr');
    res.status(201).json(serialize(access, moved!));
  }),
);

/** A case that came back is corrected by whoever sent it and starts its way again. */
hrCasesRouter.put(
  '/hr/cases/:id',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const input = parse(formSchema, req.body);
    const access = await accessOf(viewer);
    const c = await visibleCase(access, req.params.id);
    if (!allowed(access, c).edit) throw new HttpError(403, 'فقط فرستندهٔ فرم، وقتی برای اصلاح برگشته است، آن را ویرایش می‌کند.');
    if (input.form !== c.form) throw new HttpError(400, 'نوع فرم عوض نمی‌شود.');
    const built = await build(access, { ...input, subjectId: c.subjectId ?? undefined }, { version: c.formVersion, def: access.forms.of(c) });
    const extra = { data: built.data, department: built.department, signatures: {} };
    requireApprovers(access, { ...c, ...extra });
    const files = await claimCaseFiles(formFields(built.def), built.data, viewer.id, c.id);
    const moved = await db.transaction(async (tx) => {
      await files.bind(c.id, tx);
      return enterStep(tx, access, c, 0, viewer, { status: 'returned', stepIndex: c.stepIndex }, extra, { action: 'resubmitted', comment: input.comment });
    });
    await announce(access, moved, viewer);
    broadcastChange('hr');
    res.json(serialize(access, moved));
  }),
);

const decisionSchema = z.object({
  decision: z.enum(['approve', 'reject', 'return']),
  comment: z.string().trim().max(1500).optional().default(''),
  fields: z.record(z.string(), z.unknown()).optional(),
  /** With an approved transfer's «اجرا»: the colleague's unit and job title are changed too. */
  move: z.boolean().optional(),
});

/** Whether carrying this case out can change the colleague's unit and job title: it is an approved transfer. */
const mayMove = (access: Access, c: CaseRow) => c.form === 'transfer' && Boolean(c.subjectId) && access.departments.includes(moveOf(access, c).department);

/** Where a transfer takes the colleague; the unit by the name it has now. */
const moveOf = (access: Access, c: CaseRow) => {
  const to = String(c.data.toDepartment ?? '');
  return { department: access.units?.unitNamed(to)?.name ?? to, position: String(c.data.newTitle ?? '') };
};

/** For whoever carries a case out: how the colleague it is about stands now, and where a transfer takes them. */
async function executionOf(access: Access, c: CaseRow) {
  if (!isExecution(currentDef(access, c)) || !allowed(access, c).decide) return null;
  const [now] = c.subjectId ? await db.select().from(employees).where(eq(employees.id, c.subjectId)) : [];
  return {
    subject: now ? { id: now.id, department: now.department, position: now.position, active: now.isActive, account: now.isActive && now.hasAccount } : null,
    move: now && mayMove(access, c) ? moveOf(access, c) : null,
  };
}

async function decide(access: Access, c: CaseRow, input: z.infer<typeof decisionSchema>) {
  const viewer = access.viewer;
  const def = currentDef(access, c);
  const can = allowed(access, c);
  if (!def || !can.decide) throw new HttpError(403, 'این فرم الان منتظر تصمیم شما نیست.');
  if (!def.decisions.includes(input.decision)) throw new HttpError(400, 'این تصمیم در این مرحله نیست.');
  if (input.decision !== 'approve') {
    if (!input.comment) throw new HttpError(400, input.decision === 'reject' ? 'علت رد را بنویسید.' : 'بنویسید چه چیزی باید اصلاح شود.');
    const status: CaseStatus = input.decision === 'reject' ? 'rejected' : 'returned';
    const row = await db.transaction(async (tx) => {
      const [moved] = await tx
        .update(hrCases)
        .set({ status, signatures: {}, updatedAt: new Date(), stepSince: new Date(), remindedAt: null })
        .where(and(eq(hrCases.id, c.id), eq(hrCases.status, 'pending'), eq(hrCases.stepIndex, c.stepIndex)))
        .returning();
      if (!moved) throw conflict();
      await addEvent(tx, moved.id, viewer, status, def.key, withStanding(standingFor(access, access.viewer.id, c, def.who), input.comment));
      return moved;
    });
    await tell(
      [c.requesterId, ...(status === 'rejected' ? namedReaders(access, c) : [])],
      c,
      status === 'rejected' ? `${access.forms.of(c).label} رد شد` : `${access.forms.of(c).label} برای اصلاح برگشت`,
      `${fullName(viewer)} (${def.signer}): «${shorten(input.comment, 200)}»`,
      viewer.id,
    );
    return row;
  }
  const parts = partsOf(access, c, def);
  if (parts) {
    // The viewer signs every part still waiting on them (one person may hold two units).
    const mine = signParts(access, c, def, parts, viewer, input.comment);
    if (mine.length === 0) throw new HttpError(403, 'سهم شما از این مرحله امضا شده است.');
    const add = Object.fromEntries(mine.map((p) => [p.key, p.signature]));
    // The update holds the row, so of two last signatures at the same moment the later one sees both and moves it on.
    const { row, through } = await db.transaction(async (tx) => {
      const [signed] = await tx
        .update(hrCases)
        .set({ signatures: sql`${hrCases.signatures} || ${JSON.stringify(add)}::jsonb`, updatedAt: new Date() })
        .where(and(eq(hrCases.id, c.id), eq(hrCases.status, 'pending'), eq(hrCases.stepIndex, c.stepIndex)))
        .returning();
      if (!signed) throw conflict();
      for (const p of mine) await addEvent(tx, signed.id, viewer, 'approved', `${def.key}:${p.key}`, p.comment);
      if (!parts.every((p) => signed.signatures[p.key])) return { row: signed, through: false };
      return { row: await enterStep(tx, access, signed, signed.stepIndex + 1, viewer, { status: 'pending', stepIndex: signed.stepIndex }), through: true };
    });
    if (through) await announce(access, row, viewer, def);
    return row;
  }
  let stepData = c.stepData;
  let move: Awaited<ReturnType<typeof preparedMove>> | null = null;
  if (input.move) {
    if (!isExecution(def) || !mayMove(access, c)) throw new HttpError(400, 'این فرم واحد و سمت کسی را عوض نمی‌کند.');
    const [person] = await db.select().from(employees).where(eq(employees.id, c.subjectId!));
    move = await preparedMove(viewer, person, moveOf(access, c), titleOf(access, c));
  }
  let files: Awaited<ReturnType<typeof claimCaseFiles>> | null = null;
  if (def.fields) {
    const people = access.people;
    const checked = checkValues(groupFields(def.fields), input.fields, { departments: access.departments, hasPerson: (id) => people.has(id) });
    if ('error' in checked) throw new HttpError(400, checked.error);
    files = await claimCaseFiles(groupFields(def.fields), checked.values, viewer.id, c.id);
    stepData = { ...c.stepData, [def.key]: checked.values };
  }
  const moved = await db.transaction(async (tx) => {
    await files?.bind(c.id, tx);
    await move?.apply(tx);
    return enterStep(tx, access, c, c.stepIndex + 1, viewer, { status: 'pending', stepIndex: c.stepIndex }, def.fields ? { stepData } : {}, {
      action: isExecution(def) ? 'executed' : 'approved',
      step: def.key,
      comment: withStanding(standingFor(access, access.viewer.id, c, def.who), input.comment),
    });
  });
  await move?.after();
  await announce(access, moved, viewer, def);
  return moved;
}

hrCasesRouter.post(
  '/hr/cases/:id/decision',
  route(async (req, res) => {
    const input = parse(decisionSchema, req.body);
    const access = await accessOf(currentUser(req));
    const c = await visibleCase(access, req.params.id);
    const row = await decide(access, c, input);
    broadcastChange('hr');
    res.json(serialize(access, row));
  }),
);

hrCasesRouter.post(
  '/hr/cases/:id/cancel',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const { comment } = parse(z.object({ comment: z.string().trim().min(1, 'علت لغو را بنویسید.').max(1500) }), req.body);
    const access = await accessOf(viewer);
    const c = await visibleCase(access, req.params.id);
    if (!allowed(access, c).cancel) throw new HttpError(403, 'این فرم را نمی‌توانید لغو کنید.');
    const row = await db.transaction(async (tx) => {
      const [cancelled] = await tx
        .update(hrCases)
        .set({ status: 'cancelled', signatures: {}, updatedAt: new Date() })
        .where(and(eq(hrCases.id, c.id), eq(hrCases.status, c.status), eq(hrCases.stepIndex, c.stepIndex)))
        .returning();
      if (!cancelled) throw conflict();
      await addEvent(tx, cancelled.id, viewer, 'cancelled', null, comment);
      return cancelled;
    });
    // Whoever it was waiting on no longer needs to act.
    await tell([...waitingOn(access, c), c.requesterId], c, `${access.forms.of(c).label} لغو شد`, `${titleOf(access, c)} لغو شد: «${shorten(comment, 200)}»`, viewer.id);
    broadcastChange('hr');
    res.json(serialize(access, row));
  }),
);

/**
 * On a working morning: whoever a case has waited on for its form's reminder days (two unless the form says
 * otherwise, and again every as many days after) is reminded. Returns how many reminders went out.
 */
export async function processCaseReminders(now = new Date()) {
  if (now.getHours() < REMIND_HOUR) return 0;
  const pending = await db.select().from(hrCases).where(eq(hrCases.status, 'pending'));
  if (pending.length === 0) return 0;
  const access = await loadEngine();
  const cache = new Map<string, boolean>();
  let reminded = 0;
  const today = toJalali(now);
  /** Marks a case as told, unless it moved on or was told by another run meanwhile. */
  const claim = async (c: CaseRow) => {
    const [claimed] = await db
      .update(hrCases)
      .set({ remindedAt: now })
      .where(and(eq(hrCases.id, c.id), eq(hrCases.stepIndex, c.stepIndex), eq(hrCases.status, 'pending')))
      .returning({ id: hrCases.id });
    return Boolean(claimed);
  };
  const dayOff = await isDayOff(now);
  for (const c of pending) {
    // «اجرا» that waited for its day: asked for on that morning, a day off or not.
    const step = currentDef(access, c);
    const day = startsOn(step, c.data);
    if (day && day > today) continue;
    if (day && !c.remindedAt && toJalali(c.stepSince) < day) {
      if (!(await claim(c))) continue;
      await askToExecute(access, c, step!, stepSigners(access, c, step!));
      reminded++;
      continue;
    }
    if (dayOff) continue;
    const after = access.forms.of(c).remindAfter ?? REMIND_AFTER_WORKDAYS;
    if (after === 0 || (await workdaysBetween(c.remindedAt ?? c.stepSince, now, cache)) < after) continue;
    if (!(await claim(c))) continue;
    await tell(
      waitingOn(access, c),
      c,
      `یادآوری: ${access.forms.of(c).label} منتظر شما است`,
      `${titleOf(access, c)} ${toPersianDigits(await workdaysBetween(waitingSince(access, c), now, cache))} روز کاری است منتظر «${currentDef(access, c)?.label ?? ''}» است.`,
      undefined,
      true,
    );
    reminded++;
  }
  return reminded;
}

/** The cases about one colleague (for other parts that want to link them, e.g. a clearance to its handover). */
export async function casesAbout(subjectId: string, forms: string[]) {
  return db
    .select({ id: hrCases.id, form: hrCases.form, formVersion: hrCases.formVersion, number: hrCases.number, status: hrCases.status })
    .from(hrCases)
    .where(and(eq(hrCases.subjectId, subjectId), inArray(hrCases.form, forms), or(eq(hrCases.status, 'pending'), eq(hrCases.status, 'done'), eq(hrCases.status, 'returned'))))
    .orderBy(desc(hrCases.createdAt));
}
