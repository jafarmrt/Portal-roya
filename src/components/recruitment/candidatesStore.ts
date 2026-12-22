import { useCallback } from 'react';
import type { ResumeGeneral, ResumePrivate } from '../../../shared/orgResume';
import { api } from '../../lib/api';
import type {
  ApplicationAction,
  ApplicationStage,
  ApplicationStatus,
  CandidateFileKind,
  InterviewKind,
  InterviewRating,
  InterviewStatus,
  ManagerReview,
  ResumeGrade,
  Screening,
  Verdict,
} from '../../../shared/candidates';
import type { RequestStatus } from '../../../shared/recruitment';
import { type NamedPerson, useLive } from './recruitmentStore';

export interface ApplicationView {
  id: string;
  request: { id: string; number: string; jobTitle: string; department: string; status: RequestStatus };
  /** Mobile and e-mail are empty for those who do not see contact details (the unit). */
  candidate: { id: string; fullName: string; mobile: string; email: string };
  source: string;
  stage: ApplicationStage;
  status: ApplicationStatus;
  resumeGrade: ResumeGrade | null;
  screening: Screening;
  rejectReason: string;
  managerReview: ManagerReview;
  managerReviewAt: string | null;
  files: number;
  otherApplications: number;
  waitingOnMe: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CandidateFileView {
  id: string;
  kind: CandidateFileKind;
  name: string;
  mimeType: string;
  size: number;
  /** Sent by the candidate through their personal link. */
  fromCandidate: boolean;
  createdAt: string;
}

export interface ApplicationEventView {
  id: number;
  action: ApplicationAction;
  actorName: string;
  actorPosition: string;
  comment: string;
  value: string | null;
  createdAt: string;
}

export interface ApplicationDetail extends Omit<ApplicationView, 'files'> {
  files: CandidateFileView[];
  events: ApplicationEventView[];
  others: { id: string; number: string; jobTitle: string; department: string; stage: ApplicationStage; status: ApplicationStatus }[];
  sources: string[];
  /** Whose place this person takes in reviewing the resume, when they are a substitute. */
  reviewsInPlaceOf: string;
  can: { edit: boolean; screen: boolean; review: boolean; stage: boolean; status: boolean; files: boolean; accessLog: boolean };
}

export interface RequestApplications {
  applications: ApplicationView[];
  sources: string[];
  can: { add: boolean; screen: boolean; review: boolean; contacts: boolean };
}

export interface AccessLogEntry {
  id: number;
  actorName: string;
  action: 'view' | 'download';
  detail: string;
  createdAt: string;
}

export function useRequestApplications(requestId: string | null) {
  const load = useCallback(() => api.get<RequestApplications>(`/api/recruitment/requests/${encodeURIComponent(requestId ?? '')}/applications`), [requestId]);
  return useLive(Boolean(requestId), load, requestId);
}

export function useAllApplications(enabled: boolean) {
  return useLive(enabled, () => api.get<{ applications: ApplicationView[] }>('/api/recruitment/applications'));
}

export function useApplicationDetail(id: string | null) {
  const load = useCallback(() => api.get<ApplicationDetail>(`/api/recruitment/applications/${encodeURIComponent(id ?? '')}`), [id]);
  return useLive(Boolean(id), load, id);
}

export const fileUrl = (id: string, view = false) => `/api/recruitment/files/${encodeURIComponent(id)}${view ? '?view=1' : ''}`;

// ---- Phase 2.2: interviews, results, the final decision and the hire ----

export interface InterviewResultView {
  id: string;
  interviewerId: string | null;
  interviewerName: string;
  opinion: string;
  rating: InterviewRating | null;
  verdict: Verdict | null;
  updatedAt: string;
}

export interface InterviewView {
  id: string;
  kind: InterviewKind;
  date: string;
  time: string;
  durationMinutes: number;
  location: string;
  status: InterviewStatus;
  interviewers: { id: string; name: string; submitted: boolean }[];
  results: InterviewResultView[];
  /** Results this viewer may not read yet (before their own) or at all (the psychologist's). */
  hiddenResults: number;
  mine: boolean;
  canResult: boolean;
  canEdit: boolean;
}

export interface ApplicationInterviews {
  interviews: InterviewView[];
  decision: { verdict: Verdict; label: string; by: string; at: string | null; comment: string } | null;
  hire: { startDate: string | null; probationMonths: number | null; degreeVerified: boolean } | null;
  deciders: NamedPerson[];
  grade: 1 | 2;
  /** The approved hiring plan's people and probation, offered as defaults (HR only). */
  plan: { interviewerIds: string[]; psychologistIds: string[]; probationMonths: number; decider: 'ceo' | 'committee' } | null;
  can: { schedule: boolean; toDecision: boolean; decide: boolean; hire: boolean };
}

export interface MyInterview {
  id: string;
  applicationId: string;
  kind: InterviewKind;
  date: string;
  time: string;
  location: string;
  candidate: string;
  request: { id: string; number: string; jobTitle: string; department: string };
  submitted: boolean;
  due: boolean;
}

export function useApplicationInterviews(id: string | null) {
  const load = useCallback(() => api.get<ApplicationInterviews>(`/api/recruitment/applications/${encodeURIComponent(id ?? '')}/interviews`), [id]);
  return useLive(Boolean(id), load, id);
}

export function useMyInterviews(enabled: boolean) {
  return useLive(enabled, () => api.get<MyInterview[]>('/api/recruitment/interviews/mine'));
}

// ---- Phase 2-ب: the organizational resume (F-HR-017) and the candidate's personal link ----

export interface CandidateLinkView {
  id: string;
  status: 'active' | 'submitted' | 'revoked' | 'expired';
  expiresAt: string;
  lastOpenedAt: string | null;
  submittedAt: string | null;
  createdAt: string;
}

export interface CandidateProfileResponse {
  exists: boolean;
  general: ResumeGeneral;
  /** Null for those who may not read it. */
  private: ResumePrivate | null;
  consentAt: string | null;
  submittedAt: string | null;
  formCode: string;
  formRevision: string;
  updatedAt: string | null;
  links: CandidateLinkView[];
  can: { edit: boolean; link: boolean; private: boolean };
}

export function useCandidateProfile(candidateId: string | null) {
  const load = useCallback(() => api.get<CandidateProfileResponse>(`/api/recruitment/candidates/${encodeURIComponent(candidateId ?? '')}/profile`), [candidateId]);
  return useLive(Boolean(candidateId), load, candidateId);
}
