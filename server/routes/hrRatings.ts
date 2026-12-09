import { and, desc, eq, gte, inArray, or } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { toJalali } from '../../shared/jalali.js';
import { HR_FORM_IDS } from '../../shared/hrServices.js';
import { RATABLE_STATUSES, RATING_COMMENT_MAX, RATING_WINDOW_DAYS, type RatingReport, type RatingScore, ratingOpen, tallyRatings } from '../../shared/hrRating.js';
import { db } from '../db/index.js';
import { hrRatings, hrRequests } from '../db/schema.js';
import { broadcastChange } from '../events.js';
import { HttpError, currentUser, parse, route } from '../http.js';
import { type Access, accessOf, visibleRequest } from './hr.js';

// The one-tap satisfaction rating of a closed request (shared/hrRating.ts), in place of F-HR-045. The
// person the request was for rates it once it ends; HR reads the ratings together, never by name.

export const hrRatingsRouter = Router();

type RequestRow = typeof hrRequests.$inferSelect;

/** Who rates a request: the person it was for, or whoever sent it when that person has no account. */
const raterOf = (access: Access, r: Pick<RequestRow, 'subjectId' | 'requesterId'>) =>
  r.subjectId && access.people.has(r.subjectId) ? r.subjectId : r.requesterId;

const canRate = (access: Access, r: RequestRow, now = new Date()) => raterOf(access, r) === access.viewer.id && ratingOpen(r.status, r.updatedAt, now);

/** This person's rating of a request, and whether they may give or change it now. */
hrRatingsRouter.get(
  '/hr/requests/:id/rating',
  route(async (req, res) => {
    const access = await accessOf(currentUser(req));
    const r = await visibleRequest(access, req.params.id);
    const mine = raterOf(access, r) === access.viewer.id;
    const [row] = mine ? await db.select().from(hrRatings).where(eq(hrRatings.requestId, r.id)) : [];
    res.json({ canRate: canRate(access, r), rating: row ? { score: row.score as RatingScore, comment: row.comment, at: row.updatedAt.toISOString() } : null });
  }),
);

hrRatingsRouter.put(
  '/hr/requests/:id/rating',
  route(async (req, res) => {
    const input = parse(
      z.object({
        score: z.number({ error: 'یکی از گزینه‌ها را انتخاب کنید.' }).int().min(1).max(5),
        comment: z.string().trim().max(RATING_COMMENT_MAX).optional().default(''),
      }),
      req.body,
    );
    const access = await accessOf(currentUser(req));
    const r = await visibleRequest(access, req.params.id);
    if (raterOf(access, r) !== access.viewer.id) throw new HttpError(403, 'این درخواست را کسی که برایش بوده امتیاز می‌دهد.');
    if (!RATABLE_STATUSES.includes(r.status)) throw new HttpError(400, 'امتیاز بعد از پایان کار درخواست داده می‌شود.');
    if (!canRate(access, r)) throw new HttpError(400, `امتیاز تا ${RATING_WINDOW_DAYS.toLocaleString('fa-IR')} روز بعد از پایان درخواست داده یا عوض می‌شود.`);
    const now = new Date();
    const [row] = await db
      .insert(hrRatings)
      .values({ requestId: r.id, raterId: access.viewer.id, form: r.form, score: input.score, comment: input.comment })
      .onConflictDoUpdate({ target: hrRatings.requestId, set: { score: input.score, comment: input.comment, raterId: access.viewer.id, updatedAt: now } })
      .returning();
    broadcastChange('hr');
    res.json({ canRate: true, rating: { score: row.score as RatingScore, comment: row.comment, at: row.updatedAt.toISOString() } });
  }),
);

/** The person's closed requests still waiting for their rating, and the scores they gave (for the cards). */
hrRatingsRouter.get(
  '/hr/ratings/mine',
  route(async (req, res) => {
    const access = await accessOf(currentUser(req));
    const me = access.viewer.id;
    const since = new Date(Date.now() - RATING_WINDOW_DAYS * 86_400_000);
    const closed = await db
      .select()
      .from(hrRequests)
      .where(and(or(eq(hrRequests.subjectId, me), eq(hrRequests.requesterId, me)), inArray(hrRequests.status, RATABLE_STATUSES)))
      .orderBy(desc(hrRequests.updatedAt))
      .limit(500);
    const mine = closed.filter((r) => raterOf(access, r) === me);
    const rated = mine.length ? await db.select().from(hrRatings).where(inArray(hrRatings.requestId, mine.map((r) => r.id))) : [];
    const scores = Object.fromEntries(rated.map((x) => [x.requestId, x.score]));
    res.json({
      scores,
      pending: mine.filter((r) => !(r.id in scores) && r.updatedAt >= since).map((r) => r.id),
    });
  }),
);

/** HR's report: how satisfied colleagues are, by form, and the latest comments, without names. */
hrRatingsRouter.get(
  '/hr/ratings',
  route(async (req, res) => {
    const access = await accessOf(currentUser(req));
    if (!access.seesAll) throw new HttpError(404, 'مسیر یافت نشد.');
    const months = Math.min(Math.max(Number(req.query.months) || 12, 1), 36);
    const since = new Date(Date.now() - months * 31 * 86_400_000);
    const rows = await db.select().from(hrRatings).where(gte(hrRatings.updatedAt, since)).orderBy(desc(hrRatings.updatedAt));
    const report: RatingReport = {
      total: tallyRatings(rows.map((r) => r.score)),
      byForm: HR_FORM_IDS.map((form) => ({ form, tally: tallyRatings(rows.filter((r) => r.form === form).map((r) => r.score)) })).filter((f) => f.tally.count > 0),
      comments: rows
        .filter((r) => r.comment)
        .slice(0, 30)
        .map((r) => ({ score: r.score as RatingScore, comment: r.comment, form: r.form, month: toJalali(r.updatedAt, 'jYYYY/jMM') })),
    };
    res.json({ ...report, months });
  }),
);
