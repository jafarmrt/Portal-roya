import { and, asc, eq } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { toPersianDigits } from '../../shared/jalali.js';
import { probationEndOf } from '../../shared/onboarding.js';
import {
  CONTRACT_TYPES,
  type ContractType,
  extensionRoom,
  type Outcome,
  outcomeLabel,
  OUTCOMES,
  REQUIRED_ROLES,
  REVIEW_CRITERIA,
  REVIEW_FORM,
  REVIEW_TEXT_MAX,
  REVIEWABLE,
  reviewerLabel,
  type ReviewerRole,
  REVIEWER_ROLES,
  type Score,
  SCORES,
  WORK_TEXT_MAX,
} from '../../shared/probation.js';
import type { SessionUser } from '../auth.js';
import { db } from '../db/index.js';
import { onboardingPlans, probationDecisions, probationReviews } from '../db/schema.js';
import { broadcastChange } from '../events.js';
import { currentUser, HttpError, newId, parse, route } from '../http.js';
import { createNotifications } from '../notify.js';
import { standingNote, withStanding } from '../processEngine.js';
import { openReview, reviewersOf, rolesOf, standsInFor } from '../probationOpen.js';
import { waitsOn } from '../recruitmentWaiting.js';
import { fullName } from '../serializers.js';
import { handles } from './candidates.js';
import { addOnboardingEvent } from './onboarding.js';
import { type Access, accessOf, activePeople, namedWaiting, person, placeOf, shorten, signedAs, signs } from './recruitment.js';

// «جذب و استخدام», phase 4: the probation review (F-HR-005) of a new colleague, on their onboarding plan.
// The reviewers score and recommend; HR sends the results to the CEO; the CEO decides. An extension never
// takes the probation past the legal ceiling (three months in all). The colleague never reads it.

export const probationRouter = Router();

type PlanRow = typeof onboardingPlans.$inferSelect;

const isCeo = (access: Access) => access.settings.finalApproverIds.includes(access.viewer.id);
/** The CEO's decision is theirs, or their substitute's; never the colleague's own as a substitute. */
const decides = (access: Access, p: PlanRow) => isCeo(access) || (p.employeeId !== access.viewer.id && signs(access, access.settings.finalApproverIds));
const isHrManager = (access: Access) => access.settings.hrApproverIds.includes(access.viewer.id);
/** HR (and the CEO) read every review; a reviewer reads their own. */
const readsAll = (access: Access) => handles(access.viewer) || isCeo(access) || isHrManager(access);

async function planWithRoles(access: Access, id: string) {
  const [p] = await db.select().from(onboardingPlans).where(eq(onboardingPlans.id, id));
  if (!p || p.renewal) throw new HttpError(404, 'این ارزیابی پیدا نشد.');
  const roles = await reviewersOf(p, access.settings);
  const mine = rolesOf(access.engine, p, roles, access.viewer.id);
  // Whoever decides in the CEO's place reads the reviews while the decision waits on them.
  const covers = !readsAll(access) && p.reviewStatus === 'ceo' && decides(access, p);
  if (!readsAll(access) && !covers && (mine.length === 0 || p.reviewStatus === 'none')) throw new HttpError(404, 'این ارزیابی پیدا نشد.');
  return { p, roles, mine, covers };
}

/** The review of a plan's current round, as this person may read it, with the past rounds' decisions. */
probationRouter.get(
  '/recruitment/onboarding/:id/review',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const access = await accessOf(viewer);
    const { p, roles, mine, covers } = await planWithRoles(access, req.params.id);
    const all = readsAll(access) || covers;
    const reviews = await db
      .select()
      .from(probationReviews)
      .where(and(eq(probationReviews.planId, p.id), eq(probationReviews.round, p.reviewRound)));
    const decisions = await db.select().from(probationDecisions).where(eq(probationDecisions.planId, p.id)).orderBy(asc(probationDecisions.round));
    const people = await activePeople();
    const open = p.reviewStatus === 'open';
    const present = REVIEWER_ROLES.filter((r) => roles[r.id]?.length);
    const missing = REQUIRED_ROLES.filter((r) => roles[r] && !reviews.some((x) => x.role === r));
    res.json({
      status: p.reviewStatus,
      round: p.reviewRound,
      probationMonths: p.probationMonths,
      extendedMonths: p.extendedMonths,
      probationEnd: p.probationEnd,
      extensionRoom: extensionRoom(p.probationMonths, p.extendedMonths),
      form: REVIEW_FORM,
      roles: present
        .filter((r) => all || mine.includes(r.id))
        .map((r) => {
          const written = reviews.find((x) => x.role === r.id);
          // The psychologist's opinion is for the CEO and HR's manager, not for a substitute.
          const closed = covers && r.id === 'psych' && !mine.includes(r.id);
          const review = closed ? undefined : written;
          return {
            role: r.id,
            people: standsInFor(r.id) && open && !written ? namedWaiting(access, people, roles[r.id] ?? []).filter((x) => x.id !== p.employeeId || !x.for) : (roles[r.id] ?? []).map((id) => person(people, id)).filter(Boolean),
            hidden: closed && Boolean(written),
            inPlaceOf: mine.includes(r.id) ? placeOf(access, people, roles[r.id] ?? []) : '',
            mine: mine.includes(r.id),
            canWrite: open && mine.includes(r.id),
            review: review
              ? {
                  scores: review.scores,
                  workRelated: review.workRelated,
                  workUnrelated: review.workUnrelated,
                  recommendation: review.recommendation,
                  comment: review.comment,
                  reviewerName: review.reviewerName,
                  at: review.updatedAt.toISOString(),
                }
              : null,
          };
        }),
      missing: all ? missing : [],
      decisions: all
        ? decisions.map((d) => ({
            round: d.round,
            outcome: d.outcome,
            extendMonths: d.extendMonths,
            contractType: d.contractType,
            contractMonths: d.contractMonths,
            comment: d.comment,
            decidedByName: d.decidedByName,
            at: d.createdAt.toISOString(),
          }))
        : [],
      decidesInPlaceOf: placeOf(access, people, access.settings.finalApproverIds),
      can: {
        open: handles(viewer) && p.reviewStatus === 'none' && REVIEWABLE.includes(p.status),
        send: handles(viewer) && open && missing.length === 0,
        decide: p.reviewStatus === 'ceo' && decides(access, p),
        reopen: handles(viewer) && p.reviewStatus === 'ceo',
      },
    });
  }),
);

/** HR opens the review before the reminder does (a probation ended early, a late hire record). */
probationRouter.post(
  '/recruitment/onboarding/:id/review/open',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const access = await accessOf(viewer);
    if (!handles(viewer)) throw new HttpError(403, 'ارزیابی را منابع انسانی شروع می‌کند.');
    const { p } = await planWithRoles(access, req.params.id);
    if (!REVIEWABLE.includes(p.status)) throw new HttpError(409, 'برنامهٔ این همکار در جریان نیست.');
    if (!(await openReview(p, access.settings, access.engine, new Date(), { id: viewer.id, name: fullName(viewer), position: viewer.position }))) throw new HttpError(409, 'ارزیابی این دوره قبلاً شروع شده است.');
    broadcastChange('recruitment');
    res.json({ ok: true });
  }),
);

const reviewSchema = z.object({
  scores: z.record(z.string(), z.enum(SCORES.map((s) => s.id) as [Score, ...Score[]])),
  workRelated: z.string().trim().max(WORK_TEXT_MAX).optional().default(''),
  workUnrelated: z.string().trim().max(WORK_TEXT_MAX).optional().default(''),
  recommendation: z.enum(OUTCOMES.map((o) => o.id) as [Outcome, ...Outcome[]]),
  comment: z.string().trim().max(REVIEW_TEXT_MAX).optional().default(''),
});

/** A reviewer writes (or corrects) their review while the review is open. */
probationRouter.put(
  '/recruitment/onboarding/:id/review/:role',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const access = await accessOf(viewer);
    const { p, roles, mine } = await planWithRoles(access, req.params.id);
    const role = req.params.role as ReviewerRole;
    if (!REVIEWER_ROLES.some((r) => r.id === role) || !mine.includes(role)) throw new HttpError(403, 'این بخش از ارزیابی با شما نیست.');
    if (p.reviewStatus !== 'open') throw new HttpError(409, 'ارزیابی باز نیست.');
    const input = parse(reviewSchema, req.body);
    const known = new Set(REVIEW_CRITERIA.map((c) => c.id));
    const scores = Object.fromEntries(Object.entries(input.scores).filter(([k]) => known.has(k)));
    if (Object.keys(scores).length === 0) throw new HttpError(400, 'دست‌کم یک معیار را امتیاز دهید.');
    const now = new Date();
    const note = standingNote(access.engine, viewer.id, roles[role] ?? []);
    const values = { scores, workRelated: input.workRelated, workUnrelated: input.workUnrelated, recommendation: input.recommendation, comment: input.comment, reviewerId: viewer.id, reviewerName: signedAs(viewer, note), updatedAt: now };
    await db
      .insert(probationReviews)
      .values({ id: newId('preview'), planId: p.id, round: p.reviewRound, role, ...values })
      .onConflictDoUpdate({ target: [probationReviews.planId, probationReviews.round, probationReviews.role], set: values });
    await addOnboardingEvent(p.id, viewer, 'review_written', withStanding(note, reviewerLabel(role)));
    broadcastChange('recruitment');
    res.json({ ok: true });
  }),
);

/** HR sends the results to the CEO, once the unit's manager and the HR manager have written theirs. */
probationRouter.post(
  '/recruitment/onboarding/:id/review/send',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const access = await accessOf(viewer);
    if (!handles(viewer)) throw new HttpError(403, 'نتیجهٔ ارزیابی را منابع انسانی برای مدیرعامل می‌فرستد.');
    const { p, roles } = await planWithRoles(access, req.params.id);
    if (p.reviewStatus !== 'open') throw new HttpError(409, 'ارزیابی باز نیست.');
    const reviews = await db.select({ role: probationReviews.role }).from(probationReviews).where(and(eq(probationReviews.planId, p.id), eq(probationReviews.round, p.reviewRound)));
    const missing = REQUIRED_ROLES.filter((r) => roles[r] && !reviews.some((x) => x.role === r));
    if (missing.length > 0) throw new HttpError(409, `ارزیابی ${missing.map(reviewerLabel).join(' و ')} هنوز ثبت نشده است.`);
    if (access.settings.finalApproverIds.length === 0) throw new HttpError(409, 'مدیرعامل یا قائم‌مقام در «تنظیمات جذب» تعیین نشده است.');
    const [moved] = await db
      .update(onboardingPlans)
      .set({ reviewStatus: 'ceo', updatedAt: new Date() })
      .where(and(eq(onboardingPlans.id, p.id), eq(onboardingPlans.reviewStatus, 'open')))
      .returning();
    if (!moved) throw new HttpError(409, 'وضعیت ارزیابی همین حالا عوض شد.');
    await addOnboardingEvent(p.id, viewer, 'review_sent');
    await createNotifications(
      waitsOn(access.engine, { holders: access.settings.finalApproverIds, personal: false, about: p.employeeId }).filter((id) => id !== viewer.id),
      {
        title: `تصمیم پایان دورهٔ آزمایشی ${shorten(p.personName, 40)}`,
        message: `${p.jobTitle} (${p.department})، پایان دوره ${toPersianDigits(p.probationEnd)}. نتیجهٔ ارزیابی‌ها منتظر تصمیم شماست.`,
        type: 'recruitment',
        linkTab: 'recruitment',
        linkId: `onboarding-${p.id}`,
      },
      { email: true },
    );
    broadcastChange('recruitment');
    res.json({ ok: true });
  }),
);

/** HR takes the results back from the CEO to complete a review. */
probationRouter.post(
  '/recruitment/onboarding/:id/review/reopen',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const access = await accessOf(viewer);
    if (!handles(viewer)) throw new HttpError(403, 'این کار با منابع انسانی است.');
    const { p } = await planWithRoles(access, req.params.id);
    const [moved] = await db
      .update(onboardingPlans)
      .set({ reviewStatus: 'open', updatedAt: new Date() })
      .where(and(eq(onboardingPlans.id, p.id), eq(onboardingPlans.reviewStatus, 'ceo')))
      .returning();
    if (!moved) throw new HttpError(409, 'ارزیابی نزد مدیرعامل نیست.');
    await addOnboardingEvent(p.id, viewer, 'review_reopened');
    broadcastChange('recruitment');
    res.json({ ok: true });
  }),
);

const decisionSchema = z.object({
  outcome: z.enum(OUTCOMES.map((o) => o.id) as [Outcome, ...Outcome[]]),
  extendMonths: z.number().int().min(1).optional(),
  contractType: z.enum(CONTRACT_TYPES.map((c) => c.id) as [ContractType, ...ContractType[]]).optional(),
  contractMonths: z.number().int().min(1).max(120).optional(),
  comment: z.string().trim().max(REVIEW_TEXT_MAX).optional().default(''),
});

/**
 * The CEO's decision. Hire or end closes the onboarding plan; an extension moves the end of the probation
 * and starts a new round, reviewed again a week before the new end.
 */
probationRouter.post(
  '/recruitment/onboarding/:id/review/decision',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const access = await accessOf(viewer);
    const refused = 'دربارهٔ پایان دورهٔ آزمایشی مدیرعامل یا قائم‌مقام تصمیم می‌گیرد.';
    if (!signs(access, access.settings.finalApproverIds)) throw new HttpError(403, refused);
    const { p } = await planWithRoles(access, req.params.id);
    if (!decides(access, p)) throw new HttpError(403, refused);
    const note = standingNote(access.engine, viewer.id, access.settings.finalApproverIds);
    if (p.reviewStatus !== 'ceo') throw new HttpError(409, 'ارزیابی این همکار منتظر تصمیم نیست.');
    const input = parse(decisionSchema, req.body);
    const room = extensionRoom(p.probationMonths, p.extendedMonths);
    if (input.outcome === 'extend') {
      if (!input.extendMonths) throw new HttpError(400, 'مدت تمدید را تعیین کنید.');
      if (input.extendMonths > room) {
        throw new HttpError(
          400,
          room === 0
            ? 'دورهٔ آزمایشی به سقف سه ماه رسیده و تمدید نمی‌شود.'
            : `دورهٔ آزمایشی در مجموع از سه ماه بیشتر نمی‌شود؛ حداکثر ${room.toLocaleString('fa-IR')} ماه دیگر.`,
        );
      }
    }
    if (input.outcome === 'hire' && !input.contractType) throw new HttpError(400, 'نوع قرارداد را تعیین کنید.');
    if (input.outcome === 'end' && !input.comment) throw new HttpError(400, 'علت پایان همکاری را بنویسید.');
    const now = new Date();
    await db.transaction(async (tx) => {
      const extended = input.outcome === 'extend' ? p.extendedMonths + input.extendMonths! : p.extendedMonths;
      const [moved] = await tx
        .update(onboardingPlans)
        .set(
          input.outcome === 'extend'
            ? {
                reviewStatus: 'none',
                reviewRound: p.reviewRound + 1,
                extendedMonths: extended,
                probationEnd: probationEndOf(p.startDate, p.probationMonths + extended),
                endReminderAt: null,
                reviewOpenedAt: null,
                updatedAt: now,
              }
            : { reviewStatus: 'decided', status: 'done', updatedAt: now },
        )
        .where(and(eq(onboardingPlans.id, p.id), eq(onboardingPlans.reviewStatus, 'ceo')))
        .returning();
      if (!moved) throw new HttpError(409, 'وضعیت ارزیابی همین حالا عوض شد.');
      await tx.insert(probationDecisions).values({
        id: newId('pdecision'),
        planId: p.id,
        round: p.reviewRound,
        outcome: input.outcome,
        extendMonths: input.outcome === 'extend' ? input.extendMonths! : null,
        contractType: input.outcome === 'hire' ? input.contractType! : null,
        contractMonths: input.outcome === 'hire' && input.contractType === 'temporary' ? (input.contractMonths ?? null) : null,
        comment: input.comment,
        decidedById: viewer.id,
        decidedByName: signedAs(viewer, note),
      });
    });
    const summary =
      input.outcome === 'extend'
        ? `تمدید ${input.extendMonths!.toLocaleString('fa-IR')} ماه، تا ${toPersianDigits(probationEndOf(p.startDate, p.probationMonths + p.extendedMonths + input.extendMonths!))}`
        : outcomeLabel(input.outcome) + (input.contractType ? ` (${CONTRACT_TYPES.find((c) => c.id === input.contractType)?.label})` : '');
    await addOnboardingEvent(p.id, viewer, 'review_decided', withStanding(note, [summary, input.comment].filter(Boolean).join('، ')));
    await tellOutcome(p, viewer, access, summary);
    broadcastChange('recruitment');
    res.json({ ok: true });
  }),
);

/** HR and the unit's manager hear the decision; the colleague hears it from them, not from the portal. */
async function tellOutcome(p: PlanRow, actor: SessionUser, access: Access, summary: string) {
  const roles = await reviewersOf(p, access.settings);
  const to = [...new Set([...access.settings.hrApproverIds, p.followUpId, ...(roles.manager ?? [])].filter((id): id is string => Boolean(id) && id !== actor.id))];
  await createNotifications(
    to,
    { title: `پایان دورهٔ آزمایشی ${shorten(p.personName, 40)}: تصمیم مدیرعامل`, message: summary, type: 'recruitment', linkTab: 'recruitment', linkId: `onboarding-${p.id}` },
    { email: true },
  );
}
