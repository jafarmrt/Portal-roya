import fs from 'fs/promises';
import path from 'path';
import { and, eq, inArray, isNull, lt, sql } from 'drizzle-orm';
import { MEETING_FILES_ENDPOINT, shorten } from '../shared/meetings.js';
import { config } from './config.js';
import { db } from './db/index.js';
import { meetingActionOwners, meetingFiles, meetingFileTexts, meetings, type MeetingFile } from './db/schema.js';
import { HttpError } from './http.js';

// The files of «صورت‌جلسات» (signed scans, attachments, the proof an action was done) are kept in the private
// folder and served by the API after the same check as the meeting itself, never from the open /uploads
// folder. Each file is tied to the meeting it was attached to; until then only the person who uploaded it may
// open or attach it, so a file of one meeting can not be pulled into another by its address.

export const MEETING_FILE_PREFIX = `${MEETING_FILES_ENDPOINT}/`;
const STORED_NAME = /^[A-Za-z0-9-]{8,80}\.[a-z0-9]{1,8}$/;
const LEGACY_URL = /^\/uploads\/([A-Za-z0-9-]+\.[a-z0-9]{1,8})$/i;

export const meetingFilesDir = () => path.join(config.privateDir, 'meetings');
export const meetingFileUrl = (name: string) => `${MEETING_FILE_PREFIX}${name}`;

/** The stored name in a file's address, or null when the address is not one of these files. */
export function storedNameOf(url: string): string | null {
  if (!url.startsWith(MEETING_FILE_PREFIX)) return null;
  const name = url.slice(MEETING_FILE_PREFIX.length);
  return STORED_NAME.test(name) ? name : null;
}

/** Where a file of a meeting is on disk: in the private folder, or under /uploads for one not moved yet. */
export function meetingFilePath(url: string): string | null {
  const name = storedNameOf(url);
  if (name) return path.join(meetingFilesDir(), name);
  const legacy = LEGACY_URL.exec(url);
  return legacy ? path.join(config.uploadDir, legacy[1]) : null;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Checks the files sent with the minutes, with an answer or with a batch of scans, and ties the new ones to the
 * meeting. A file already there stays as it is; a new one must be one the viewer uploaded and that is not
 * attached anywhere yet. Any other address (another meeting's file, another site, «//…») is refused.
 * Returns the files with the type and size recorded at upload.
 */
export async function claimMeetingFiles(
  files: MeetingFile[],
  o: { viewerId: string; meetingId: string; kept: MeetingFile[]; tx?: Tx },
): Promise<MeetingFile[]> {
  const run = o.tx ?? db;
  const seen = new Set<string>();
  const list = files.filter((f) => (seen.has(f.url) ? false : (seen.add(f.url), true)));
  const kept = new Set(o.kept.map((f) => f.url));
  const fresh = list.filter((f) => !kept.has(f.url));
  if (fresh.length === 0) return list;
  const names = fresh.map((f) => {
    const name = storedNameOf(f.url);
    if (!name) throw new HttpError(400, `نشانی فایل «${shorten(f.name, 60)}» درست نیست؛ آن را دوباره بارگذاری کنید.`);
    return name;
  });
  const rows = await run.select().from(meetingFiles).where(inArray(meetingFiles.name, names));
  const byName = new Map(rows.map((r) => [r.name, r]));
  for (const [i, name] of names.entries()) {
    const row = byName.get(name);
    if (!row || !(row.meetingId === o.meetingId || (!row.meetingId && row.uploadedById === o.viewerId))) {
      throw new HttpError(400, `فایل «${shorten(fresh[i].name, 60)}» پیدا نشد یا مال جلسهٔ دیگری است؛ آن را دوباره بارگذاری کنید.`);
    }
  }
  const unbound = rows.filter((r) => !r.meetingId).map((r) => r.name);
  if (unbound.length) {
    const bound = await run
      .update(meetingFiles)
      .set({ meetingId: o.meetingId })
      .where(and(inArray(meetingFiles.name, unbound), isNull(meetingFiles.meetingId)))
      .returning({ name: meetingFiles.name });
    if (bound.length !== unbound.length) throw new HttpError(409, 'فایلی که فرستادید هم‌زمان به جای دیگری پیوست شد؛ آن را دوباره بارگذاری کنید.');
  }
  return list.map((f) => {
    const row = byName.get(storedNameOf(f.url) ?? '');
    return row ? { name: f.name || row.originalName, url: f.url, size: row.size, mimeType: row.mimeType } : f;
  });
}

const LEGACY_IN_JSON = /"\/uploads\/([A-Za-z0-9-]+\.[a-z0-9]{1,8})"/gi;

/**
 * Files attached before they were kept privately sat under /uploads, open to anyone signed in. At start they
 * move to the private folder (each tied to its meeting) and every address of them in the meetings is rewritten:
 * the files of a meeting, the proofs of its actions and the earlier versions of its minutes. A file missing from
 * disk keeps its old address. Does nothing once nothing is left to move. Returns how many files moved.
 */
export async function moveLegacyMeetingFiles() {
  const like = '%"/uploads/%';
  const meetingRows = await db
    .select({ id: meetings.id, files: meetings.files, revisions: meetings.revisions, secretaryId: meetings.secretaryId, createdById: meetings.createdById })
    .from(meetings)
    .where(sql`${meetings.files}::text like ${like} or ${meetings.revisions}::text like ${like}`);
  const ownerRows = await db
    .select({ id: meetingActionOwners.id, meetingId: meetingActionOwners.meetingId, evidence: meetingActionOwners.evidence, responderId: meetingActionOwners.responderId })
    .from(meetingActionOwners)
    .where(sql`${meetingActionOwners.evidence}::text like ${like}`);
  if (meetingRows.length === 0 && ownerRows.length === 0) return 0;

  const found = new Map<string, { name: string; originalName: string; mimeType: string; size: number; meetingId: string; by: string | null }>();
  const note = (f: Partial<MeetingFile> & { url: string }, meetingId: string, by: string | null) => {
    const legacy = LEGACY_URL.exec(f.url);
    if (!legacy || found.has(legacy[1])) return;
    found.set(legacy[1], { name: legacy[1], originalName: f.name ?? legacy[1], mimeType: f.mimeType ?? '', size: f.size ?? 0, meetingId, by });
  };
  for (const m of meetingRows) {
    for (const f of m.files) note(f, m.id, m.secretaryId ?? m.createdById);
    for (const match of JSON.stringify(m.revisions).matchAll(LEGACY_IN_JSON)) note({ url: `/uploads/${match[1]}` }, m.id, m.secretaryId ?? m.createdById);
  }
  for (const o of ownerRows) for (const f of o.evidence) note(f, o.meetingId, o.responderId);

  await fs.mkdir(meetingFilesDir(), { recursive: true, mode: 0o700 });
  const moved = new Set<string>();
  for (const f of found.values()) {
    const from = path.join(config.uploadDir, f.name);
    const to = path.join(meetingFilesDir(), f.name);
    const there = await fs.stat(to).catch(() => null);
    if (!there) {
      const source = await fs.stat(from).catch(() => null);
      if (!source) continue;
      await fs.copyFile(from, to);
      if (!f.size) f.size = source.size;
    }
    await db
      .insert(meetingFiles)
      .values({ name: f.name, originalName: f.originalName.slice(0, 300), mimeType: f.mimeType, size: f.size, uploadedById: f.by, meetingId: f.meetingId })
      .onConflictDoNothing();
    moved.add(f.name);
  }
  if (moved.size === 0) return 0;

  const rewrite = <T>(value: T): T =>
    JSON.parse(JSON.stringify(value).replace(LEGACY_IN_JSON, (all, name: string) => (moved.has(name) ? JSON.stringify(meetingFileUrl(name)) : all))) as T;
  for (const m of meetingRows) {
    await db.update(meetings).set({ files: rewrite(m.files), revisions: rewrite(m.revisions) }).where(eq(meetings.id, m.id));
  }
  for (const o of ownerRows) {
    await db.update(meetingActionOwners).set({ evidence: rewrite(o.evidence) }).where(eq(meetingActionOwners.id, o.id));
  }
  // The text read from a scan stays with it under its new address, so it is not read again.
  for (const name of moved) {
    await db.update(meetingFileTexts).set({ fileUrl: meetingFileUrl(name) }).where(eq(meetingFileTexts.fileUrl, `/uploads/${name}`));
  }

  // The open copy goes once nothing else in the portal points to it (it was copied, not renamed, so a file
  // somebody also used elsewhere stays where it was).
  const { referencedUploads } = await import('./maintenance.js');
  const still = await referencedUploads();
  for (const name of moved) if (!still.has(name)) await fs.unlink(path.join(config.uploadDir, name)).catch(() => undefined);
  console.log(`«صورت‌جلسات»: ${moved.size} files moved from /uploads to the private folder.`);
  return moved.size;
}

/**
 * Housekeeping: files uploaded for a meeting but never attached (and those whose draft was deleted), and files
 * on disk that no row knows, once they are older than the grace period.
 */
export async function cleanOrphanMeetingFiles(now = new Date(), graceMs = 7 * 24 * 60 * 60 * 1000) {
  const cutoff = new Date(now.getTime() - graceMs);
  const stale = await db
    .delete(meetingFiles)
    .where(and(isNull(meetingFiles.meetingId), lt(meetingFiles.createdAt, cutoff)))
    .returning({ name: meetingFiles.name });
  let removed = 0;
  for (const { name } of stale) {
    await fs.unlink(path.join(meetingFilesDir(), name)).then(() => removed++, () => undefined);
  }
  const entries = await fs.readdir(meetingFilesDir(), { withFileTypes: true }).catch(() => []);
  const files = entries.filter((e) => e.isFile()).map((e) => e.name);
  if (files.length) {
    const known = new Set((await db.select({ name: meetingFiles.name }).from(meetingFiles).where(inArray(meetingFiles.name, files))).map((r) => r.name));
    for (const name of files) {
      if (known.has(name)) continue;
      const stat = await fs.stat(path.join(meetingFilesDir(), name)).catch(() => null);
      if (!stat || now.getTime() - stat.mtimeMs < graceMs) continue;
      await fs.unlink(path.join(meetingFilesDir(), name)).then(() => removed++, () => undefined);
    }
  }
  if (removed > 0) console.log(`Removed ${removed} unused meeting files.`);
  return removed;
}
