import { useCallback, useEffect, useState } from 'react';
import { HR_EVENT, usePortal } from '../../context/PortalContext';
import { api } from '../../lib/api';
import type { BatchStatus, HrAction, HrDecision, HrFormId, HrStatus } from '../../../shared/hrServices';
import { FINISHED_PAGE } from '../../../shared/hrServices';
import type { CaseCondition } from '../../../shared/hrCases';
import type { RatingReport, RatingScore } from '../../../shared/hrRating';

export interface NamedPerson {
  id: string;
  name: string;
  /** For a substitute: whose place they take today. */
  for?: string;
}

/** «جانشین»: whom an away approver named to act for them, and for which days. */
export interface DelegationView {
  id: string;
  person: NamedPerson;
  substitute: NamedPerson;
  from: string;
  to: string;
  note: string;
  active: boolean;
  /** The viewer is the one away. */
  mine: boolean;
  /** The viewer is the substitute. */
  standing: boolean;
  canCancel: boolean;
}

export interface WaitingItem {
  id: string;
  kind: 'request' | 'batch' | 'case';
  title: string;
  detail: string;
  since: string;
  returned: boolean;
  /** Finance's part of a request: approving, paying or settling money. */
  payment?: boolean;
}

export interface HrSummary {
  canManage: boolean;
  /** HR, its specialists included: they close the advance list. */
  canPrepareList: boolean;
  /** «رضایت همکاران»: HR's managers and the holders of «مدیریت اداری و منابع انسانی». */
  seesRatings?: boolean;
  /** The form builder: the holders of «ساخت و ویرایش فرم‌ها» and the HR manager. */
  canBuildForms?: boolean;
  /** Whether the advance lists tab shows (HR and finance). */
  seesLists: boolean;
  /** The finance manager or whoever records payments, and how many payments wait on them. */
  finance: boolean;
  paymentsWaiting: number;
  /** Approvers see the inbox tab even when nothing waits. */
  approver: boolean;
  /** Requests and lists waiting on this person, and its first items. */
  waiting: number;
  items: WaitingItem[];
  forms: Record<HrFormId, { blocked: string | null }>;
  /** The units whose colleagues this person may send a mission for. */
  fileFor: string[];
  listDays: number[];
  nextListDate: string;
  /** Approved advances waiting for the next list (for HR). */
  pool: number;
  attendanceUrl: string;
  /** The supplementary insurance's plans; [] = typed by hand. */
  insurancePlans: string[];
  /** The person's own requests still on their way (at most five). */
  mine: HrRequestView[];
  /** Set while the part is hidden from this person. */
  hidden?: boolean;
}

export type HrTask = 'pay' | 'receive' | 'report' | 'settle';

export interface HrStepView {
  step: string;
  label: string;
  /** Who signs it, in a word or two. */
  signer: string;
  /** A job of its own (paying, receiving, the trip's report, settling); null for an approval. */
  task: HrTask | null;
  /** Part of a mission's settlement after the trip. */
  settlement: boolean;
  /** Finance's step: ordering, paying or settling the money. */
  finance: boolean;
  /** Its signer may change the amount. */
  setsAmount: boolean;
  hint: string;
  approveLabel: string;
  state: 'done' | 'current' | 'later' | 'skipped';
  approvers: NamedPerson[];
  /** Who finished the step and on which day (Jalali); in the list of requests only. */
  doneBy?: string;
  doneAt?: string;
}

export interface HrRequestView {
  id: string;
  form: HrFormId;
  number: string;
  requester: { id: string | null; name: string };
  subject: { id: string | null; name: string; code: string; position: string };
  department: string;
  requestDate: string;
  data: Record<string, unknown>;
  requestedAmount: number;
  amount: number;
  status: HrStatus;
  steps: HrStepView[];
  currentStep: string | null;
  stepSince: string;
  waitingOn: NamedPerson[];
  waitingOnMe: boolean;
  mine: boolean;
  stuck: boolean;
  daysWaiting: number;
  batch: { id: string; number: string; status: BatchStatus; listDate: string; paidDate: string } | null;
  nextListDate: string | null;
  paymentRef: string;
  paidAt: string | null;
  /** The day the money was paid (Jalali); '' while it was not. */
  paidDate: string;
  /** The mission advance the colleague received (0 until finance recorded the payment). */
  advancePaid: number;
  /** After the trip's report: what finance settles (positive: paid to the colleague; negative: returned). */
  balance: number | null;
  formCode: string;
  formRevision: string;
  createdAt: string;
  updatedAt: string;
}

export interface HrEventView {
  id: number;
  step?: string | null;
  /** Whose signature it is. */
  signer?: string | null;
  action: HrAction;
  actorName: string;
  actorPosition: string;
  comment: string;
  amount: number | null;
  at: string;
}

export interface HrRequestDetail extends HrRequestView {
  events: HrEventView[];
  /** Who opened a request with national IDs or an account, for HR; null when it is not kept or not theirs to read. */
  views: { id: number; name: string; position: string; at: string }[] | null;
  can: {
    decide: boolean;
    decisions: HrDecision[];
    setAmount: boolean;
    /** Lower the approved costs of a mission's settlement. */
    setApproved: boolean;
    pay: boolean;
    receive: boolean;
    /** Send (or correct) the settlement report after the trip. */
    report: boolean;
    /** Record the final settlement in finance. */
    settle: boolean;
    edit: boolean;
    cancel: boolean;
    /** Correct what finance recorded on a mission, or take it back. */
    fix: Record<'payment' | 'settlement', { correct: boolean; undo: boolean }>;
  };
}

export interface BatchView {
  id: string;
  number: string;
  listDate: string;
  status: BatchStatus;
  preparedBy: { id: string | null; name: string };
  count: number;
  /** Rows of it still to be paid. */
  unpaid: number;
  total: number;
  waitingOn: NamedPerson[];
  waitingOnMe: boolean;
  daysWaiting: number;
  paidDate: string;
  paymentRef: string;
  createdAt: string;
}

/** A row of a list: why it is still unpaid after its turn, and whether this person may take its payment back. */
export interface BatchItem extends HrRequestView {
  unpaidReason: string | null;
  canUndo: boolean;
}

/** Rows of a list paid together: one day and one document. */
export interface BatchPayment {
  date: string;
  reference: string;
  ids: string[];
  total: number;
  canFix: boolean;
}

export interface BatchDetail extends BatchView {
  items: BatchItem[];
  payments: BatchPayment[];
  events: HrEventView[];
  can: { approve: boolean; pay: boolean; remove: boolean };
}

export interface AdvanceLists {
  canPrepare: boolean;
  nextListDate: string;
  pool: HrRequestView[];
  batches: BatchView[];
}

export interface ChainPreview {
  steps: { step: string; label: string; task: HrTask | null; settlement: boolean; approvers: NamedPerson[]; passes: boolean; when: CaseCondition | null }[];
}

/** The step a request waits on now. */
export const currentOf = (r: Pick<HrRequestView, 'steps' | 'currentStep'>) => r.steps.find((s) => s.step === r.currentStep) ?? null;

/** Tells the menu badge and the open lists that something changed here (the server also signals other pages). */
export const hrChanged = () => window.dispatchEvent(new Event(HR_EVENT));

/** Runs `load` now and again whenever this part changes, here or on another page. */
export function useHrLive<T>(enabled: boolean, load: () => Promise<T>, extra?: unknown) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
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
        })
        .catch(() => alive && setError(true));
    void run();
    window.addEventListener(HR_EVENT, run);
    return () => {
      alive = false;
      window.removeEventListener(HR_EVENT, run);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, extra]);
  return { data, error };
}

// The menu, the phone's bottom bar, the dashboard and the page all read the summary; they share one request.
let sharedSummary: { key: string; at: number; promise: Promise<HrSummary> } | null = null;
const SUMMARY_FRESH_MS = 30_000;
if (typeof window !== 'undefined') {
  // Registered before any page listens, so a change empties the cache before the pages ask again.
  window.addEventListener(HR_EVENT, () => {
    sharedSummary = null;
  });
}
function loadSummary(key: string) {
  if (!sharedSummary || sharedSummary.key !== key || Date.now() - sharedSummary.at > SUMMARY_FRESH_MS) {
    const promise = api.get<HrSummary>('/api/hr/summary');
    sharedSummary = { key, at: Date.now(), promise };
    promise.catch(() => {
      if (sharedSummary?.promise === promise) sharedSummary = null;
    });
  }
  return sharedSummary.promise;
}

/** What waits on this person here, what they may send, and the list's next day; undefined while it is being read. */
export function useHrSummary(): HrSummary | null | undefined {
  const { currentUser, featureOn, notifications } = usePortal();
  const enabled = Boolean(currentUser) && featureOn('hrServices');
  // A notification of this part means something changed for this person.
  const latest = notifications.find((n) => n.type === 'hr')?.id;
  const key = `${currentUser?.id}:${latest}`;
  const { data, error } = useHrLive(enabled, () => loadSummary(key), key);
  if (enabled && !data && !error) return undefined;
  return data && !data.hidden ? data : null;
}

/** Every request on its way and the person's own; of the others' finished ones the latest `finished`, or those `query` finds. */
export function useHrRequests(enabled: boolean, query = '', finished = FINISHED_PAGE) {
  const path = `/api/hr/requests?finished=${finished}${query ? `&q=${encodeURIComponent(query)}` : ''}`;
  const load = useCallback(() => api.get<{ requests: HrRequestView[]; older: number }>(path), [path]);
  return useHrLive(enabled, load, path);
}

export function useHrRequest(id: string | null) {
  const load = useCallback(() => api.get<HrRequestDetail>(`/api/hr/requests/${encodeURIComponent(id ?? '')}`), [id]);
  return useHrLive(Boolean(id), load, id);
}

export function useHrDelegations(enabled: boolean) {
  return useHrLive(enabled, () => api.get<{ delegations: DelegationView[]; canSetForOthers: boolean }>('/api/hr/delegations'));
}

export function useAdvanceLists(enabled: boolean) {
  return useHrLive(enabled, () => api.get<AdvanceLists>('/api/hr/advances'));
}

export interface OpenPayment {
  kind: 'list' | 'mission';
  id: string;
  title: string;
  detail: string;
  /** Negative when the colleague gives money back. */
  amount: number;
  task: 'approve' | 'pay' | 'settle';
  waitingOn: NamedPerson[];
  waitingOnMe: boolean;
  daysWaiting: number;
}
export interface PaidPayment {
  kind: 'list' | 'mission';
  id: string;
  key: string;
  title: string;
  detail: string;
  amount: number;
  date: string;
  reference: string;
}

/** «پرداخت‌ها»: what finance has open, and the paid ones that match a search, newest first. */
export function usePayments(query: string, limit: number) {
  const path = `/api/hr/payments?limit=${limit}${query ? `&q=${encodeURIComponent(query)}` : ''}`;
  const load = useCallback(() => api.get<{ open: OpenPayment[]; paid: PaidPayment[]; paidCount: number }>(path), [path]);
  return useHrLive(true, load, path);
}

export function useBatch(id: string | null) {
  const load = useCallback(() => api.get<BatchDetail>(`/api/hr/batches/${encodeURIComponent(id ?? '')}`), [id]);
  return useHrLive(Boolean(id), load, id);
}

/** The chain a form would go through, with names, before it is sent. */
export function useChainPreview(form: HrFormId, subjectId: string | null) {
  const load = useCallback(
    () => api.get<ChainPreview>(`/api/hr/preview?form=${form}${subjectId ? `&subjectId=${encodeURIComponent(subjectId)}` : ''}`),
    [form, subjectId],
  );
  return useHrLive(true, load, `${form}:${subjectId}`);
}

// ——— The satisfaction rating (F-HR-045) ———

export interface RequestRating {
  canRate: boolean;
  rating: { score: RatingScore; comment: string; at: string } | null;
}

/** This person's rating of a request, and whether they may give it now. */
export function useRequestRating(id: string, enabled: boolean) {
  const load = useCallback(() => api.get<RequestRating>(`/api/hr/requests/${encodeURIComponent(id)}/rating`), [id]);
  return useHrLive(enabled, load, `${id}:${enabled}`);
}

/** Closed requests of this person still waiting for a rating, and the scores they gave. */
export function useMyRatings(enabled: boolean) {
  return useHrLive(enabled, () => api.get<{ scores: Record<string, RatingScore>; pending: string[] }>('/api/hr/ratings/mine'));
}

export function useRatingReport(enabled: boolean) {
  return useHrLive(enabled, () => api.get<RatingReport & { months: number }>('/api/hr/ratings'));
}
