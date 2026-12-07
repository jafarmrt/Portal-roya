import { useCallback } from 'react';
import { api } from '../../lib/api';
import type {
  ApplicationAction,
  ApplicationStage,
  ApplicationStatus,
  CandidateFileKind,
  ManagerReview,
  ResumeGrade,
  Screening,
} from '../../../shared/candidates';
import type { RequestStatus } from '../../../shared/recruitment';
import { useLive } from './recruitmentStore';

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
