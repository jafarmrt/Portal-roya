import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, pool } from '../server/db/index';
import { meetingFileTexts, meetings, settings } from '../server/db/schema';
import { meetingFilesDir } from '../server/meetingFiles';
import { fileKind, processMeetingFileTexts, rereadUncheckedScans, scanReading, splitFileTexts } from '../server/meetingsOcr';
import { trustedText } from '../server/ocr';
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
    expect(meetingSettings({})).toMatchObject({ ocr: true, ocrLanguages: 'fas', ocrMaxPages: 20, ocrDpi: 300, ocrPageTimeout: 120, ocrMinConfidence: 60, ocrMinSure: 60 });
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

describe('what is kept of a scan', () => {
  const trust = { minConfidence: 60, minSure: 60 };
  /** Tesseract's table: one line of words with their confidences. */
  const tsv = (...words: [string, number][]) =>
    ['level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext', '4\t1\t1\t1\t1\t0\t0\t0\t9\t9\t-1\t', ...words.map(([w, c], i) => `5\t1\t1\t1\t1\t${i + 1}\t0\t0\t9\t9\t${c}\t${w}`)].join('\n');

  it('keeps the sure words of a printed page and drops the rest', () => {
    const page = trustedText(tsv(['قرارداد', 96], ['پشتیبانی', 93.4], ['رپنس', 31], ['شبکه', 91], ['تهیه', 66]), trust);
    expect(page).toMatchObject({ readable: true, text: 'قرارداد پشتیبانی شبکه تهیه', words: 5, sure: 3 });
  });

  it('takes nothing from a handwritten form, not even its printed labels', () => {
    // From one of the company's own handwritten forms: the labels are read well, the handwriting is made up.
    const page = trustedText(tsv(['شماره', 95], ['جلسه', 96], ['موضوع', 94], ['عیرس', 22], ['صرتصب', 14], ['مرر.', 40], ['برع', 35], ['ردان', 47], ['لصا', 11]), trust);
    expect(page).toMatchObject({ readable: false, text: '' });
    expect(scanReading([page])).toMatchObject({ status: 'empty', text: '', quality: 33 });
    expect(scanReading([page]).error).toContain('دست‌نویس');
    const printed = trustedText(tsv(['قرارداد', 96]), trust);
    expect(scanReading([printed, page])).toMatchObject({ status: 'done', text: 'قرارداد' });
    expect(trustedText('', trust)).toMatchObject({ readable: false, text: '' });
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
  const search = async (q: string) => (await sec.agent.get('/api/meetings').query({ q }).expect(200)).body as { id: string; snippet: string; snippetFromFile: boolean }[];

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

  it('takes the made-up words of earlier readings out of the search and reads those scans again', async () => {
    const file = await uploadBuffer(sec.agent, Buffer.from('%PDF-1.4'), '5004.pdf', 'application/pdf');
    const created = (await sec.agent.post('/api/meetings').send(body([file], { title: 'تارگت فروش' })).expect(201)).body;
    // As v3.30 left it: the scan's text in the meeting's own search text, and no word on its quality.
    await db.update(meetingFileTexts).set({ status: 'done', source: 'ocr', text: 'رشن تست ده سب' }).where(eq(meetingFileTexts.meetingId, created.id));
    await db.update(meetings).set({ searchText: 'تارگت فروش رشن تست ده سب', scanText: null }).where(eq(meetings.id, created.id));
    expect((await search('تست')).map((m) => m.id)).toEqual([created.id]);
    expect(await rereadUncheckedScans()).toBe(1);
    expect(await splitFileTexts()).toBe(1);
    expect(await search('تست')).toEqual([]);
    expect((await search('تارگت')).map((m) => m.id)).toEqual([created.id]);
    expect((await db.select().from(meetingFileTexts).where(eq(meetingFileTexts.meetingId, created.id)))[0].status).toBe('pending');
    // Only once.
    expect(await rereadUncheckedScans()).toBe(0);
    expect(await splitFileTexts()).toBe(0);
    await sec.agent.delete(`/api/meetings/${created.id}`).expect(200);
  });

  it('says when the line shown comes from an attached file', async () => {
    const file = await uploadBuffer(sec.agent, Buffer.from('ضمانت‌نامه بانکی'), 'پیوست.txt', 'text/plain');
    const created = (await sec.agent.post('/api/meetings').send(body([file], { title: 'مناقصه' })).expect(201)).body;
    await processMeetingFileTexts();
    expect((await search('بانکی'))[0]).toMatchObject({ id: created.id, snippetFromFile: true });
    expect((await search('مناقصه'))[0]).toMatchObject({ id: created.id, snippetFromFile: false });
    // One word in the minutes, the other in the file.
    expect((await search('مناقصه بانکی')).map((m) => m.id)).toEqual([created.id]);
    await sec.agent.delete(`/api/meetings/${created.id}`).expect(200);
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
