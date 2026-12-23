import { CODED_FORM_IDS, CODED_FORMS, type CodedFormId } from '../shared/codedForms.js';
import { CASE_FORM_IDS, CASE_FORMS, type CaseFormDef, versionKey } from '../shared/hrCases.js';
import { FORM_ROLES_MAX, type FormRole } from '../shared/processForms.js';
import { db } from './db/index.js';
import { processForms, processFormVersions } from './db/schema.js';
import { loadOrg, type Org } from './org.js';

// The forms of the process engine and their versions. A request keeps to the version it started with, so
// every rule about a request reads its form from here by that version, never from the code's own description.

export type FormRow = typeof processForms.$inferSelect;
export type VersionRow = typeof processFormVersions.$inferSelect;

/** The forms the portal ships with, each version 1 of its form. */
const BUILT_IN: CaseFormDef[] = [...CASE_FORM_IDS.map((id) => CASE_FORMS[id]), ...CODED_FORM_IDS.map((id) => CODED_FORMS[id])];

/** Before the engine, a staffing request did not know substitutes; those of that time go on without them. */
const BEFORE_ENGINE: Record<CodedFormId, CaseFormDef> = { ...CODED_FORMS, staffing: { ...CODED_FORMS.staffing, substitutes: false } };

/** Every form and version, as they are now, and the roles made in the builder. */
export class FormBook {
  private readonly versions = new Map<string, VersionRow>();
  readonly forms = new Map<string, FormRow>();
  readonly roles: Map<string, FormRole>;

  constructor(forms: FormRow[], versions: VersionRow[], roles: FormRole[]) {
    for (const f of forms) this.forms.set(f.id, f);
    for (const v of versions) this.versions.set(versionKey(v.formId, v.version), v);
    this.roles = new Map(roles.map((r) => [r.id, r]));
  }

  /** A form's versions, oldest first. */
  versionsOf(form: string) {
    return [...this.versions.values()].filter((v) => v.formId === form).sort((a, b) => a.version - b.version);
  }

  /** The version new requests start on (the pilot group's may be a newer one); none while there is none to start on. */
  current(form: string, pilot: boolean): VersionRow | undefined {
    return this.versionsOf(form).reverse().find((v) => v.status === 'published' || (pilot && v.status === 'pilot'));
  }

  /** What this person starts a new request on; nothing when the form is off or was never published to them. */
  startable(form: string, pilot: boolean): { version: number; def: CaseFormDef } | null {
    const v = this.forms.get(form)?.state === 'on' ? this.current(form, pilot) : undefined;
    return v ? { version: v.version, def: v.definition } : null;
  }

  /**
   * The form a request is on: exactly the version it started with. One sent before its form came to the engine
   * has none and finishes on the path of that time, as the code has it.
   */
  of(c: { form: string; formVersion: number | null }): CaseFormDef {
    if (c.formVersion === null) return BEFORE_ENGINE[c.form as CodedFormId];
    const v = this.versions.get(versionKey(c.form, c.formVersion));
    if (!v) throw new Error(`form ${versionKey(c.form, c.formVersion)} is missing`);
    return v.definition;
  }

  /** The forms' ids, the built-in ones first in the catalog's order, then by when they were made. */
  ids(): string[] {
    const place = (id: string) => BUILT_IN.findIndex((f) => f.id === id) >>> 0;
    return [...this.forms.values()].sort((a, b) => place(a.id) - place(b.id) || a.createdAt.getTime() - b.createdAt.getTime()).map((f) => f.id);
  }

  /** The same book with one more version, 0, of a form being edited: a trial run reads it and nothing is saved. */
  withTrial(def: CaseFormDef): FormBook {
    const trial: VersionRow = { formId: def.id, version: 0, status: 'draft', definition: def, publishedAt: null, publishedById: null, updatedAt: new Date() };
    return new FormBook([...this.forms.values()], [...this.versions.values(), trial], [...this.roles.values()]);
  }
}

/** Puts version 1 of the forms the portal ships with in the database, where it is not there yet. */
async function addBuiltIns() {
  await db.transaction(async (tx) => {
    await tx.insert(processForms).values(BUILT_IN.map(({ id }) => ({ id }))).onConflictDoNothing();
    await tx
      .insert(processFormVersions)
      .values(BUILT_IN.map((def) => ({ formId: def.id, version: 1, status: 'published' as const, definition: def, publishedAt: new Date() })))
      .onConflictDoNothing();
  });
}

/** The roles made in the portal for its forms: the duties of «سازمان و نقش‌ها» that are not the portal's own. */
const formRoles = (org: Org): FormRole[] =>
  [...org.roles.values()]
    .filter((r) => r.kind === 'duty' && r.scope === 'company' && !r.builtIn)
    .slice(0, FORM_ROLES_MAX)
    .map((r) => ({ id: r.id, label: r.name, personIds: org.holders(r.id) }));

export async function loadForms(known?: Org): Promise<FormBook> {
  const read = () => Promise.all([
      db.select().from(processForms),
      db.select().from(processFormVersions),
    ]);
  const roles = formRoles(known ?? (await loadOrg()));
  let [forms, versions] = await read();
  // Two reads: another page's first load may have put the forms in between them.
  if (BUILT_IN.some(({ id }) => !forms.some((f) => f.id === id) || !versions.some((v) => v.formId === id && v.version === 1))) {
    await addBuiltIns();
    [forms, versions] = await read();
  }
  return new FormBook(forms, versions, roles);
}
