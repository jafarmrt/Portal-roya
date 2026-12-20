import { execFile } from 'child_process';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';

// Reads the words of scanned pages and photos on this server, offline: Tesseract (with its Persian
// pack «fas») reads pictures, and poppler's pdftoppm turns the pages of a scanned PDF into pictures first.
// Both are programs of the operating system, not npm packages: the Dockerfile installs them, and
// deploy/INSTALL-PM2.md says how to install them on a server without Docker. When they are missing
// nothing breaks; files are only not read, and the settings page says why.

export interface OcrEngine {
  /** «5.3.0», or null when Tesseract is not installed. */
  tesseract: string | null;
  /** Language packs installed, e.g. ['eng', 'fas', 'osd']. */
  languages: string[];
  /** pdftoppm is there, so scanned PDFs can be read too (not only photos). */
  pdftoppm: boolean;
}

function run(cmd: string, args: string[], timeoutMs: number): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(
      cmd,
      args,
      // One thread: the portal shares the server, and files are read one after another anyway.
      { timeout: timeoutMs, maxBuffer: 32 * 1024 * 1024, env: { ...process.env, OMP_THREAD_LIMIT: '1' }, windowsHide: true },
      (err, stdout, stderr) => {
        if (err) reject(Object.assign(err, { stderr: String(stderr ?? '') }));
        else resolve({ stdout: String(stdout), stderr: String(stderr) });
      },
    );
  });
}

let cached: { at: number; engine: OcrEngine } | null = null;

/** What is installed; looked up again after a few minutes, so installing Tesseract needs no restart. */
export async function ocrEngine(fresh = false): Promise<OcrEngine> {
  if (!fresh && cached && Date.now() - cached.at < 5 * 60_000) return cached.engine;
  const engine: OcrEngine = { tesseract: null, languages: [], pdftoppm: false };
  try {
    const { stdout, stderr } = await run('tesseract', ['--version'], 10_000);
    engine.tesseract = /tesseract\s+v?([\d.]+)/i.exec(`${stdout}\n${stderr}`)?.[1] ?? 'unknown';
    const langs = await run('tesseract', ['--list-langs'], 10_000);
    engine.languages = `${langs.stdout}\n${langs.stderr}`
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => /^[a-z][a-z_]+$/i.test(l));
  } catch {
    // Not installed.
  }
  try {
    await run('pdftoppm', ['-v'], 10_000);
    engine.pdftoppm = true;
  } catch {
    // Not installed.
  }
  cached = { at: Date.now(), engine };
  return engine;
}

/** Why a file cannot be read with these languages, or '' when it can. */
export function engineProblem(engine: OcrEngine, languages: string, pdf: boolean): string {
  if (!engine.tesseract) return 'برنامهٔ Tesseract روی سرور نصب نیست.';
  const missing = languages.split('+').filter((l) => !engine.languages.includes(l));
  if (missing.length) return `بستهٔ زبان ${missing.join('، ')} برای Tesseract روی سرور نصب نیست.`;
  if (pdf && !engine.pdftoppm) return 'برنامهٔ pdftoppm (بستهٔ poppler-utils) روی سرور نصب نیست.';
  return '';
}

const cleanText = (text: string) =>
  text
    .replace(/\f/g, '\n')
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();

/** The words of one picture (jpg, png, webp, tiff…). */
export async function ocrImage(file: string, languages: string, timeoutMs: number) {
  const { stdout } = await run('tesseract', [file, 'stdout', '-l', languages, '--psm', '3'], timeoutMs);
  return cleanText(stdout.normalize('NFKC'));
}

export interface OcrPdfOptions {
  languages: string;
  dpi: number;
  maxPages: number;
  pageTimeoutMs: number;
  /** Pages in the file, when known (otherwise pages are read until pdftoppm finds no more). */
  pageCount?: number;
  /** Stops reading when it gives true, e.g. when the file was taken off the meeting meanwhile. */
  cancelled?: () => Promise<boolean>;
}

/** Reads a scanned PDF page by page; returns the text and how many pages were read. */
export async function ocrPdf(file: string, o: OcrPdfOptions) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'portal-ocr-'));
  try {
    const last = Math.min(o.maxPages, o.pageCount ?? o.maxPages);
    const pages: string[] = [];
    for (let n = 1; n <= last; n++) {
      if (o.cancelled && (await o.cancelled())) break;
      const out = path.join(dir, `p${n}`);
      try {
        await run('pdftoppm', ['-f', String(n), '-l', String(n), '-r', String(o.dpi), '-gray', '-png', '-singlefile', file, out], o.pageTimeoutMs);
      } catch (err) {
        // Past the last page when the count was not known.
        if (o.pageCount === undefined && n > 1) break;
        throw err;
      }
      const picture = `${out}.png`;
      try {
        await fs.access(picture);
      } catch {
        break;
      }
      pages.push(await ocrImage(picture, o.languages, o.pageTimeoutMs));
      await fs.rm(picture, { force: true });
    }
    return { text: pages.filter(Boolean).join('\n'), pages: pages.length };
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

/** A short reason for a failure, for the settings page and the log. */
export function ocrErrorMessage(err: unknown) {
  const e = err as { killed?: boolean; signal?: string; code?: string; stderr?: string; message?: string };
  if (e?.killed || e?.signal === 'SIGTERM') return 'خواندن یک صفحه بیش از زمان مجاز طول کشید.';
  if (e?.code === 'ENOENT') return 'برنامهٔ خواندن متن روی سرور پیدا نشد.';
  const detail = (e?.stderr || e?.message || String(err)).split('\n').find((l) => l.trim()) ?? '';
  return detail.slice(0, 300);
}
