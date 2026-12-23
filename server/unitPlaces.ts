import { sql } from 'drizzle-orm';
import { type CaseField, type CaseFormDef, formFields, groupFields } from '../shared/hrCases.js';
import type { Deputyship } from '../shared/recruitment.js';
import { db } from './db/index.js';

// Where a unit's name is written besides colleagues, content and pages: the requests on their way, the plans
// and minutes, the deputyships and the forms. A unit is known by its name, so when it is renamed or merged
// every one of these must follow, or a request loses its approver. Used by server/departments.ts.

export type UnitTx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Runner = Pick<typeof db, 'execute'>;

/** What a rename or a merge touches, for the page that asks before it is done. */
export interface UnitImpact {
  key: string;
  label: string;
  count: number;
  /** Of them, those still on their way. */
  open: number;
}

/** Tables with the unit's name in a column of its own; `open` is what still waits on someone. */
const COLUMNS: { key: string; label: string; table: string; column: string; open: string }[] = [
  { key: 'hrRequests', label: 'درخواست‌های اداری', table: 'hr_requests', column: 'department', open: `status in ('pending', 'returned')` },
  { key: 'hrCases', label: 'فرم‌های مدیران', table: 'hr_cases', column: 'department', open: `status in ('pending', 'returned')` },
  { key: 'staffing', label: 'درخواست‌های نیرو', table: 'staffing_requests', column: 'department', open: `status in ('pending', 'returned', 'approved')` },
  { key: 'onboarding', label: 'برنامه‌های جامعه‌پذیری', table: 'onboarding_plans', column: 'department', open: `status not in ('done', 'closed', 'cancelled')` },
  { key: 'meetings', label: 'جلسه‌ها', table: 'meetings', column: 'host_department', open: `status not in ('final', 'cancelled')` },
  { key: 'meetingSeries', label: 'جلسه‌های دوره‌ای', table: 'meeting_series', column: 'host_department', open: 'active' },
  { key: 'actions', label: 'مصوبه‌های جلسه‌ها', table: 'meeting_action_owners', column: 'department', open: `status in ('open', 'extension')` },
];

/** How many of each kind name each unit; names nothing uses are left out. */
export async function unitPlaceCounts(run: Runner = db): Promise<Map<string, UnitImpact[]>> {
  const parts = COLUMNS.map(
    (c) => `select '${c.key}' as key, "${c.column}" as name, count(*)::int as count, (count(*) filter (where ${c.open}))::int as open from "${c.table}" where "${c.column}" <> '' group by 2`,
  );
  parts.push(
    `select 'notices', d, count(*)::int, (count(*) filter (where ends_at > now()))::int from notices, unnest(target_departments) as d group by 2`,
    `select 'deputies', d, count(*)::int, count(*)::int from settings, jsonb_array_elements(coalesce(org_structure->'deputies', recruitment->'deputies', '[]'::jsonb)) as dep, jsonb_array_elements_text(coalesce(dep->'departments', '[]'::jsonb)) as d group by 2`,
  );
  const { rows } = await run.execute<{ key: string; name: string; count: number; open: number }>(sql.raw(parts.join(' union all ')));
  const labels = new Map([...COLUMNS.map((c) => [c.key, c.label] as const), ['notices', 'پیام‌های تابلوی اعلانات'], ['deputies', 'معاونت بالادست']]);
  const out = new Map<string, UnitImpact[]>();
  for (const r of rows) out.set(r.name, [...(out.get(r.name) ?? []), { key: r.key, label: labels.get(r.key)!, count: r.count, open: r.open }]);
  return out;
}

/**
 * The deputyships with the unit under its new name. A unit is under one deputyship only, so when it is merged
 * into a unit that already has one, that one stays.
 */
export function renameInDeputies(deputies: Deputyship[], from: string, to: string): Deputyship[] {
  const placed = deputies.some((d) => d.departments.includes(to));
  return deputies.map((d) =>
    d.departments.includes(from) ? { ...d, departments: placed ? d.departments.filter((x) => x !== from) : d.departments.map((x) => (x === from ? to : x)) } : d,
  );
}

/** A form's answers with the unit under its new name: unit fields, unit columns, and the unit kept beside a chosen person. */
export function renameInAnswers(values: Record<string, unknown>, fields: CaseField[], from: string, to: string): Record<string, unknown> {
  const byKey = new Map(fields.map((f) => [f.key, f]));
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => {
      const field = byKey.get(key);
      if (field?.type === 'rows' && Array.isArray(value)) {
        return [key, value.map((row) => (row && typeof row === 'object' ? renameInAnswers(row as Record<string, unknown>, field.columns ?? [], from, to) : row))];
      }
      const besidePerson = !field && key.endsWith('Department') && byKey.get(key.slice(0, -'Department'.length))?.type === 'person';
      return [key, value === from && (field?.type === 'department' || besidePerson) ? to : value];
    }),
  );
}

async function moveAnswers(tx: UnitTx, from: string, to: string) {
  const { rows } = await tx.execute<{ id: string; data: Record<string, unknown>; stepData: Record<string, Record<string, unknown>>; definition: CaseFormDef }>(sql`
    select c.id, c.data, c.step_data as "stepData", v.definition
    from hr_cases c join process_form_versions v on v.form_id = c.form and v.version = c.form_version
    where strpos(c.data::text, to_jsonb(${from}::text)::text) > 0 or strpos(c.step_data::text, to_jsonb(${from}::text)::text) > 0
    for update of c
  `);
  for (const row of rows) {
    const data = renameInAnswers(row.data, formFields(row.definition), from, to);
    const stepData = Object.fromEntries(
      Object.entries(row.stepData).map(([key, values]) => [
        key,
        renameInAnswers(values, groupFields(row.definition.steps.find((s) => s.key === key)?.fields ?? []), from, to),
      ]),
    );
    await tx.execute(sql`update hr_cases set data = ${JSON.stringify(data)}::jsonb, step_data = ${JSON.stringify(stepData)}::jsonb where id = ${row.id}`);
  }
}

/** The units whose colleagues may start a form, in every version of it. */
async function moveStarters(tx: UnitTx, from: string, to: string) {
  await tx.execute(sql`
    update process_form_versions set definition = jsonb_set(definition, '{starters,units}', (
      select coalesce(jsonb_agg(u order by at), '[]'::jsonb) from (
        select case when u = ${from} then ${to}::text else u end as u, min(at) as at
        from jsonb_array_elements_text(definition->'starters'->'units') with ordinality as x(u, at) group by 1
      ) as units
    ))
    where definition->'starters'->'units' ? ${from}
  `);
}

async function moveDeputies(tx: UnitTx, from: string, to: string) {
  const { rows } = await tx.execute<{ org: Deputyship[] | null; recruitment: Deputyship[] | null }>(
    sql`select org_structure->'deputies' as org, recruitment->'deputies' as recruitment from settings where id = 'global'`,
  );
  for (const [column, deputies] of [['org_structure', rows[0]?.org], ['recruitment', rows[0]?.recruitment]] as const) {
    if (!Array.isArray(deputies) || !deputies.some((d) => d.departments?.includes(from))) continue;
    const next = JSON.stringify(renameInDeputies(deputies, from, to));
    await tx.execute(sql`update settings set ${sql.identifier(column)} = jsonb_set(${sql.identifier(column)}, '{deputies}', ${next}::jsonb) where id = 'global'`);
  }
}

/** Moves everything listed above from one name to the other, in the transaction of the rename. */
export async function moveUnitPlaces(tx: UnitTx, from: string, to: string) {
  // What is shown of a unit's action is the unit's name.
  await tx.execute(sql`update meeting_action_owners set label = ${to} where kind = 'unit' and department = ${from} and label = ${from}`);
  await tx.execute(sql`update meeting_name_map set label = ${to} where kind = 'unit' and department = ${from} and label = ${from}`);
  for (const { table, column } of [...COLUMNS, { table: 'meeting_name_map', column: 'department' }]) {
    await tx.execute(sql`update ${sql.identifier(table)} set ${sql.identifier(column)} = ${to} where ${sql.identifier(column)} = ${from}`);
  }
  await moveAnswers(tx, from, to);
  await moveStarters(tx, from, to);
  await moveDeputies(tx, from, to);
}
