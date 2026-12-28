import { and, eq, inArray, lte } from 'drizzle-orm';
import { moduleFeature, type ModuleId } from '../../shared/modules.js';
import { type Inbox, type InboxItem, pressing, sortInbox } from '../../shared/inbox.js';
import { toJalali } from '../../shared/jalali.js';
import type { SessionUser } from '../auth.js';
import { db } from '../db/index.js';
import { inboxState, notifications } from '../db/schema.js';
import { notifyUsers } from '../events.js';
import { hiddenFeatures } from '../features.js';
import { calendarInbox, pollsInbox, suggestionsInbox, trainingInbox } from './answers.js';
import { documentsInbox, guidesInbox } from './documents.js';
import { hrInbox } from './hr.js';
import { meetingsInbox } from './meetings.js';
import { newsInbox } from './news.js';
import { recruitmentInbox } from './recruitment.js';
import { tasksInbox } from './tasks.js';
import type { InboxContext, InboxSource } from './types.js';

/** Every part that has something waiting on people. A new part adds its own source here. */
const SOURCES: InboxSource[] = [
  tasksInbox,
  meetingsInbox,
  hrInbox,
  recruitmentInbox,
  newsInbox,
  documentsInbox,
  guidesInbox,
  pollsInbox,
  trainingInbox,
  calendarInbox,
  suggestionsInbox,
];

type Part = 'waiting' | 'given' | 'requests';

export const contextOf = async (viewer: SessionUser, now = new Date()): Promise<InboxContext> => ({ viewer, now, today: toJalali(now), hidden: await hiddenFeatures(viewer) });

/** This person's lists, each part asked for its own. One that fails is named in `missing`; the others still show. */
export async function inboxOf(viewer: SessionUser, now = new Date(), parts: Part[] = ['waiting', 'given', 'requests']): Promise<Omit<Inbox, 'units'>> {
  const c = await contextOf(viewer, now);
  const missing = new Set<ModuleId>();
  const sources = SOURCES.filter((s) => {
    const feature = moduleFeature(s.module);
    return !feature || !c.hidden.has(feature);
  });
  const read = async <T extends { key: string; due: string | null; since: string }>(part: Part): Promise<T[]> => {
    if (!parts.includes(part)) return [];
    const lists = await Promise.all(
      sources.map(async (s) => {
        try {
          return ((await s[part]?.(c)) ?? []) as unknown as T[];
        } catch (err) {
          console.error(`Inbox: ${s.module} (${part}) failed:`, err);
          missing.add(s.module);
          return [];
        }
      }),
    );
    return sortInbox(lists.flat(), c.today);
  };
  const [waiting, given, requests] = await Promise.all([read<Inbox['waiting'][number]>('waiting'), read<Inbox['given'][number]>('given'), read<Inbox['requests'][number]>('requests')]);
  return { waiting, given, requests, missing: [...missing] };
}

const linkKey = (l: { tab: string; id?: string }) => `${l.tab}/${l.id ?? ''}`;

/**
 * «یک اعلان برای هر کار»: what no longer waits on this person takes its unread notifications with it, so the
 * bell and the list are cleared together. Only notifications from before the thing was last seen waiting: what
 * came of it afterwards («تأیید شد») is news of its own. Returns whether any was cleared.
 */
export async function settleNotifications(userId: string, inbox: Pick<Inbox, 'waiting' | 'missing'>, now = new Date()) {
  const [state] = await db.select().from(inboxState).where(eq(inboxState.userId, userId));
  const before = state?.waiting ?? {};
  const links: Record<string, string> = {};
  for (const i of inbox.waiting) links[i.key] = linkKey(i.link);
  // The rows of a part that could not be read this time are kept for the next.
  for (const [key, link] of Object.entries(before)) if (inbox.missing.some((m) => link.startsWith(`${m}/`))) links[key] ??= link;

  const still = new Set(Object.values(links));
  const gone = [...new Set(Object.entries(before).flatMap(([key, link]) => (key in links || still.has(link) ? [] : [link])))].filter((l) => !l.endsWith('/'));
  let cleared = 0;
  for (const link of gone) {
    const at = link.indexOf('/');
    const rows = await db
      .update(notifications)
      .set({ isRead: true })
      .where(
        and(
          eq(notifications.userId, userId),
          eq(notifications.isRead, false),
          eq(notifications.linkTab, link.slice(0, at)),
          eq(notifications.linkId, link.slice(at + 1)),
          lte(notifications.createdAt, state!.seenAt),
        ),
      )
      .returning({ id: notifications.id });
    cleared += rows.length;
  }
  if (gone.length > 0) cleared += await settleMorning(userId, new Set(gone), state!.seenAt);
  await db.insert(inboxState).values({ userId, waiting: links, seenAt: now }).onConflictDoUpdate({ target: inboxState.userId, set: { waiting: links, seenAt: now } });
  if (cleared > 0) notifyUsers([userId]);
  return cleared > 0;
}

/** The same for the reminders inside a morning message: those are ticked, and the message is read once all are. */
async function settleMorning(userId: string, gone: Set<string>, seenAt: Date) {
  const rows = await db
    .select({ id: notifications.id, items: notifications.items, linkTab: notifications.linkTab })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), eq(notifications.type, 'morning'), eq(notifications.isRead, false), lte(notifications.createdAt, seenAt)));
  let changed = 0;
  for (const row of rows) {
    const items = (row.items ?? []).map((i) => (!i.done && i.linkTab && gone.has(linkKey({ tab: i.linkTab, id: i.linkId })) ? { ...i, done: true } : i));
    if (items.every((i, n) => i === row.items?.[n])) continue;
    // One that also carries the summary of «کار من» stays until it is read, as the summary alone does.
    await db.update(notifications).set({ items, isRead: !row.linkTab && items.every((i) => i.done) }).where(eq(notifications.id, row.id));
    changed++;
  }
  return changed;
}

/** What the morning summary counts as new: it came since this long ago. */
const NEW_MS = 24 * 60 * 60 * 1000;

/** The morning summary's words; null when there is nothing worth a message today. */
export function digestOf(waiting: InboxItem[], now: Date) {
  const today = toJalali(now);
  const urgent = pressing(waiting, today);
  const fresh = waiting.filter((i) => now.getTime() - new Date(i.since).getTime() < NEW_MS).length;
  if (urgent === 0 && fresh === 0) return null;
  const late = waiting.filter((i) => i.due && i.due < today).length;
  return { count: waiting.length, late, dueToday: urgent - late, fresh, first: waiting.slice(0, 3).map((i) => i.title) };
}

/** Removes this person's earlier summaries still unread: only the newest says how many. */
export const dropOldDigests = (userIds: string[]) =>
  db.delete(notifications).where(and(inArray(notifications.userId, userIds), eq(notifications.type, 'work'), eq(notifications.isRead, false)));
