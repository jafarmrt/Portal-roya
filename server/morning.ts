import { and, desc, eq, gte, inArray } from 'drizzle-orm';
import { featureState, featureVisible } from '../shared/features.js';
import { type MorningItem, morningOpen, remindersTitle } from '../shared/morning.js';
import { isDayOff } from './dayWeek.js';
import { db } from './db/index.js';
import { employees, morningReminders, notifications } from './db/schema.js';
import { featureConfig } from './features.js';
import { type Digest, digestFor, digestNotification, digestPeople, loadWorkSettings } from './inbox/digest.js';
import { announce, mailNotification, type NotificationInput, notificationRow, type NotificationType } from './notify.js';

// «یک پیام صبح»: whoever has it switched on gets the day's reminders and the summary of «کار من» in one
// notification instead of one each. What comes up during the day joins the message while it is still unread;
// what comes up in the evening or at night waits for the morning (shared/morning.ts).

/** People written to in one tick of the scheduler: their lists are read one at a time, so a small server is not held up. */
const AT_ONCE = 25;

type Waiting = typeof morningReminders.$inferSelect;
interface Sent {
  id: number;
  input: NotificationInput;
  items?: MorningItem[];
}

const inputOf = (r: Waiting): NotificationInput => ({
  title: r.title,
  message: r.message,
  type: r.type as NotificationType,
  ...(r.linkTab ? { linkTab: r.linkTab } : {}),
  ...(r.linkId ? { linkId: r.linkId } : {}),
});

/** What waits for one person leaves the queue and is written in the same transaction, so nothing is lost or sent twice. */
async function write(userId: string, digest: Digest | null, together: boolean, now: Date): Promise<{ sent: Sent[]; mail: NotificationInput[] }> {
  return db.transaction(async (tx) => {
    const waiting = (await tx.delete(morningReminders).where(eq(morningReminders.userId, userId)).returning()).sort((a, b) => a.id - b.id);
    const reminders = waiting.map(inputOf);
    const mail = waiting.filter((r) => r.email).map(inputOf);
    const add = async (input: NotificationInput, items?: MorningItem[]): Promise<Sent> => {
      const [row] = await tx.insert(notifications).values({ ...notificationRow(userId, input), items: items ?? null, createdAt: now }).returning({ id: notifications.id });
      return { id: row.id, input, items };
    };
    if (!together) {
      const sent: Sent[] = [];
      for (const input of reminders) sent.push(await add(input));
      return { sent, mail };
    }

    const dayStart = new Date(now);
    dayStart.setHours(0, 0, 0, 0);
    const [today] = await tx
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, userId), inArray(notifications.type, ['work', 'morning']), eq(notifications.isRead, false), gte(notifications.createdAt, dayStart)))
      .orderBy(desc(notifications.id))
      .limit(1)
      .for('update');
    // The summary alone, or one reminder and nothing else, is told as it always was.
    if (reminders.length === 0 && !today?.items) return { sent: digest ? [await add(digestNotification(digest))] : [], mail };
    if (reminders.length === 0 && !digest) return { sent: [], mail };
    if (!today && !digest && reminders.length === 1) return { sent: [await add(reminders[0])], mail };

    const items = [...(today?.items ?? []), ...reminders];
    const heading = digest
      ? { title: digest.title, message: digest.pressing, linkTab: 'work' }
      : today?.linkTab
        ? { title: today.title, message: today.message, linkTab: today.linkTab }
        : { title: remindersTitle(items.length), message: '' };
    const input: NotificationInput = { ...heading, type: 'morning' };
    if (!today) return { sent: [await add(input, items)], mail };
    await tx
      .update(notifications)
      .set({ ...notificationRow(userId, input), items, createdAt: now })
      .where(eq(notifications.id, today.id));
    return { sent: [{ id: today.id, input, items }], mail };
  });
}

/** Those that would have gone by e-mail too go in one, with a line for each. */
async function mailReminders(userId: string, reminders: NotificationInput[]) {
  if (reminders.length === 0) return;
  await mailNotification(
    [userId],
    reminders.length === 1
      ? reminders[0]
      : { title: remindersTitle(reminders.length), message: reminders.map((r) => `• ${r.title}\n${r.message}`).join('\n\n'), linkTab: 'notifications' },
  );
}

/** Run by the scheduler after the reminder jobs. Returns how many people were written to. */
export async function processMorning(now = new Date()) {
  const work = await loadWorkSettings();
  if (!morningOpen(now.getHours(), work.digestHour)) return 0;
  const config = await featureConfig();
  const inOne = (e: { id: string; role: string }) => featureVisible(config, 'oneMorning', e);
  const queue = await db.selectDistinct({ userId: morningReminders.userId }).from(morningReminders).orderBy(morningReminders.userId);
  const summaries = work.digest && featureState(config, 'oneMorning') !== 'off' && !(await isDayOff(now)) ? (await digestPeople(config, now)).filter(inOne) : [];
  const ids = [...new Set([...queue.map((q) => q.userId), ...summaries.map((e) => e.id)])].slice(0, AT_ONCE);
  if (ids.length === 0) return 0;
  const people = new Map((await db.select().from(employees).where(inArray(employees.id, ids))).map((e) => [e.id, e]));
  let written = 0;
  for (const id of ids) {
    const person = people.get(id);
    if (!person?.isActive || !person.hasAccount) {
      await db.delete(morningReminders).where(eq(morningReminders.userId, id));
      continue;
    }
    const digest = summaries.some((e) => e.id === id) ? await digestFor(person, now) : null;
    // Switched off for them since it was gathered: each reminder is told on its own after all.
    const { sent, mail } = await write(id, digest, inOne(person), now);
    for (const s of sent) announce([{ id: s.id, userId: id }], s.input, s.items);
    await mailReminders(id, mail);
    if (sent.length > 0) written++;
  }
  return written;
}
