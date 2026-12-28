import { randomUUID } from 'crypto';
import fsp from 'fs/promises';
import path from 'path';
import { and, eq, inArray, isNull, lt } from 'drizzle-orm';
import type { CaseField, CaseFile, CaseValues } from '../shared/hrCases.js';
import { sniff } from './candidateFiles.js';
import { config } from './config.js';
import { db } from './db/index.js';
import { processFiles } from './db/schema.js';
import { HttpError, newId } from './http.js';

// The files attached to the forms of the process engine. They are kept in the private folder and served by the
// API after the same check as the request itself. Until its form is sent, a file is only its uploader's.

export const caseFilesDir = () => path.join(config.privateDir, 'forms');

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
/** PDF, Word, Excel or a picture, by its first bytes. */
const typeOf = (buffer: Buffer, name: string) =>
  path.extname(name).toLowerCase() === '.xlsx' && buffer.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])) ? XLSX : sniff(buffer, name);

export async function storeCaseFile(uploaderId: string, name: string, buffer: Buffer): Promise<CaseFile> {
  const mimeType = typeOf(buffer, name);
  if (!mimeType) throw new HttpError(400, `«${name}» پذیرفته نمی‌شود. فایل PDF، Word، Excel یا عکس JPG و PNG بفرستید.`);
  await fsp.mkdir(caseFilesDir(), { recursive: true, mode: 0o700 });
  const storedName = randomUUID();
  const where = path.join(caseFilesDir(), storedName);
  await fsp.writeFile(where, buffer, { mode: 0o600 });
  try {
    const [row] = await db.insert(processFiles).values({ id: newId('pfile'), uploadedById: uploaderId, name, mimeType, size: buffer.length, storedName }).returning();
    return { id: row.id, name: row.name, size: row.size };
  } catch (err) {
    await fsp.unlink(where).catch(() => undefined);
    throw err;
  }
}

/**
 * Checks the files in a set of answers: each is already this request's, or this person uploaded it and it is not
 * attached anywhere yet, so a file of one request cannot be read through another. Their names and sizes are
 * written from what was uploaded. `bind` then ties the new ones to the request.
 */
export async function claimCaseFiles(fields: CaseField[], values: CaseValues, viewerId: string, caseId: string | null) {
  const lists = fields.filter((f) => f.type === 'file' && Array.isArray(values[f.key])).map((f) => ({ key: f.key, files: values[f.key] as CaseFile[] }));
  const ids = lists.flatMap((l) => l.files.map((f) => f.id));
  const rows = ids.length ? await db.select().from(processFiles).where(inArray(processFiles.id, ids)) : [];
  const byId = new Map(rows.map((r) => [r.id, r]));
  for (const list of lists) {
    values[list.key] = list.files.map((f) => {
      const row = byId.get(f.id);
      if (!row || !(row.caseId ? row.caseId === caseId : row.uploadedById === viewerId)) throw new HttpError(400, 'یکی از فایل‌های پیوست پیدا نشد؛ آن را دوباره بارگذاری کنید.');
      return { id: row.id, name: row.name, size: row.size } satisfies CaseFile;
    });
  }
  const fresh = rows.filter((r) => !r.caseId).map((r) => r.id);
  return {
    bind: async (to: string, on: Pick<typeof db, 'update'>) => {
      if (fresh.length) await on.update(processFiles).set({ caseId: to }).where(and(inArray(processFiles.id, fresh), isNull(processFiles.caseId)));
    },
  };
}

/** Files uploaded into a form that was never sent are removed after two days. Returns how many. */
export async function removeUnsentCaseFiles(now = new Date()) {
  const gone = await db
    .delete(processFiles)
    .where(and(isNull(processFiles.caseId), lt(processFiles.createdAt, new Date(now.getTime() - 2 * 86_400_000))))
    .returning({ storedName: processFiles.storedName });
  for (const f of gone) await fsp.unlink(path.join(caseFilesDir(), f.storedName)).catch(() => undefined);
  return gone.length;
}

export async function caseFile(id: string) {
  const [row] = await db.select().from(processFiles).where(eq(processFiles.id, id));
  return row;
}
