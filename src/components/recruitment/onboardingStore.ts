import { useCallback } from 'react';
import { api } from '../../lib/api';
import type { OnboardingAction, Phase, PlanStatus, Responsible } from '../../../shared/onboarding';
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
  items: OnboardingItemView[];
  concerns: { id: string; text: string; byName: string; at: string; answer: string; answeredBy: string; answeredAt: string | null }[];
  events: { id: number; action: OnboardingAction; actorName: string; comment: string; at: string }[];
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

export function useMyOnboarding(enabled: boolean, userId: string | undefined) {
  return useLive(enabled, () => api.get<MyOnboarding>('/api/recruitment/onboarding/mine'), userId);
}
