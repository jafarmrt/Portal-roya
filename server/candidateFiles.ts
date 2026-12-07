import { randomUUID } from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import fsp from 'fs/promises';
import multer from 'multer';
import path from 'path';
import { type CandidateFileKind, FILES_PER_BATCH } from '../shared/candidates.js';
import { config } from './config.js';
import { db } from './db/index.js';
import { candidateFiles } from './db/schema.js';
import { HttpError, newId, route } from './http.js';
import { diskSpace, UPLOAD_RESERVE_BYTES } from './maintenance.js';

// Candidates' files: checked by their first bytes, kept in the private folder (never under /uploads),
// whether HR uploads them or the candidate sends them through their personal link.

/** The type of a file by its first bytes; a renamed program or page never passes as a resume. */
export function sniff(buffer: Buffer, name: string): string | null {
  const ext = path.extname(name).toLowerCase();
  if (buffer.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (buffer.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) && ext === '.doc') return 'application/msword';
  if (buffer.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])) && ext === '.docx') {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  if (buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  return null;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxUploadMb * 1024 * 1024, files: FILES_PER_BATCH },
});

export function receiveFiles(req: Request, res: Response, next: NextFunction) {
  upload.array('files', FILES_PER_BATCH)(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') next(new HttpError(400, `حجم هر فایل نباید بیشتر از ${config.maxUploadMb} مگابایت باشد.`));
    else if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_COUNT') next(new HttpError(400, `هر بار حداکثر ${FILES_PER_BATCH} فایل.`));
    else next(err);
  });
}

export const checkRoom = route(async (_req, _res, next) => {
  const disk = await diskSpace(config.privateDir);
  if (disk && disk.free < UPLOAD_RESERVE_BYTES + config.maxUploadMb * 1024 * 1024 * 2) {
    throw new HttpError(507, 'فضای دیسک سرور پرتال تقریباً پر است و فعلاً فایلی بارگذاری نمی‌شود. به ادمین پرتال اطلاع دهید.');
  }
  next();
});

/** Multer reads multipart file names as latin1; this restores UTF-8 so Persian names survive. */
export const fileName = (file: Express.Multer.File) => Buffer.from(file.originalname, 'latin1').toString('utf8').slice(0, 200);

/** Writes a file to the private folder and records it; `uploaderId` is null for one the candidate sent. */
export async function storeFile(uploaderId: string | null, candidateId: string, kind: CandidateFileKind, name: string, mimeType: string, buffer: Buffer, linkId: string | null = null) {
  const storedName = randomUUID();
  await fsp.writeFile(path.join(config.privateDir, storedName), buffer, { mode: 0o600 });
  try {
    const [row] = await db
      .insert(candidateFiles)
      .values({ id: newId('cfile'), candidateId, kind, name, mimeType, size: buffer.length, storedName, uploadedById: uploaderId, linkId })
      .returning();
    return row;
  } catch (err) {
    await fsp.unlink(path.join(config.privateDir, storedName)).catch(() => undefined);
    throw err;
  }
}
