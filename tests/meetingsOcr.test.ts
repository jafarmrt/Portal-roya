import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '../server/db/index';
import { meetingFileTexts, settings } from '../server/db/schema';
import { meetingFilesDir } from '../server/meetingFiles';
import { fileKind, processMeetingFileTexts } from '../server/meetingsOcr';
import { toJalali } from '../shared/jalali';
import { DEFAULT_MEETING_SETTINGS, meetingSettings, validOcrLanguages } from '../shared/meetings';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

// Tesseract with its Persian pack (and poppler for PDFs) is installed in CI and in the Docker image; a
// machine without them skips the reading itself.
const hasTesseract = (() => {
  try {
    const langs = execFileSync('tesseract', ['--list-langs'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    execFileSync('pdftoppm', ['-v'], { stdio: 'ignore' });
    return langs.split('\n').includes('fas');
  } catch {
    return false;
  }
})();

const TODAY = toJalali(new Date());

type Agent = Awaited<ReturnType<typeof setupAdmin>>;
type Uploaded = { name: string; url: string; size: number; mimeType: string };

/** Uploads a file of a meeting as the editor does, and returns its attachment. */
async function uploadBuffer(agent: Agent, buffer: Buffer, name: string, mimeType: string) {
  return (await agent.post('/api/meetings/files').attach('file', buffer, { filename: name, contentType: mimeType }).expect(201)).body as Uploaded;
}
const upload = (agent: Agent, fixture: string, name: string, mimeType: string) => uploadBuffer(agent, fs.readFileSync(path.join(__dirname, 'fixtures', fixture)), name, mimeType);

describe('the settings and kinds of files', () => {
  it('keeps the OCR settings in range', () => {
    expect(meetingSettings({})).toMatchObject({ ocr: true, ocrLanguages: 'fas', ocrMaxPages: 20, ocrDpi: 300, ocrPageTimeout: 120 });
    expect(meetingSettings({ ocr: false, ocrLanguages: 'fas; rm -rf /', ocrMaxPages: 9999, ocrDpi: 5, ocrPageTimeout: 1 })).toMatchObject({
      ocr: false,
      ocrLanguages: DEFAULT_MEETING_SETTINGS.ocrLanguages,
      ocrMaxPages: 200,
      ocrDpi: 100,
      ocrPageTimeout: 10,
    });
    expect(validOcrLanguages('fas')).toBe(true);
    expect(validOcrLanguages('fas+eng+ara')).toBe(true);
    expect(validOcrLanguages('-l fas')).toBe(false);
    expect(validOcrLanguages('')).toBe(false);
  });

  it('tells scans, photos and documents apart', () => {
    expect(fileKind({ name: '5032.pdf', mimeType: 'application/pdf', url: '/uploads/a.pdf' })).toBe('pdf');
    expect(fileKind({ name: 'IMG_1.JPG', mimeType: 'image/jpeg', url: '/uploads/a.jpg' })).toBe('picture');
    expect(fileKind({ name: 'ارائه.pptx', mimeType: 'application/octet-stream', url: '/uploads/a.pptx' })).toBe('document');
    expect(fileKind({ name: 'video.mp4', mimeType: 'video/mp4', url: '/uploads/a.mp4' })).toBe('other');
  });
});

describe('reading the scans of minutes', () => {
  let admin: Agent;
  let sec: Awaited<ReturnType<typeof createEmployee>>;
  let ali: Awaited<ReturnType<typeof createEmployee>>;

  beforeAll(async () => {
    await resetDatabase();
    admin = await setupAdmin();
    sec = await createEmployee(admin, { username: 'ocr.sec' });
    ali = await createEmployee(admin, { username: 'ocr.ali' });
    await admin.put('/api/settings/pilot').send({ roles: [], userIds: [sec.id, ali.id] }).expect(200);
  });
  afterAll(() => pool.end());

  const body = (files: unknown[], extra: Record<string, unknown> = {}) => ({
    kind: 'internal',
    title: 'کمیتهٔ خرید',
    date: TODAY,
    location: 'تهران',
    people: [{ employeeId: sec.id, attendance: 'present' }, { employeeId: ali.id, attendance: 'present' }],
    items: [{ title: '', decisions: [{ text: 'گزارش آماده شود', followUp: false }] }],
    files,
    ...extra,
  });
  const search = async (q: string) => (await sec.agent.get('/api/meetings').query({ q }).expect(200)).body as { id: string; snippet: string }[];

  it('reads a typed document without Tesseract, and skips photos while OCR is off', async () => {
    const stored = await db.select({ meetings: settings.meetings }).from(settings).where(eq(settings.id, 'global'));
    await db.update(settings).set({ meetings: { ...stored[0]?.meetings, ocr: false } }).where(eq(settings.id, 'global'));
    const txt = await uploadBuffer(sec.agent, Buffer.from('پیوست: قرارداد پشتیبانی شبکه'), 'یادداشت.txt', 'text/plain');
    const photo = await upload(sec.agent, 'meeting-scan.png', 'عکس.png', 'image/png');
    const created = (await sec.agent.post('/api/meetings').send(body([txt, photo])).expect(201)).body;
    expect(created.fileTexts.map((f: { status: string }) => f.status)).toEqual(['pending', 'pending']);
    expect(await processMeetingFileTexts()).toBe(2);
    const seen = (await sec.agent.get(`/api/meetings/${created.id}`).expect(200)).body;
    const states = Object.fromEntries(seen.fileTexts.map((f: { url: string; status: string }) => [f.url, f.status]));
    expect(states[txt.url]).toBe('done');
    expect(Object.values(states)).toContain('skipped');
    expect((await search('پشتیبانی شبکه')).map((m) => m.id)).toEqual([created.id]);
    // The file's name is searched too.
    expect((await search('یادداشت')).map((m) => m.id)).toEqual([created.id]);
    await db.update(settings).set({ meetings: { ...stored[0]?.meetings, ocr: true } }).where(eq(settings.id, 'global'));
    await sec.agent.delete(`/api/meetings/${created.id}`).expect(200);
    expect(await db.select().from(meetingFileTexts)).toHaveLength(0);
  });

  it.skipIf(!hasTesseract)('reads a scanned PDF and a photo in Persian, so a search finds their words', { timeout: 120_000 }, async () => {
    const pdf = await upload(sec.agent, 'meeting-scan.pdf', '5032.pdf', 'application/pdf');
    const created = (await sec.agent.post('/api/meetings').send(body([pdf])).expect(201)).body;
    expect(await search('چاپگر')).toEqual([]);
    expect(await processMeetingFileTexts()).toBe(1);
    const found = await search('چاپگر مشهد');
    expect(found.map((m) => m.id)).toEqual([created.id]);
    expect(found[0].snippet).toContain('چاپگر');
    const text = (await sec.agent.get(`/api/meetings/${created.id}/files/text`).query({ url: pdf.url }).expect(200)).body;
    expect(text).toMatchObject({ status: 'done', source: 'ocr', pages: 1 });
    // OCR may misread a letter here and there; most of the words must come through.
    const words = ['صورتجلسه', 'کمیته', 'خرید', 'تجهیزات', 'چاپگر', 'شعبه', 'مشهد', 'پیگیری', 'واحد', 'مالی'];
    // Tesseract builds differ a little in what they misread, so the bar is most of the words, not all.
    expect(words.filter((w) => text.text.includes(w)).length, text.text).toBeGreaterThanOrEqual(6);
    // Attendees see the text; a colleague outside the meeting does not.
    await sec.agent.post(`/api/meetings/${created.id}/send`).expect(200);
    await ali.agent.get(`/api/meetings/${created.id}/files/text`).query({ url: pdf.url }).expect(200);
    const outsider = await createEmployee(admin, { username: 'ocr.out' });
    await outsider.agent.get(`/api/meetings/${created.id}/files/text`).query({ url: pdf.url }).expect(404);
    // Only the secretary has a file read again.
    await ali.agent.post(`/api/meetings/${created.id}/files/reread`).send({ url: pdf.url }).expect(403);
    const again = (await sec.agent.post(`/api/meetings/${created.id}/files/reread`).send({ url: pdf.url }).expect(200)).body;
    expect(again.fileTexts[0].status).toBe('pending');
    expect(await processMeetingFileTexts()).toBe(1);

    // A photo added later is read as well; taking the scan off takes its words out of the search.
    const photo = await upload(sec.agent, 'meeting-scan.png', 'عکس صورت‌جلسه.png', 'image/png');
    const full = (await sec.agent.get(`/api/meetings/${created.id}`).expect(200)).body;
    await sec.agent.put(`/api/meetings/${created.id}`).send(body([photo], { kind: full.kind })).expect(200);
    expect(await processMeetingFileTexts()).toBe(1);
    expect((await db.select().from(meetingFileTexts).where(eq(meetingFileTexts.meetingId, created.id))).map((r) => r.fileUrl)).toEqual([photo.url]);
    const photoText = (await sec.agent.get(`/api/meetings/${created.id}/files/text`).query({ url: photo.url }).expect(200)).body.text as string;
    const photoWord = words.find((w) => photoText.includes(w));
    expect(photoWord, photoText).toBeTruthy();
    expect((await search(photoWord!)).map((m) => m.id)).toEqual([created.id]);
    expect(await search('5032')).toEqual([]);
  });

  it('shows the person in charge whether the server can read scans, and queues failed files again', async () => {
    const res = (await admin.get('/api/meetings/settings').expect(200)).body;
    expect(res.ocr.engine).toHaveProperty('languages');
    expect(res.ocr.counts).toHaveProperty('done');
    if (!hasTesseract) expect(res.ocr.problem).not.toBe('');
    // A file whose copy on disk is gone.
    const missing = await uploadBuffer(sec.agent, Buffer.from('%PDF-1.4'), 'گم‌شده.pdf', 'application/pdf');
    fs.rmSync(path.join(meetingFilesDir(), missing.url.split('/').pop()!));
    await sec.agent.post('/api/meetings').send(body([missing])).expect(201);
    await processMeetingFileTexts();
    expect((await db.select().from(meetingFileTexts).where(eq(meetingFileTexts.fileUrl, missing.url)))[0].status).toBe('failed');
    await sec.agent.post('/api/meetings/files/reread').send({}).expect(403);
    const requeued = (await admin.post('/api/meetings/files/reread').send({}).expect(200)).body;
    expect(requeued.count).toBeGreaterThanOrEqual(1);
    expect(requeued.ocr.counts.pending).toBeGreaterThanOrEqual(1);
  });
});
