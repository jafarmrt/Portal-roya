import { eq } from 'drizzle-orm';
import { audit, auditSystem } from './audit.js';
import type { SessionUser } from './auth.js';
import { db } from './db/index.js';
import { employees } from './db/schema.js';
import { broadcastChange } from './events.js';
import { HttpError } from './http.js';
import { loadOrg, setHead } from './org.js';
import { fullName } from './serializers.js';

/**
 * Makes someone (or nobody) the head of a unit, its «مدیر واحد» (server/org.ts). Set from the unit's page
 * by a portal admin, or from staff management for a colleague of that unit. `by` is a name when the
 * portal does it on its own.
 */
export async function setUnitHead(by: SessionUser | string, department: string, headId: string | null) {
  if ((await loadOrg()).headOf(department) === headId) return;
  const [head] = headId ? await db.select().from(employees).where(eq(employees.id, headId)) : [];
  if (headId && (!head?.isActive || !head.hasAccount)) throw new HttpError(400, 'مسئول واحد باید همکار فعال با حساب پرتال باشد.');
  await db.transaction((tx) => setHead(tx, typeof by === 'string' ? null : by, department, headId));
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
  broadcastChange('org');
}

/** Ends someone's headship of a unit, e.g. when they move to another unit or leave. */
export async function clearUnitHead(by: SessionUser | string, personId: string, department?: string) {
  const org = await loadOrg();
  const unit = department === undefined ? undefined : org.unitNamed(department)?.name;
  for (const headed of org.headedBy(personId)) if (department === undefined || headed === unit) await setUnitHead(by, headed, null);
}
