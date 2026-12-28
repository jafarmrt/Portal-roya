import { AsyncLocalStorage } from 'node:async_hooks';
import { featureVisible } from '../shared/features.js';
import { db } from './db/index.js';
import { morningReminders } from './db/schema.js';
import { featureConfig } from './features.js';
import type { NotificationInput } from './notify.js';

// «یک پیام صبح»: what the scheduled jobs remind people of waits here, and goes out as one message a day
// (server/morning.ts). Only the scheduler's own reminder jobs gather; whatever a colleague does (new work, an
// answer, a reminder they send by hand) is told at once, as always.

const gathering = new AsyncLocalStorage<true>();

/** Runs a reminder job: its notifications wait for the morning message of whoever has it switched on. */
export const asReminders = <T>(run: () => Promise<T>) => gathering.run(true, run);

/** Keeps the reminder for those who get one message a day; returns the others, who are told right away. */
export async function keepForMorning(people: { id: string; role: string }[], input: NotificationInput, email: boolean) {
  if (!gathering.getStore()) return people;
  const config = await featureConfig();
  const later = people.filter((p) => featureVisible(config, 'oneMorning', p));
  if (later.length === 0) return people;
  await db.insert(morningReminders).values(
    later.map((p) => ({ userId: p.id, title: input.title, message: input.message, type: input.type, linkTab: input.linkTab ?? null, linkId: input.linkId ?? null, email })),
  );
  return people.filter((p) => !later.includes(p));
}
