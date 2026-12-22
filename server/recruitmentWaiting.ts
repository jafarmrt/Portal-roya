import { and, eq, inArray, isNotNull, isNull, ne } from 'drizzle-orm';
import { decidersOf } from '../shared/candidates.js';
import { REVIEWABLE } from '../shared/probation.js';
import type { RecruitmentSettings } from '../shared/recruitment.js';
import { db } from './db/index.js';
import { applications, candidates, committeeMeetings, departmentPages, hiringPlans, interviewResults, interviews, onboardingPlans, probationReviews, staffingRequests } from './db/schema.js';
import { type Engine, withSubstitutes } from './processEngine.js';
import { reviewersOf, standsInFor } from './probationOpen.js';

// Everything in recruitment after the staffing request that waits on someone, in one place: the hiring plan,
// the committees' minutes, the resumes with a unit's manager, the final decision, the onboarding plan and the
// probation review. Substitutes, the count of what waits and the reminders all read it, so they are the same
// for every stage (the staffing request itself is on the process engine).

type Standing = Pick<Engine, 'people' | 'substitutes'>;
type RequestRow = typeof staffingRequests.$inferSelect;

export type WaitingKind = 'plan' | 'minutes' | 'review' | 'decision' | 'onboarding' | 'probation' | 'probationDecision' | 'interview';

export interface Waiting {
  kind: WaitingKind;
  /** What waits, once per approval: the reminders are counted by it. */
  key: string;
  /** The record: a hiring plan, minutes, an application, an onboarding plan or an interview. */
  id: string;
  /** Whom it is with: any of them acts, or their substitute today. */
  holders: string[];
  /** Work of the person themselves (an interview, an evaluator's opinion): no substitute does it. */
  personal: boolean;
  /** The colleague it is about, who never acts on it as someone's substitute. */
  about: string | null;
  /** When it came to them, as far as the record itself tells. */
  since: Date;
  /** The post it belongs to; none for onboarding and for minutes without a post. */
  request: RequestRow | null;
  /** The candidate, the new colleague or the meeting's date. */
  name: string;
}

/** Whoever can act on it now: its people who can sign in and today's substitutes. */
export function waitsOn(engine: Standing, w: Pick<Waiting, 'holders' | 'personal' | 'about'>): string[] {
  if (w.personal) return w.holders.filter((id) => engine.people.has(id));
  return withSubstitutes(engine, w.holders).filter((id) => id !== w.about || w.holders.includes(id));
}

/** The unit's resumes are reviewed by its head, otherwise by the deputy of its deputyship. */
export function unitReviewers(heads: Map<string, string>, settings: Pick<RecruitmentSettings, 'deputies'>, department: string): string[] {
  const head = heads.get(department);
  if (head) return [head];
  return settings.deputies.filter((d) => d.personId && d.departments.includes(department)).map((d) => d.personId!);
}

/** Every unit's head, as its page names them. */
export async function unitHeads() {
  const rows = await db.select({ department: departmentPages.department, headId: departmentPages.headId }).from(departmentPages).where(isNotNull(departmentPages.headId));
  return new Map(rows.map((r) => [r.department, r.headId!]));
}

/** Those of these posts whose approved hiring plan gives the final decision to the HR high committee. */
export async function committeeDecided(requestIds: string[]) {
  if (requestIds.length === 0) return new Set<string>();
  const rows = await db
    .select({ requestId: hiringPlans.requestId, data: hiringPlans.data })
    .from(hiringPlans)
    .where(and(eq(hiringPlans.status, 'approved'), inArray(hiringPlans.requestId, [...new Set(requestIds)])));
  return new Set(rows.filter((p) => p.data.decider === 'committee').map((p) => p.requestId));
}

/** Who takes the final decision on a post's candidates: by its grade, and the high committee's chair where its plan says so. */
export const finalDeciders = (settings: RecruitmentSettings, r: Pick<RequestRow, 'grade' | 'proposedGrade'>, byCommittee: boolean) => [
  ...new Set([...decidersOf(settings, r), ...(byCommittee && settings.committees.high.chairId ? [settings.committees.high.chairId] : [])]),
];

/** Who has yet to sign a hiring plan: the technical committee's chair, then the CEO / deputy CEO. */
export function planSigners(settings: RecruitmentSettings, p: Pick<typeof hiringPlans.$inferSelect, 'status' | 'stepApprovedBy'>): string[] {
  const chair = settings.committees.technical.chairId;
  if (p.status === 'chair') return chair ? [chair] : [];
  if (p.status === 'final') return settings.finalApproverIds.filter((id) => !p.stepApprovedBy.includes(id));
  return [];
}

async function plans(settings: RecruitmentSettings): Promise<Waiting[]> {
  const rows = await db
    .select({ p: hiringPlans, r: staffingRequests })
    .from(hiringPlans)
    .innerJoin(staffingRequests, eq(staffingRequests.id, hiringPlans.requestId))
    .where(and(inArray(hiringPlans.status, ['chair', 'final']), eq(staffingRequests.status, 'approved')));
  return rows.map(({ p, r }) => ({ kind: 'plan', key: `plan:${p.id}:${p.status}`, id: p.id, holders: planSigners(settings, p), personal: false, about: null, since: p.updatedAt, request: r, name: '' }));
}

async function minutes(settings: RecruitmentSettings): Promise<Waiting[]> {
  const rows = await db.select().from(committeeMeetings).where(eq(committeeMeetings.status, 'pending'));
  return rows.map((m) => {
    const chair = settings.committees[m.committee].chairId;
    return { kind: 'minutes', key: `minutes:${m.id}`, id: m.id, holders: chair ? [chair] : [], personal: false, about: null, since: m.updatedAt, request: null, name: m.date };
  });
}

async function applicationsWaiting(settings: RecruitmentSettings): Promise<Waiting[]> {
  const open = and(eq(applications.status, 'active'), eq(staffingRequests.status, 'approved'));
  const of = (where: ReturnType<typeof and>) =>
    db
      .select({ a: applications, r: staffingRequests, name: candidates.fullName })
      .from(applications)
      .innerJoin(staffingRequests, eq(staffingRequests.id, applications.requestId))
      .innerJoin(candidates, eq(candidates.id, applications.candidateId))
      .where(and(open, where));
  const [reviews, decisions, heads] = await Promise.all([
    of(eq(applications.managerReview, 'pending')),
    of(and(eq(applications.stage, 'decision'), isNull(applications.finalDecision))),
    unitHeads(),
  ]);
  const byCommittee = await committeeDecided(decisions.map((x) => x.r.id));
  const item = (kind: 'review' | 'decision', { a, r, name }: (typeof reviews)[number], holders: string[]): Waiting => ({
    kind,
    key: `${kind}:${a.id}`,
    id: a.id,
    holders,
    personal: false,
    about: null,
    since: a.updatedAt,
    request: r,
    name,
  });
  return [
    ...reviews.map((x) => item('review', x, unitReviewers(heads, settings, x.r.department))),
    ...decisions.map((x) => item('decision', x, finalDeciders(settings, x.r, byCommittee.has(x.r.id)))),
  ];
}

async function onboarding(settings: RecruitmentSettings): Promise<Waiting[]> {
  const rows = await db.select().from(onboardingPlans).where(eq(onboardingPlans.status, 'pending'));
  return rows.map((p) => ({
    kind: 'onboarding',
    key: `onboarding:${p.id}`,
    id: p.id,
    holders: settings.finalApproverIds,
    personal: false,
    about: p.employeeId,
    since: p.submittedAt ?? p.updatedAt,
    request: null,
    name: p.personName,
  }));
}

async function probation(settings: RecruitmentSettings): Promise<Waiting[]> {
  const rows = await db
    .select()
    .from(onboardingPlans)
    .where(and(inArray(onboardingPlans.status, REVIEWABLE), eq(onboardingPlans.renewal, false), inArray(onboardingPlans.reviewStatus, ['open', 'ceo'])));
  if (rows.length === 0) return [];
  const written = await db
    .select({ planId: probationReviews.planId, round: probationReviews.round, role: probationReviews.role })
    .from(probationReviews)
    .where(inArray(probationReviews.planId, rows.map((p) => p.id)));
  const out: Waiting[] = [];
  for (const p of rows) {
    const base = { id: p.id, about: p.employeeId, request: null, name: p.personName };
    if (p.reviewStatus === 'ceo') {
      out.push({ ...base, kind: 'probationDecision', key: `probationDecision:${p.id}:${p.reviewRound}`, holders: settings.finalApproverIds, personal: false, since: p.updatedAt });
      continue;
    }
    for (const [role, holders] of Object.entries(await reviewersOf(p, settings))) {
      if (written.some((w) => w.planId === p.id && w.round === p.reviewRound && w.role === role)) continue;
      out.push({ ...base, kind: 'probation', key: `probation:${p.id}:${p.reviewRound}:${role}`, holders, personal: !standsInFor(role), since: p.reviewOpenedAt ?? p.updatedAt });
    }
  }
  return out;
}

/** All of them, as they are now. (The interviews are apart: see `interviewsDue`.) */
export async function waitingItems(settings: RecruitmentSettings): Promise<Waiting[]> {
  return (await Promise.all([plans(settings), minutes(settings), applicationsWaiting(settings), onboarding(settings), probation(settings)])).flat();
}

/** The interviews whose day has come and whose interviewers have not all written their result. */
export async function interviewsDue(today: string, dayOf: (date: string) => Date): Promise<Waiting[]> {
  const rows = await db
    .select({ i: interviews, r: staffingRequests, stage: applications.stage, decided: applications.finalDecision, status: applications.status, name: candidates.fullName })
    .from(interviews)
    .innerJoin(applications, eq(applications.id, interviews.applicationId))
    .innerJoin(staffingRequests, eq(staffingRequests.id, applications.requestId))
    .innerJoin(candidates, eq(candidates.id, applications.candidateId))
    .where(and(ne(interviews.status, 'cancelled'), ne(interviews.status, 'done'), eq(staffingRequests.status, 'approved'), eq(applications.status, 'active')));
  const due = rows.filter((x) => x.i.date <= today && !x.decided && x.stage !== 'hired');
  if (due.length === 0) return [];
  const results = await db
    .select({ interviewId: interviewResults.interviewId, interviewerId: interviewResults.interviewerId })
    .from(interviewResults)
    .where(inArray(interviewResults.interviewId, due.map((x) => x.i.id)));
  return due.map(({ i, r, name }) => ({
    kind: 'interview' as const,
    key: `interview:${i.id}`,
    id: i.id,
    holders: i.interviewerIds.filter((id) => !results.some((x) => x.interviewId === i.id && x.interviewerId === id)),
    personal: true,
    about: null,
    since: dayOf(i.date),
    request: r,
    name,
  }));
}
