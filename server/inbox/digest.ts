import { and, eq, isNull, ne, or } from 'drizzle-orm';
import { type FeatureConfig, featureVisible } from '../../shared/features.js';
import { workSettings } from '../../shared/inbox.js';
import { toJalali, toPersianDigits } from '../../shared/jalali.js';
import { withPermissions } from '../auth.js';
import { db } from '../db/index.js';
import { employees, inboxState, settings } from '../db/schema.js';
import type { NotificationInput } from '../notify.js';
import { digestOf, dropOldDigests, inboxOf } from './index.js';

// The morning summary of «کار من»: how much waits on a person today. It goes out as a notification of its own
// (server/routes/inbox.ts), or at the top of the one morning message (server/morning.ts).

export async function loadWorkSettings() {
  const [row] = await db.select({ myWork: settings.myWork }).from(settings).where(eq(settings.id, 'global'));
  return workSettings(row?.myWork);
}

/** Everyone who sees «کار من» and has not had today's summary yet. */
export async function digestPeople(config: FeatureConfig, now: Date) {
  const rows = await db
    .select({ employee: employees })
    .from(employees)
    .leftJoin(inboxState, eq(inboxState.userId, employees.id))
    .where(and(eq(employees.isActive, true), eq(employees.hasAccount, true), or(isNull(inboxState.digestDay), ne(inboxState.digestDay, toJalali(now)))))
    .orderBy(employees.id);
  return rows.map((r) => r.employee).filter((e) => featureVisible(config, 'myWork', e));
}

const cut = (title: string) => (title.length > 60 ? `${title.slice(0, 59)}…` : title);

/** Today's summary for one person, claimed so that it is only made once; null when there is nothing to say. */
export async function digestFor(employee: typeof employees.$inferSelect, now: Date) {
  const today = toJalali(now);
  // Claimed first, so a restart or a second tick never sends it twice.
  const [claimed] = await db
    .insert(inboxState)
    .values({ userId: employee.id, digestDay: today })
    .onConflictDoUpdate({ target: inboxState.userId, set: { digestDay: today }, setWhere: or(isNull(inboxState.digestDay), ne(inboxState.digestDay, today)) })
    .returning({ userId: inboxState.userId });
  if (!claimed) return null;
  const { waiting } = await inboxOf(await withPermissions(employee), now, ['waiting']);
  await dropOldDigests([employee.id]);
  const d = digestOf(waiting, now);
  if (!d) return null;
  const pressing = [d.late && `${toPersianDigits(d.late)} مورد عقب‌افتاده`, d.dueToday && `${toPersianDigits(d.dueToday)} مورد برای امروز`].filter(Boolean).join('، ');
  return {
    title: `امروز ${toPersianDigits(d.count)} مورد منتظر شماست`,
    /** What is late or due today; empty when nothing is. */
    pressing: pressing && `${pressing}.`,
    /** The first few of them. */
    first: `${d.first.map(cut).join('، ')}${d.count > d.first.length ? ' و …' : ''}`,
  };
}
export type Digest = NonNullable<Awaited<ReturnType<typeof digestFor>>>;

/** The summary as a notification of its own. */
export const digestNotification = (d: Digest): NotificationInput => ({ title: d.title, message: [d.pressing, d.first].filter(Boolean).join(' '), type: 'work', linkTab: 'work' });
