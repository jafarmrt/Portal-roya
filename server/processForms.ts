import { CASE_FORM_IDS, CASE_FORMS, type CaseFormDef, versionKey } from '../shared/hrCases.js';
import { FORM_ROLES_MAX, type FormRole } from '../shared/processForms.js';
import { asc } from 'drizzle-orm';
import { db } from './db/index.js';
import { processForms, processFormVersions, processRoles } from './db/schema.js';

// The forms of the process engine and their versions. A request keeps to the version it started with, so
// every rule about a request reads its form from here by that version, never from the code's own description.

export type FormRow = typeof processForms.$inferSelect;
export type VersionRow = typeof processFormVersions.$inferSelect;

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

  /** The form a request is on: exactly the version it started with. */
  of(c: { form: string; formVersion: number }): CaseFormDef {
    const v = this.versions.get(versionKey(c.form, c.formVersion));
    if (!v) throw new Error(`form ${versionKey(c.form, c.formVersion)} is missing`);
    return v.definition;
  }

  /** The forms' ids, the built-in ones first in the catalog's order, then by when they were made. */
  ids(): string[] {
    const place = (id: string) => (CASE_FORM_IDS as string[]).indexOf(id) >>> 0;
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
    await tx.insert(processForms).values(CASE_FORM_IDS.map((id) => ({ id }))).onConflictDoNothing();
    await tx
      .insert(processFormVersions)
      .values(CASE_FORM_IDS.map((id) => ({ formId: id, version: 1, status: 'published' as const, definition: CASE_FORMS[id], publishedAt: new Date() })))
      .onConflictDoNothing();
  });
}

export async function loadForms(): Promise<FormBook> {
  const read = () => Promise.all([
      db.select().from(processForms),
      db.select().from(processFormVersions),
      db.select().from(processRoles).orderBy(asc(processRoles.createdAt), asc(processRoles.id)).limit(FORM_ROLES_MAX),
    ]);
  let [forms, versions, roles] = await read();
  if (CASE_FORM_IDS.some((id) => !versions.some((v) => v.formId === id && v.version === 1))) {
    await addBuiltIns();
    [forms, versions, roles] = await read();
  }
  return new FormBook(forms, versions, roles);
}
