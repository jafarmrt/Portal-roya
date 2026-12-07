import { createHash, randomBytes } from 'crypto';
import { and, desc, eq, isNotNull, ne } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { toJalali } from '../../shared/jalali.js';
import { applyPath, emptyGeneral, emptyPrivate, LINK_DAYS_MAX, RESUME_FORM, type ResumeGeneral, type ResumePrivate } from '../../shared/orgResume.js';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { applications, candidateLinks, candidateProfiles } from '../db/schema.js';
import { broadcastChange } from '../events.js';
import { currentUser, HttpError, newId, parse, route } from '../http.js';
import { isMailEnabled, sendMail } from '../mailer.js';
import { resumeSchema } from '../orgResumeSchema.js';
import { addEvent, handles, requireHandler, visibleApplications } from './candidates.js';
import { type Access, accessOf, shorten } from './recruitment.js';

// «جذب و استخدام», phase 2-ب: the organizational resume (F-HR-017) of a candidate, as HR enters it or
// reads what the candidate sent, and the candidate's one-time personal link. The private part
// (identity, family, money, health, criminal record, references, pay) is only for HR and the CEO.

export const profilesRouter = Router();

/** The private part of the resume, like the contact details, is for those who see every post. */
export const seesPrivate = (access: Access) => access.seesAll;

/** A link's token: 32 random bytes; only its SHA-256 is stored. */
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** The jobs as the unit reads them, and the private part with each job's pay and reference. */
export function splitForViewer(general: ResumeGeneral, priv: ResumePrivate, access: Access) {
  return { general, private: seesPrivate(access) ? priv : null };
}

async function candidateFor(access: Access, candidateId: string) {
  const rows = await visibleApplications(access, eq(applications.candidateId, candidateId));
  if (rows.length === 0) throw new HttpError(404, 'این متقاضی پیدا نشد.');
  return rows[0].c;
}

/** The resume of a candidate: what this viewer may read of it, and whether they may edit it. */
profilesRouter.get(
  '/recruitment/candidates/:id/profile',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const access = await accessOf(viewer);
    const c = await candidateFor(access, req.params.id);
    const [profile] = await db.select().from(candidateProfiles).where(eq(candidateProfiles.candidateId, c.id));
    const handler = handles(viewer);
    const links = handler
      ? await db.select().from(candidateLinks).where(eq(candidateLinks.candidateId, c.id)).orderBy(desc(candidateLinks.createdAt))
      : [];
    const now = Date.now();
    res.json({
      exists: Boolean(profile),
      ...splitForViewer(profile?.general ?? emptyGeneral(), profile?.private ?? emptyPrivate(), access),
      consentAt: profile?.consentAt?.toISOString() ?? null,
      submittedAt: profile?.submittedAt?.toISOString() ?? null,
      formCode: profile?.formCode ?? RESUME_FORM.code,
      formRevision: profile?.formRevision ?? RESUME_FORM.revision,
      updatedAt: profile?.updatedAt.toISOString() ?? null,
      links: links.map((l) => ({
        id: l.id,
        status: l.status === 'active' && l.expiresAt.getTime() <= now ? 'expired' : l.status,
        expiresAt: l.expiresAt.toISOString(),
        lastOpenedAt: l.lastOpenedAt?.toISOString() ?? null,
        submittedAt: l.submittedAt?.toISOString() ?? null,
        createdAt: l.createdAt.toISOString(),
      })),
      can: { edit: handler && !c.purgedAt, link: handler && !c.purgedAt, private: seesPrivate(access) },
    });
  }),
);

/** HR enters or corrects the resume (from the paper form, or after a call with the candidate). */
profilesRouter.put(
  '/recruitment/candidates/:id/profile',
  route(async (req, res) => {
    const viewer = currentUser(req);
    requireHandler(viewer);
    const access = await accessOf(viewer);
    const c = await candidateFor(access, req.params.id);
    if (c.purgedAt) throw new HttpError(409, 'اطلاعات این متقاضی پاک شده است.');
    const input = parse(resumeSchema, req.body);
    const now = new Date();
    // Someone who may not read the private part cannot change it either; it stays as it was.
    const [existing] = await db.select({ private: candidateProfiles.private }).from(candidateProfiles).where(eq(candidateProfiles.candidateId, c.id));
    const priv = seesPrivate(access) ? input.private : (existing?.private ?? emptyPrivate());
    await db
      .insert(candidateProfiles)
      .values({ candidateId: c.id, general: input.general, private: priv, formCode: RESUME_FORM.code, formRevision: RESUME_FORM.revision, updatedById: viewer.id, updatedAt: now })
      .onConflictDoUpdate({ target: candidateProfiles.candidateId, set: { general: input.general, private: priv, updatedById: viewer.id, updatedAt: now } });
    broadcastChange('recruitment');
    res.json({ ok: true, updatedAt: now.toISOString() });
  }),
);

const linkSchema = z.object({
  days: z.number().int().min(1).max(LINK_DAYS_MAX).optional(),
  email: z.boolean().optional().default(false),
});

/** Where the candidate opens the link: the portal's internet address if set, otherwise its office one. */
export async function linkBase(publicUrl: string) {
  return (publicUrl || config.appUrl).replace(/\/+$/, '');
}

/**
 * A new personal link for the candidate of this application; any link they still had stops working. The
 * link itself is shown once, to copy and send by SMS or WhatsApp, or e-mailed when asked and possible.
 */
profilesRouter.post(
  '/recruitment/applications/:id/link',
  route(async (req, res) => {
    const viewer = currentUser(req);
    requireHandler(viewer);
    const access = await accessOf(viewer);
    const input = parse(linkSchema, req.body ?? {});
    const [row] = await visibleApplications(access, eq(applications.id, req.params.id));
    if (!row) throw new HttpError(404, 'این متقاضی پیدا نشد.');
    const { a, c, r } = row;
    if (c.purgedAt) throw new HttpError(409, 'اطلاعات این متقاضی پاک شده است.');
    if (r.status !== 'approved' || a.status === 'rejected' || a.status === 'withdrawn') throw new HttpError(409, 'برای این پرونده لینک تازه ساخته نمی‌شود.');
    const now = new Date();
    // What they typed through an older link that was never sent comes along, so a link that ran out
    // costs them nothing; the old links stop working and keep no copy.
    const [previous] = await db
      .select({ draft: candidateLinks.draft })
      .from(candidateLinks)
      .where(and(eq(candidateLinks.candidateId, c.id), ne(candidateLinks.status, 'submitted'), isNotNull(candidateLinks.draft)))
      .orderBy(desc(candidateLinks.createdAt))
      .limit(1);
    await db
      .update(candidateLinks)
      .set({ status: 'revoked', draft: null })
      .where(and(eq(candidateLinks.candidateId, c.id), ne(candidateLinks.status, 'submitted')));
    const token = randomBytes(32).toString('base64url');
    const days = input.days ?? access.settings.linkDays;
    const expiresAt = new Date(now.getTime() + days * 86_400_000);
    const [link] = await db
      .insert(candidateLinks)
      .values({ id: newId('clink'), candidateId: c.id, applicationId: a.id, tokenHash: hashToken(token), expiresAt, draft: previous?.draft ?? null, createdById: viewer.id })
      .returning();
    const url = `${await linkBase(access.settings.publicUrl)}${applyPath(token)}`;
    await addEvent(a.id, viewer, 'link_sent', { comment: `اعتبار تا ${toJalali(expiresAt)}` });
    let emailed = false;
    if (input.email && c.email && isMailEnabled()) {
      await sendMail(
        [c.email],
        `فرم رزومهٔ سازمانی، ${shorten(r.jobTitle, 60)}`,
        `${c.fullName} عزیز، سلام.\nبرای ادامهٔ بررسی درخواست شما برای «${r.jobTitle}»، لطفاً فرم رزومهٔ سازمانی را از این لینک پر کنید. لینک فقط برای شماست و تا ${toJalali(expiresAt)} اعتبار دارد:\n${url}\n\nمنابع انسانی`,
        url,
        'تکمیل فرم رزومه',
      );
      emailed = true;
    }
    broadcastChange('recruitment');
    res.status(201).json({ id: link.id, url, expiresAt: expiresAt.toISOString(), emailed, mailEnabled: isMailEnabled(), publicUrlSet: Boolean(access.settings.publicUrl) });
  }),
);

/** HR stops a link before it is used (sent to a wrong number, the candidate withdrew, …). */
profilesRouter.post(
  '/recruitment/links/:id/revoke',
  route(async (req, res) => {
    const viewer = currentUser(req);
    requireHandler(viewer);
    const [link] = await db
      .update(candidateLinks)
      .set({ status: 'revoked', draft: null })
      .where(and(eq(candidateLinks.id, req.params.id), eq(candidateLinks.status, 'active')))
      .returning();
    if (!link) throw new HttpError(404, 'لینک فعالی با این مشخصات نیست.');
    if (link.applicationId) await addEvent(link.applicationId, viewer, 'link_revoked');
    broadcastChange('recruitment');
    res.json({ ok: true });
  }),
);
