import { and, eq, inArray } from 'drizzle-orm';
import { toPersianDigits } from '../shared/jalali.js';
import { REVIEWABLE, type ReviewerRole } from '../shared/probation.js';
import type { RecruitmentSettings } from '../shared/recruitment.js';
import { db } from './db/index.js';
import { applications, departmentPages, onboardingPlans, recruitmentEvents } from './db/schema.js';
import { approvedPlan } from './hiringPlan.js';
import { createNotifications } from './notify.js';
import { type Engine, signsFor, withSubstitutes } from './processEngine.js';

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

type Standing = Pick<Engine, 'people' | 'substitutes'>;
/** An evaluator named in the hiring plan gives their own opinion; the managers' reviews can be a substitute's. */
export const standsInFor = (role: string) => role !== 'technical' && role !== 'psych';

/** Everyone a review is with today, the managers' substitutes included; never the colleague themselves as one. */
export const reviewerIds = (engine: Standing, p: Pick<PlanRow, 'employeeId'>, roles: Partial<Record<ReviewerRole, string[]>>) => [
  ...new Set(Object.entries(roles).flatMap(([role, ids]) => (standsInFor(role) ? withSubstitutes(engine, ids).filter((id) => id !== p.employeeId || ids.includes(id)) : ids))),
];

/** Opens the review of the plan's current round and tells the reviewers; false if it was already open. */
export async function openReview(p: PlanRow, settings: RecruitmentSettings, engine: Standing, now = new Date(), actor?: { id: string; name: string; position: string }) {
  const [opened] = await db
    .update(onboardingPlans)
    .set({ reviewStatus: 'open', reviewOpenedAt: now, updatedAt: now })
    .where(and(eq(onboardingPlans.id, p.id), eq(onboardingPlans.reviewStatus, 'none')))
    .returning();
  if (!opened) return false;
  await db.insert(recruitmentEvents).values({ recordType: 'onboarding', recordId: p.id, action: 'review_opened', actorId: actor?.id ?? null, actorName: actor?.name ?? 'پرتال', actorPosition: actor?.position ?? '' });
  const roles = await reviewersOf(p, settings);
  await createNotifications(
    reviewerIds(engine, p, roles),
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

/** The roles this person reviews in a plan: their own, and a manager's they stand in for today. */
export const rolesOf = (engine: Standing, p: Pick<PlanRow, 'employeeId'>, roles: Partial<Record<ReviewerRole, string[]>>, viewerId: string) =>
  (Object.entries(roles) as [ReviewerRole, string[]][])
    .filter(([role, ids]) => ids.includes(viewerId) || (standsInFor(role) && viewerId !== p.employeeId && signsFor(engine, viewerId, ids).length > 0))
    .map(([role]) => role);

/** The probation reviews this person takes part in, open or with the CEO. */
export async function reviewPlansOf(viewerId: string, settings: RecruitmentSettings, engine: Standing) {
  const plans = await db
    .select()
    .from(onboardingPlans)
    .where(and(inArray(onboardingPlans.status, REVIEWABLE), eq(onboardingPlans.renewal, false), inArray(onboardingPlans.reviewStatus, ['open', 'ceo'])));
  const out: string[] = [];
  for (const p of plans) {
    const decides = p.reviewStatus === 'ceo' && viewerId !== p.employeeId && signsFor(engine, viewerId, settings.finalApproverIds).length > 0;
    if (decides || rolesOf(engine, p, await reviewersOf(p, settings), viewerId).length > 0) out.push(p.id);
  }
  return out;
}
