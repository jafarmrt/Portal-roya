import { and, eq } from 'drizzle-orm';
import { formApprovals, roleOfWho } from '../shared/orgPaths.js';
import { toPersianDigits } from '../shared/jalali.js';
import { db } from './db/index.js';
import { employees, settings } from './db/schema.js';
import { createNotifications } from './notify.js';
import { loadOrg, type Org } from './org.js';
import { loadForms } from './processForms.js';
import { ADMIN_ROLE_ID } from '../shared/permissions.js';
import { ensureSettings } from './settings.js';

// A role nobody holds, or whose holders can no longer sign in, leaves the requests that reach it waiting on
// nobody. Those are shown in «فهرست بررسی», and the admins hear of each the same day.

export interface Vacancy {
  /** Tells one vacancy from another: the role, and the unit for a unit's head. */
  key: string;
  roleId: string;
  role: string;
  unit: string;
  /** The forms that go to it. */
  forms: string[];
}

/** From this hour on (server local time), so nobody is woken by a role that ended at midnight. */
const TELL_HOUR = 8;

/** The roles a form in use needs and nobody can sign for. */
export async function vacancies(org: Org): Promise<Vacancy[]> {
  const [book, people] = await Promise.all([
    loadForms(org),
    db.select({ id: employees.id, department: employees.department, hasAccount: employees.hasAccount }).from(employees).where(eq(employees.isActive, true)),
  ]);
  const signs = new Set(people.filter((p) => p.hasAccount).map((p) => p.id));
  const held = (roleId: string) => org.holders(roleId).some((id) => signs.has(id));
  const out = new Map<string, Vacancy>();
  const add = (roleId: string, unit: string, form: string) => {
    const role = org.roles.get(roleId);
    if (!role) return;
    const key = unit ? `${roleId}:${org.unitNamed(unit)!.id}` : roleId;
    const found = out.get(key) ?? { key, roleId, role: role.name, unit, forms: [] };
    if (!found.forms.includes(form)) found.forms.push(form);
    out.set(key, found);
  };

  // A unit nobody works in sends no request.
  const staffed = [...new Set(people.map((p) => org.unitNamed(p.department)?.name))].filter((n): n is string => Boolean(n));
  const headless = staffed.filter((unit) => {
    const deputyship = org.above(org.unitNamed(unit)).find((u) => u.kind === 'deputyship');
    return ![org.headOf(unit), ...(deputyship ? org.holders('deputy', deputyship.id) : [])].some((id) => id && signs.has(id));
  });

  for (const id of book.ids()) {
    if (book.forms.get(id)?.state !== 'on') continue;
    const versions = new Set([book.current(id, false), book.current(id, true)]);
    for (const version of versions) {
      if (!version) continue;
      const { label } = version.definition;
      for (const who of formApprovals(version.definition, true)) {
        if (who.includes('head')) for (const unit of headless) add(org.unitNamed(unit)!.kind === 'branch' ? 'branch-manager' : 'unit-head', unit, label);
        // Any one of the roles is enough; someone the request itself names may sign too.
        const roles = who.map(roleOfWho);
        if (roles.every((r) => r !== null && !held(r))) for (const r of roles) add(r!, '', label);
      }
    }
  }
  return [...out.values()];
}

let checkedAt = 0;
const CHECK_EVERY_MS = 10 * 60_000;

/** Tells the admins of the empty roles they have not heard of; one that is filled and empties again is told again. */
export async function tellVacancies(now = new Date()): Promise<Vacancy[]> {
  if (now.getHours() < TELL_HOUR) return [];
  const { orgAdoption } = await ensureSettings();
  if (!orgAdoption) return [];
  const vacant = await vacancies(await loadOrg(now));
  const keys = vacant.map((v) => v.key);
  const fresh = await db.transaction(async (tx) => {
    const [row] = await tx.select({ told: settings.orgVacantTold }).from(settings).where(eq(settings.id, 'global')).for('update');
    if (keys.length !== row.told.length || keys.some((k) => !row.told.includes(k))) await tx.update(settings).set({ orgVacantTold: keys }).where(eq(settings.id, 'global'));
    return vacant.filter((v) => !row.told.includes(v.key));
  });
  if (fresh.length === 0) return [];
  const admins = await db
    .select({ id: employees.id })
    .from(employees)
    .where(and(eq(employees.role, ADMIN_ROLE_ID), eq(employees.isActive, true), eq(employees.hasAccount, true)));
  const names = fresh.map((v) => (v.unit ? `${v.role} «${v.unit}»` : `«${v.role}»`));
  const shown = names.slice(0, 5).join('، ');
  await createNotifications(
    admins.map((a) => a.id),
    {
      title: fresh.length === 1 ? 'یک نقش در مسیر تأیید، دارنده ندارد' : `${toPersianDigits(fresh.length)} نقش در مسیر تأیید، دارنده ندارند`,
      message: `${shown}${names.length > 5 ? ` و ${toPersianDigits(names.length - 5)} نقش دیگر` : ''}. درخواست‌هایی که به این نقش‌ها برسند منتظر می‌مانند؛ در «سازمان و نقش‌ها» برایشان همکار تعیین کنید.`,
      type: 'system',
      linkTab: 'admin',
    },
  );
  return fresh;
}

/** The scheduler's turn: every few minutes is soon enough. */
export async function processVacancies(now = new Date()) {
  if (now.getTime() - checkedAt < CHECK_EVERY_MS) return;
  checkedAt = now.getTime();
  await tellVacancies(now);
}
