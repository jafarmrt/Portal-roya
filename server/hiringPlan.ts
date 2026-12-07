import { eq } from 'drizzle-orm';
import type { Decider } from '../shared/hiring.js';
import { db } from './db/index.js';
import { hiringPlans } from './db/schema.js';

// The approved hiring plan (F-HR-011) of a post, as the later steps use it: its interviewers and
// psychologist are offered when an interview is set, its probation when the hire is recorded, and its
// decider says whether the HR high committee takes the final decision.

export async function approvedPlan(requestId: string) {
  const [plan] = await db.select().from(hiringPlans).where(eq(hiringPlans.requestId, requestId));
  return plan?.status === 'approved' ? plan : null;
}

/** Who decides on this post's candidates, by its approved plan; without one, the CEO / deputy CEO (or HR, by grade). */
export async function planDecider(requestId: string): Promise<Decider | null> {
  return (await approvedPlan(requestId))?.data.decider ?? null;
}

/** What the approved plan offers as defaults for interviews and the hire. */
export async function planDefaults(requestId: string) {
  const plan = await approvedPlan(requestId);
  if (!plan) return null;
  return {
    interviewerIds: plan.data.interviewerIds,
    psychologistIds: plan.data.psychologistIds,
    probationMonths: plan.data.probationMonths,
    decider: plan.data.decider,
  };
}
