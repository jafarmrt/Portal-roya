import { eq } from 'drizzle-orm';
import { managerOf } from '../shared/profile.js';
import { db } from './db/index.js';
import { employees } from './db/schema.js';
import { loadOrg } from './org.js';

// Who manages whom, for every part of the portal: the overdue circulars, the sales target, the follow-ups, the
// missions on the calendar and the meetings all ask here, so nobody has a manager in one and none in another.

const columns = { id: employees.id, firstName: employees.firstName, lastName: employees.lastName, department: employees.department, directManagerId: employees.directManagerId };

/** The active colleagues and the manager of each (shared/profile.ts `managerOf`). */
export async function loadManagers() {
  const [org, staff] = await Promise.all([loadOrg(), db.select(columns).from(employees).where(eq(employees.isActive, true))]);
  const heads = org.heads();
  const here = new Set(staff.map((p) => p.id));
  const manager = new Map(staff.map((p) => [p.id, managerOf(p, heads, (id) => here.has(id))?.id ?? null]));
  return {
    heads,
    /** The manager of a colleague; null when there is none (or the colleague has left). */
    managerOf: (id: string | null | undefined) => (id ? (manager.get(id) ?? null) : null),
    /** The colleagues who report to this person. */
    reportsOf: (id: string) => staff.filter((p) => manager.get(p.id) === id),
  };
}
