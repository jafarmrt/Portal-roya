import { and, eq, inArray, isNotNull, isNull, lt } from 'drizzle-orm';
import fsp from 'fs/promises';
import path from 'path';
import { JOBINJA_PROFILE } from '../shared/candidates.js';
import { PURGED_NAME } from '../shared/hiring.js';
import { LINK_DAYS_MAX } from '../shared/orgResume.js';
import { config } from './config.js';
import { db } from './db/index.js';
import { applications, candidateFiles, candidateLinks, candidateProfiles, candidates, interviewResults, interviews, recruitmentAccessLog, recruitmentEvents } from './db/schema.js';
import { loadRecruitmentSettings } from './routes/recruitment.js';

// P-HR-001: a candidate's personal data is kept for a set number of years (five by default) after their
// last application closed, then removed: their name, contacts, files and the interviewers' notes. What the
// audit and the tracker need stays: the post, the resume grade, the reason of a rejection, the dates.
// Someone hired, or still in the running (or on the waiting list less than that long), is kept.

const YEAR_MS = 365.25 * 24 * 3600 * 1000;

/** The candidates whose period has ended, were it `retentionYears` long. */
export async function expiredCandidates(retentionYears: number, now = new Date()) {
  const cutoff = new Date(now.getTime() - retentionYears * YEAR_MS);
  const rows = await db
    .select({ id: candidates.id, status: applications.status, closedAt: applications.closedAt, updatedAt: applications.updatedAt })
    .from(candidates)
    .innerJoin(applications, eq(applications.candidateId, candidates.id))
    .where(isNull(candidates.purgedAt));
  const last = new Map<string, { keep: boolean; at: number }>();
  for (const row of rows) {
    const entry = last.get(row.id) ?? { keep: false, at: 0 };
    if (row.status === 'active' || row.status === 'hired') entry.keep = true;
    entry.at = Math.max(entry.at, (row.closedAt ?? row.updatedAt).getTime());
    last.set(row.id, entry);
  }
  return [...last.entries()].filter(([, e]) => !e.keep && e.at < cutoff.getTime()).map(([id]) => id);
}

/** Removes the details of candidates whose retention period has ended; returns how many. */
export async function purgeExpiredCandidates(now = new Date()) {
  const { retentionYears } = await loadRecruitmentSettings();
  const expired = await expiredCandidates(retentionYears, now);
  for (const id of expired) {
    const files = await db.delete(candidateFiles).where(eq(candidateFiles.candidateId, id)).returning({ storedName: candidateFiles.storedName });
    for (const f of files) await fsp.unlink(path.join(config.privateDir, f.storedName)).catch(() => undefined);
    const apps = await db.select({ id: applications.id }).from(applications).where(eq(applications.candidateId, id));
    if (apps.length > 0) {
      const sessions = await db.select({ id: interviews.id }).from(interviews).where(inArray(interviews.applicationId, apps.map((a) => a.id)));
      if (sessions.length > 0) {
        await db.update(interviewResults).set({ opinion: '' }).where(inArray(interviewResults.interviewId, sessions.map((s) => s.id)));
      }
      // What Jobinja's profile said of someone who had sent no file.
      await db
        .update(recruitmentEvents)
        .set({ comment: '' })
        .where(and(eq(recruitmentEvents.recordType, 'application'), inArray(recruitmentEvents.recordId, apps.map((a) => a.id)), eq(recruitmentEvents.value, JOBINJA_PROFILE)));
      // The candidate's own entry in the timeline («resume received») carries their name.
      await db
        .update(recruitmentEvents)
        .set({ actorName: PURGED_NAME })
        .where(and(eq(recruitmentEvents.recordType, 'application'), inArray(recruitmentEvents.recordId, apps.map((a) => a.id)), isNull(recruitmentEvents.actorId)));
    }
    await db.delete(candidateProfiles).where(eq(candidateProfiles.candidateId, id));
    await db.delete(candidateLinks).where(eq(candidateLinks.candidateId, id));
    await db.update(recruitmentAccessLog).set({ candidateName: PURGED_NAME }).where(eq(recruitmentAccessLog.candidateId, id));
    await db
      .update(candidates)
      .set({ fullName: PURGED_NAME, mobile: '', email: '', purgedAt: now, updatedAt: now })
      .where(and(eq(candidates.id, id), isNull(candidates.purgedAt)));
  }
  return expired.length;
}

/**
 * A form the candidate began but never sent stays with its link for a while after the link ran out, so a
 * new link can pick it up; after that it is dropped.
 */
export async function clearStaleDrafts(now = new Date()) {
  const cutoff = new Date(now.getTime() - LINK_DAYS_MAX * 24 * 3600 * 1000);
  const cleared = await db
    .update(candidateLinks)
    .set({ draft: null })
    .where(and(isNotNull(candidateLinks.draft), lt(candidateLinks.expiresAt, cutoff)))
    .returning({ id: candidateLinks.id });
  return cleared.length;
}
