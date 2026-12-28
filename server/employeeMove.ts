import { eq } from 'drizzle-orm';
import { ADMIN_ROLE_ID } from '../shared/permissions.js';
import { toPersianDigits } from '../shared/jalali.js';
import { audit, fromTo } from './audit.js';
import { type Employee, isAdmin, type SessionUser } from './auth.js';
import type { db } from './db/index.js';
import { employees } from './db/schema.js';
import { requireDepartment } from './departments.js';
import { broadcastChange } from './events.js';
import { HttpError } from './http.js';
import { fullName } from './serializers.js';
import { clearUnitHead } from './unitHeads.js';

/**
 * A colleague's new unit and job title from an approved transfer, as staff management would set them, with the
 * same line in the change history. Whoever carries the transfer out needs no «مدیریت کارکنان» for it: what
 * they may set is only what was approved. `apply` runs in the transaction that closes the transfer; `after`
 * once it is saved.
 */
export async function preparedMove(viewer: SessionUser, person: Employee, to: { department: string; position: string }, why: string) {
  if (!person.isActive) throw new HttpError(400, 'این همکار دیگر فعال نیست.');
  if (person.role === ADMIN_ROLE_ID && !isAdmin(viewer)) throw new HttpError(403, 'مشخصات ادمین پرتال را فقط یک ادمین عوض می‌کند.');
  const department = await requireDepartment(to.department);
  const position = to.position.trim().slice(0, 100) || person.position;
  return {
    apply: (on: Pick<typeof db, 'update'>) => on.update(employees).set({ department, position }).where(eq(employees.id, person.id)),
    after: async () => {
      const changes = [
        person.position !== position ? `سمت: ${fromTo(person.position, position)}` : '',
        person.department !== department ? `واحد: ${fromTo(person.department, department)}` : '',
      ].filter(Boolean);
      if (changes.length) await audit(viewer, { action: 'update', entity: 'employee', id: person.id, title: fullName(person), detail: `${changes.join('، ')} (${toPersianDigits(why)})` });
      // A unit's head is one of its people: moving to another unit ends it.
      if (person.department && person.department !== department) await clearUnitHead(viewer, person.id, person.department);
      broadcastChange('employees');
    },
  };
}
