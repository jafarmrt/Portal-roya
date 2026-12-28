import { audit, auditSystem } from './audit.js';
import type { SessionUser } from './auth.js';
import { db } from './db/index.js';
import { broadcastChange } from './events.js';
import { loadOrg, setHead } from './org.js';

/**
 * Ends someone's headship of a unit, e.g. when they move to another unit or leave. Who comes after them is
 * chosen in «نقش‌ها» (server/routes/org.ts). `by` is a name when the portal does it on its own.
 */
export async function clearUnitHead(by: SessionUser | string, personId: string, department?: string) {
  const org = await loadOrg();
  const unit = department === undefined ? undefined : org.unitNamed(department)?.name;
  for (const headed of org.headedBy(personId)) {
    if (department !== undefined && headed !== unit) continue;
    await db.transaction((tx) => setHead(tx, typeof by === 'string' ? null : by, headed, null));
    const entry = { action: 'update' as const, entity: 'department_page' as const, id: headed, title: headed, detail: 'مسئول واحد: بدون مسئول' };
    if (typeof by === 'string') await auditSystem(by, entry);
    else await audit(by, entry);
    broadcastChange('department_pages');
    broadcastChange('org');
  }
}
