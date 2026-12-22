import { and, eq } from 'drizzle-orm';
import { audit, auditSystem } from './audit.js';
import type { SessionUser } from './auth.js';
import { db } from './db/index.js';
import { departmentPages, employees } from './db/schema.js';
import { broadcastChange } from './events.js';
import { HttpError } from './http.js';
import { fullName } from './serializers.js';

/**
 * Makes someone (or nobody) the head of a unit, the «مسئول واحد» of its page. Set from the unit's page
 * by a portal admin, or from staff management for a colleague of that unit. `by` is a name when the
 * portal does it on its own.
 */
export async function setUnitHead(by: SessionUser | string, department: string, headId: string | null) {
  const [existing] = await db.select().from(departmentPages).where(eq(departmentPages.department, department));
  if ((existing?.headId ?? null) === headId) return;
  const [head] = headId ? await db.select().from(employees).where(eq(employees.id, headId)) : [];
  if (headId && (!head?.isActive || !head.hasAccount)) throw new HttpError(400, 'مسئول واحد باید همکار فعال با حساب پرتال باشد.');
  const values = { headId, updatedById: typeof by === 'string' ? null : by.id, updatedAt: new Date() };
  await db.insert(departmentPages).values({ department, ...values }).onConflictDoUpdate({ target: departmentPages.department, set: values });
  const entry = {
    action: 'update' as const,
    entity: 'department_page' as const,
    id: department,
    title: department,
    detail: `مسئول واحد: ${head ? fullName(head) : 'بدون مسئول'}`,
  };
  if (typeof by === 'string') await auditSystem(by, entry);
  else await audit(by, entry);
  broadcastChange('department_pages');
}

/** Ends someone's headship of a unit, e.g. when they move to another unit or leave. */
export async function clearUnitHead(by: SessionUser | string, personId: string, department?: string) {
  const pages = await db
    .select({ department: departmentPages.department })
    .from(departmentPages)
    .where(department ? and(eq(departmentPages.headId, personId), eq(departmentPages.department, department)) : eq(departmentPages.headId, personId));
  for (const page of pages) await setUnitHead(by, page.department, null);
}
