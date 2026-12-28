import { and, eq, inArray, sql } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { type CaseFormDef, type CaseStepDef, type CaseWho, CASE_ROWS_MAX, CASE_FILES_MAX, CASE_ROLES } from '../../shared/hrCases.js';
import { codedForm, isCodedForm } from '../../shared/codedForms.js';
import { AMOUNT_MAX } from '../../shared/hrServices.js';
import { pathRoles } from '../../shared/orgPaths.js';
import {
  blankForm,
  COLUMNS_MAX,
  FIELD_TYPES,
  FIELDS_MAX,
  FORM_ROLE_MAX,
  FORM_ROLES_MAX,
  type FormRole,
  formProblems,
  OPTIONS_MAX,
  PARTS_MAX,
  REMIND_MAX,
  STEPS_MAX,
} from '../../shared/processForms.js';
import { audit } from '../audit.js';
import { can, type SessionUser } from '../auth.js';
import { db } from '../db/index.js';
import { employees, hrCases, hrRequests, processForms, orgRoles, processFormVersions, staffingRequests } from '../db/schema.js';
import { broadcastChange } from '../events.js';
import { currentUser, HttpError, newId, parse, route } from '../http.js';
import { type FormBook, loadForms, type VersionRow } from '../processForms.js';
import { loadOrg, lockOrg, setHolders } from '../org.js';
import { loadOrgStructure } from '../orgStructure.js';
import { fullName } from '../serializers.js';
import { ensureSettings } from '../settings.js';
import { accessOf, chainOf } from './hrCases.js';
import { activePeople } from './recruitment.js';

// «فرم‌ساز»: making a form, changing it and publishing it. A form is edited as a draft that nobody else sees;
// publishing makes the draft a version of its own, for the pilot group first or for everyone, and leaves the
// requests already on their way on the version they started with. Building a form shows nobody's requests.

export const processFormsRouter = Router();

async function requireBuilder(viewer: SessionUser) {
  if (can(viewer, 'forms.manage')) return;
  if ((await loadOrgStructure()).hrManagerIds.includes(viewer.id)) return;
  throw new HttpError(404, 'مسیر یافت نشد.');
}

// ——— What a definition may hold ———

const key = z.string().regex(/^[A-Za-z][A-Za-z0-9]{0,39}$/, 'شناسهٔ فیلد یا مرحله درست نیست.');
const text = (max: number) => z.string().trim().max(max);
const condition = z.object({
  field: key,
  op: z.enum(['gt', 'lt', 'is', 'not']),
  value: z.union([z.number().min(0).max(AMOUNT_MAX), z.string().max(200), z.boolean()]),
});
const plainField = {
  key,
  label: text(200),
  type: z.enum(FIELD_TYPES.map((t) => t.type) as [string, ...string[]]),
  required: z.boolean().optional(),
  hint: text(500).optional(),
  placeholder: text(200).optional(),
  options: z.array(text(200)).max(OPTIONS_MAX).optional(),
  max: z.number().int().min(1).max(AMOUNT_MAX).optional(),
  wide: z.boolean().optional(),
};
const field = z.object({
  ...plainField,
  columns: z.array(z.object(plainField)).max(COLUMNS_MAX).optional(),
  maxRows: z.number().int().min(1).max(CASE_ROWS_MAX).optional(),
  sum: key.optional(),
  maxFiles: z.number().int().min(1).max(CASE_FILES_MAX).optional(),
  showIf: condition.optional(),
  prefill: z.literal('position').optional(),
  sees: z.boolean().optional(),
});
const groups = z
  .array(z.object({ title: text(200).optional(), hint: text(500).optional(), fields: z.array(field).max(FIELDS_MAX) }))
  .max(20);
const PLAIN_WHO = ['head', 'toHead', 'receiverHead', 'unitHead', 'deputy', 'owner', 'subject', 'hr', 'finance', 'payment', 'ceo', ...CASE_ROLES.map((r) => r.key)] as string[];
const who = z.array(z.string().refine((w) => PLAIN_WHO.includes(w) || /^(headOf|personIn):[A-Za-z][A-Za-z0-9]{0,39}$/.test(w) || /^role:[\w-]{1,60}$/.test(w), 'امضاکنندهٔ مرحله درست نیست.')).max(6);
const step = z.object({
  key,
  label: text(200),
  signer: text(100),
  who,
  fields: groups.optional(),
  decisions: z.array(z.enum(['approve', 'reject', 'return'])).max(3),
  approveLabel: text(60).optional(),
  optional: z.boolean().optional(),
  parts: z.array(z.object({ key, label: text(100), who })).max(PARTS_MAX).optional(),
  everyone: z.boolean().optional(),
  hint: text(600).optional(),
  when: condition.optional(),
  task: z.enum(['pay', 'receive', 'report', 'settle', 'execute']).optional(),
  from: key.optional(),
  sets: z.enum(['amount', 'grade']).optional(),
});
const definition = z.object({
  code: text(40),
  revision: text(10),
  title: text(200),
  label: text(100),
  hint: text(600),
  minutes: z.number().int().min(1).max(120),
  keywords: z.array(text(60)).max(30),
  subject: z.enum(['colleague', 'none']),
  subjectLabel: text(100).optional(),
  subjectSees: z.boolean(),
  fields: groups,
  steps: z.array(step).max(STEPS_MAX),
  doneText: text(500),
  related: z.array(z.string().max(60)).max(5).optional(),
  notifyDone: z.array(z.enum(['payment', 'hr', 'finance'])).max(3).optional(),
  starters: z.union([z.object({ who: z.literal('managers') }), z.object({ who: z.literal('everyone') }), z.object({ who: z.literal('units'), units: z.array(z.string().max(200)).max(200) })]).optional(),
  remindAfter: z.number().int().min(0).max(REMIND_MAX).optional(),
  substitutes: z.boolean().optional(),
  confidential: z.boolean().optional(),
});

/** The requests on their way, by the version they are on. */
async function openRequests(): Promise<{ form: string; version: number | null; count: number }[]> {
  const count = sql<number>`count(*)::int`;
  const [cases, requests, staffing] = await Promise.all([
    db.select({ form: hrCases.form, version: hrCases.formVersion, count }).from(hrCases).where(inArray(hrCases.status, ['pending', 'returned'])).groupBy(hrCases.form, hrCases.formVersion),
    db.select({ form: hrRequests.form, version: hrRequests.formVersion, count }).from(hrRequests).where(inArray(hrRequests.status, ['pending', 'returned'])).groupBy(hrRequests.form, hrRequests.formVersion),
    db.select({ version: staffingRequests.formVersion, count }).from(staffingRequests).where(inArray(staffingRequests.status, ['pending', 'returned'])).groupBy(staffingRequests.formVersion),
  ]);
  return [...cases, ...requests, ...staffing.map((r) => ({ form: 'staffing', ...r }))];
}

/** The definition as it is kept: known parts only, its id from its form, its names filled in where left empty. */
function read(input: unknown, id: string): CaseFormDef {
  const def = parse(definition, input);
  if (isCodedForm(id)) return codedForm(id, { ...def, steps: def.steps.map((s) => ({ ...s, signer: s.signer || s.label.slice(0, 100) }) as CaseStepDef) });
  // Any form may end with «اجرا»; only a form in code has the other jobs and an amount or a grade to settle.
  for (const s of def.steps) {
    if (s.task !== 'execute') {
      delete s.task;
      delete s.from;
    }
    delete s.sets;
  }
  return {
    ...def,
    id,
    title: def.title || def.label,
    steps: def.steps.map((s) => ({ ...s, signer: s.signer || s.label.slice(0, 100) }) as CaseStepDef),
  } as CaseFormDef;
}

// ——— Reading ———

const draftOf = (book: FormBook, id: string) => book.versionsOf(id).find((v) => v.status === 'draft');

function serializeForm(book: FormBook, id: string) {
  const form = book.forms.get(id)!;
  const versions = book.versionsOf(id);
  const live = book.current(id, false);
  const newest = book.current(id, true);
  const draft = draftOf(book, id);
  const shown = draft ?? newest!;
  return {
    id,
    state: form.state,
    label: shown.definition.label,
    code: shown.definition.code,
    fields: shown.definition.fields.reduce((n, g) => n + g.fields.length, 0),
    steps: shown.definition.steps.length,
    published: live?.version ?? null,
    pilot: newest?.status === 'pilot' ? newest.version : null,
    draft: draft?.version ?? null,
    versions: versions.filter((v) => v.status !== 'draft').map((v) => ({ version: v.version, status: v.status, publishedAt: v.publishedAt?.toISOString() ?? null })),
  };
}

const roleList = (book: FormBook): FormRole[] => [...book.roles.values()].map(({ id, label, personIds }) => ({ id, label, personIds }));

function existing(book: FormBook, id: string) {
  const form = book.forms.get(id);
  if (!form || book.versionsOf(id).length === 0) throw new HttpError(404, 'این فرم پیدا نشد.');
  return form;
}

processFormsRouter.get(
  '/hr/forms',
  route(async (req, res) => {
    await requireBuilder(currentUser(req));
    const book = await loadForms();
    const counts = new Map<string, number>();
    for (const o of await openRequests()) counts.set(o.form, (counts.get(o.form) ?? 0) + o.count);
    res.json({
      forms: book
        .ids()
        .filter((id) => book.versionsOf(id).length > 0)
        .map((id) => ({ ...serializeForm(book, id), open: counts.get(id) ?? 0 })),
      roles: roleList(book),
    });
  }),
);

const rolesSchema = z.object({
  roles: z.array(z.object({ id: z.string().max(60).optional(), label: text(100).min(1, 'نام نقش را بنویسید.'), personIds: z.array(z.string().max(100)).max(FORM_ROLE_MAX) })).max(FORM_ROLES_MAX),
});

/** The roles made in the builder. One that a form still sends a step to is not removed. */
processFormsRouter.put(
  '/hr/forms/roles',
  route(async (req, res) => {
    const viewer = currentUser(req);
    await requireBuilder(viewer);
    const { roles } = parse(rolesSchema, req.body);
    const [book, people] = await Promise.all([loadForms(), activePeople()]);
    if (new Set(roles.map((r) => r.label)).size !== roles.length) throw new HttpError(400, 'دو نقش یک نام دارند.');
    for (const r of roles) {
      if (r.id && !book.roles.has(r.id)) throw new HttpError(409, 'فهرست نقش‌ها همین حالا عوض شد. صفحه را تازه کنید.');
      const before = r.id ? book.roles.get(r.id)!.personIds : [];
      // Someone who has left may stay in the list; a new name must be a colleague with an account.
      if (r.personIds.some((id) => !people.has(id) && !before.includes(id))) throw new HttpError(400, `«${r.label}» باید همکار فعال با حساب پرتال باشد.`);
    }
    const kept = new Set(roles.map((r) => r.id));
    const removed = [...book.roles.values()].filter((r) => !kept.has(r.id));
    const uses = (def: CaseFormDef, id: string) => def.steps.some((s) => [...s.who, ...(s.parts ?? []).flatMap((p) => p.who)].includes(`role:${id}` as CaseWho));
    if (removed.length) {
      const open = await openRequests();
      for (const r of removed) {
        const user = book.ids().find((id) =>
          book.versionsOf(id).some((v) => (v.status === 'draft' || v === book.current(id, false) || v === book.current(id, true) || open.some((o) => o.form === id && o.version === v.version)) && uses(v.definition, r.id)),
        );
        if (user) throw new HttpError(400, `نقش «${r.label}» در «${serializeForm(book, user).label}» به کار رفته است و حذف نمی‌شود.`);
      }
    }
    await db.transaction(async (tx) => {
      await lockOrg(tx);
      let org = await loadOrg(new Date(), tx);
      for (const r of removed) await setHolders(tx, viewer, org, r.id, []);
      if (removed.length) await tx.update(orgRoles).set({ archivedAt: new Date() }).where(inArray(orgRoles.id, removed.map((r) => r.id)));
      const saved = roles.map((r) => ({ ...r, id: r.id ?? newId('role') }));
      for (const r of saved) {
        if (book.roles.has(r.id)) await tx.update(orgRoles).set({ name: r.label }).where(eq(orgRoles.id, r.id));
        else await tx.insert(orgRoles).values({ id: r.id, name: r.label, kind: 'duty' });
      }
      org = await loadOrg(new Date(), tx);
      for (const r of saved) await setHolders(tx, viewer, org, r.id, r.personIds);
    });
    const names = (ids: string[]) => ids.map((id) => (people.has(id) ? fullName(people.get(id)!) : '؟')).join('، ') || 'هیچ‌کس';
    await audit(viewer, { action: 'update', entity: 'settings', title: 'نقش‌های فرم‌ساز', detail: roles.map((r) => `${r.label}: ${names(r.personIds)}`).join(' | ') });
    broadcastChange('hr');
    broadcastChange('org');
    res.json({ roles: roleList(await loadForms()) });
  }),
);

const trialSchema = z.object({
  def: z.unknown(),
  requesterId: z.string().max(100),
  /** A form in code keeps its own rules in the trial. */
  form: z.string().max(60).optional(),
  subjectId: z.string().max(100).optional(),
  data: z.record(z.string(), z.unknown()).optional().default({}),
});

/** A trial run: whom a request with these answers would go to, by name. Nothing is saved and nobody is told. */
processFormsRouter.post(
  '/hr/forms/trial',
  route(async (req, res) => {
    const viewer = currentUser(req);
    await requireBuilder(viewer);
    const input = parse(trialSchema, req.body);
    const def = { ...read(input.def, input.form && isCodedForm(input.form) ? input.form : 'trial'), id: 'trial' };
    const [requester] = await db
      .select({ id: employees.id, department: employees.department })
      .from(employees)
      .where(and(eq(employees.id, input.requesterId), eq(employees.isActive, true)));
    if (!requester) throw new HttpError(400, 'همکار فرستنده را انتخاب کنید.');
    const access = await accessOf(viewer);
    const steps = await chainOf({ ...access, forms: access.forms.withTrial(def) }, { form: 'trial', formVersion: 0 }, def, requester, input);
    res.json({ steps });
  }),
);

processFormsRouter.get(
  '/hr/forms/:id',
  route(async (req, res) => {
    await requireBuilder(currentUser(req));
    const book = await loadForms();
    existing(book, req.params.id);
    const draft = draftOf(book, req.params.id);
    const from = draft ?? book.current(req.params.id, true)!;
    res.json({
      ...serializeForm(book, req.params.id),
      def: from.definition,
      /** What the draft was when it was read; saving over a newer one is refused. */
      draftAt: draft?.updatedAt.toISOString() ?? null,
      roles: roleList(book),
    });
  }),
);

// ——— Changing ———

processFormsRouter.post(
  '/hr/forms',
  route(async (req, res) => {
    const viewer = currentUser(req);
    await requireBuilder(viewer);
    const input = parse(z.object({ label: text(100).min(1, 'نام فرم را بنویسید.'), copyOf: z.string().max(60).optional() }), req.body);
    const book = await loadForms();
    const id = newId('form');
    let def = blankForm(id, input.label);
    if (input.copyOf) {
      existing(book, input.copyOf);
      if (isCodedForm(input.copyOf)) throw new HttpError(400, 'از این فرم نمی‌شود کپی ساخت؛ پرسش‌هایش در خود پرتال نوشته شده است.');
      const from = (book.current(input.copyOf, true) ?? draftOf(book, input.copyOf))!.definition;
      // The code and revision are one paper form's own.
      def = { ...from, id, label: input.label, title: input.label, code: '', revision: '00' };
    }
    await db.transaction(async (tx) => {
      await tx.insert(processForms).values({ id, state: 'off', createdById: viewer.id });
      await tx.insert(processFormVersions).values({ formId: id, version: 1, definition: def });
    });
    await audit(viewer, { action: 'create', entity: 'settings', title: `فرم «${input.label}»`, detail: 'پیش‌نویس تازه' });
    res.status(201).json({ id });
  }),
);

/** The row is still as it was read. JavaScript keeps a time to the millisecond, the database finer. */
const untouched = (row: VersionRow) => sql`date_trunc('milliseconds', ${processFormVersions.updatedAt}) = ${row.updatedAt.toISOString()}::timestamptz`;
const changed = () => new HttpError(409, 'این پیش‌نویس همین حالا جای دیگری ذخیره شد. صفحه را تازه کنید تا تغییر آن از بین نرود.');

processFormsRouter.put(
  '/hr/forms/:id/draft',
  route(async (req, res) => {
    const viewer = currentUser(req);
    await requireBuilder(viewer);
    const { id } = req.params;
    const input = parse(z.object({ def: z.unknown(), draftAt: z.string().nullable() }), req.body);
    const book = await loadForms();
    existing(book, id);
    const def = read(input.def, id);
    const draft = draftOf(book, id);
    if ((draft?.updatedAt.toISOString() ?? null) !== input.draftAt) throw changed();
    let row: VersionRow | undefined;
    if (draft) {
      [row] = await db
        .update(processFormVersions)
        .set({ definition: def, updatedAt: new Date() })
        .where(and(eq(processFormVersions.formId, id), eq(processFormVersions.version, draft.version), eq(processFormVersions.status, 'draft'), untouched(draft)))
        .returning();
    } else {
      const last = book.versionsOf(id).at(-1)!.version;
      [row] = await db.insert(processFormVersions).values({ formId: id, version: last + 1, definition: def }).onConflictDoNothing().returning();
    }
    if (!row) throw changed();
    res.json({ version: row.version, draftAt: row.updatedAt.toISOString() });
  }),
);

/** Throws a draft away; a form that was never published goes with it. */
processFormsRouter.delete(
  '/hr/forms/:id/draft',
  route(async (req, res) => {
    const viewer = currentUser(req);
    await requireBuilder(viewer);
    const { id } = req.params;
    const book = await loadForms();
    existing(book, id);
    const draft = draftOf(book, id);
    if (!draft) throw new HttpError(404, 'این فرم پیش‌نویسی ندارد.');
    await db.delete(processFormVersions).where(and(eq(processFormVersions.formId, id), eq(processFormVersions.version, draft.version), eq(processFormVersions.status, 'draft')));
    const whole = book.versionsOf(id).length === 1;
    if (whole) await db.delete(processForms).where(eq(processForms.id, id));
    await audit(viewer, { action: 'delete', entity: 'settings', title: `فرم «${draft.definition.label}»`, detail: whole ? 'فرم منتشرنشده' : `پیش‌نویس نسخهٔ ${draft.version}` });
    res.json({ removed: whole });
  }),
);

/** Publishes the draft (or a version in pilot) for the pilot group or for everyone, and switches the form on. */
processFormsRouter.post(
  '/hr/forms/:id/publish',
  route(async (req, res) => {
    const viewer = currentUser(req);
    await requireBuilder(viewer);
    const { id } = req.params;
    const { to, version } = parse(z.object({ to: z.enum(['pilot', 'everyone']), version: z.number().int().min(1) }), req.body);
    const [book, portal, org] = await Promise.all([loadForms(), ensureSettings(), loadOrg()]);
    existing(book, id);
    const row = book.versionsOf(id).find((v) => v.version === version);
    if (!row || row.status === 'published' || (row.status === 'pilot' && to === 'pilot')) throw changed();
    const problems = formProblems(row.definition, { roles: pathRoles(org.roles.values()), departments: portal.departments });
    if (problems.length) throw new HttpError(400, `فرم هنوز کامل نیست: ${problems[0].error}`);
    await db.transaction(async (tx) => {
      const [done] = await tx
        .update(processFormVersions)
        .set({ status: to === 'pilot' ? 'pilot' : 'published', publishedAt: new Date(), publishedById: viewer.id })
        .where(and(eq(processFormVersions.formId, id), eq(processFormVersions.version, version), eq(processFormVersions.status, row.status), untouched(row)))
        .returning({ version: processFormVersions.version });
      if (!done) throw changed();
      await tx.update(processForms).set({ state: 'on' }).where(eq(processForms.id, id));
    });
    await audit(viewer, { action: 'update', entity: 'settings', title: `فرم «${row.definition.label}»`, detail: `انتشار نسخهٔ ${version} برای ${to === 'pilot' ? 'گروه آزمایشی' : 'همه'}` });
    broadcastChange('hr');
    res.json(serializeForm(await loadForms(), id));
  }),
);

/** Switches a published form off (no new requests; those on their way go on) and on again. */
processFormsRouter.put(
  '/hr/forms/:id/state',
  route(async (req, res) => {
    const viewer = currentUser(req);
    await requireBuilder(viewer);
    const { state } = parse(z.object({ state: z.enum(['on', 'off']) }), req.body);
    const book = await loadForms();
    existing(book, req.params.id);
    const current = book.current(req.params.id, true);
    if (!current) throw new HttpError(400, 'این فرم هنوز منتشر نشده است.');
    await db.update(processForms).set({ state }).where(eq(processForms.id, req.params.id));
    await audit(viewer, { action: 'update', entity: 'settings', title: `فرم «${current.definition.label}»`, detail: state === 'on' ? 'روشن شد' : 'خاموش شد' });
    broadcastChange('hr');
    res.json(serializeForm(await loadForms(), req.params.id));
  }),
);
