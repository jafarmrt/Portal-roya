import { and, desc, eq } from 'drizzle-orm';
import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import { z } from 'zod';
import {
  CANDIDATE_FILE_TYPES,
  EMAIL_MAX,
  JOBINJA_PROFILE,
  JOBINJA_PROFILE_MAX,
  JOBINJA_SOURCE,
  MOBILE_MAX,
  NAME_MAX,
  normalizeMobile,
  withoutContacts,
} from '../../shared/candidates.js';
import { featureVisible } from '../../shared/features.js';
import { checkRoom, fileName, receiveFiles, sniff, storeFile } from '../candidateFiles.js';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { applications, jobinjaImports, staffingRequests } from '../db/schema.js';
import { broadcastChange } from '../events.js';
import { featureConfig } from '../features.js';
import { currentUser, HttpError, parse, route } from '../http.js';
import { fullName } from '../serializers.js';
import { zip } from '../xlsxWriter.js';
import { addApplication, addEvent, contactsOf, requireHandler, requireOpenPost } from './candidates.js';
import { accessOf, seesRequest, visibleRequest } from './recruitment.js';

// Résumés that arrive on Jobinja. The portal never signs in there: HR's own browser, signed in to both, runs the
// extension of public/jobinja-extension, which reads the applicants of the open ad and sends them here one by one
// with HR's portal session. Every applicant is remembered, so the next press sends only the new ones.

export const jobinjaRouter = Router();

jobinjaRouter.use(
  '/recruitment/jobinja',
  route(async (req, _res, next) => {
    const viewer = currentUser(req);
    if (!featureVisible(await featureConfig(), 'recruitment', viewer)) throw new HttpError(404, 'مسیر یافت نشد.');
    requireHandler(viewer);
    next();
  }),
);

/** The extension's files: in public/, which the build copies to dist/. */
const extensionDir = () => path.resolve(config.isProduction ? 'dist' : 'public', 'jobinja-extension');
const TEXT_FILES = ['background.js', 'panel.js', 'read.js', 'popup.html', 'popup.js'];

function extensionManifest() {
  return JSON.parse(fs.readFileSync(path.join(extensionDir(), 'manifest.json'), 'utf8')) as { version: string; host_permissions: string[] };
}

/**
 * The extension, made for this portal: the address it was fetched from is written into it, and is the only
 * address besides Jobinja's it may reach. The address is taken from the request itself, never from the link,
 * so nobody can hand HR a link whose extension sends the résumés elsewhere.
 */
jobinjaRouter.get(
  '/recruitment/jobinja/extension.zip',
  route(async (req, res) => {
    const host = req.get('host') ?? '';
    if (!/^[A-Za-z0-9.-]+(:\d{1,5})?$/.test(host)) throw new HttpError(400, 'آدرس پرتال شناخته نشد.');
    // Behind a proxy the server may not know that the page came over https; the page says so.
    const portal = `${req.secure || req.query.https === '1' ? 'https' : 'http'}://${host}`;
    const manifest = extensionManifest();
    manifest.host_permissions = [...manifest.host_permissions, `${portal}/*`];
    const dir = 'roya-jobinja';
    const archive = zip([
      [`${dir}/manifest.json`, `${JSON.stringify(manifest, null, 2)}\n`],
      [`${dir}/portal.js`, `self.ROYA_PORTAL = ${JSON.stringify(portal)};\n`],
      ...TEXT_FILES.map((name): [string, string] => [`${dir}/${name}`, fs.readFileSync(path.join(extensionDir(), name), 'utf8')]),
    ]);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Disposition', `attachment; filename="${dir}-${manifest.version}.zip"`);
    res.send(archive);
  }),
);

/** An ad's or applicant's id in Jobinja's addresses. */
const jobinjaId = z.string().trim().regex(/^[A-Za-z0-9_-]{1,64}$/, 'این صفحهٔ جابینجا شناخته نشد.');

/** What the extension needs on the page of an ad: the open requests, and which applicants are here already. */
jobinjaRouter.get(
  '/recruitment/jobinja/state',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const post = parse(jobinjaId, req.query.post);
    const access = await accessOf(viewer);
    const [open, sent] = await Promise.all([
      db.select().from(staffingRequests).where(eq(staffingRequests.status, 'approved')).orderBy(desc(staffingRequests.createdAt)),
      db
        .select({ applicantId: jobinjaImports.applicantId, requestId: applications.requestId })
        .from(jobinjaImports)
        .innerJoin(applications, eq(applications.id, jobinjaImports.applicationId))
        .where(eq(jobinjaImports.post, post))
        .orderBy(desc(jobinjaImports.createdAt)),
    ]);
    const requests = open.filter((r) => seesRequest(access, r)).map((r) => ({ id: r.id, number: r.number, jobTitle: r.jobTitle, department: r.department }));
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({
      user: fullName(viewer),
      version: extensionManifest().version,
      requests,
      sent: sent.map((s) => s.applicantId),
      /** The request this ad's last résumé went to, offered first the next time. */
      lastRequestId: requests.find((r) => r.id === sent[0]?.requestId)?.id ?? null,
    });
  }),
);

const applicantSchema = z.object({
  requestId: z.string().min(1).max(100),
  post: jobinjaId,
  applicantId: jobinjaId,
  fullName: z.string().trim().max(500).default(''),
  mobile: z.string().max(200).default(''),
  email: z.string().trim().toLowerCase().max(500).default(''),
  profile: z.string().max(20_000).default(''),
});

/** Applicants being saved now, so two open pages never add the same person twice. */
const saving = new Set<string>();

/** One applicant, with their résumé file if they sent one. */
jobinjaRouter.post(
  '/recruitment/jobinja/applicants',
  checkRoom,
  receiveFiles,
  route(async (req, res) => {
    const viewer = currentUser(req);
    const input = parse(applicantSchema, req.body);
    const access = await accessOf(viewer);
    const r = await visibleRequest(access, input.requestId);
    requireOpenPost(r);

    const key = `${input.post}/${input.applicantId}`;
    if (saving.has(key)) throw new HttpError(409, 'این متقاضی همین حالا در حال ثبت است.');
    saving.add(key);
    try {
      const [before] = await db
        .select({ applicationId: jobinjaImports.applicationId })
        .from(jobinjaImports)
        .where(and(eq(jobinjaImports.post, input.post), eq(jobinjaImports.applicantId, input.applicantId)));
      if (before) {
        res.json({ result: 'already', applicationId: before.applicationId });
        return;
      }

      const file = (req.files as Express.Multer.File[] | undefined)?.[0];
      const name = file ? fileName(file) : '';
      const mimeType = file ? sniff(file.buffer, name) : null;
      if (file && (!mimeType || !(mimeType in CANDIDATE_FILE_TYPES))) throw new HttpError(400, 'فایل رزومه خوانده نشد؛ فقط PDF، Word و عکس JPG یا PNG پذیرفته می‌شود.');

      // Contact details Jobinja shows in a form the portal does not know are read from the résumé instead.
      const mobile = normalizeMobile(input.mobile);
      const contacts = {
        mobile: /^0\d{10}$/.test(mobile) && mobile.length <= MOBILE_MAX ? mobile : '',
        email: input.email.length <= EMAIL_MAX && z.string().email().safeParse(input.email).success ? input.email : '',
      };
      if (file && mimeType && (!contacts.mobile || !contacts.email)) {
        const inFile = await contactsOf(file.buffer, mimeType, name);
        contacts.mobile ||= inFile.mobile;
        contacts.email ||= inFile.email;
      }
      const added = await addApplication(viewer, r, { fullName: input.fullName.slice(0, NAME_MAX) || 'متقاضی بی‌نام', ...contacts, source: JOBINJA_SOURCE });
      if (file && mimeType) await storeFile(viewer.id, added.candidate.id, 'resume', name, mimeType, file.buffer);
      else if (input.profile.trim()) {
        await addEvent(added.application.id, viewer, 'note', { comment: withoutContacts(input.profile.trim()).slice(0, JOBINJA_PROFILE_MAX), value: JOBINJA_PROFILE });
      }
      await db.insert(jobinjaImports).values({ post: input.post, applicantId: input.applicantId, applicationId: added.application.id }).onConflictDoNothing();
      broadcastChange('recruitment');
      res.status(201).json({ result: added.duplicate ? 'duplicate' : added.existing ? 'existing' : 'added', applicationId: added.application.id });
    } finally {
      saving.delete(key);
    }
  }),
);
