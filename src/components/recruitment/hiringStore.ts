import { useCallback } from 'react';
import { api } from '../../lib/api';
import type { CandidateDecision, CommitteeId, HiringPlanData, MinutesStatus, PlanAction, PlanStatus } from '../../../shared/hiring';
import { type NamedPerson, useLive } from './recruitmentStore';

// Phase 2.3: the hiring plan (F-HR-011), the committees' minutes and the F-HR-024 tracker.

export interface PlanView {
  id: string;
  status: PlanStatus;
  data: HiringPlanData;
  people: {
    interviewers: NamedPerson[];
    psychologists: NamedPerson[];
    onboardingOwner: NamedPerson | null;
    technicalEvaluator: NamedPerson | null;
    psychEvaluator: NamedPerson | null;
  };
  waitingOn: NamedPerson[];
  stepApprovedBy: string[];
  formCode: string;
  formRevision: string;
  submittedAt: string | null;
  updatedAt: string;
}

export interface PlanEventView {
  id: number;
  action: PlanAction;
  actorName: string;
  actorPosition: string;
  comment: string;
  /** The step it was taken on: 'chair' or 'final'. */
  step: string | null;
  at: string;
}

export interface PlanResponse {
  /** Whether the post is grade 1, the only one with a plan. */
  applies: boolean;
  plan: PlanView | null;
  events: PlanEventView[];
  sources: string[];
  chair: NamedPerson | null;
  can: { edit: boolean; submit: boolean; decide: boolean; reopen: boolean };
}

export function useHiringPlan(requestId: string | null) {
  const load = useCallback(() => api.get<PlanResponse>(`/api/recruitment/requests/${encodeURIComponent(requestId ?? '')}/plan`), [requestId]);
  return useLive(Boolean(requestId), load, requestId);
}

export interface CommitteeView {
  id: CommitteeId;
  label: string;
  chair: NamedPerson | null;
  secretary: NamedPerson | null;
  members: NamedPerson[];
  canWrite: boolean;
}

export interface MeetingView {
  id: string;
  committee: CommitteeId;
  date: string;
  request: { id: string; number: string; jobTitle: string; department: string } | null;
  attendees: NamedPerson[];
  guests: string;
  agenda: string;
  decisions: string;
  candidateDecisions: (CandidateDecision & { candidateName: string })[];
  status: MinutesStatus;
  returnNote: string;
  createdBy: string;
  approvedBy: string;
  approvedAt: string | null;
  chair: NamedPerson | null;
  /** Whom the approval waits on: the chair, and their substitute while they are away. */
  waitingOn: NamedPerson[];
  updatedAt: string;
  can: { edit: boolean; submit: boolean; decide: boolean; remove: boolean };
}

export function useCommittees(enabled: boolean) {
  return useLive(enabled, () => api.get<{ committees: CommitteeView[]; meetings: MeetingView[] }>('/api/recruitment/committees'));
}

export interface TrackerRow {
  id: string;
  number: string;
  department: string;
  jobTitle: string;
  headcount: number;
  status: 'approved' | 'closed';
  sources: { name: string; count: number }[];
  received: number;
  sentToManager: number;
  contacted: number;
  firstInterview: number;
  secondInterview: number;
  hired: number;
  openedOn: string;
  interviewers: string[];
  hireDates: string[];
}

export type TrackerTotals = Pick<TrackerRow, 'received' | 'sentToManager' | 'contacted' | 'firstInterview' | 'secondInterview' | 'hired'>;

export function useTracker(enabled: boolean) {
  return useLive(enabled, () => api.get<{ rows: TrackerRow[]; totals: TrackerTotals }>('/api/recruitment/tracker'));
}
