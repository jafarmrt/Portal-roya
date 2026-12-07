import { randomUUID } from 'crypto';
import { and, arrayContains, asc, desc, eq, gt, inArray, ne, or, type SQL } from 'drizzle-orm';
import { type NextFunction, type Request, type Response, Router } from 'express';
import fs from 'fs';
import fsp from 'fs/promises';
import multer from 'multer';
import path from 'path';
import { z } from 'zod';
import {
  type ApplicationAction,
  type ApplicationStatus,
  CANDIDATE_FILE_TYPES,
  type CandidateFileKind,
  contactsInText,
  decidersOf,
  EMAIL_MAX,
  FILES_PER_BATCH,
  MANUAL_STAGES,
  MOBILE_MAX,
  NAME_MAX,
  nameFromFileName,
  normalizeMobile,
  REASON_MAX,
  RESUME_GRADES,
  SOURCE_MAX,
  stageLabel,
} from '../../shared/candidates.js';
import { can, isAdmin, type SessionUser } from '../auth.js';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { applications, candidateFiles, candidates, departmentPages, interviews, recruitmentAccessLog, recruitmentEvents, staffingRequests } from '../db/schema.js';
import { broadcastChange } from '../events.js';
import { currentUser, HttpError, newId, parse, route } from '../http.js';
import { diskSpace, UPLOAD_RESERVE_BYTES } from '../maintenance.js';
import { createNotifications } from '../notify.js';
import { fullName } from '../serializers.js';
import { extractText } from '../textExtract.js';
import { type Access, accessOf, activePeople, reviewDepartments, seesRequest, serialize as serializeRequest, shorten, titleOf, visibleRequest } from './recruitment.js';

// «جذب و استخدام», phase 2.1: the candidates of an approved staffing request, their resume files, HR's
// screening (P-HR-001 5-3) and the unit manager's review of the accepted resumes. Files live in the
// private folder and only come out through GET /recruitment/files/:id, which checks access and logs it.

export const candidatesRouter = Router();

const RECORD = 'application';
type RequestRow = typeof staffingRequests.$inferSelect;
type ApplicationRow = typeof applications.$inferSelect;
type CandidateRow = typeof candidates.$inferSelect;

fs.mkdirSync(config.privateDir, { recursive: true, mode: 0o700 });

/** HR's people for candidates: «مدیریت جذب و استخدام» and «کارشناس جذب». */
export const handles = (viewer: SessionUser) => can(viewer, 'recruitment.manage') || can(viewer, 'recruitment.view');

/** Contact details are for HR and the approvers who see every request; the unit sees names and resumes. */
const seesContacts = (access: Access) => access.seesAll;

async function sendersOf(applicationIds: string[]) {
  if (applicationIds.length === 0) return new Map<string, string>();
  const sent = await db
    .select({ recordId: recruitmentEvents.recordId, actorId: recruitmentEvents.actorId })
    .from(recruitmentEvents)
    .where(and(eq(recruitmentEvents.recordType, RECORD), eq(recruitmentEvents.action, 'sent'), inArray(recruitmentEvents.recordId, applicationIds)))
    .orderBy(asc(recruitmentEvents.id));
  const map = new Map<string, string>();
  for (const e of sent) if (e.actorId) map.set(e.recordId, e.actorId);
  return map;
}

export async function addEvent(applicationId: string, actor: SessionUser, action: ApplicationAction, extra: { comment?: string; value?: string | null } = {}) {
  await db.insert(recruitmentEvents).values({
    recordType: RECORD,
    recordId: applicationId,
    action,
    actorId: actor.id,
    actorName: fullName(actor),
    actorPosition: actor.position,
    comment: extra.comment ?? '',
    value: extra.value ?? null,
  });
}

/** An open page reloads when anything here changes; one opening is logged once per half hour. */
const VIEW_LOG_GAP_MS = 30 * 60 * 1000;

async function logAccess(viewer: SessionUser, candidate: Pick<CandidateRow, 'id' | 'fullName'>, action: 'view' | 'download', detail = '') {
  if (action === 'view') {
    const [recent] = await db
      .select({ id: recruitmentAccessLog.id })
      .from(recruitmentAccessLog)
      .where(
        and(
          eq(recruitmentAccessLog.actorId, viewer.id),
          eq(recruitmentAccessLog.candidateId, candidate.id),
          eq(recruitmentAccessLog.action, 'view'),
          gt(recruitmentAccessLog.createdAt, new Date(Date.now() - VIEW_LOG_GAP_MS)),
        ),
      )
      .limit(1);
    if (recent) return;
  }
  await db.insert(recruitmentAccessLog).values({ actorId: viewer.id, actorName: fullName(viewer), candidateId: candidate.id, candidateName: candidate.fullName, action, detail });
}

/** Whether the viewer reviews the resumes of this request's unit (its head, or its deputy when it has none). */
async function reviewsFor(access: Access, r: Pick<RequestRow, 'department'>) {
  return (await reviewDepartments(access)).includes(r.department) || access.manage;
}

/** Who reviews a unit's resumes: its head, otherwise the deputy of its deputyship. */
async function reviewersOf(access: Access, department: string) {
  const [page] = await db.select({ headId: departmentPages.headId }).from(departmentPages).where(eq(departmentPages.department, department));
  if (page?.headId) return [page.headId];
  return access.settings.deputies.filter((d) => d.personId && d.departments.includes(department)).map((d) => d.personId!);
}

function serializeApplication(
  a: ApplicationRow,
  c: CandidateRow,
  r: RequestRow,
  access: Access,
  extra: { files: number; reviewer: boolean; others?: number },
) {
  const contacts = seesContacts(access);
  return {
    id: a.id,
    request: { id: r.id, number: r.number, jobTitle: r.jobTitle, department: r.department, status: r.status },
    candidate: { id: c.id, fullName: c.fullName, mobile: contacts ? c.mobile : '', email: contacts ? c.email : '' },
    source: a.source,
    stage: a.stage,
    status: a.status,
    resumeGrade: a.resumeGrade,
    screening: a.screening,
    rejectReason: a.rejectReason,
    managerReview: a.managerReview,
    managerReviewAt: a.managerReviewAt?.toISOString() ?? null,
    files: extra.files,
    /** Other posts the same person applied for, that the viewer can see. */
    otherApplications: extra.others ?? 0,
    waitingOnMe:
      a.status === 'active' &&
      r.status === 'approved' &&
      ((extra.reviewer && a.managerReview === 'pending') ||
        (a.stage === 'decision' && !a.finalDecision && decidersOf(access.settings, r).includes(access.viewer.id))),
    createdAt: a.createdAt.toISOString(),
    updatedAt: a.updatedAt.toISOString(),
  };
}

async function fileCounts(candidateIds: string[]) {
  if (candidateIds.length === 0) return new Map<string, number>();
  const rows = await db.select({ candidateId: candidateFiles.candidateId }).from(candidateFiles).where(inArray(candidateFiles.candidateId, candidateIds));
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.candidateId, (counts.get(row.candidateId) ?? 0) + 1);
  return counts;
}

/** The applications this person interviews in (cancelled interviews aside): they see those candidates too. */
export async function interviewingIn(viewerId: string) {
  const rows = await db
    .select({ applicationId: interviews.applicationId })
    .from(interviews)
    .where(and(arrayContains(interviews.interviewerIds, [viewerId]), ne(interviews.status, 'cancelled')));
  return new Set(rows.map((r) => r.applicationId));
}

/** The applications this viewer may see, with their candidates and requests. */
export async function visibleApplications(access: Access, where?: SQL) {
  const rows = await db
    .select({ a: applications, c: candidates, r: staffingRequests })
    .from(applications)
    .innerJoin(candidates, eq(candidates.id, applications.candidateId))
    .innerJoin(staffingRequests, eq(staffingRequests.id, applications.requestId))
    .where(where)
    .orderBy(desc(applications.createdAt));
  const interviewing = await interviewingIn(access.viewer.id);
  return rows.filter((row) => seesRequest(access, row.r) || interviewing.has(row.a.id));
}

export async function serializeAll(access: Access, rows: Awaited<ReturnType<typeof visibleApplications>>) {
  const counts = await fileCounts([...new Set(rows.map((row) => row.c.id))]);
  const reviewed = new Set(await reviewDepartments(access));
  const perCandidate = new Map<string, number>();
  for (const row of rows) perCandidate.set(row.c.id, (perCandidate.get(row.c.id) ?? 0) + 1);
  return rows.map(({ a, c, r }) =>
    serializeApplication(a, c, r, access, {
      files: counts.get(c.id) ?? 0,
      reviewer: reviewed.has(r.department) || access.manage,
      others: (perCandidate.get(c.id) ?? 1) - 1,
    }),
  );
}

/** An application this viewer may read; otherwise «not found». */
export async function visibleApplication(access: Access, id: string) {
  const [row] = await db
    .select({ a: applications, c: candidates, r: staffingRequests })
    .from(applications)
    .innerJoin(candidates, eq(candidates.id, applications.candidateId))
    .innerJoin(staffingRequests, eq(staffingRequests.id, applications.requestId))
    .where(eq(applications.id, id));
  if (!row || !(seesRequest(access, row.r) || (await interviewingIn(access.viewer.id)).has(row.a.id))) throw new HttpError(404, 'این متقاضی پیدا نشد.');
  return row;
}

export function requireHandler(viewer: SessionUser) {
  if (!handles(viewer)) throw new HttpError(403, 'فقط کارشناسان و مدیر جذب این کار را انجام می‌دهند.');
}

export function requireOpenPost(r: RequestRow) {
  if (r.status !== 'approved') throw new HttpError(409, 'این پست باز نیست؛ متقاضیان آن فقط خواندنی‌اند.');
}

/** The applications of one request, for its page. */
candidatesRouter.get(
  '/recruitment/requests/:id/applications',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const access = await accessOf(viewer);
    const r = await visibleRequest(access, req.params.id);
    const rows = seesRequest(access, r) ? await visibleApplications(access, eq(applications.requestId, r.id)) : [];
    const handler = handles(viewer);
    res.json({
      applications: await serializeAll(access, rows),
      sources: access.settings.sources,
      can: {
        add: handler && r.status === 'approved',
        screen: handler && r.status === 'approved',
        review: r.status === 'approved' && (await reviewsFor(access, r)),
        contacts: seesContacts(access),
      },
    });
  }),
);

/** Every application this viewer may see, across requests: HR's list, and a unit's own candidates. */
candidatesRouter.get(
  '/recruitment/applications',
  route(async (req, res) => {
    const access = await accessOf(currentUser(req));
    res.json({ applications: await serializeAll(access, await visibleApplications(access)) });
  }),
);

const candidateFields = z.object({
  fullName: z.string().trim().min(2, 'نام متقاضی را بنویسید.').max(NAME_MAX),
  mobile: z.string().trim().max(MOBILE_MAX).optional().default(''),
  email: z.union([z.literal(''), z.string().trim().toLowerCase().email('ایمیل درست نیست.').max(EMAIL_MAX)]).optional().default(''),
});
const addSchema = candidateFields.extend({ source: z.string().trim().max(SOURCE_MAX).optional().default('') });

function checkMobile(mobile: string) {
  const digits = normalizeMobile(mobile);
  if (mobile && !/^0\d{10}$/.test(digits)) throw new HttpError(400, 'شمارهٔ موبایل باید ۱۱ رقم باشد، مثل ۰۹۱۲۱۲۳۴۵۶۷.');
  return digits;
}

/** Someone who applied before, by mobile or e-mail, so one person keeps one record. */
async function existingCandidate(mobile: string, email: string) {
  const conditions = [mobile ? eq(candidates.mobile, mobile) : undefined, email ? eq(candidates.email, email) : undefined].filter(Boolean);
  if (conditions.length === 0) return undefined;
  const [row] = await db.select().from(candidates).where(or(...conditions)).orderBy(asc(candidates.createdAt)).limit(1);
  return row;
}

/** Adds one candidate to a post; someone who applied before keeps their record. */
async function addApplication(
  viewer: SessionUser,
  r: RequestRow,
  input: { fullName: string; mobile: string; email: string; source: string },
): Promise<{ application: ApplicationRow; candidate: CandidateRow; existing: boolean; duplicate: boolean }> {
  let candidate = await existingCandidate(input.mobile, input.email);
  const existing = Boolean(candidate);
  if (candidate) {
    const fill = { mobile: candidate.mobile || input.mobile, email: candidate.email || input.email, updatedAt: new Date() };
    [candidate] = await db.update(candidates).set(fill).where(eq(candidates.id, candidate.id)).returning();
    const [already] = await db
      .select()
      .from(applications)
      .where(and(eq(applications.requestId, r.id), eq(applications.candidateId, candidate.id)));
    if (already) return { application: already, candidate, existing, duplicate: true };
  } else {
    [candidate] = await db
      .insert(candidates)
      .values({ id: newId('cand'), fullName: input.fullName, mobile: input.mobile, email: input.email, createdById: viewer.id })
      .returning();
  }
  const [application] = await db
    .insert(applications)
    .values({ id: newId('app'), requestId: r.id, candidateId: candidate.id, source: input.source, createdById: viewer.id })
    .returning();
  await addEvent(application.id, viewer, 'added', { comment: input.source ? `منبع: ${input.source}` : '' });
  return { application, candidate, existing, duplicate: false };
}

candidatesRouter.post(
  '/recruitment/requests/:id/applications',
  route(async (req, res) => {
    const viewer = currentUser(req);
    requireHandler(viewer);
    const access = await accessOf(viewer);
    const r = await visibleRequest(access, req.params.id);
    requireOpenPost(r);
    const input = parse(addSchema, req.body);
    const result = await addApplication(viewer, r, { ...input, mobile: checkMobile(input.mobile) });
    if (result.duplicate) throw new HttpError(409, `${result.candidate.fullName} قبلاً برای همین پست ثبت شده است.`);
    broadcastChange('recruitment');
    const [row] = await serializeAll(access, [{ a: result.application, c: result.candidate, r }]);
    res.status(201).json({ application: row, existing: result.existing });
  }),
);

// ---- Files ----

/** The type of a file by its first bytes; a renamed program or page never passes as a resume. */
function sniff(buffer: Buffer, name: string): string | null {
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

function receiveFiles(req: Request, res: Response, next: NextFunction) {
  upload.array('files', FILES_PER_BATCH)(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') next(new HttpError(400, `حجم هر فایل نباید بیشتر از ${config.maxUploadMb} مگابایت باشد.`));
    else if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_COUNT') next(new HttpError(400, `هر بار حداکثر ${FILES_PER_BATCH} فایل.`));
    else next(err);
  });
}

const checkRoom = route(async (_req, _res, next) => {
  const disk = await diskSpace(config.privateDir);
  if (disk && disk.free < UPLOAD_RESERVE_BYTES + config.maxUploadMb * 1024 * 1024 * 2) {
    throw new HttpError(507, 'فضای دیسک سرور پرتال تقریباً پر است و فعلاً فایلی بارگذاری نمی‌شود. به ادمین پرتال اطلاع دهید.');
  }
  next();
});

/** Multer reads multipart file names as latin1; this restores UTF-8 so Persian names survive. */
const fileName = (file: Express.Multer.File) => Buffer.from(file.originalname, 'latin1').toString('utf8').slice(0, 200);

async function storeFile(viewer: SessionUser, candidateId: string, kind: CandidateFileKind, name: string, mimeType: string, buffer: Buffer) {
  const storedName = randomUUID();
  await fsp.writeFile(path.join(config.privateDir, storedName), buffer, { mode: 0o600 });
  try {
    const [row] = await db
      .insert(candidateFiles)
      .values({ id: newId('cfile'), candidateId, kind, name, mimeType, size: buffer.length, storedName, uploadedById: viewer.id })
      .returning();
    return row;
  } catch (err) {
    await fsp.unlink(path.join(config.privateDir, storedName)).catch(() => undefined);
    throw err;
  }
}

/** Reads the resume's text for a mobile number and e-mail; a scan or an old .doc gives none, which is fine. */
async function contactsOf(buffer: Buffer, mimeType: string, name: string) {
  if (!mimeType.startsWith('application/')) return { mobile: '', email: '' };
  try {
    return contactsInText(await extractText(buffer, mimeType, name));
  } catch {
    return { mobile: '', email: '' };
  }
}

/**
 * Received resumes, many at once: each file becomes one candidate of this post, named after the file
 * (HR corrects it), with the mobile and e-mail found in its text. Someone who applied before, by the same
 * mobile or e-mail, keeps their record and gets the file added.
 */
candidatesRouter.post(
  '/recruitment/requests/:id/applications/upload',
  route(async (req, _res, next) => {
    requireHandler(currentUser(req));
    next();
  }),
  checkRoom,
  receiveFiles,
  route(async (req, res) => {
    const viewer = currentUser(req);
    const access = await accessOf(viewer);
    const r = await visibleRequest(access, req.params.id);
    requireOpenPost(r);
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    if (files.length === 0) throw new HttpError(400, 'فایلی انتخاب نشده است.');
    const source = z.string().trim().max(SOURCE_MAX).catch('').parse(req.body?.source);
    const added: { a: ApplicationRow; c: CandidateRow; r: RequestRow }[] = [];
    const skipped: { name: string; reason: string }[] = [];
    let existing = 0;
    for (const file of files) {
      const name = fileName(file);
      const mimeType = sniff(file.buffer, name);
      if (!mimeType || !(mimeType in CANDIDATE_FILE_TYPES)) {
        skipped.push({ name, reason: 'نوع فایل مجاز نیست؛ فقط PDF، Word (doc و docx) و عکس JPG یا PNG.' });
        continue;
      }
      const contacts = await contactsOf(file.buffer, mimeType, name);
      const result = await addApplication(viewer, r, { fullName: nameFromFileName(name) || 'متقاضی بی‌نام', ...contacts, source });
      await storeFile(viewer, result.candidate.id, 'resume', name, mimeType, file.buffer);
      if (result.duplicate) {
        skipped.push({ name, reason: `${result.candidate.fullName} قبلاً برای همین پست ثبت شده بود؛ فایل به پروندهٔ او اضافه شد.` });
        continue;
      }
      if (result.existing) existing++;
      added.push({ a: result.application, c: result.candidate, r });
    }
    if (added.length > 0 || skipped.length < files.length) broadcastChange('recruitment');
    res.status(added.length > 0 ? 201 : 200).json({ added: await serializeAll(access, added), existing, skipped });
  }),
);

/** More files for a candidate: a corrected resume, a photo, a certificate. */
candidatesRouter.post(
  '/recruitment/candidates/:id/files',
  route(async (req, _res, next) => {
    requireHandler(currentUser(req));
    next();
  }),
  checkRoom,
  receiveFiles,
  route(async (req, res) => {
    const viewer = currentUser(req);
    const [candidate] = await db.select().from(candidates).where(eq(candidates.id, req.params.id));
    if (!candidate) throw new HttpError(404, 'این متقاضی پیدا نشد.');
    const kind = z.enum(['resume', 'photo', 'other']).catch('resume').parse(req.body?.kind);
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    if (files.length === 0) throw new HttpError(400, 'فایلی انتخاب نشده است.');
    const stored = [];
    for (const file of files) {
      const name = fileName(file);
      const mimeType = sniff(file.buffer, name);
      if (!mimeType) throw new HttpError(400, `نوع فایل «${name}» مجاز نیست؛ فقط PDF، Word و عکس JPG یا PNG.`);
      stored.push(await storeFile(viewer, candidate.id, kind, name, mimeType, file.buffer));
    }
    broadcastChange('recruitment');
    res.status(201).json(stored.map(serializeFile));
  }),
);

const serializeFile = (f: typeof candidateFiles.$inferSelect) => ({
  id: f.id,
  kind: f.kind,
  name: f.name,
  mimeType: f.mimeType,
  size: f.size,
  createdAt: f.createdAt.toISOString(),
});

/** Whether the viewer may see this candidate: through any application of theirs the viewer can see. */
async function seesCandidate(access: Access, candidateId: string) {
  const rows = await visibleApplications(access, eq(applications.candidateId, candidateId));
  return rows.length > 0;
}

/** A candidate's file, only after the access check, and logged. PDFs and pictures can open in the browser. */
candidatesRouter.get(
  '/recruitment/files/:id',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const access = await accessOf(viewer);
    const [file] = await db.select().from(candidateFiles).where(eq(candidateFiles.id, req.params.id));
    if (!file || !(await seesCandidate(access, file.candidateId))) throw new HttpError(404, 'این فایل پیدا نشد.');
    const [candidate] = await db.select().from(candidates).where(eq(candidates.id, file.candidateId));
    await logAccess(viewer, candidate, 'download', file.name);
    const inline = req.query.view === '1' && (file.mimeType === 'application/pdf' || file.mimeType.startsWith('image/'));
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
    res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.name)}`);
    res.sendFile(file.storedName, { root: config.privateDir, dotfiles: 'deny' }, (err) => {
      if (err && !res.headersSent) res.status(404).json({ error: 'فایل روی سرور پیدا نشد.' });
    });
  }),
);

candidatesRouter.delete(
  '/recruitment/files/:id',
  route(async (req, res) => {
    const viewer = currentUser(req);
    requireHandler(viewer);
    const [file] = await db.delete(candidateFiles).where(eq(candidateFiles.id, req.params.id)).returning();
    if (!file) throw new HttpError(404, 'این فایل پیدا نشد.');
    await fsp.unlink(path.join(config.privateDir, file.storedName)).catch(() => undefined);
    broadcastChange('recruitment');
    res.status(204).end();
  }),
);

// ---- One application ----

/** A candidate's file in one post: details, files, history and their other posts. Opening it is logged. */
candidatesRouter.get(
  '/recruitment/applications/:id',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const access = await accessOf(viewer);
    const { a, c, r } = await visibleApplication(access, req.params.id);
    const [files, events, others] = await Promise.all([
      db.select().from(candidateFiles).where(eq(candidateFiles.candidateId, c.id)).orderBy(asc(candidateFiles.createdAt)),
      db
        .select()
        .from(recruitmentEvents)
        .where(and(eq(recruitmentEvents.recordType, RECORD), eq(recruitmentEvents.recordId, a.id)))
        .orderBy(asc(recruitmentEvents.createdAt), asc(recruitmentEvents.id)),
      visibleApplications(access, eq(applications.candidateId, c.id)),
    ]);
    await logAccess(viewer, c, 'view');
    const reviewer = await reviewsFor(access, r);
    const handler = handles(viewer);
    const open = r.status === 'approved';
    res.json({
      ...serializeApplication(a, c, r, access, { files: files.length, reviewer, others: others.length - 1 }),
      files: files.map(serializeFile),
      events: events.map((e) => ({
        id: e.id,
        action: e.action,
        actorName: e.actorName,
        actorPosition: e.actorPosition,
        comment: e.comment,
        value: e.value,
        createdAt: e.createdAt.toISOString(),
      })),
      others: others
        .filter((o) => o.a.id !== a.id)
        .map((o) => ({ id: o.a.id, number: o.r.number, jobTitle: o.r.jobTitle, department: o.r.department, stage: o.a.stage, status: o.a.status })),
      sources: access.settings.sources,
      can: {
        edit: handler,
        screen: handler && open && a.status === 'active' && a.stage === 'received',
        review: reviewer && open && a.status === 'active' && a.managerReview === 'pending',
        stage: handler && open && a.status === 'active' && a.managerReview === 'approved',
        status: handler && open && a.status !== 'hired',
        files: handler,
        accessLog: access.manage || isAdmin(viewer),
      },
    });
  }),
);

const editSchema = candidateFields;

candidatesRouter.put(
  '/recruitment/candidates/:id',
  route(async (req, res) => {
    const viewer = currentUser(req);
    requireHandler(viewer);
    const input = parse(editSchema, req.body);
    const mobile = checkMobile(input.mobile);
    const [row] = await db
      .update(candidates)
      .set({ fullName: input.fullName, mobile, email: input.email, updatedAt: new Date() })
      .where(eq(candidates.id, req.params.id))
      .returning();
    if (!row) throw new HttpError(404, 'این متقاضی پیدا نشد.');
    broadcastChange('recruitment');
    res.json({ id: row.id, fullName: row.fullName, mobile: row.mobile, email: row.email });
  }),
);

/** Updates an application only while it is still where the caller saw it, so two quick taps never act twice. */
async function move(a: ApplicationRow, set: Partial<typeof applications.$inferInsert>) {
  const [row] = await db
    .update(applications)
    .set({ ...set, updatedAt: new Date() })
    .where(
      and(
        eq(applications.id, a.id),
        eq(applications.status, a.status),
        eq(applications.stage, a.stage),
        eq(applications.screening, a.screening),
        eq(applications.managerReview, a.managerReview),
      ),
    )
    .returning();
  if (!row) throw new HttpError(409, 'وضعیت این متقاضی همین حالا عوض شد. صفحه را تازه کنید.');
  return row;
}

const screenSchema = z.object({
  decision: z.enum(['accepted', 'rejected']),
  grade: z.enum(RESUME_GRADES, { message: 'گرید رزومه (A تا E) را انتخاب کنید.' }),
  reason: z.string().trim().max(REASON_MAX).optional().default(''),
});

/** HR's screening of a resume (P-HR-001 5-3): a grade, and accepted or rejected with the reason. */
candidatesRouter.post(
  '/recruitment/applications/:id/screen',
  route(async (req, res) => {
    const viewer = currentUser(req);
    requireHandler(viewer);
    const access = await accessOf(viewer);
    const { a, c, r } = await visibleApplication(access, req.params.id);
    requireOpenPost(r);
    const input = parse(screenSchema, req.body);
    if (a.status !== 'active' || a.stage !== 'received') throw new HttpError(409, 'این رزومه دیگر در مرحلهٔ گریدبندی نیست.');
    if (input.decision === 'rejected' && !input.reason) throw new HttpError(400, 'علت رد رزومه را بنویسید؛ در ممیزی لازم است.');
    const rejected = input.decision === 'rejected';
    const row = await move(a, {
      screening: input.decision,
      resumeGrade: input.grade,
      rejectReason: rejected ? input.reason : '',
      status: rejected ? 'rejected' : 'active',
      closedAt: rejected ? new Date() : null,
    });
    await addEvent(a.id, viewer, rejected ? 'rejected' : 'screened', {
      comment: input.reason,
      value: input.grade,
    });
    broadcastChange('recruitment');
    const [out] = await serializeAll(access, [{ a: row, c, r }]);
    res.json(out);
  }),
);

/** Sends the accepted resumes of a post to the unit's manager, who approves or turns down each. */
candidatesRouter.post(
  '/recruitment/requests/:id/send',
  route(async (req, res) => {
    const viewer = currentUser(req);
    requireHandler(viewer);
    const access = await accessOf(viewer);
    const r = await visibleRequest(access, req.params.id);
    requireOpenPost(r);
    const ready = await db
      .select()
      .from(applications)
      .where(
        and(
          eq(applications.requestId, r.id),
          eq(applications.status, 'active'),
          eq(applications.screening, 'accepted'),
          eq(applications.managerReview, 'none'),
        ),
      );
    if (ready.length === 0) throw new HttpError(409, 'رزومهٔ قبول‌شده‌ای برای ارسال نیست.');
    const reviewers = await reviewersOf(access, r.department);
    if (reviewers.length === 0) throw new HttpError(400, `واحد ${r.department} مسئول ندارد. اول در صفحهٔ واحد، مسئول آن را تعیین کنید.`);
    const sent = await db
      .update(applications)
      .set({ managerReview: 'pending', stage: 'sent_to_manager', updatedAt: new Date() })
      .where(and(inArray(applications.id, ready.map((a) => a.id)), eq(applications.managerReview, 'none')))
      .returning({ id: applications.id });
    for (const { id } of sent) await addEvent(id, viewer, 'sent', { value: 'sent_to_manager' });
    await createNotifications(
      reviewers.filter((id) => id !== viewer.id),
      {
        title: `${sent.length.toLocaleString('fa-IR')} رزومه منتظر نظر شما`,
        message: `رزومه‌های قبول‌شده برای ${titleOf(r)} را ببینید و هر کدام را تأیید یا رد کنید.`,
        type: 'recruitment',
        linkTab: 'recruitment',
        linkId: r.id,
      },
      { email: true },
    );
    broadcastChange('recruitment');
    res.json({ sent: sent.length });
  }),
);

const reviewSchema = z.object({
  decision: z.enum(['approve', 'reject']),
  comment: z.string().trim().max(REASON_MAX).optional().default(''),
});

/** The unit manager's answer on one resume HR accepted. */
candidatesRouter.post(
  '/recruitment/applications/:id/review',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const access = await accessOf(viewer);
    const { a, c, r } = await visibleApplication(access, req.params.id);
    requireOpenPost(r);
    if (!(await reviewsFor(access, r))) throw new HttpError(403, 'نظر روی رزومه‌ها با مسئول همین واحد است.');
    const input = parse(reviewSchema, req.body);
    if (a.status !== 'active' || a.managerReview !== 'pending') throw new HttpError(409, 'این رزومه منتظر نظر مدیر واحد نیست.');
    const rejected = input.decision === 'reject';
    if (rejected && !input.comment) throw new HttpError(400, 'علت رد را بنویسید؛ در ممیزی لازم است.');
    const row = await move(a, {
      managerReview: rejected ? 'rejected' : 'approved',
      managerReviewById: viewer.id,
      managerReviewAt: new Date(),
      ...(rejected ? { status: 'rejected' as const, rejectReason: input.comment, closedAt: new Date() } : {}),
    });
    await addEvent(a.id, viewer, rejected ? 'manager_rejected' : 'manager_approved', { comment: input.comment });
    const sender = (await sendersOf([a.id])).get(a.id);
    if (sender && sender !== viewer.id) {
      await createNotifications([sender], {
        title: `${rejected ? 'رد' : 'تأیید'} رزومهٔ ${shorten(c.fullName, 40)}`,
        message: `${fullName(viewer)} برای ${titleOf(r)}${input.comment ? `: «${shorten(input.comment, 200)}»` : ''}`,
        type: 'recruitment',
        linkTab: 'recruitment',
        linkId: r.id,
      });
    }
    broadcastChange('recruitment');
    const [out] = await serializeAll(access, [{ a: row, c, r }]);
    res.json(out);
  }),
);

const stageSchema = z.object({ stage: z.enum(MANUAL_STAGES as [string, ...string[]]), comment: z.string().trim().max(REASON_MAX).optional().default('') });

/** HR moves a candidate the unit's manager approved between contact and the interviews. */
candidatesRouter.post(
  '/recruitment/applications/:id/stage',
  route(async (req, res) => {
    const viewer = currentUser(req);
    requireHandler(viewer);
    const access = await accessOf(viewer);
    const { a, c, r } = await visibleApplication(access, req.params.id);
    requireOpenPost(r);
    const input = parse(stageSchema, req.body);
    if (a.status !== 'active' || a.managerReview !== 'approved') throw new HttpError(409, 'فقط رزومه‌هایی که مدیر واحد تأیید کرده به مرحلهٔ بعد می‌روند.');
    if (a.stage === 'decision' || a.stage === 'hired') throw new HttpError(409, 'پرونده در مرحلهٔ تصمیم نهایی است و مرحله‌اش دستی عوض نمی‌شود.');
    const stage = input.stage as (typeof MANUAL_STAGES)[number];
    if (a.stage === stage) throw new HttpError(409, `متقاضی همین حالا در مرحلهٔ «${stageLabel(stage)}» است.`);
    const row = await move(a, { stage });
    await addEvent(a.id, viewer, 'stage', { value: stage, comment: input.comment });
    broadcastChange('recruitment');
    const [out] = await serializeAll(access, [{ a: row, c, r }]);
    res.json(out);
  }),
);

const statusSchema = z.object({
  status: z.enum(['active', 'rejected', 'withdrawn', 'waitlist']),
  comment: z.string().trim().max(REASON_MAX).optional().default(''),
});
const STATUS_ACTIONS: Record<Exclude<ApplicationStatus, 'hired'>, ApplicationAction> = {
  active: 'reactivated',
  rejected: 'rejected',
  withdrawn: 'withdrawn',
  waitlist: 'waitlisted',
};

/** «مردود»، «انصراف»، «لیست انتظار», or back into the selection, at any stage. */
candidatesRouter.post(
  '/recruitment/applications/:id/status',
  route(async (req, res) => {
    const viewer = currentUser(req);
    requireHandler(viewer);
    const access = await accessOf(viewer);
    const { a, c, r } = await visibleApplication(access, req.params.id);
    requireOpenPost(r);
    const input = parse(statusSchema, req.body);
    if (a.status === 'hired') throw new HttpError(409, 'وضعیت متقاضی استخدام‌شده عوض نمی‌شود.');
    if (a.status === input.status) throw new HttpError(409, 'وضعیت متقاضی همین است.');
    if ((input.status === 'rejected' || input.status === 'withdrawn') && !input.comment) throw new HttpError(400, 'علت را بنویسید؛ در ممیزی لازم است.');
    const closing = input.status === 'rejected' || input.status === 'withdrawn';
    const row = await move(a, {
      status: input.status,
      rejectReason: input.status === 'rejected' ? input.comment : input.status === 'active' ? '' : a.rejectReason,
      closedAt: closing ? new Date() : null,
      // Back into the selection after a rejection at screening, the resume is screened again.
      ...(input.status === 'active' && a.screening === 'rejected' ? { screening: 'pending' as const, stage: 'received' as const } : {}),
      ...(input.status === 'active' && a.managerReview === 'rejected' ? { managerReview: 'none' as const, stage: 'received' as const, screening: 'pending' as const } : {}),
      // Back after a final «no» or the waiting list, the decision is taken again.
      ...(input.status === 'active' && a.finalDecision ? { finalDecision: null, decidedById: null, decidedAt: null } : {}),
    });
    await addEvent(a.id, viewer, STATUS_ACTIONS[input.status], { comment: input.comment, value: input.status });
    broadcastChange('recruitment');
    const [out] = await serializeAll(access, [{ a: row, c, r }]);
    res.json(out);
  }),
);

/** Who opened a candidate's file and downloaded their files; for recruitment's managers and portal admins. */
candidatesRouter.get(
  '/recruitment/candidates/:id/access-log',
  route(async (req, res) => {
    const viewer = currentUser(req);
    if (!can(viewer, 'recruitment.manage') && viewer.role !== 'admin') throw new HttpError(403, 'گزارش دسترسی فقط برای مدیر جذب و مدیر سیستم است.');
    const rows = await db
      .select()
      .from(recruitmentAccessLog)
      .where(eq(recruitmentAccessLog.candidateId, req.params.id))
      .orderBy(desc(recruitmentAccessLog.createdAt))
      .limit(500);
    res.json(rows.map((row) => ({ id: row.id, actorName: row.actorName, action: row.action, detail: row.detail, createdAt: row.createdAt.toISOString() })));
  }),
);

/**
 * The dashboard card of a unit head or deputy: the open requests of their units (and their own), where each
 * waits, and for an open post how many candidates are at each step and how many were hired.
 */
candidatesRouter.get(
  '/recruitment/my-posts',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const access = await accessOf(viewer);
    const units = new Set([...access.headed, ...access.deputyOf]);
    const rows = await db
      .select()
      .from(staffingRequests)
      .where(inArray(staffingRequests.status, ['pending', 'returned', 'approved']))
      .orderBy(desc(staffingRequests.createdAt));
    const mine = rows.filter((r) => units.has(r.department) || r.requesterId === viewer.id);
    if (mine.length === 0) {
      res.json([]);
      return;
    }
    const people = await activePeople();
    const apps = await db
      .select({ requestId: applications.requestId, stage: applications.stage, status: applications.status, managerReview: applications.managerReview })
      .from(applications)
      .where(inArray(applications.requestId, mine.map((r) => r.id)));
    const reviewed = new Set(await reviewDepartments(access));
    res.json(
      mine.map((r) => {
        const s = serializeRequest(r, access, people);
        const own = apps.filter((a) => a.requestId === r.id);
        const active = own.filter((a) => a.status === 'active');
        return {
          id: r.id,
          number: r.number,
          jobTitle: r.jobTitle,
          department: r.department,
          status: r.status,
          headcount: r.headcount,
          currentStep: s.currentStep,
          waitingOn: s.waitingOn,
          waitingOnMe: s.waitingOnMe,
          daysWaiting: s.daysWaiting,
          candidates: {
            total: own.length,
            screening: active.filter((a) => a.stage === 'received' || a.stage === 'sent_to_manager' || a.stage === 'contacted').length,
            interviews: active.filter((a) => a.stage === 'first_interview' || a.stage === 'second_interview').length,
            decision: active.filter((a) => a.stage === 'decision').length,
            hired: own.filter((a) => a.status === 'hired').length,
            reviewsForMe: reviewed.has(r.department) ? active.filter((a) => a.managerReview === 'pending').length : 0,
          },
        };
      }),
    );
  }),
);
