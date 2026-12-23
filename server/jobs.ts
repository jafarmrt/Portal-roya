import { errorLine, withoutSecrets } from './errorLog.js';

// The portal's scheduled jobs: each one runs once a minute and decides itself whether there is anything to
// do. How the last run went is kept in memory for «کارهای زمان‌بندی‌شده» in the settings, since the server started.

export interface Job {
  id: string;
  label: string;
  /** When it does its work, in words. */
  when: string;
  run: () => Promise<unknown>;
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

/** Runs every job at once; one that fails is logged and doesn't stop the others. */
export async function runJobs() {
  await Promise.all(
    [...known.values()].map(async (entry) => {
      try {
        await entry.job.run();
        entry.failing = false;
      } catch (err) {
        console.error(`Scheduled job failed (${entry.job.id}):`, err);
        entry.failing = true;
        entry.lastError = { at: new Date(), message: withoutSecrets(errorLine(err)) };
      }
      entry.lastRunAt = new Date();
    }),
  );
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
