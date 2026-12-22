import { and, asc, desc, eq, inArray, isNotNull, like, or, sql } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { toJalali, toPersianDigits } from '../../shared/jalali.js';
import { activeDelegations, delegationsOf, type OrgStructure, REMIND_AFTER_WORKDAYS, REMIND_HOUR } from '../../shared/hrServices.js';
import {
  CASE_ROLE_MAX,
  CASE_ROLES,
  caseAbout,
  type CaseFormDef,
  caseNumber,
  type CaseRoles,
  caseRoles,
  type CaseSignature,
  type CaseStatus,
  type CaseStepDef,
  type CaseValues,
  type CaseWho,
  checkValues,
  formFields,
  groupFields,
  startersOf,
  stepApplies,
  stepDef,
  versionKey,
} from '../../shared/hrCases.js';
import { inPilotGroup } from '../../shared/features.js';
import { audit } from '../audit.js';
import { can, type SessionUser } from '../auth.js';
import { checkRoom, fileName, receiveFiles } from '../candidateFiles.js';
import { isDayOff } from '../dayWeek.js';
import { db } from '../db/index.js';
import { departmentPages, employees, hrCases, hrEvents, settings } from '../db/schema.js';
import { broadcastChange } from '../events.js';
import { featureConfig } from '../features.js';
import { HttpError, currentUser, newId, parse, route } from '../http.js';
import { createNotifications } from '../notify.js';
import { loadOrgStructure } from '../orgStructure.js';
import { caseFile, caseFilesDir, claimCaseFiles, storeCaseFile } from '../processFiles.js';
import { type FormBook, loadForms } from '../processForms.js';
import { fullName } from '../serializers.js';
import { ensureSettings } from '../settings.js';
import { activePeople, type People, person, shorten, workdaysBetween } from './recruitment.js';

// «ویژهٔ مدیران»: the HR forms a manager or HR starts about a unit or a colleague. What a form asks and whom
// it goes past is read from the version of it the case started with (processForms.ts). They live apart from the
// colleagues' own requests (routes/hr.ts) and share its history table and notifications.
// Every rule is checked here; the pages only show what these answers allow.

export const hrCasesRouter = Router();

type CaseRow = typeof hrCases.$inferSelect;
export type Shape = Pick<CaseRow, 'form' | 'formVersion' | 'department' | 'subjectId' | 'requesterId' | 'data'>;

export async function loadCaseRoles(): Promise<CaseRoles> {
  const [row] = await db.select({ roles: settings.hrCaseRoles }).from(settings).where(eq(settings.id, 'global'));
  return caseRoles(row?.roles);
}

export interface Access {
  forms: FormBook;
  viewer: SessionUser;
  org: OrgStructure;
  roles: CaseRoles;
  people: People;
  heads: Map<string, string>;
  manage: boolean;
  /** HR's managers and the holders of «مدیریت اداری و منابع انسانی» read every case and start any. */
  seesAll: boolean;
  ceo: boolean;
  payer: boolean;
  finance: boolean;
  /** In the pilot group: starts on a form's version in pilot. */
  pilot: boolean;
  headed: string[];
  deputyOf: string[];
  departments: string[];
  /** Today's delegations («جانشین», set in the section): the away approver → their substitute. */
  substitutes: Map<string, string>;
}

/** Who acts for whom today, as the colleagues' own requests read it (routes/hr.ts). */
async function loadSubstitutes(people: People) {
  const [row] = await db.select({ hr: settings.hrServices }).from(settings).where(eq(settings.id, 'global'));
  const map = new Map<string, string>();
  for (const d of activeDelegations(delegationsOf(row?.hr?.delegations), toJalali(new Date()))) {
    if (people.has(d.personId) && people.has(d.substituteId) && d.personId !== d.substituteId) map.set(d.personId, d.substituteId);
  }
  return map;
}

export async function accessOf(viewer: SessionUser): Promise<Access> {
  const [forms, org, roles, people, pages, portal, features] = await Promise.all([
    loadForms(),
    loadOrgStructure(),
    loadCaseRoles(),
    activePeople(),
    db.select({ department: departmentPages.department, headId: departmentPages.headId }).from(departmentPages).where(isNotNull(departmentPages.headId)),
    ensureSettings(),
    featureConfig(),
  ]);
  const heads = new Map(pages.filter((p) => p.headId && people.has(p.headId)).map((p) => [p.department, p.headId!]));
  const manage = can(viewer, 'hr.manage');
  return {
    forms,
    substitutes: await loadSubstitutes(people),
    viewer,
    org,
    roles,
    people,
    heads,
    manage,
    seesAll: manage || org.hrManagerIds.includes(viewer.id),
    ceo: org.ceoIds.includes(viewer.id),
    payer: org.paymentIds.includes(viewer.id),
    finance: org.financeManagerIds.includes(viewer.id),
    pilot: inPilotGroup(features, viewer),
    headed: [...heads.entries()].filter(([, id]) => id === viewer.id).map(([d]) => d),
    deputyOf: org.deputies.filter((d) => d.personId === viewer.id).flatMap((d) => d.departments),
    departments: portal.departments,
  };
}

/** The head and the deputy of a unit: either signs «مدیر/معاون واحد». */
function unitManagers(access: Access, department: string) {
  return [access.heads.get(department), access.org.deputies.find((d) => d.personId && d.departments.includes(department))?.personId];
}

/** Today's substitutes for this case: none on a form that has them switched off. */
const NOBODY = new Map<string, string>();
const substitutesFor = (access: Access, c: Shape) => (access.forms.of(c).substitutes === false ? NOBODY : access.substitutes);

/** The people one `who` of a step names for this case, as they are in the settings and the form. */
function namedBy(access: Access, c: Shape, who: CaseWho): (string | null | undefined)[] {
  const { org, roles } = access;
  const data = c.data ?? {};
  const at = who.indexOf(':');
  if (at > 0) {
    const ref = who.slice(at + 1);
    if (who.startsWith('role:')) return access.forms.roles.get(ref)?.personIds ?? [];
    if (who.startsWith('personIn:')) return [typeof data[ref] === 'string' ? data[ref] : null];
    // The unit in the field, or the unit the person in it was in when the form was sent.
    return unitManagers(access, String(data[`${ref}Department`] ?? data[ref] ?? ''));
  }
  switch (who) {
    case 'head':
      return unitManagers(access, c.department);
    case 'unitHead':
      return [access.heads.get(c.department)];
    case 'toHead':
      return unitManagers(access, String(data.toDepartment ?? ''));
    case 'receiverHead':
      return unitManagers(access, String(data.receiverIdDepartment ?? ''));
    case 'subject':
      // A colleague without a portal account cannot sign; HR signs for them.
      return c.subjectId && access.people.has(c.subjectId) ? [c.subjectId] : org.hrManagerIds;
    case 'hr':
      return org.hrManagerIds;
    case 'finance':
      return org.financeManagerIds;
    case 'payment':
      return org.paymentIds;
    case 'ceo':
      return org.ceoIds;
    default:
      return roles[who as keyof CaseRoles] ?? [];
  }
}

/** Those of them who can still sign in; one away on leave is stood in for by their substitute, and either may sign. */
function idsFor(access: Access, c: Shape, who: CaseWho): string[] {
  const named = namedBy(access, c, who).filter((id): id is string => Boolean(id) && access.people.has(id!));
  const substitutes = substitutesFor(access, c);
  return [...new Set(named.flatMap((id) => [id, substitutes.get(id)].filter((x): x is string => Boolean(x))))];
}

/** «به جانشینی از …» when the viewer signs only as someone's substitute. */
function standingFor(access: Access, c: Shape, who: CaseWho[]) {
  const me = access.viewer.id;
  const own = new Set(who.flatMap((w) => idsFor({ ...access, substitutes: new Map() }, c, w)));
  if (own.has(me)) return '';
  const away = [...own].filter((id) => access.substitutes.get(id) === me);
  return away.length ? `به جانشینی از ${away.map((id) => fullName(access.people.get(id)!)).join('، ')}` : '';
}
const withStanding = (note: string, comment: string) => (note ? (comment ? `${note}: ${comment}` : note) : comment);

const approversOf = (access: Access, c: Shape, who: CaseWho[]) => [...new Set(who.flatMap((w) => idsFor(access, c, w)))];

/** Who signs: never the colleague the case is about, unless the step is theirs. */
const signersAmong = (c: Shape, who: CaseWho[], ids: string[]) => (who.includes('subject') ? ids : ids.filter((id) => id !== c.subjectId));

interface Part {
  key: string;
  label: string;
  ids: string[];
  signers: string[];
}

/** The parts of a step signed in any order: the units of a clearance, or each member of a committee. */
function partsOf(access: Access, c: Shape, def: CaseStepDef): Part[] | null {
  if (def.parts) {
    return def.parts.map((p) => {
      const ids = approversOf(access, c, p.who);
      return { key: p.key, label: p.label, ids, signers: signersAmong(c, p.who, ids) };
    });
  }
  if (def.everyone) {
    // Each member signs once: the member, or their substitute while they are away.
    const members = approversOf({ ...access, substitutes: new Map() }, c, def.who);
    return members.map((id) => {
      const ids = [id, substitutesFor(access, c).get(id)].filter((x): x is string => Boolean(x));
      return { key: id, label: fullName(access.people.get(id)!), ids, signers: signersAmong(c, def.who, ids) };
    });
  }
  return null;
}

const stepSigners = (access: Access, c: Shape, def: CaseStepDef) => signersAmong(c, def.who, approversOf(access, c, def.who));

/**
 * A step goes by without anyone acting when the form's answers do not call for it, when it is optional and
 * nobody holds its role, when its only
 * signers are the colleague it is about, or when the one who sent the case signs it (their sending is
 * their signature); a step with fields to fill in waits for them even then.
 */
function passesItself(access: Access, c: Shape, def: CaseStepDef): 'skip' | 'self' | null {
  if (!stepApplies(access.forms.of(c), def, c.data)) return 'skip';
  if (def.parts || def.everyone) return null;
  const approvers = approversOf(access, c, def.who);
  if (approvers.length === 0) return def.optional ? 'skip' : null;
  const signers = signersAmong(c, def.who, approvers);
  if (signers.length === 0) return 'self';
  if (!def.fields && c.requesterId && signers.includes(c.requesterId)) return 'self';
  return null;
}

const currentDef = (access: Access, c: Pick<CaseRow, 'form' | 'formVersion' | 'status' | 'steps' | 'stepIndex'>) =>
  c.status === 'pending' ? stepDef(access.forms.of(c), c.steps[c.stepIndex] ?? '') : undefined;

/** Who the case waits on now: its step's signers (those of the parts not signed yet), or its sender when it came back. */
function waitingOn(access: Access, c: CaseRow): string[] {
  if (c.status === 'returned') return c.requesterId && access.people.has(c.requesterId) ? [c.requesterId] : [];
  const def = currentDef(access, c);
  if (!def) return [];
  const parts = partsOf(access, c, def);
  if (parts) return [...new Set(parts.filter((p) => !c.signatures[p.key]).flatMap((p) => p.signers))];
  return stepSigners(access, c, def);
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
  if (access.seesAll || isMine(access, c) || acted.has(c.id) || namedReaders(access, c).includes(me)) return true;
  const reached = c.status === 'done' ? c.steps : c.steps.slice(0, c.stepIndex + 1);
  for (const key of reached) {
    const def = stepDef(access.forms.of(c), key);
    // A step the case did not need gives its people no sight of it.
    if (!def || !stepApplies(access.forms.of(c), def, c.data)) continue;
    const parts = partsOf(access, c, def);
    if (parts ? parts.some((p) => p.ids.includes(me)) : approversOf(access, c, def.who).includes(me)) return true;
  }
  const told = access.forms.of(c).notifyDone ?? [];
  return c.status === 'done' && ((told.includes('payment') && access.payer) || (told.includes('finance') && access.finance));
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

function serialize(access: Access, c: CaseRow, now = new Date()) {
  const def = currentDef(access, c);
  const waiting = waitingOn(access, c);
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
    stuck: c.status === 'pending' && waiting.length === 0,
    daysWaiting: daysSince(c.stepSince, now),
    formCode: c.formCode,
    formRevision: c.formRevision,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}

function allowed(access: Access, c: CaseRow) {
  const def = currentDef(access, c);
  const waitsOnMe = waitingOn(access, c).includes(access.viewer.id);
  return {
    decide: Boolean(def && waitsOnMe),
    decisions: def && waitsOnMe ? def.decisions : [],
    edit: c.status === 'returned' && isMine(access, c),
    cancel: (c.status === 'pending' || c.status === 'returned') && (isMine(access, c) || access.manage),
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

type Action = 'submitted' | 'resubmitted' | 'approved' | 'auto_approved' | 'rejected' | 'returned' | 'cancelled';

async function addEvent(id: string, actor: Pick<SessionUser, 'id' | 'firstName' | 'lastName' | 'position'>, action: Action, step: string | null = null, comment = '') {
  await db.insert(hrEvents).values({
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
const nameOf = (access: Access, c: Named) => `${access.forms.of(c).label} ${caseAbout(access.forms.of(c), { subject: c.subjectName, requester: c.requesterName, department: c.department })}`;
const titleOf = (access: Access, c: Named) =>
  `${nameOf(access, c)} (شمارهٔ ${toPersianDigits(c.number)})`;

async function tell(ids: (string | null | undefined)[], c: CaseRow, title: string, message: string, actorId?: string, email = false) {
  const to = [...new Set(ids.filter((id): id is string => Boolean(id) && id !== actorId))];
  await createNotifications(to, { title, message, type: 'hr', linkTab: 'hr', linkId: `case-${c.id}` }, { email });
}

const conflict = () => new HttpError(409, 'وضعیت این فرم همین حالا عوض شد. صفحه را تازه کنید.');

/** Parts of a step whose only signer is the colleague the case is about are signed for them, so they do not wait. */
function autoSignatures(access: Access, c: Shape, def: CaseStepDef, actor: SessionUser): Record<string, CaseSignature> {
  const out: Record<string, CaseSignature> = {};
  for (const p of partsOf(access, c, def) ?? []) {
    if (p.ids.length > 0 && p.signers.length === 0) out[p.key] = { id: actor.id, name: fullName(actor), position: actor.position, at: new Date().toISOString(), comment: '', auto: true };
  }
  return out;
}

/**
 * Moves a case into step `index`, passing over the steps it does not need (see passesItself). Past the last
 * step it is done. The update lands only while the case is still where `expected` says.
 */
async function enterStep(
  access: Access,
  c: CaseRow,
  index: number,
  actor: SessionUser,
  expected: { status: CaseStatus; stepIndex: number },
  extra: Partial<CaseRow> = {},
  lead?: { action: Action; step?: string | null; comment?: string },
) {
  const next = { ...c, ...extra };
  let i = index;
  const passed: string[] = [];
  let signatures: Record<string, CaseSignature> = {};
  while (i < next.steps.length) {
    const def = stepDef(access.forms.of(next), next.steps[i])!;
    if (passesItself(access, next, def)) {
      passed.push(def.key);
      i++;
      continue;
    }
    const parts = partsOf(access, next, def);
    if (parts) {
      signatures = autoSignatures(access, next, def, actor);
      if (parts.length > 0 && parts.every((p) => signatures[p.key])) {
        passed.push(def.key);
        signatures = {};
        i++;
        continue;
      }
    }
    break;
  }
  const done = i >= next.steps.length;
  const now = new Date();
  const [moved] = await db
    .update(hrCases)
    .set({ ...extra, signatures: done ? {} : signatures, status: done ? 'done' : 'pending', stepIndex: done ? next.steps.length : i, stepSince: now, remindedAt: null, updatedAt: now })
    .where(and(eq(hrCases.id, c.id), eq(hrCases.status, expected.status), eq(hrCases.stepIndex, expected.stepIndex)))
    .returning();
  if (!moved) throw conflict();
  if (lead) await addEvent(moved.id, actor, lead.action, lead.step ?? null, lead.comment ?? '');
  for (const step of passed) await addEvent(moved.id, actor, 'auto_approved', step);
  return moved;
}

/** Tells whoever the case now waits on, or its people once it is through. */
async function announce(access: Access, c: CaseRow, actor: SessionUser) {
  const def = access.forms.of(c);
  if (c.status === 'done') {
    const extra = (def.notifyDone ?? []).flatMap((r) => (r === 'payment' ? access.org.paymentIds : r === 'finance' ? access.org.financeManagerIds : access.org.hrManagerIds));
    await tell([c.requesterId, ...namedReaders(access, c), ...extra], c, `${def.label} تأیید شد`, `${titleOf(access, c)}: ${def.doneText}`, actor.id);
    return;
  }
  const step = currentDef(access, c);
  if (!step) return;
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
  for (const key of c.steps) {
    const def = stepDef(access.forms.of(c), key)!;
    if (def.optional || !stepApplies(access.forms.of(c), def, c.data)) continue;
    const parts = def.parts ? partsOf(access, c, def)! : null;
    const missing = parts ? parts.find((p) => p.ids.length === 0)?.label : approversOf(access, c, def.who).length === 0 ? def.signer : null;
    if (missing) throw new HttpError(400, `برای «${missing}» در تنظیمات «اداری و منابع انسانی» کسی تعیین نشده است. لطفاً به منابع انسانی خبر دهید.`);
  }
}

// ——— Who may start what ———

/** The units whose colleagues (or whose training) this person files for: their own, or all for HR and the CEO. */
function unitsOf(access: Access) {
  if (access.seesAll || access.ceo) return access.departments;
  return [...new Set([...access.headed, ...access.deputyOf])];
}

/** The units this person may send a given form for: those they manage, and their own where anyone may send it. */
function unitsFor(access: Access, def: CaseFormDef) {
  const starters = startersOf(def);
  const managed = unitsOf(access);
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
  const current = access.forms.startable(form, access.pilot);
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
  if (!subject?.isActive) throw new HttpError(400, 'همکار پیدا نشد.');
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
    }));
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
        const def = access.forms.startable(id, access.pilot)?.def;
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
    const rows = await db.select().from(hrCases).orderBy(desc(hrCases.createdAt)).limit(1000);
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

hrCasesRouter.put(
  '/hr/cases/settings',
  route(async (req, res) => {
    const viewer = currentUser(req);
    if (!can(viewer, 'hr.manage')) throw new HttpError(403, 'فقط مدیر اداری و منابع انسانی تنظیمات این بخش را تغییر می‌دهد.');
    const input = parse(rolesSchema, req.body);
    const people = await activePeople();
    for (const role of CASE_ROLES) {
      for (const id of input[role.key]) if (!people.has(id)) throw new HttpError(400, `«${role.label}» باید همکار فعال با حساب پرتال باشد.`);
    }
    const roles = caseRoles(input);
    await db.update(settings).set({ hrCaseRoles: roles }).where(eq(settings.id, 'global'));
    const names = (ids: string[]) => ids.map((id) => fullName(people.get(id)!)).join('، ') || 'هیچ‌کس';
    await audit(viewer, {
      action: 'update',
      entity: 'settings',
      title: 'نقش‌های فرم‌های مدیران',
      detail: CASE_ROLES.map((r) => `${r.label}: ${names(roles[r.key])}`).join(' | '),
    });
    broadcastChange('hr');
    res.json({ roles, canManage: true });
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
    let created: CaseRow | undefined;
    for (let attempt = 0; attempt < 5 && !created; attempt++) {
      try {
        [created] = await db
          .insert(hrCases)
          .values({
            id,
            form: built.form,
            formVersion: built.version,
            number: await nextNumber(built.form, year),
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
      } catch (err) {
        if ((err as { code?: string }).code !== '23505' || attempt === 4) throw err;
      }
    }
    await files.bind(id);
    const moved = await enterStep(access, created!, 0, viewer, { status: 'pending', stepIndex: -1 }, {}, { action: 'submitted', comment: input.comment });
    await announce(access, moved, viewer);
    broadcastChange('hr');
    res.status(201).json(serialize(access, moved));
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
    await (await claimCaseFiles(formFields(built.def), built.data, viewer.id, c.id)).bind(c.id);
    const moved = await enterStep(access, c, 0, viewer, { status: 'returned', stepIndex: c.stepIndex }, extra, { action: 'resubmitted', comment: input.comment });
    await announce(access, moved, viewer);
    broadcastChange('hr');
    res.json(serialize(access, moved));
  }),
);

const decisionSchema = z.object({
  decision: z.enum(['approve', 'reject', 'return']),
  comment: z.string().trim().max(1500).optional().default(''),
  fields: z.record(z.string(), z.unknown()).optional(),
});

async function decide(access: Access, c: CaseRow, input: z.infer<typeof decisionSchema>) {
  const viewer = access.viewer;
  const def = currentDef(access, c);
  const can = allowed(access, c);
  if (!def || !can.decide) throw new HttpError(403, 'این فرم الان منتظر تصمیم شما نیست.');
  if (!def.decisions.includes(input.decision)) throw new HttpError(400, 'این تصمیم در این مرحله نیست.');
  if (input.decision !== 'approve') {
    if (!input.comment) throw new HttpError(400, input.decision === 'reject' ? 'علت رد را بنویسید.' : 'بنویسید چه چیزی باید اصلاح شود.');
    const status: CaseStatus = input.decision === 'reject' ? 'rejected' : 'returned';
    const [row] = await db
      .update(hrCases)
      .set({ status, signatures: {}, updatedAt: new Date(), stepSince: new Date(), remindedAt: null })
      .where(and(eq(hrCases.id, c.id), eq(hrCases.status, 'pending'), eq(hrCases.stepIndex, c.stepIndex)))
      .returning();
    if (!row) throw conflict();
    await addEvent(row.id, viewer, status, def.key, withStanding(standingFor(access, c, def.who), input.comment));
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
    const mine = parts.filter((p) => !c.signatures[p.key] && p.signers.includes(viewer.id));
    if (mine.length === 0) throw new HttpError(403, 'سهم شما از این مرحله امضا شده است.');
    const at = new Date().toISOString();
    const add = Object.fromEntries(mine.map((p) => [p.key, { id: viewer.id, name: fullName(viewer), position: viewer.position, at, comment: input.comment } satisfies CaseSignature]));
    const [row] = await db
      .update(hrCases)
      .set({ signatures: sql`${hrCases.signatures} || ${JSON.stringify(add)}::jsonb`, updatedAt: new Date() })
      .where(and(eq(hrCases.id, c.id), eq(hrCases.status, 'pending'), eq(hrCases.stepIndex, c.stepIndex)))
      .returning();
    if (!row) throw conflict();
    for (const p of mine) {
      const who = def.parts?.find((x) => x.key === p.key)?.who ?? def.who;
      await addEvent(row.id, viewer, 'approved', `${def.key}:${p.key}`, withStanding(def.everyone ? (p.key === viewer.id ? '' : `به جانشینی از ${p.label}`) : standingFor(access, c, who), input.comment));
    }
    if (!parts.every((p) => row.signatures[p.key])) return row;
    try {
      const moved = await enterStep(access, row, row.stepIndex + 1, viewer, { status: 'pending', stepIndex: row.stepIndex });
      await announce(access, moved, viewer);
      return moved;
    } catch (err) {
      // Two last signatures at the same moment: the other one already moved it on.
      if (err instanceof HttpError && err.status === 409) return (await caseOf(c.id))!;
      throw err;
    }
  }
  let stepData = c.stepData;
  if (def.fields) {
    const people = access.people;
    const checked = checkValues(groupFields(def.fields), input.fields, { departments: access.departments, hasPerson: (id) => people.has(id) });
    if ('error' in checked) throw new HttpError(400, checked.error);
    await (await claimCaseFiles(groupFields(def.fields), checked.values, viewer.id, c.id)).bind(c.id);
    stepData = { ...c.stepData, [def.key]: checked.values };
  }
  const moved = await enterStep(access, c, c.stepIndex + 1, viewer, { status: 'pending', stepIndex: c.stepIndex }, def.fields ? { stepData } : {}, {
    action: 'approved',
    step: def.key,
    comment: withStanding(standingFor(access, c, def.who), input.comment),
  });
  await announce(access, moved, viewer);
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
    const [row] = await db
      .update(hrCases)
      .set({ status: 'cancelled', signatures: {}, updatedAt: new Date() })
      .where(and(eq(hrCases.id, c.id), eq(hrCases.status, c.status), eq(hrCases.stepIndex, c.stepIndex)))
      .returning();
    if (!row) throw conflict();
    await addEvent(row.id, viewer, 'cancelled', null, comment);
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
  if (pending.length === 0 || (await isDayOff(now))) return 0;
  const [forms, org, roles, people, pages, portal] = await Promise.all([
    loadForms(),
    loadOrgStructure(),
    loadCaseRoles(),
    activePeople(),
    db.select({ department: departmentPages.department, headId: departmentPages.headId }).from(departmentPages).where(isNotNull(departmentPages.headId)),
    ensureSettings(),
  ]);
  const access = {
    forms,
    substitutes: await loadSubstitutes(people),
    org,
    roles,
    people,
    heads: new Map(pages.filter((p) => p.headId && people.has(p.headId)).map((p) => [p.department, p.headId!])),
    departments: portal.departments,
  } as Access;
  const cache = new Map<string, boolean>();
  let reminded = 0;
  for (const c of pending) {
    const after = access.forms.of(c).remindAfter ?? REMIND_AFTER_WORKDAYS;
    if (after === 0 || (await workdaysBetween(c.remindedAt ?? c.stepSince, now, cache)) < after) continue;
    const [claimed] = await db
      .update(hrCases)
      .set({ remindedAt: now })
      .where(and(eq(hrCases.id, c.id), eq(hrCases.stepIndex, c.stepIndex), eq(hrCases.status, 'pending')))
      .returning({ id: hrCases.id });
    if (!claimed) continue;
    await tell(
      waitingOn(access, c),
      c,
      `یادآوری: ${access.forms.of(c).label} منتظر شما است`,
      `${titleOf(access, c)} ${toPersianDigits(await workdaysBetween(c.stepSince, now, cache))} روز کاری است منتظر «${currentDef(access, c)?.label ?? ''}» است.`,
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
