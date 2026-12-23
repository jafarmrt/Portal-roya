import { useCallback } from 'react';
import { usePortal } from '../../context/PortalContext';
import { api } from '../../lib/api';
import { sharedRequest } from '../../lib/sharedRequest';
import type { OnboardingAction, Phase, PlanStatus, Responsible } from '../../../shared/onboarding';
import type { ContractType, Outcome, ReviewerRole, ReviewStatus, Score } from '../../../shared/probation';
import type { Grade } from '../../../shared/recruitment';
import { type NamedPerson, useLive } from './recruitmentStore';

// Phase 3: the onboarding plans (W-HR-007, F-HR-033).

export interface OnboardingProgress {
  total: number;
  done: number;
  overdue: number;
}

export interface OnboardingSummary {
  id: string;
  personName: string;
  employee: NamedPerson | null;
  department: string;
  jobTitle: string;
  grade: Grade;
  startDate: string;
  probationMonths: number;
  probationEnd: string;
  status: PlanStatus;
  progress: OnboardingProgress;
  waitingOnMe: boolean;
  reviewStatus: ReviewStatus | null;
  updatedAt: string;
}

export interface OnboardingItemView {
  id: string;
  title: string;
  details: string;
  phase: Phase;
  responsible: Responsible;
  assignee: NamedPerson | null;
  assigneeId: string | null;
  dueDate: string;
  note: string;
  done: { by: string; at: string } | null;
  confirmed: { by: string; at: string } | null;
  can: { done: boolean; confirm: boolean };
}

export interface OnboardingDetail extends OnboardingSummary {
  owner: NamedPerson | null;
  buddy: NamedPerson | null;
  followUp: NamedPerson | null;
  meetingDate: string;
  attendees: NamedPerson[];
  attendeeIds: string[];
  guests: string;
  documents: Record<string, boolean>;
  documentsDue: string;
  returnNote: string;
  approvedBy: { name: string; at: string | null } | null;
  formCode: string;
  formRevision: string;
  ids: { employeeId: string | null; ownerId: string | null; buddyId: string | null; followUpId: string | null };
  review: { status: ReviewStatus; round: number } | null;
  items: OnboardingItemView[];
  concerns: { id: string; text: string; byName: string; at: string; answer: string; answeredBy: string; answeredAt: string | null }[];
  events: { id: number; action: OnboardingAction; actorName: string; comment: string; at: string }[];
  /** Whose place this person takes in approving the plan, when they are a substitute. */
  approvesInPlaceOf: string;
  can: { edit: boolean; submit: boolean; decide: boolean; finish: boolean; cancel: boolean; reopen: boolean; concern: boolean; answer: boolean; full: boolean };
}

export interface MyOnboarding {
  plan: { id: string; startDate: string; probationEnd: string; progress: OnboardingProgress; toConfirm: number; next: { id: string; title: string; dueDate: string }[] } | null;
  tasks: { id: string; planId: string; title: string; personName: string; dueDate: string; overdue: boolean }[];
}

export function useOnboardingList(enabled: boolean) {
  return useLive(enabled, () => api.get<{ plans: OnboardingSummary[]; canCreate: boolean }>('/api/recruitment/onboarding'));
}

export function useOnboardingPlan(id: string | null) {
  const load = useCallback(() => api.get<OnboardingDetail>(`/api/recruitment/onboarding/${encodeURIComponent(id ?? '')}`), [id]);
  return useLive(Boolean(id), load, id);
}

const loadMine = sharedRequest(() => api.get<MyOnboarding>('/api/recruitment/onboarding/mine'));

/** The person's own plan and their items in others' plans; null while there is nothing of either, undefined while it is being read. */
export function useMyOnboarding(): MyOnboarding | null | undefined {
  const { currentUser, featureOn, notifications } = usePortal();
  const latest = notifications.find((n) => n.type === 'recruitment')?.id;
  const enabled = Boolean(currentUser) && featureOn('recruitment');
  const { data, error } = useLive(enabled, () => loadMine('mine'), `${currentUser?.id}:${latest}`);
  if (enabled && !data && !error) return undefined;
  return data && (data.plan || data.tasks.length > 0) ? data : null;
}

// Phase 4: the probation review (F-HR-005) and the CEO's decision.

export interface ProbationReviewEntry {
  scores: Record<string, Score>;
  workRelated: string;
  workUnrelated: string;
  recommendation: Outcome;
  comment: string;
  reviewerName: string;
  at: string;
}

export interface ProbationReviewView {
  status: ReviewStatus;
  round: number;
  probationMonths: number;
  extendedMonths: number;
  probationEnd: string;
  extensionRoom: number;
  roles: { role: ReviewerRole; people: NamedPerson[]; mine: boolean; canWrite: boolean; inPlaceOf: string; /** Written, but not for this reader. */ hidden: boolean; review: ProbationReviewEntry | null }[];
  missing: ReviewerRole[];
  decisions: { round: number; outcome: Outcome; extendMonths: number | null; contractType: ContractType | null; contractMonths: number | null; comment: string; decidedByName: string; at: string }[];
  decidesInPlaceOf: string;
  can: { open: boolean; send: boolean; decide: boolean; reopen: boolean };
}

export function useProbationReview(id: string | null) {
  const load = useCallback(() => api.get<ProbationReviewView>(`/api/recruitment/onboarding/${encodeURIComponent(id ?? '')}/review`), [id]);
  return useLive(Boolean(id), load, id);
}
