import { eq } from 'drizzle-orm';
import { isSettlement } from '../shared/codedForms.js';
import { type CaseRoles, type CaseSignature, type CaseStepDef, type CaseValues, type CaseWho, isExecution, startsOn, stepApplies, stepDef } from '../shared/hrCases.js';
import { activeDelegations, delegationsOf, type OrgStructure } from '../shared/hrServices.js';
import { jalaliToDate, toJalali, todayJalali } from '../shared/jalali.js';
import type { SessionUser } from './auth.js';
import { db } from './db/index.js';
import { settings } from './db/schema.js';
import { loadOrg, type Org } from './org.js';
import { caseRolesOf, structureOf } from './orgStructure.js';
import { activePeople, type People } from './people.js';
import { type FormBook, loadForms } from './processForms.js';
import { fullName } from './serializers.js';

// The process engine: who a step of a request goes to, which steps a request passes by, and where it goes next.
// It knows a form's version, the step a request is on and who has signed; what a request holds, where it is
// kept and what happens afterwards is the business of the part it belongs to (routes/hrCases.ts, routes/hr.ts
// and routes/recruitment.ts).

/** What the engine needs to know of a request. One sent before its form came to the engine has no version. */
export interface Shape {
  form: string;
  formVersion: number | null;
  department: string;
  subjectId: string | null;
  requesterId: string | null;
  /** The answers its path may depend on. */
  data: CaseValues;
}
/** The same, with where it is on its way. */
export interface OnItsWay extends Shape {
  status: string;
  steps: string[];
  stepIndex: number;
  signatures: Record<string, CaseSignature>;
}

/** The forms and the people, as they are now. */
export interface Engine {
  forms: Pick<FormBook, 'of' | 'roles'>;
  org: OrgStructure;
  roles: CaseRoles;
  /** The units, for a request that has a unit's former name and for a role held per unit; a trial has none. */
  units?: Pick<Org, 'unitNamed' | 'holdersFor'>;
  people: People;
  /** Each unit's head («مدیر واحد» or «مدیر شعبه»), if they can still sign in. */
  heads: Map<string, string>;
  /** Today's delegations («جانشین»): the away approver → their substitute. */
  substitutes: Map<string, string>;
}

export const loadCaseRoles = async (): Promise<CaseRoles> => caseRolesOf(await loadOrg());

/** Who acts for whom today: each away approver's substitute, if both can still sign in. */
async function loadSubstitutes(people: People, today: string) {
  const [row] = await db.select({ hr: settings.hrServices }).from(settings).where(eq(settings.id, 'global'));
  const map = new Map<string, string>();
  for (const d of activeDelegations(delegationsOf(row?.hr?.delegations), today)) {
    if (people.has(d.personId) && people.has(d.substituteId) && d.personId !== d.substituteId) map.set(d.personId, d.substituteId);
  }
  return map;
}

export async function loadEngine(now = new Date()): Promise<Engine & { forms: FormBook }> {
  const org = await loadOrg(now);
  const [forms, people] = await Promise.all([loadForms(org), activePeople()]);
  return {
    forms,
    org: structureOf(org),
    roles: caseRolesOf(org),
    units: org,
    people,
    heads: new Map([...org.heads()].filter(([, id]) => people.has(id))),
    substitutes: await loadSubstitutes(people, toJalali(now)),
  };
}

// ——— Who ———

/** The name the unit has now: a request sent before a rename may still say the old one. */
const nameNow = (engine: Engine, department: string) => engine.units?.unitNamed(department)?.name ?? department;
const headOf = (engine: Engine, department: string) => engine.heads.get(nameNow(engine, department));
const deputyOf = (engine: Engine, department: string) => {
  const unit = nameNow(engine, department);
  return engine.org.deputies.find((d) => d.personId && d.departments.includes(unit))?.personId;
};

/** The head and the deputy of a unit: either signs «مدیر/معاون واحد». */
const unitManagers = (engine: Engine, department: string) => [headOf(engine, department), deputyOf(engine, department)];

/** Today's substitutes for this request: none on a form that has them switched off. */
const NOBODY = new Map<string, string>();
export const substitutesFor = (engine: Engine, c: Shape) => (engine.forms.of(c).substitutes === false ? NOBODY : engine.substitutes);

/** Whoever answers for the colleague a request is for: themselves, or its sender when they have no account. */
export const ownerOf = (engine: Pick<Engine, 'people'>, c: Pick<Shape, 'subjectId' | 'requesterId'>) =>
  c.subjectId && engine.people.has(c.subjectId) ? c.subjectId : c.requesterId;

/** The people an approval is with who can still sign in, each followed by today's substitute. */
export const withSubstitutes = (engine: Pick<Engine, 'people' | 'substitutes'>, holders: (string | null | undefined)[], substitutes = engine.substitutes): string[] => [
  ...new Set(
    holders.flatMap((id) => (id && engine.people.has(id) ? [id, substitutes.get(id)] : [])).filter((x): x is string => Boolean(x)),
  ),
];

/** Those of an approval's people this person signs for: themselves, and whoever they stand in for today. */
export const signsFor = (engine: Pick<Engine, 'people' | 'substitutes'>, me: string, holders: (string | null | undefined)[]): string[] => [
  ...new Set(holders.filter((id): id is string => Boolean(id) && engine.people.has(id!) && (id === me || engine.substitutes.get(id!) === me))),
];

/** «به جانشینی از …»; empty when the approval is their own. */
export function standingNote(engine: Pick<Engine, 'people' | 'substitutes'>, me: string, holders: (string | null | undefined)[]) {
  const own = signsFor(engine, me, holders);
  return own.includes(me) ? '' : inPlaceOf(engine, own);
}
export const inPlaceOf = (engine: Pick<Engine, 'people'>, away: string[]) => (away.length ? `به جانشینی از ${away.map((id) => fullName(engine.people.get(id)!)).join('، ')}` : '');

/** The people one `who` of a step names for this request, as they are in the settings and the form. */
function namedBy(engine: Engine, c: Shape, who: CaseWho): (string | null | undefined)[] {
  const { org, roles } = engine;
  const data = c.data ?? {};
  const at = who.indexOf(':');
  if (at > 0) {
    const ref = who.slice(at + 1);
    if (who.startsWith('role:')) return engine.units?.holdersFor(ref, c.department) ?? engine.forms.roles.get(ref)?.personIds ?? [];
    if (who.startsWith('personIn:')) return [typeof data[ref] === 'string' ? (data[ref] as string) : null];
    // The unit in the field, or the unit the person in it was in when the form was sent.
    return unitManagers(engine, String(data[`${ref}Department`] ?? data[ref] ?? ''));
  }
  switch (who) {
    case 'head':
      return unitManagers(engine, c.department);
    case 'unitHead':
      return [headOf(engine, c.department)];
    case 'deputy':
      return [deputyOf(engine, c.department)];
    case 'owner':
      return [ownerOf(engine, c)];
    case 'toHead':
      return unitManagers(engine, String(data.toDepartment ?? ''));
    case 'receiverHead':
      return unitManagers(engine, String(data.receiverIdDepartment ?? ''));
    case 'subject':
      // A colleague without a portal account cannot sign; HR signs for them.
      return c.subjectId && engine.people.has(c.subjectId) ? [c.subjectId] : org.hrManagerIds;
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

/** Those of them who can still sign in, without their substitutes. */
export const holdersOf = (engine: Engine, c: Shape, who: CaseWho[]) => [
  ...new Set(who.flatMap((w) => namedBy(engine, c, w)).filter((id): id is string => Boolean(id) && engine.people.has(id!))),
];

/** Those who can still sign in; one away on leave is stood in for by their substitute, and either may sign. */
export function approversOf(engine: Engine, c: Shape, who: CaseWho[]): string[] {
  const substitutes = substitutesFor(engine, c);
  return [
    ...new Set(
      who.flatMap((w) => {
        const holders = holdersOf(engine, c, [w]);
        // What the colleague confirms of themselves is theirs alone.
        return w === 'owner' ? holders : withSubstitutes(engine, holders, substitutes);
      }),
    ),
  ];
}

/** Whose place someone takes when they sign a step only as a substitute; empty when it is theirs. */
export function standsFor(engine: Engine, me: string, c: Shape, who: CaseWho[]): string[] {
  const own = holdersOf(engine, c, who);
  return own.includes(me) ? [] : own.filter((id) => substitutesFor(engine, c).get(id) === me);
}

/** «به جانشینی از …» when they sign only as someone's substitute. */
export const standingFor = (engine: Engine, me: string, c: Shape, who: CaseWho[]) => inPlaceOf(engine, standsFor(engine, me, c, who));
export const withStanding = (note: string, comment: string) => (note ? (comment ? `${note}: ${comment}` : note) : comment);

/**
 * Who of a step's approvers may not sign it. Never the colleague a request is about, unless the step is theirs;
 * on a form where sending is no signature, nor its sender. The settlement of a trip checks the costs the
 * colleague reported, so there only the one who reported them is left out (a unit head who sent the mission
 * for a colleague still checks the colleague's costs).
 */
function barred(engine: Engine, c: Shape, step: CaseStepDef, who: CaseWho[]): (string | null)[] {
  if (step.task) return [];
  const def = engine.forms.of(c);
  if (def.signs === 'others') return isSettlement(def, step.key) ? [ownerOf(engine, c), c.subjectId] : [c.requesterId, c.subjectId];
  return who.includes('subject') ? [] : [c.subjectId];
}
const signersAmong = (engine: Engine, c: Shape, step: CaseStepDef, who: CaseWho[], ids: string[]) => {
  const out = barred(engine, c, step, who);
  return ids.filter((id) => !out.includes(id));
};

export interface Part {
  key: string;
  label: string;
  ids: string[];
  signers: string[];
}

/** The parts of a step signed in any order: the units of a clearance, or each member of a committee. */
export function partsOf(engine: Engine, c: Shape, step: CaseStepDef): Part[] | null {
  if (step.parts) {
    return step.parts.map((p) => {
      const ids = approversOf(engine, c, p.who);
      return { key: p.key, label: p.label, ids, signers: signersAmong(engine, c, step, p.who, ids) };
    });
  }
  if (step.everyone) {
    // Each member signs once: the member, or their substitute while they are away.
    return holdersOf(engine, c, step.who).map((id) => {
      const ids = [id, substitutesFor(engine, c).get(id)].filter((x): x is string => Boolean(x));
      return { key: id, label: fullName(engine.people.get(id)!), ids, signers: signersAmong(engine, c, step, step.who, ids) };
    });
  }
  return null;
}

export const stepSigners = (engine: Engine, c: Shape, step: CaseStepDef) => signersAmong(engine, c, step, step.who, approversOf(engine, c, step.who));

/** Everyone a step is with, the parts' people included; whoever it reached reads the request. */
export const stepPeople = (engine: Engine, c: Shape, step: CaseStepDef) => partsOf(engine, c, step)?.flatMap((p) => p.ids) ?? approversOf(engine, c, step.who);

// ——— Where to ———

/**
 * A step goes by without anyone acting when the form's answers do not call for it, when it is optional and
 * nobody holds its role, when its only signers are those who may not sign it, or when the one who sent the
 * request signs it (their sending is their signature, unless the form says otherwise); a step with fields to
 * fill in waits for them even then.
 */
export function passesItself(engine: Engine, c: Shape, step: CaseStepDef): 'skip' | 'self' | null {
  const def = engine.forms.of(c);
  if (!stepApplies(def, step, c.data)) return 'skip';
  if (step.parts || step.everyone || (step.task && !isExecution(step))) return null;
  const approvers = approversOf(engine, c, step.who);
  if (approvers.length === 0) return step.optional ? 'skip' : null;
  // Sending a request does not carry it out.
  if (isExecution(step)) return null;
  const signers = signersAmong(engine, c, step, step.who, approvers);
  if (signers.length === 0) return 'self';
  if (def.signs !== 'others' && !step.fields && c.requesterId && signers.includes(c.requesterId)) return 'self';
  return null;
}

export const currentDef = (engine: Pick<Engine, 'forms'>, c: Pick<OnItsWay, 'form' | 'formVersion' | 'status' | 'steps' | 'stepIndex'>) =>
  c.status === 'pending' ? stepDef(engine.forms.of(c), c.steps[c.stepIndex] ?? '') : undefined;

/** The day the step a request is on starts, while that day has not come: it waits on nobody until then. */
export function waitsFor(engine: Pick<Engine, 'forms'>, c: OnItsWay, today = todayJalali()): string | null {
  const day = startsOn(currentDef(engine, c), c.data);
  return day && day > today ? day : null;
}

/** Since when a request has waited on its step: the day it starts, where that came after the request did. */
export function waitingSince(engine: Pick<Engine, 'forms'>, c: OnItsWay & { stepSince: Date }): Date {
  const day = startsOn(currentDef(engine, c), c.data);
  const start = day ? jalaliToDate(day) : null;
  return start && start > c.stepSince ? start : c.stepSince;
}

/** Who a request waits on now: its step's signers (those of the parts not signed yet), or its sender when it came back. */
export function waitingOn(engine: Engine, c: OnItsWay): string[] {
  if (c.status === 'returned') return c.requesterId && engine.people.has(c.requesterId) ? [c.requesterId] : [];
  const step = currentDef(engine, c);
  if (!step || waitsFor(engine, c)) return [];
  const parts = partsOf(engine, c, step);
  if (parts) return [...new Set(parts.filter((p) => !c.signatures[p.key]).flatMap((p) => p.signers))];
  return stepSigners(engine, c, step);
}

const signatureOf = (actor: SessionUser, comment = ''): CaseSignature => ({ id: actor.id, name: fullName(actor), position: actor.position, at: new Date().toISOString(), comment });

/** Parts nobody but the colleague it is about could sign are signed for them, so they do not wait. */
function autoSignatures(engine: Engine, c: Shape, step: CaseStepDef, actor: SessionUser) {
  const out: Record<string, CaseSignature> = {};
  const own = engine.forms.of(c).signs === 'sender';
  for (const p of partsOf(engine, c, step) ?? []) {
    if ((p.ids.length > 0 && p.signers.length === 0) || (own && c.requesterId && p.signers.includes(c.requesterId))) out[p.key] = { ...signatureOf(actor), auto: true };
  }
  return out;
}

export interface Next {
  /** The step it stops at; past the last one when it is through. */
  index: number;
  done: boolean;
  /** The steps it went by: not needed, or signed by its sending. */
  passed: { key: string; how: 'skip' | 'self' }[];
  /** What is already signed of the step it stops at. */
  signatures: Record<string, CaseSignature>;
}

/** Where a request goes from step `index` on. */
export function nextStep(engine: Engine, c: Shape & { steps: string[] }, index: number, actor: SessionUser): Next {
  const def = engine.forms.of(c);
  const passed: Next['passed'] = [];
  for (let i = index; i < c.steps.length; i++) {
    const step = stepDef(def, c.steps[i])!;
    const how = passesItself(engine, c, step);
    if (how) {
      passed.push({ key: step.key, how });
      continue;
    }
    const parts = partsOf(engine, c, step);
    const signatures = parts ? autoSignatures(engine, c, step, actor) : {};
    if (parts?.length && parts.every((p) => signatures[p.key])) {
      passed.push({ key: step.key, how: 'self' });
      continue;
    }
    return { index: i, done: false, passed, signatures };
  }
  return { index: c.steps.length, done: true, passed, signatures: {} };
}

/** Every part still waiting on this person, signed (one person may hold two units), and what each is written as. */
export function signParts(engine: Engine, c: OnItsWay, step: CaseStepDef, parts: Part[], actor: SessionUser, comment: string) {
  const mine = parts.filter((p) => !c.signatures[p.key] && p.signers.includes(actor.id));
  return mine.map((p) => ({
    key: p.key,
    signature: signatureOf(actor, comment),
    comment: withStanding(
      step.everyone ? (p.key === actor.id ? '' : `به جانشینی از ${p.label}`) : standingFor(engine, actor.id, c, step.parts?.find((x) => x.key === p.key)?.who ?? step.who),
      comment,
    ),
  }));
}

/** The first step (or part of one) this request will need someone for and nobody holds, by its name. */
export function missingSigner(engine: Engine, c: Shape & { steps: string[] }): { step: CaseStepDef; name: string } | null {
  const def = engine.forms.of(c);
  for (const key of c.steps) {
    const step = stepDef(def, key)!;
    if (step.optional || step.task === 'receive' || step.task === 'report' || !stepApplies(def, step, c.data)) continue;
    const parts = step.parts ? partsOf(engine, c, step)! : null;
    const name = parts ? parts.find((p) => p.ids.length === 0)?.label : approversOf(engine, c, step.who).length === 0 ? step.signer : null;
    if (name) return { step, name };
  }
  return null;
}

/**
 * The steps a request of a form in code is sent with: all of its version's but those for a role its unit does
 * not have. (A role someone was named for who can no longer sign in is not passed over in silence.)
 */
export const stepsFor = (engine: Engine, c: Shape): string[] =>
  engine.forms
    .of(c)
    .steps.filter((s) => !s.optional || s.parts || s.who.some((w) => namedBy(engine, c, w).some(Boolean)))
    .map((s) => s.key);


/** Whose signature an event of a step («hr», or «clearance:warehouse» for one of its parts) is, in a word or two. */
export function signerName(engine: Pick<Engine, 'forms'>, c: Pick<Shape, 'form' | 'formVersion'>, at: string | null): string | null {
  const [key, part] = (at ?? '').split(':');
  const step = key ? stepDef(engine.forms.of(c), key) : undefined;
  return step?.parts?.find((p) => p.key === part)?.label ?? step?.signer ?? null;
}
