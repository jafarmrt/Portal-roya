import { errorLine, withoutSecrets } from './errorLog.js';
import { asReminders } from './reminders.js';

// The portal's scheduled jobs: each one runs once a minute and decides itself whether there is anything to
// do. How the last run went is kept in memory for «کارهای زمان‌بندی‌شده» in the settings, since the server started.

export interface Job {
  id: string;
  label: string;
  /** When it does its work, in words. */
  when: string;
  run: () => Promise<unknown>;
  /** It only reminds: its notifications wait for the morning message of whoever gets one a day (server/reminders.ts). */
  reminds?: true;
  /** Runs once the reminders of the same minute have been gathered. */
  afterReminders?: true;
}

export interface JobStatus {
  id: string;
  label: string;
  when: string;
  lastRunAt: string | null;
  lastError: { at: string; message: string } | null;
  /** The last run failed (an older error that has passed since is only told, not a warning). */
  failing: boolean;
}

const known = new Map<string, { job: Job; lastRunAt: Date | null; lastError: { at: Date; message: string } | null; failing: boolean }>();

export function registerJobs(jobs: Job[]) {
  known.clear();
  for (const job of jobs) known.set(job.id, { job, lastRunAt: null, lastError: null, failing: false });
}

type Entry = typeof known extends Map<string, infer E> ? E : never;

async function runOne(entry: Entry) {
  try {
    await (entry.job.reminds ? asReminders(entry.job.run) : entry.job.run());
    entry.failing = false;
  } catch (err) {
    console.error(`Scheduled job failed (${entry.job.id}):`, err);
    entry.failing = true;
    entry.lastError = { at: new Date(), message: withoutSecrets(errorLine(err)) };
  }
  entry.lastRunAt = new Date();
}

/** Runs every job at once (the morning message right after the reminders); one that fails is logged and doesn't stop the others. */
export async function runJobs() {
  const jobs = [...known.values()];
  const reminders = Promise.all(jobs.filter((e) => e.job.reminds).map(runOne));
  const others = jobs.filter((e) => !e.job.reminds && !e.job.afterReminders).map(runOne);
  await reminders;
  await Promise.all([...others, ...jobs.filter((e) => e.job.afterReminders).map(runOne)]);
}

export const jobStatuses = (): JobStatus[] =>
  [...known.values()].map(({ job, lastRunAt, lastError, failing }) => ({
    id: job.id,
    label: job.label,
    when: job.when,
    lastRunAt: lastRunAt?.toISOString() ?? null,
    lastError: lastError && { at: lastError.at.toISOString(), message: lastError.message },
    failing,
  }));
