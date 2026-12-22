import { and, eq } from 'drizzle-orm';
import { toJalali } from '../shared/jalali.js';
import { isDayOff } from './dayWeek.js';
import { db } from './db/index.js';
import { employees } from './db/schema.js';
import { fullName } from './serializers.js';

// The colleagues who can act on a request, and small things every approval says about them.

/** Active colleagues who can sign in; an approver who left cannot hold up a request. */
export async function activePeople() {
  const rows = await db
    .select({ id: employees.id, firstName: employees.firstName, lastName: employees.lastName, position: employees.position })
    .from(employees)
    .where(and(eq(employees.isActive, true), eq(employees.hasAccount, true)));
  return new Map(rows.map((r) => [r.id, r]));
}
export type People = Awaited<ReturnType<typeof activePeople>>;

/** Working days after `from`'s day, up to and including `to`'s day (Fridays and holidays left out). */
export async function workdaysBetween(from: Date, to: Date, cache = new Map<string, boolean>()) {
  const start = toJalali(from);
  let count = 0;
  const day = new Date(to);
  // A month back is plenty: the reminder goes every couple of working days.
  for (let i = 0; i < 31 && toJalali(day) > start; i++) {
    const key = toJalali(day);
    if (!cache.has(key)) cache.set(key, await isDayOff(day));
    if (!cache.get(key)) count++;
    day.setDate(day.getDate() - 1);
  }
  return count;
}

export const person = (people: People, id: string | null) => {
  const p = id ? people.get(id) : undefined;
  return p ? { id: p.id, name: fullName(p) } : null;
};

export const shorten = (text: string, max = 50) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
