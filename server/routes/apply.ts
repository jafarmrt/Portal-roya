import fsp from 'fs/promises';
import path from 'path';
import { and, asc, eq } from 'drizzle-orm';
import { Router, type Request } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { CANDIDATE_FILE_TYPES } from '../../shared/candidates.js';
import { featureState } from '../../shared/features.js';
import { consentText, emptyGeneral, emptyPrivate, RESUME_FORM } from '../../shared/orgResume.js';
import { config } from '../config.js';
import { checkRoom, fileName, receiveFiles, sniff, storeFile } from '../candidateFiles.js';
import { db } from '../db/index.js';
import { applications, candidateFiles, candidateLinks, candidateProfiles, candidates, recruitmentEvents, staffingRequests } from '../db/schema.js';
import { broadcastChange } from '../events.js';
import { featureConfig } from '../features.js';
import { HttpError, parse, route } from '../http.js';
import { createNotifications } from '../notify.js';
import { resumeSchema } from '../orgResumeSchema.js';
import { hashToken } from './profiles.js';
import { loadRecruitmentSettings, shorten } from './recruitment.js';

// The candidate's own page (phase 2-ب): no account, only the personal link HR sent. The token comes in a
// header, never in a URL the server or a proxy would log; the server keeps only its hash. The link reads
// and writes nothing but this candidate's form and the files sent through it, and stops working once the
// form is sent, revoked or out of date.

export const applyRouter = Router();

/** Files a candidate may send: a resume, a photo, certificates; no Word, which can carry macros. */
const APPLY_FILE_TYPES = new Set(['application/pdf', 'image/jpeg', 'image/png']);
/** Files one link may carry, so a link cannot fill the server's disk. */
export const LINK_FILES_MAX = 10;

const limiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: config.isTest ? 1000 : 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'درخواست‌ها زیاد است. چند دقیقه دیگر دوباره امتحان کنید.' },
});

const uploadLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: config.isTest ? 1000 : 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'فایل‌های زیادی فرستاده‌اید. کمی بعد دوباره امتحان کنید.' },
});

applyRouter.use('/apply', limiter, (_req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});

const GONE = 'این لینک دیگر کار نمی‌کند. اگر هنوز می‌خواهید فرم را پر کنید، با منابع انسانی شرکت تماس بگیرید.';

/** The link of this request, if it is still open; otherwise a 404 that says no more than it must. */
async function linkOf(req: Request, options: { allowSubmitted?: boolean } = {}) {
  if (featureState(await featureConfig(), 'recruitment') === 'off') throw new HttpError(404, 'مسیر یافت نشد.');
  const token = req.get('x-apply-token') ?? '';
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) throw new HttpError(404, GONE);
  const [link] = await db.select().from(candidateLinks).where(eq(candidateLinks.tokenHash, hashToken(token)));
  if (!link || link.status === 'revoked') throw new HttpError(404, GONE);
  if (link.status === 'submitted') {
    if (options.allowSubmitted) return link;
    throw new HttpError(409, 'فرم شما قبلاً فرستاده شده است.');
  }
  if (link.expiresAt.getTime() <= Date.now()) throw new HttpError(404, GONE);
  const [c] = await db.select({ purgedAt: candidates.purgedAt }).from(candidates).where(eq(candidates.id, link.candidateId));
  if (!c || c.purgedAt) throw new HttpError(404, GONE);
  return link;
}

const linkFiles = (linkId: string) =>
  db
    .select({ id: candidateFiles.id, name: candidateFiles.name, size: candidateFiles.size, mimeType: candidateFiles.mimeType })
    .from(candidateFiles)
    .where(eq(candidateFiles.linkId, linkId))
    .orderBy(asc(candidateFiles.createdAt));

async function postOf(applicationId: string | null) {
  if (!applicationId) return null;
  const [row] = await db
    .select({ jobTitle: staffingRequests.jobTitle, status: applications.status })
    .from(applications)
    .innerJoin(staffingRequests, eq(staffingRequests.id, applications.requestId))
    .where(eq(applications.id, applicationId));
  return row ?? null;
}

/** The form as the candidate left it, or a short note once it was sent. */
applyRouter.get(
  '/apply/form',
  route(async (req, res) => {
    const link = await linkOf(req, { allowSubmitted: true });
    if (link.status === 'submitted') {
      res.json({ status: 'submitted', submittedAt: link.submittedAt?.toISOString() ?? null });
      return;
    }
    const [c] = await db.select({ fullName: candidates.fullName }).from(candidates).where(eq(candidates.id, link.candidateId));
    const post = await postOf(link.applicationId);
    await db.update(candidateLinks).set({ lastOpenedAt: new Date() }).where(eq(candidateLinks.id, link.id));
    res.json({
      status: 'active',
      name: c?.fullName ?? '',
      jobTitle: post?.jobTitle ?? '',
      expiresAt: link.expiresAt.toISOString(),
      general: link.draft?.general ?? emptyGeneral(),
      private: link.draft?.private ?? emptyPrivate(),
      files: await linkFiles(link.id),
      filesMax: LINK_FILES_MAX,
      maxUploadMb: config.maxUploadMb,
      consentText: consentText((await loadRecruitmentSettings()).retentionYears),
      form: RESUME_FORM,
    });
  }),
);

/** Saves what the candidate typed so far; they can close the page and come back while the link lasts. */
applyRouter.put(
  '/apply/form',
  route(async (req, res) => {
    const link = await linkOf(req);
    const input = parse(resumeSchema, req.body);
    await db.update(candidateLinks).set({ draft: input }).where(and(eq(candidateLinks.id, link.id), eq(candidateLinks.status, 'active')));
    res.json({ ok: true, savedAt: new Date().toISOString() });
  }),
);

/** A resume, photo or certificate the candidate attaches. */
applyRouter.post(
  '/apply/files',
  uploadLimiter,
  route(async (req, _res, next) => {
    await linkOf(req);
    next();
  }),
  checkRoom,
  receiveFiles,
  route(async (req, res) => {
    const link = await linkOf(req);
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    if (files.length === 0) throw new HttpError(400, 'فایلی انتخاب نشده است.');
    const already = (await linkFiles(link.id)).length;
    if (already + files.length > LINK_FILES_MAX) throw new HttpError(400, `از این لینک حداکثر ${LINK_FILES_MAX} فایل فرستاده می‌شود.`);
    const skipped: string[] = [];
    for (const file of files) {
      const name = fileName(file);
      const mimeType = sniff(file.buffer, name);
      if (!mimeType || !APPLY_FILE_TYPES.has(mimeType) || !(mimeType in CANDIDATE_FILE_TYPES)) {
        skipped.push(name);
        continue;
      }
      await storeFile(null, link.candidateId, mimeType === 'application/pdf' ? 'resume' : 'other', name, mimeType, file.buffer, link.id);
    }
    if (skipped.length < files.length) broadcastChange('recruitment');
    res.status(201).json({ files: await linkFiles(link.id), skipped });
  }),
);

/** The candidate takes back a file they sent by mistake, while the form is still open. */
applyRouter.delete(
  '/apply/files/:id',
  route(async (req, res) => {
    const link = await linkOf(req);
    const [file] = await db
      .delete(candidateFiles)
      .where(and(eq(candidateFiles.id, req.params.id), eq(candidateFiles.linkId, link.id)))
      .returning();
    if (!file) throw new HttpError(404, 'این فایل پیدا نشد.');
    await fsp.unlink(path.join(config.privateDir, file.storedName)).catch(() => undefined);
    broadcastChange('recruitment');
    res.json({ files: await linkFiles(link.id) });
  }),
);

const submitSchema = resumeSchema.extend({ consent: z.literal(true, { error: 'برای فرستادن فرم، متن رضایت را بپذیرید.' }) });

/** The form goes to HR: it becomes the candidate's resume, and the link stops working. */
applyRouter.post(
  '/apply/submit',
  route(async (req, res) => {
    const link = await linkOf(req);
    const input = parse(submitSchema, req.body);
    if (!input.private.phone.trim()) throw new HttpError(400, 'شمارهٔ تماس خود را بنویسید.');
    const now = new Date();
    const sent = await db.transaction(async (tx) => {
      // Only one send wins, even if the button is pressed twice.
      const [closed] = await tx
        .update(candidateLinks)
        .set({ status: 'submitted', submittedAt: now, draft: null })
        .where(and(eq(candidateLinks.id, link.id), eq(candidateLinks.status, 'active')))
        .returning();
      if (!closed) return false;
      const values = { general: input.general, private: input.private, consentAt: now, submittedAt: now, formCode: RESUME_FORM.code, formRevision: RESUME_FORM.revision, updatedById: null, updatedAt: now };
      await tx
        .insert(candidateProfiles)
        .values({ candidateId: link.candidateId, ...values })
        .onConflictDoUpdate({ target: candidateProfiles.candidateId, set: values });
      return true;
    });
    if (!sent) throw new HttpError(409, 'فرم شما قبلاً فرستاده شده است.');
    const [c] = await db.select({ fullName: candidates.fullName }).from(candidates).where(eq(candidates.id, link.candidateId));
    const name = c?.fullName ?? 'متقاضی';
    const post = await postOf(link.applicationId);
    if (link.applicationId) {
      await db.insert(recruitmentEvents).values({ recordType: 'application', recordId: link.applicationId, action: 'resume_received', actorId: null, actorName: name, comment: '' });
    }
    const [app] = link.applicationId ? await db.select({ requestId: applications.requestId }).from(applications).where(eq(applications.id, link.applicationId)) : [];
    if (link.createdById) {
      await createNotifications(
        [link.createdById],
        {
          title: `رزومهٔ سازمانی ${shorten(name, 40)} رسید`,
          message: post ? `برای «${shorten(post.jobTitle, 80)}»` : 'فرم رزومهٔ سازمانی از لینک متقاضی فرستاده شد.',
          type: 'recruitment',
          linkTab: 'recruitment',
          ...(app ? { linkId: app.requestId } : {}),
        },
        { email: true },
      );
    }
    broadcastChange('recruitment');
    res.json({ status: 'submitted', submittedAt: now.toISOString() });
  }),
);
