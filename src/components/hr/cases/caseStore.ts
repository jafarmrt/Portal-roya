import { useCallback, useMemo } from 'react';
import { api } from '../../../lib/api';
import { type CaseDecision, type CaseFormDef, type CaseSignature, type CaseStatus, type CaseValues, versionKey } from '../../../../shared/hrCases';
import { type NamedPerson, useHrLive } from '../hrStore';

export interface CaseSummary {
  units: string[];
  canStart: boolean;
  approver: boolean;
  canManage: boolean;
  /** The forms this person may start, each at its current version. */
  forms: StartableForm[];
}

/** A form this person may start, with the units they may send it for. */
export type StartableForm = CaseFormDef & { units: string[] };

export interface CasePartView {
  key: string;
  label: string;
  approvers: NamedPerson[];
  signed: CaseSignature | null;
}

export interface CaseStepView {
  step: string;
  label: string;
  signer: string;
  state: 'done' | 'current' | 'later';
  /** «اجرا»: carrying out what the steps before it approved. */
  execution: boolean;
  /** The form's answers do not call for this step. */
  skipped: boolean;
  approvers: NamedPerson[];
  parts: CasePartView[] | null;
}

export interface CaseView {
  id: string;
  form: string;
  formVersion: number;
  /** The form as it was when the case was started. */
  def: CaseFormDef;
  number: string;
  requester: { id: string | null; name: string };
  subject: { id: string | null; name: string; code: string; position: string } | null;
  department: string;
  requestDate: string;
  data: CaseValues;
  /** The names of the colleagues in person fields, by the field's key. */
  names: Record<string, string>;
  stepData: Record<string, CaseValues>;
  status: CaseStatus;
  steps: CaseStepView[];
  currentStep: string | null;
  stepSince: string;
  waitingOn: NamedPerson[];
  waitingOnMe: boolean;
  mine: boolean;
  stuck: boolean;
  /** Approved by everyone and waiting to be carried out. */
  executing: boolean;
  /** The day it can be carried out from, while that is still to come. */
  startsLater: string | null;
  daysWaiting: number;
  formCode: string;
  formRevision: string;
  createdAt: string;
  updatedAt: string;
}

export interface CaseEventView {
  id: number;
  step: string | null;
  action: 'submitted' | 'resubmitted' | 'approved' | 'executed' | 'auto_approved' | 'rejected' | 'returned' | 'cancelled';
  actorName: string;
  actorPosition: string;
  comment: string;
  at: string;
}

export interface CaseDetail extends CaseView {
  events: CaseEventView[];
  /** Forms about the same colleague (a clearance and its handover). */
  related: { id: string; form: string; label: string; number: string; status: CaseStatus }[];
  /** For whoever carries it out: the colleague as they are now, and where a transfer takes them. */
  execution: {
    subject: { id: string; department: string; position: string; active: boolean; account: boolean } | null;
    move: { department: string; position: string } | null;
  } | null;
  can: { decide: boolean; decisions: CaseDecision[]; edit: boolean; cancel: boolean };
}

export interface CasePreview {
  steps: {
    step: string;
    label: string;
    approvers: NamedPerson[];
    parts: { key: string; label: string; approvers: NamedPerson[] }[] | null;
    passes: 'skip' | 'self' | null;
    /** False when the form's answers do not call for the step. */
    applies: boolean;
    optional: boolean;
  }[];
}

export const CASE_ACTION_LABELS: Record<CaseEventView['action'], string> = {
  submitted: 'ثبت و ارسال',
  resubmitted: 'اصلاح و ارسال دوباره',
  approved: 'تأیید',
  executed: 'اجرا شد',
  auto_approved: 'بدون این مرحله',
  rejected: 'رد',
  returned: 'برگشت برای اصلاح',
  cancelled: 'لغو',
};

export function useCaseSummary(enabled: boolean) {
  return useHrLive(enabled, () => api.get<CaseSummary>('/api/hr/cases/summary'));
}

export function useCases(enabled: boolean) {
  const live = useHrLive(enabled, () => api.get<{ cases: Omit<CaseView, 'def'>[]; forms: Record<string, CaseFormDef> }>('/api/hr/cases'));
  const { data } = live;
  // The server sends each version of a form once, beside the cases.
  const cases = useMemo<CaseView[]>(() => data?.cases.map((c) => ({ ...c, def: data.forms[versionKey(c.form, c.formVersion)] })) ?? [], [data]);
  return { ...live, cases };
}

export function useCase(id: string | null) {
  const load = useCallback(() => api.get<CaseDetail>(`/api/hr/cases/${encodeURIComponent(id ?? '')}`), [id]);
  return useHrLive(Boolean(id), load, id);
}
