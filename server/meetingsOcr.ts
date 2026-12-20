import fs from 'fs/promises';
import { and, asc, eq, inArray, lt, sql } from 'drizzle-orm';
import type { FileTextSource, FileTextStatus, MeetingSettings } from '../shared/meetings.js';
import { config } from './config.js';
import { db } from './db/index.js';
import { type MeetingFile, meetingFileTexts, meetings } from './db/schema.js';
import { loadMeetingSettings, refreshSearchText, signalMeeting } from './meetings.js';
import { newId } from './http.js';
import { meetingFilePath } from './meetingFiles.js';
import { engineProblem, ocrEngine, ocrErrorMessage, ocrImage, ocrPdf } from './ocr.js';
import { extractText } from './textExtract.js';

// «صورت‌جلسات»: the files attached to a meeting (the signed scan of the minutes above all) are read in the
// background, one at a time, so a search finds the words written on them. A PDF with its own text is read
// directly; a scanned PDF or a photo goes through Tesseract (server/ocr.ts). What was read joins the
// meeting's search text.

const MAX_CHARS = 300_000;
const MAX_ATTEMPTS = 3;
const PICTURE = /^image\/(jpeg|png|webp|gif|tiff|bmp)$/;
const PICTURE_EXT = /\.(jpe?g|png|webp|gif|tiff?|bmp)$/i;
const DOCUMENT_EXT = /\.(pdf|docx|xlsx|pptx|txt)$/i;

type Kind = 'pdf' | 'picture' | 'document' | 'other';
export function fileKind(f: Pick<MeetingFile, 'name' | 'mimeType' | 'url'>): Kind {
  const name = `${f.name} ${f.url}`.toLowerCase();
  if (f.mimeType === 'application/pdf' || /\.pdf\b/.test(name)) return 'pdf';
  if (PICTURE.test(f.mimeType) || PICTURE_EXT.test(f.name) || PICTURE_EXT.test(f.url)) return 'picture';
  if (DOCUMENT_EXT.test(f.name) || DOCUMENT_EXT.test(f.url)) return 'document';
  return 'other';
}

/** A PDF with fewer letters than this on each page is taken for a scan (a stamp or a page number is not text). */
const LETTERS_PER_PAGE = 30;
const letters = (text: string) => (text.match(/[\p{L}\p{N}]/gu) ?? []).length;

async function pdfPageCount(file: Buffer) {
  const { getDocumentProxy } = await import('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(file), { verbosity: 0 });
  try {
    return pdf.numPages;
  } finally {
    await pdf.cleanup();
  }
}

interface Reading {
  status: FileTextStatus;
  source: FileTextSource;
  text: string;
  pages: number;
  error: string;
}

/** Reads one file. Exported for the tests. */
export async function readMeetingFile(
  f: Pick<MeetingFile, 'name' | 'mimeType' | 'url'>,
  s: MeetingSettings,
  cancelled?: () => Promise<boolean>,
): Promise<Reading> {
  const kind = fileKind(f);
  if (kind === 'other') return { status: 'skipped', source: '', text: '', pages: 0, error: 'این نوع فایل خواندنی نیست.' };
  const filePath = meetingFilePath(f.url);
  if (!filePath) return { status: 'skipped', source: '', text: '', pages: 0, error: 'فایل روی این سرور نیست.' };
  const buffer = await fs.readFile(filePath);
  const pageTimeoutMs = s.ocrPageTimeout * 1000;

  if (kind === 'document') {
    const text = await extractText(buffer, f.mimeType, f.name);
    return { status: text ? 'done' : 'empty', source: text ? 'text' : '', text, pages: 0, error: '' };
  }

  const engine = s.ocr ? await ocrEngine() : null;
  const problem = engine ? engineProblem(engine, s.ocrLanguages, kind === 'pdf') : 'خواندن متن اسکن‌ها در تنظیمات خاموش است.';

  if (kind === 'picture') {
    if (problem) return { status: 'skipped', source: '', text: '', pages: 0, error: problem };
    const text = (await ocrImage(filePath, s.ocrLanguages, pageTimeoutMs)).slice(0, MAX_CHARS);
    return { status: letters(text) ? 'done' : 'empty', source: letters(text) ? 'ocr' : '', text, pages: 1, error: '' };
  }

  // A PDF: its own text when it has enough of it, otherwise the pictures of its pages.
  const own = await extractText(buffer, 'application/pdf', f.name);
  const pageCount = await pdfPageCount(buffer);
  if (letters(own) >= LETTERS_PER_PAGE * Math.max(1, Math.min(pageCount, 3))) {
    return { status: 'done', source: 'text', text: own, pages: pageCount, error: '' };
  }
  if (problem) {
    return own ? { status: 'done', source: 'text', text: own, pages: pageCount, error: problem } : { status: 'skipped', source: '', text: '', pages: pageCount, error: problem };
  }
  const read = await ocrPdf(filePath, { languages: s.ocrLanguages, dpi: s.ocrDpi, maxPages: s.ocrMaxPages, pageTimeoutMs, pageCount, cancelled });
  const text = [own, read.text].filter(Boolean).join('\n').slice(0, MAX_CHARS);
  const more = pageCount > read.pages ? `فقط ${read.pages} صفحه از ${pageCount} صفحه خوانده شد.` : '';
  return { status: letters(text) ? 'done' : 'empty', source: letters(text) ? 'ocr' : '', text, pages: read.pages, error: more };
}

/**
 * Keeps a row for every file of the meeting: new files wait to be read, files taken off lose their text.
 * Returns the texts read so far, for the meeting's search text.
 */
export async function syncMeetingFileTexts(meetingId: string, files: MeetingFile[]) {
  const rows = await db.select().from(meetingFileTexts).where(eq(meetingFileTexts.meetingId, meetingId));
  const urls = new Set(files.map((f) => f.url));
  const gone = rows.filter((r) => !urls.has(r.fileUrl)).map((r) => r.id);
  if (gone.length) await db.delete(meetingFileTexts).where(inArray(meetingFileTexts.id, gone));
  const known = new Set(rows.map((r) => r.fileUrl));
  const fresh = files.filter((f) => !known.has(f.url));
  if (fresh.length) {
    await db
      .insert(meetingFileTexts)
      .values(fresh.map((f) => ({ id: newId('mft'), meetingId, fileUrl: f.url, fileName: f.name })))
      .onConflictDoNothing();
    kickMeetingFileTexts();
  }
  return rows.filter((r) => urls.has(r.fileUrl) && r.status === 'done').map((r) => r.text);
}

let running: Promise<number> | null = null;
let again = false;

/** Reads the files waiting, one after another, until none is left. Resolves with how many were read. */
export function processMeetingFileTexts(): Promise<number> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    let count = 0;
    try {
      do {
        again = false;
        for (;;) {
          const [next] = await db
            .select()
            .from(meetingFileTexts)
            .where(eq(meetingFileTexts.status, 'pending'))
            .orderBy(asc(meetingFileTexts.createdAt), asc(meetingFileTexts.id))
            .limit(1);
          if (!next) break;
          await readOne(next.id);
          count++;
        }
      } while (again);
    } finally {
      running = null;
    }
    return count;
  })();
  return running;
}

/** Starts the reading in the background (not in the tests, which call processMeetingFileTexts themselves). */
export function kickMeetingFileTexts() {
  if (config.isTest) return;
  setImmediate(() => {
    processMeetingFileTexts().catch((err) => console.error('Meeting file text error:', err));
  });
}

async function readOne(rowId: string) {
  const [row] = await db
    .update(meetingFileTexts)
    .set({ status: 'running', attempts: sql`${meetingFileTexts.attempts} + 1`, updatedAt: new Date() })
    .where(and(eq(meetingFileTexts.id, rowId), eq(meetingFileTexts.status, 'pending')))
    .returning();
  if (!row) return;
  const [meeting] = await db.select({ id: meetings.id, files: meetings.files, secretaryId: meetings.secretaryId }).from(meetings).where(eq(meetings.id, row.meetingId));
  const file = meeting?.files.find((f) => f.url === row.fileUrl);
  if (!meeting || !file) {
    await db.delete(meetingFileTexts).where(eq(meetingFileTexts.id, row.id));
    return;
  }
  const s = await loadMeetingSettings();
  // The file was taken off the meeting while it was being read.
  const removed = async () => {
    const [r] = await db.select({ id: meetingFileTexts.id }).from(meetingFileTexts).where(eq(meetingFileTexts.id, row.id));
    return !r;
  };
  let reading: Reading;
  try {
    reading = await readMeetingFile(file, s, removed);
  } catch (err) {
    const error = ocrErrorMessage(err);
    console.warn(`Could not read the text of meeting file ${row.fileName} (${row.fileUrl}):`, error);
    // A passing trouble (the server was busy) is tried again a few times.
    const retry = row.attempts < MAX_ATTEMPTS && !/ENOENT|no such file/i.test(String((err as Error)?.message));
    reading = { status: retry ? 'pending' : 'failed', source: '', text: '', pages: 0, error };
  }
  await db
    .update(meetingFileTexts)
    .set({ ...reading, updatedAt: new Date() })
    .where(and(eq(meetingFileTexts.id, row.id), eq(meetingFileTexts.fileUrl, row.fileUrl)));
  if (reading.status === 'done') {
    await refreshSearchText(row.meetingId);
    signalMeeting([meeting.secretaryId]);
  }
}

/** Puts files back in the queue: one, or every one that failed or was skipped (after installing Tesseract). */
export async function requeueMeetingFileTexts(where: { id?: string; meetingId?: string; statuses?: FileTextStatus[] }) {
  const conditions = [
    where.id ? eq(meetingFileTexts.id, where.id) : undefined,
    where.meetingId ? eq(meetingFileTexts.meetingId, where.meetingId) : undefined,
    where.statuses?.length ? inArray(meetingFileTexts.status, where.statuses) : sql`${meetingFileTexts.status} <> 'running'`,
  ].filter((c) => c !== undefined);
  const rows = await db
    .update(meetingFileTexts)
    .set({ status: 'pending', attempts: 0, error: '', updatedAt: new Date() })
    .where(and(...conditions))
    .returning({ id: meetingFileTexts.id });
  if (rows.length) kickMeetingFileTexts();
  return rows.length;
}

/** How many files stand where, for the settings page. */
export async function meetingFileTextCounts() {
  const rows = await db
    .select({ status: meetingFileTexts.status, n: sql<number>`count(*)::int` })
    .from(meetingFileTexts)
    .groupBy(meetingFileTexts.status);
  const counts: Record<FileTextStatus, number> = { pending: 0, running: 0, done: 0, empty: 0, failed: 0, skipped: 0 };
  for (const r of rows) counts[r.status] = Number(r.n);
  return counts;
}

/**
 * At start: a reading cut off by a restart starts again, and files attached before this part existed
 * (or while the portal was down) get their row.
 */
/**
 * A reading cut off (a restart, a crash) goes back to the queue once nobody has touched it for longer than a
 * whole file may take; with two servers, the other one's reading in progress is left alone.
 */
export async function requeueStaleReadings(now = new Date()) {
  const s = await loadMeetingSettings();
  const stale = new Date(now.getTime() - (s.ocrPageTimeout * s.ocrMaxPages + 120) * 1000);
  const rows = await db
    .update(meetingFileTexts)
    .set({ status: 'pending', updatedAt: now })
    .where(and(eq(meetingFileTexts.status, 'running'), lt(meetingFileTexts.updatedAt, stale)))
    .returning({ id: meetingFileTexts.id });
  return rows.length;
}

const STALE_CHECK_MS = 10 * 60 * 1000;

export async function startMeetingFileTexts() {
  await requeueStaleReadings();
  setInterval(() => {
    requeueStaleReadings()
      .then((n) => n > 0 && kickMeetingFileTexts())
      .catch((err) => console.error('Meeting file text error:', err));
  }, STALE_CHECK_MS).unref();
  const all = await db.select({ id: meetings.id, files: meetings.files }).from(meetings).where(sql`jsonb_array_length(${meetings.files}) > 0`);
  for (const m of all) await syncMeetingFileTexts(m.id, m.files);
  kickMeetingFileTexts();
}
