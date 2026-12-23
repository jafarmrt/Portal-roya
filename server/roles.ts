import { and, eq } from 'drizzle-orm';
import { BUILT_IN_ORG_ROLES } from '../shared/org.js';
import { ADMIN_ROLE_ID, ALL_PERMISSIONS, coversRole, DEFAULT_ROLE_ID, effectivePermissions, MANAGER_ROLE_ID, type Permission } from '../shared/permissions.js';
import { db } from './db/index.js';
import { employees, orgRoles, roles } from './db/schema.js';
import { loadOrg, rolesHeld } from './org.js';

// The built-in access levels (drizzle/0027 renamed them from «ادمین برنامه», «مدیر» and «کارشناس»).
export const BUILT_IN_ROLES = [
  { id: ADMIN_ROLE_ID, name: 'ادمین پرتال', description: 'همهٔ بخش‌ها و تنظیمات پرتال، حساب‌های همکاران و سطح‌های دسترسی', permissions: [] as string[], isSystem: true },
  {
    id: MANAGER_ROLE_ID,
    name: 'ناشر محتوا',
    description: 'انتشار خبر، نظرسنجی، دوره، رویداد و سند، و دیدن گزارش‌ها',
    permissions: ['news.manage', 'polls.manage', 'trainings.manage', 'calendar.manage', 'documents.manage', 'comments.moderate', 'reports.view'],
    isSystem: true,
  },
  { id: DEFAULT_ROLE_ID, name: 'همکار', description: 'دیدن محتوا، شرکت در نظرسنجی‌ها و فرستادن پیام؛ بدون دسترسی مدیریتی', permissions: [] as string[], isSystem: true },
];

/** Recreates any missing built-in access level and organisational role; one changed in the portal stays as it is. */
export async function ensureRoles() {
  await db.insert(roles).values(BUILT_IN_ROLES).onConflictDoNothing();
  await db.insert(orgRoles).values(BUILT_IN_ORG_ROLES.map((r, position) => ({ ...r, position }))).onConflictDoNothing();
}

/** What someone may do: what their access level allows, and what their roles in the organisation add to it. */
export async function accessOfPerson(person: { id: string; role: string }) {
  const [level, { held, permissions }] = await Promise.all([rolePermissions(person.role), rolesHeld(person.id)]);
  return { permissions: ALL_PERMISSIONS.filter((p) => level.includes(p) || permissions.includes(p)), orgRoles: held };
}

export async function rolePermissions(roleId: string): Promise<Permission[]> {
  const [role] = await db.select({ permissions: roles.permissions }).from(roles).where(eq(roles.id, roleId)).limit(1);
  return effectivePermissions(roleId, role?.permissions ?? []);
}

/** What the viewer may do with portal accounts; see coversRole. */
export async function accountRules(viewer: { id: string; role: string; permissions: readonly Permission[] }) {
  const [levels, org] = await Promise.all([db.select({ id: roles.id, permissions: roles.permissions }).from(roles), loadOrg()]);
  const stored = new Map(levels.map((r) => [r.id, r.permissions]));
  const covers = (roleId: string) => coversRole(viewer, { id: roleId, permissions: stored.get(roleId) ?? [] });
  return {
    isAdmin: viewer.role === ADMIN_ROLE_ID,
    selfId: viewer.id,
    covers,
    /** The same for a colleague's account: their access level, and what their roles add to it. */
    coversPerson: (person: { id: string; role: string }) =>
      covers(person.role) && (viewer.role === ADMIN_ROLE_ID || org.permissionsOf(person.id).every((p) => viewer.permissions.includes(p))),
  };
}
export type AccountRules = Awaited<ReturnType<typeof accountRules>>;

export async function roleExists(roleId: string) {
  const [role] = await db.select({ id: roles.id }).from(roles).where(eq(roles.id, roleId)).limit(1);
  return Boolean(role);
}

/** Active colleagues with a portal account whose access level, or a role they hold, grants the permission. */
export async function idsWithPermission(permission: Permission) {
  const granted = new Set(
    (await db.select().from(roles)).filter((r) => effectivePermissions(r.id, r.permissions).includes(permission)).map((r) => r.id),
  );
  const org = await loadOrg();
  const people = await db
    .select({ id: employees.id, role: employees.role })
    .from(employees)
    .where(and(eq(employees.isActive, true), eq(employees.hasAccount, true)));
  return people.filter((p) => granted.has(p.role) || org.permissionsOf(p.id).includes(permission)).map((p) => p.id);
}
