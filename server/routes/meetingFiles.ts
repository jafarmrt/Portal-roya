import { randomUUID } from 'crypto';
import { and, eq, or } from 'drizzle-orm';
import { Router } from 'express';
import fs from 'fs/promises';
import multer from 'multer';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { meetingActionOwners, meetingFiles, meetings } from '../db/schema.js';
import { currentUser, HttpError, route } from '../http.js';
import type { SessionUser } from '../auth.js';
import { meetingFilesDir, meetingFileUrl, storedNameOf } from '../meetingFiles.js';
import { accessOf, involvementOf, loadMeetingSettings } from '../meetings.js';
import { assertRoomForUpload, DOCUMENT_TYPES, IMAGE_TYPES } from './uploads.js';

// The files of «صورت‌جلسات»: uploaded into the private folder by anyone who writes minutes or answers an action
// (a signed scan is usually a PDF), and served only to those who may see them.

export const meetingFilesRouter = Router();

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      fs.mkdir(meetingFilesDir(), { recursive: true, mode: 0o700 }).then(
        () => cb(null, meetingFilesDir()),
        (err: Error) => cb(err, ''),
      );
    },
    filename: (_req, file, cb) => cb(null, `${randomUUID()}${IMAGE_TYPES[file.mimetype] ?? DOCUMENT_TYPES[file.mimetype] ?? ''}`),
  }),
  limits: { fileSize: config.maxUploadMb * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype in IMAGE_TYPES || file.mimetype in DOCUMENT_TYPES) cb(null, true);
    else cb(new HttpError(400, 'نوع فایل مجاز نیست؛ عکس، PDF، Word، Excel، PowerPoint، ZIP یا متن بفرستید.'));
  },
});

meetingFilesRouter.post(
  '/meetings/files',
  route(async (_req, _res, next) => {
    await assertRoomForUpload(config.privateDir);
    next();
  }),
  (req, res, next) => {
    upload.single('file')(req, res, (err: unknown) => {
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') next(new HttpError(400, `حجم فایل نباید بیشتر از ${config.maxUploadMb} مگابایت باشد.`));
      else next(err);
    });
  },
  route(async (req, res) => {
    const viewer = currentUser(req);
    if (!req.file) throw new HttpError(400, 'فایلی انتخاب نشده است.');
    // Multer decodes multipart filenames as latin1; restore UTF-8 so Persian names survive.
    const name = Buffer.from(req.file.originalname, 'latin1').toString('utf8').slice(0, 300);
    try {
      await db.insert(meetingFiles).values({ name: req.file.filename, originalName: name, mimeType: req.file.mimetype, size: req.file.size, uploadedById: viewer.id });
    } catch (err) {
      await fs.unlink(req.file.path).catch(() => undefined);
      throw err;
    }
    res.status(201).json({ name, url: meetingFileUrl(req.file.filename), size: req.file.size, mimeType: req.file.mimetype });
  }),
);

/**
 * Whether the viewer may open a file: the one who uploaded it; for a file of a meeting, whoever sees that
 * meeting's whole minutes; and someone who sees only their own actions, for the proof attached to those.
 */
async function maySee(viewer: SessionUser, file: typeof meetingFiles.$inferSelect) {
  if (file.uploadedById === viewer.id) return true;
  if (!file.meetingId) return false;
  const [meeting] = await db.select().from(meetings).where(eq(meetings.id, file.meetingId));
  if (!meeting) return false;
  const access = accessOf(viewer, meeting, await involvementOf(viewer.id, meeting), await loadMeetingSettings());
  if (!access.view) return false;
  if (access.full && !access.invitation) return true;
  const url = meetingFileUrl(file.name);
  const theirs = await db
    .select({ evidence: meetingActionOwners.evidence })
    .from(meetingActionOwners)
    .where(and(eq(meetingActionOwners.meetingId, meeting.id), or(eq(meetingActionOwners.responderId, viewer.id), eq(meetingActionOwners.employeeId, viewer.id))));
  return theirs.some((o) => o.evidence.some((f) => f.url === url));
}

meetingFilesRouter.get(
  '/meetings/files/:name',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const name = String(req.params.name);
    const [file] = storedNameOf(meetingFileUrl(name)) ? await db.select().from(meetingFiles).where(eq(meetingFiles.name, name)) : [];
    if (!file || !(await maySee(viewer, file))) throw new HttpError(404, 'این فایل پیدا نشد.');
    // Pictures open in the browser; every other file is downloaded, as files under /uploads always were.
    const inline = file.mimeType in IMAGE_TYPES;
    res.setHeader('Content-Type', file.mimeType || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
    res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.originalName || file.name)}`);
    res.sendFile(file.name, { root: meetingFilesDir(), dotfiles: 'deny' }, (err) => {
      if (err && !res.headersSent) res.status(404).json({ error: 'فایل روی سرور پیدا نشد.' });
    });
  }),
);
