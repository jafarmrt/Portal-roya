import { and, eq, inArray } from 'drizzle-orm';
import { toPersianDigits } from '../shared/jalali.js';
import { REVIEWABLE, type ReviewerRole } from '../shared/probation.js';
import type { RecruitmentSettings } from '../shared/recruitment.js';
import { db } from './db/index.js';
import { applications, departmentPages, onboardingPlans, probationReviews, recruitmentEvents } from './db/schema.js';
import { approvedPlan } from './hiringPlan.js';
import { createNotifications } from './notify.js';

// Phase 4: who reviews a new colleague's probation, and opening the review. Kept apart from the routes so
// the onboarding reminders, the summary and the review routes can all use it without importing each other.

type PlanRow = typeof onboardingPlans.$inferSelect;

/** The reviewers of each role: F-HR-005's manager, deputy and HR manager, and F-HR-011's evaluators. */
export async function reviewersOf(p: PlanRow, settings: RecruitmentSettings): Promise<Partial<Record<ReviewerRole, string[]>>> {
  const [page] = await db.select({ headId: departmentPages.headId }).from(departmentPages).where(eq(departmentPages.department, p.department));
  const manager = p.ownerId ?? page?.headId ?? null;
  const deputy = settings.deputies.find((d) => d.departments.includes(p.department))?.personId ?? null;
  let technical: string | null = null;
  let psych: string | null = null;
  if (p.applicationId) {
    const [row] = await db.select({ requestId: applications.requestId }).from(applications).where(eq(applications.id, p.applicationId));
    const hiring = row ? await approvedPlan(row.requestId) : null;
    technical = hiring?.data.technicalEvaluatorId ?? null;
    psych = p.grade === 1 ? (hiring?.data.psychEvaluatorId ?? null) : null;
  }
  const roles: Partial<Record<ReviewerRole, string[]>> = {};
  if (manager) roles.manager = [manager];
  if (deputy && deputy !== manager) roles.deputy = [deputy];
  if (settings.hrApproverIds.length > 0) roles.hr = settings.hrApproverIds;
  if (technical && technical !== manager) roles.technical = [technical];
  if (psych) roles.psych = [psych];
  return roles;
}

export const reviewerIds = (roles: Partial<Record<ReviewerRole, string[]>>) => [...new Set(Object.values(roles).flat())];

/** Opens the review of the plan's current round and tells the reviewers; false if it was already open. */
export async function openReview(p: PlanRow, settings: RecruitmentSettings, now = new Date(), actor?: { id: string; name: string; position: string }) {
  const [opened] = await db
    .update(onboardingPlans)
    .set({ reviewStatus: 'open', reviewOpenedAt: now, updatedAt: now })
    .where(and(eq(onboardingPlans.id, p.id), eq(onboardingPlans.reviewStatus, 'none')))
    .returning();
  if (!opened) return false;
  await db.insert(recruitmentEvents).values({ recordType: 'onboarding', recordId: p.id, action: 'review_opened', actorId: actor?.id ?? null, actorName: actor?.name ?? 'پرتال', actorPosition: actor?.position ?? '' });
  const roles = await reviewersOf(p, settings);
  await createNotifications(
    reviewerIds(roles),
    {
      title: `ارزیابی پایان دورهٔ آزمایشی ${p.personName.slice(0, 40)}`,
      message: `دورهٔ آزمایشی ${toPersianDigits(p.probationEnd)} تمام می‌شود. فرم ارزیابی (F-HR-005) را پر کنید.`,
      type: 'recruitment',
      linkTab: 'recruitment',
      linkId: `onboarding-${p.id}`,
    },
    { email: true },
  );
  return true;
}

/** The roles this person reviews in a plan. */
export const rolesOf = (roles: Partial<Record<ReviewerRole, string[]>>, viewerId: string) =>
  (Object.entries(roles) as [ReviewerRole, string[]][]).filter(([, ids]) => ids.includes(viewerId)).map(([role]) => role);

/**
 * The probation reviews this person takes part in (open or with the CEO), and how many wait on them: a
 * review of theirs not yet written, or the CEO's decision.
 */
export async function reviewsFor(viewerId: string, settings: RecruitmentSettings) {
  const plans = await db
    .select()
    .from(onboardingPlans)
    .where(and(inArray(onboardingPlans.status, REVIEWABLE), eq(onboardingPlans.renewal, false), inArray(onboardingPlans.reviewStatus, ['open', 'ceo'])));
  const ceo = settings.finalApproverIds.includes(viewerId);
  const planIds: string[] = [];
  let waiting = 0;
  for (const p of plans) {
    if (p.reviewStatus === 'ceo' && ceo) {
      planIds.push(p.id);
      waiting++;
      continue;
    }
    const mine = rolesOf(await reviewersOf(p, settings), viewerId);
    if (mine.length === 0) continue;
    planIds.push(p.id);
    if (p.reviewStatus !== 'open') continue;
    const written = await db
      .select({ role: probationReviews.role })
      .from(probationReviews)
      .where(and(eq(probationReviews.planId, p.id), eq(probationReviews.round, p.reviewRound)));
    if (mine.some((r) => !written.some((w) => w.role === r))) waiting++;
  }
  return { planIds, waiting };
}
