import { useCallback, useEffect, useState } from 'react';
import { RECRUITMENT_EVENT, usePortal } from '../../context/PortalContext';
import { api, ApiError } from '../../lib/api';
import type { Decision, EventAction, FinalRule, Grade, RecruitmentSettings, RequestOrigin, RequestStatus } from '../../../shared/recruitment';

export interface RecruitmentSummary {
  canSee: boolean;
  canManage: boolean;
  canCreate: boolean;
  /** Requests waiting on this person: approvals, and their own requests returned for correction. */
  waiting: number;
  /** Interviews this person takes (as a specialist, the psychologist, …). */
  interviews: number;
  /** Whether this person reads the HR committees' minutes. */
  committees: boolean;
  /** Whether this person sees the F-HR-024 tracker. */
  tracker: boolean;
  /** Whether this person sees the onboarding plans (phase 3). */
  onboarding: boolean;
}

export interface NamedPerson {
  id: string;
  name: string;
  /** Whose place they take while that person is away. */
  for?: string;
}

/** «الف، ب (جانشین الف)». */
export const waitingNames = (people: NamedPerson[]) => people.map((p) => (p.for ? `${p.name} (جانشین ${p.for})` : p.name)).join('، ');

export interface RequestStepView {
  step: string;
  label: string;
  signer: string;
  hint: string;
  approveLabel: string;
  /** Skipped: a step whose condition this request does not meet. */
  state: 'done' | 'current' | 'later' | 'skipped';
  approvers: NamedPerson[];
  rule: FinalRule;
  approvedBy: string[];
}

export interface StaffingRequestView {
  id: string;
  number: string;
  department: string;
  requester: { id: string | null; name: string };
  requestDate: string;
  jobTitle: string;
  headcount: number;
  jobNotes: string;
  reason: string;
  origin: RequestOrigin;
  proposedGrade: Grade;
  grade: Grade | null;
  status: RequestStatus;
  steps: RequestStepView[];
  /** The form's steps for the printed sheet; one this unit has nobody for is not present. */
  formSteps: { step: string; label: string; signer: string; present: boolean }[];
  currentStep: string | null;
  currentSigner: string | null;
  stepSince: string;
  waitingOn: NamedPerson[];
  waitingOnMe: boolean;
  stuck: boolean;
  daysWaiting: number;
  formCode: string;
  formRevision: string;
  createdAt: string;
  updatedAt: string;
}

export interface RequestEventView {
  id: number;
  step: string | null;
  signer: string | null;
  action: EventAction;
  actorId: string | null;
  actorName: string;
  actorPosition: string;
  comment: string;
  grade: Grade | null;
  at: string;
}

export interface StaffingRequestDetail extends StaffingRequestView {
  events: RequestEventView[];
  can: { decide: boolean; decisions: Decision[]; setGrade: boolean; edit: boolean; cancel: boolean; close: boolean };
}

export interface PathPreview {
  steps: { step: string; signer: string; approvers: NamedPerson[]; passes: boolean }[];
}

export interface RequestList {
  requests: StaffingRequestView[];
  /** Units this person may ask staff for. */
  departments: string[];
  canManage: boolean;
}

export interface SettingsView {
  settings: RecruitmentSettings;
  departments: string[];
  canManage: boolean;
}

/** Tells the menu badge and the open lists that something changed here (the server also signals other pages). */
export const recruitmentChanged = () => window.dispatchEvent(new Event(RECRUITMENT_EVENT));

/** Runs `load` now and again whenever this part changes, here or on another page. */
export function useLive<T>(enabled: boolean, load: () => Promise<T>, extra?: unknown) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState(false);
  // It was readable and no longer is: a substitute's turn on it is over, or it was taken away.
  const [gone, setGone] = useState(false);
  useEffect(() => {
    setGone(false);
    if (!enabled) {
      setData(null);
      return;
    }
    let alive = true;
    const run = () =>
      load()
        .then((d) => {
          if (!alive) return;
          setData(d);
          setError(false);
          setGone(false);
        })
        .catch((err) => {
          if (!alive) return;
          setError(true);
          setGone(err instanceof ApiError && err.status === 404);
        });
    void run();
    window.addEventListener(RECRUITMENT_EVENT, run);
    return () => {
      alive = false;
      window.removeEventListener(RECRUITMENT_EVENT, run);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, extra]);
  return { data, error, gone };
}

/** Whether this person sees «جذب و استخدام» and what waits on them; only managers and the people of a request do. */
// The menu, the phone bar and «اداری و منابع انسانی» all read the summary, so they share one request.
let sharedSummary: { key: string; at: number; promise: Promise<RecruitmentSummary> } | null = null;
const SUMMARY_FRESH_MS = 30_000;
if (typeof window !== 'undefined') {
  // Registered before any page listens, so a change empties the cache before the pages ask again.
  window.addEventListener(RECRUITMENT_EVENT, () => {
    sharedSummary = null;
  });
}
function loadSummary(key: string) {
  if (!sharedSummary || sharedSummary.key !== key || Date.now() - sharedSummary.at > SUMMARY_FRESH_MS) {
    const promise = api.get<RecruitmentSummary>('/api/recruitment/summary');
    sharedSummary = { key, at: Date.now(), promise };
    promise.catch(() => {
      if (sharedSummary?.promise === promise) sharedSummary = null;
    });
  }
  return sharedSummary.promise;
}

/** Closes an open record once this person may no longer read it, as when a substitute has acted on it. */
export function useCloseWhenGone(gone: boolean, shown: unknown, onClose: () => void) {
  const close = gone && Boolean(shown);
  useEffect(() => {
    if (close) onClose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [close]);
}

export function useRecruitmentSummary(): RecruitmentSummary | null {
  const { currentUser, featureOn, notifications } = usePortal();
  const enabled = Boolean(currentUser) && featureOn('recruitment');
  // A notification of this part means something changed for this person.
  const latest = notifications.find((n) => n.type === 'recruitment')?.id;
  const key = `${currentUser?.id}:${latest}`;
  return useLive(enabled, () => loadSummary(key), key).data;
}

export function useRequestList(enabled: boolean) {
  return useLive(enabled, () => api.get<RequestList>('/api/recruitment/requests'));
}

export function useRecruitmentSettings(enabled: boolean) {
  return useLive(enabled, () => api.get<SettingsView>('/api/recruitment/settings'));
}

/** One request with its history and what this person may do with it. */
export function useRequestDetail(id: string | null) {
  const load = useCallback(() => api.get<StaffingRequestDetail>(`/api/recruitment/requests/${encodeURIComponent(id ?? '')}`), [id]);
  return useLive(Boolean(id), load, id);
}
