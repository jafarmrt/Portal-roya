import { CASE_FORM_IDS, CASE_FORMS, type CaseFormDef, versionKey } from '../shared/hrCases.js';
import type { FeatureState } from '../shared/features.js';
import { db } from './db/index.js';
import { processForms, processFormVersions } from './db/schema.js';

// The forms of the process engine and their versions. A request keeps to the version it started with, so
// every rule about a request reads its form from here by that version, never from the code's own description.

export type FormRow = typeof processForms.$inferSelect;
export type VersionRow = typeof processFormVersions.$inferSelect;

/** Every form and version, as they are now. */
export class FormBook {
  private readonly versions = new Map<string, VersionRow>();
  private readonly current = new Map<string, VersionRow>();
  readonly forms = new Map<string, FormRow>();

  constructor(forms: FormRow[], versions: VersionRow[]) {
    for (const f of forms) this.forms.set(f.id, f);
    for (const v of versions) {
      this.versions.set(versionKey(v.formId, v.version), v);
      if (v.status === 'published' && v.version > (this.current.get(v.formId)?.version ?? 0)) this.current.set(v.formId, v);
    }
  }

  /** The version of a form that new requests start on; none while it was never published. */
  published(form: string): { version: number; def: CaseFormDef } | null {
    const v = this.current.get(form);
    return v ? { version: v.version, def: v.definition } : null;
  }

  /** The form a request is on: exactly the version it started with. */
  of(c: { form: string; formVersion: number }): CaseFormDef {
    const v = this.versions.get(versionKey(c.form, c.formVersion));
    if (!v) throw new Error(`form ${versionKey(c.form, c.formVersion)} is missing`);
    return v.definition;
  }

  /** The published forms, the built-in ones first in the catalog's order. */
  all(): { id: string; state: FeatureState; version: number; def: CaseFormDef }[] {
    const place = (id: string) => (CASE_FORM_IDS as string[]).indexOf(id) >>> 0;
    return [...this.current.values()]
      .map((v) => ({ id: v.formId, state: this.forms.get(v.formId)!.state, version: v.version, def: v.definition }))
      .sort((a, b) => place(a.id) - place(b.id) || this.forms.get(a.id)!.createdAt.getTime() - this.forms.get(b.id)!.createdAt.getTime());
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
  const read = () => Promise.all([db.select().from(processForms), db.select().from(processFormVersions)]);
  let [forms, versions] = await read();
  if (CASE_FORM_IDS.some((id) => !versions.some((v) => v.formId === id && v.version === 1))) {
    await addBuiltIns();
    [forms, versions] = await read();
  }
  return new FormBook(forms, versions);
}
