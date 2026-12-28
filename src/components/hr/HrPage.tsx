import React, { useDeferredValue, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { AlertTriangle, CheckCheck, Inbox, Plus, UserRound } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { EmptyState } from '../common/Placeholder';
import { secondaryButtonClass } from '../common/Modal';
import { api, errorMessage } from '../../lib/api';
import { jalaliToDate, toPersianDigits } from '../../lib/jalali';
import { BULK_FORMS, FINISHED_PAGE, formatRial, type HrFormId, type MissionData, requestSearchText } from '../../../shared/hrServices';
import { normalizeForSearch } from '../../../shared/search';
import { currentOf, hrChanged, type HrRequestView, type HrSummary, useHrRequests, useHrSummary, useMyRatings } from './hrStore';

import { requestTitle, whereItIs } from './parts';
import { MovedToSettings } from '../admin/centre/MovedToSettings';
import { HrFormModal } from './HrFormModal';
import { HrRequestModal } from './HrRequestModal';
import { AdvanceListsView, BatchModal, PoolSection } from './AdvanceListsView';
import { PaymentsView } from './PaymentsView';
import type { CaseFormDef } from '../../../shared/hrCases';
import type { CaseView } from './cases/caseStore';
import { CaseFormModal } from './cases/CaseFormModal';
import { CaseModal } from './cases/CaseModal';
import { LeavingPage } from './leaving/LeavingPage';
import { FormsPage } from './forms/FormsPage';
import { CaseList, useManagerCases } from './cases/ManagerForms';
import { HrFrame, type HrTab } from './HrFrame';
import { InsuranceFormModal } from './InsuranceFormModal';
import { RatingReportModal } from './RatingParts';
import type { RatingScore } from '../../../shared/hrRating';
import { useHrSection, useSeesLeaving } from './hrSection';
import { DelegationBar } from './Delegations';
import { Catalog, FormTile } from './Catalog';
import { DoneRow, RequestTracker } from './Tracker';

type Tab = Exclude<HrTab, 'recruitment'>;
type InboxView = 'waiting' | 'open' | 'all';

const order = (a: HrRequestView, b: HrRequestView) => Number(b.waitingOnMe) - Number(a.waitingOnMe) || b.createdAt.localeCompare(a.createdAt);
const onItsWay = (r: HrRequestView) => r.status === 'pending' || r.status === 'returned' || r.status === 'approved';

/** A mission's step that finance holds: ordering, paying or settling its money. */
const atFinance = (r: HrRequestView) => Boolean(currentOf(r)?.finance);

/** How long a request has waited on the viewer: «امروز», «دیروز», «۳ روز». */
const waitedLabel = (days: number) => (days <= 0 ? 'امروز' : days === 1 ? 'دیروز' : `${toPersianDigits(days)} روز`);

/** A mission's length in days, both ends counted. */
function tripDays(r: HrRequestView) {
  const d = r.data as Partial<MissionData>;
  const from = d.fromDate ? jalaliToDate(d.fromDate) : null;
  const to = d.toDate ? jalaliToDate(d.toDate) : null;
  return from && to ? Math.max(1, Math.round((to.getTime() - from.getTime()) / 86_400_000) + 1) : 0;
}

const amountCell = (r: HrRequestView) => {
  const parts: string[] = [];
  if (r.amount > 0) parts.push(formatRial(r.amount));
  if (r.form === 'mission' && tripDays(r)) parts.push(`${toPersianDigits(tripDays(r))} روز`);
  return parts.join(' · ') || '—';
};

const INBOX_COLUMNS = 'md:grid md:grid-cols-[2rem_minmax(0,1.6fr)_minmax(0,1.1fr)_minmax(0,0.9fr)_minmax(0,0.8fr)_6.5rem] md:items-center';

/** A row of «کارتابل»: what, from whom, how much, how long it has waited, and approving it right there. */
const InboxRow: React.FC<{
  request: HrRequestView;
  onOpen: () => void;
  selectable?: { checked: boolean; onChange: (v: boolean) => void };
  onApprove?: () => void;
  busy: boolean;
}> = ({ request: r, onOpen, selectable, onApprove, busy }) => {
  const where = whereItIs(r);
  const setsAmount = r.waitingOnMe && r.status === 'pending' && Boolean(currentOf(r)?.setsAmount);
  return (
    <li
      onClick={onOpen}
      className={`${INBOX_COLUMNS} flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 md:px-4 py-3 border-t border-line first:border-t-0 cursor-pointer transition-colors ${
        selectable?.checked ? 'bg-red-50/70' : r.waitingOnMe ? 'bg-amber-50/40 hover:bg-amber-50' : 'bg-white hover:bg-surface-soft'
      }`}
    >
      <span className="flex items-center justify-center" onClick={(e) => e.stopPropagation()}>
        {selectable && (
          <input type="checkbox" checked={selectable.checked} onChange={(e) => selectable.onChange(e.target.checked)} aria-label={`انتخاب ${requestTitle(r)} ${r.subject.name}`} className="accent-red-700 w-4 h-4" />
        )}
      </span>
      <span className="flex items-center gap-2 min-w-0 basis-[calc(100%-3rem)] md:basis-auto">
        <FormTile form={r.form} />
        <button type="button" onClick={(e) => { e.stopPropagation(); onOpen(); }} className="text-sm font-black text-ink text-right md:truncate hover:underline">
          {requestTitle(r)}
        </button>
        {setsAmount && <span className="shrink-0 px-2 py-0.5 rounded-full bg-surface text-muted text-[11px] font-bold">تعیین مبلغ با شما</span>}
        {r.stuck && (
          <span className="shrink-0 flex items-center gap-1 text-[11px] text-danger-800 font-bold">
            <AlertTriangle className="w-3.5 h-3.5" /> نیاز به تنظیم
          </span>
        )}
      </span>
      <span className="text-xs text-ink-soft truncate">
        {r.subject.name}
        {r.department && <span className="text-muted"> · {r.department}</span>}
      </span>
      <span className="text-xs font-bold text-ink">
        <span className="md:hidden text-muted font-normal">· </span>
        {amountCell(r)}
      </span>
      <span className={`text-xs ${r.waitingOnMe ? (r.daysWaiting >= 2 ? 'font-bold text-amber-800' : 'text-ink-soft') : 'text-muted'}`}>
        <span className="md:hidden text-muted">· </span>
        {r.waitingOnMe && r.status === 'pending' ? waitedLabel(r.daysWaiting) : where.text}
      </span>
      <span className="flex justify-end mr-auto md:mr-0" onClick={(e) => e.stopPropagation()}>
        {onApprove ? (
          <button type="button" onClick={onApprove} disabled={busy} className="px-4 py-1.5 rounded-xl text-xs font-black text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60">
            تأیید
          </button>
        ) : (
          <button type="button" onClick={onOpen} className="px-3 py-1.5 rounded-xl text-xs font-bold text-ink bg-white border border-line-strong hover:bg-surface">
            باز کردن
          </button>
        )}
      </span>
    </li>
  );
};

/** «کارتابل»: what waits on this person, the requests in progress they can see, and all of them. */
const Inbox_: React.FC<{
  requests: HrRequestView[];
  open: (id: string) => void;
  extra?: React.ReactNode;
  query: string;
  setQuery: (query: string) => void;
  /** Finished requests not read yet, and reading more of them. */
  older: number;
  onOlder: () => void;
}> = ({ requests, open, extra, query, setQuery, older, onOlder }) => {
  const others = requests.filter((r) => !r.mine || r.waitingOnMe);
  const waiting = others.filter((r) => r.waitingOnMe);
  const [view, setView] = useState<InboxView>(waiting.length > 0 ? 'waiting' : 'open');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const views: { id: InboxView; label: string; list: HrRequestView[] }[] = [
    { id: 'waiting', label: 'منتظر من', list: waiting },
    { id: 'open', label: 'در جریان', list: others.filter(onItsWay) },
    { id: 'all', label: 'همه', list: others },
  ];
  const q = normalizeForSearch(query.trim());
  const shown = (views.find((v) => v.id === view)?.list ?? []).filter((r) => !q || normalizeForSearch(requestSearchText({ ...r, subjectName: r.subject.name })).includes(q)).sort(order);
  const bulkable = shown.filter((r) => r.waitingOnMe && r.status === 'pending' && BULK_FORMS.includes(r.form) && !currentOf(r)?.task);
  const chosen = bulkable.filter((r) => picked.has(r.id));
  const approve = async (list: HrRequestView[]) => {
    setBusy(true);
    try {
      const result = await api.post<{ approved: number; failed: string[] }>('/api/hr/decisions', { ids: list.map((r) => r.id) });
      if (result.approved) toast.success(list.length === 1 ? 'تأیید شد.' : `${toPersianDigits(result.approved)} درخواست تأیید شد.`);
      if (result.failed.length) toast.error(list.length === 1 ? 'تأیید نشد؛ درخواست را باز کنید.' : `${toPersianDigits(result.failed.length)} درخواست تأیید نشد؛ آن‌ها را یکی‌یکی باز کنید.`);
      setPicked(new Set());
      hrChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const toggle = (id: string, v: boolean) =>
    setPicked((p) => {
      const next = new Set(p);
      if (v) next.add(id);
      else next.delete(id);
      return next;
    });
  return (
    <div className="space-y-3" role="tabpanel">
      {extra}
      <div className="flex flex-wrap items-center gap-2">
        {views.map((v) => (
          <button
            key={v.id}
            type="button"
            aria-pressed={view === v.id}
            onClick={() => setView(v.id)}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${view === v.id ? 'bg-action text-white border-action' : 'bg-white text-ink border-line-strong hover:bg-surface'}`}
          >
            {v.label} {v.list.length > 0 && <span className="opacity-80">({toPersianDigits(v.list.length + (v.id === 'all' ? older : 0))})</span>}
          </button>
        ))}
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="جست‌وجوی نام، واحد یا شماره…"
          aria-label="جست‌وجوی درخواست‌ها"
          className="flex-1 min-w-40 sm:max-w-64 px-3 py-1.5 rounded-xl border border-line-strong text-sm bg-white"
        />
      </div>
      {chosen.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 p-3 rounded-2xl bg-brand-deep text-white" role="status">
          <span className="text-sm font-black">{toPersianDigits(chosen.length)} مورد انتخاب شده</span>
          <span className="text-xs text-on-brand-muted">جمع {formatRial(chosen.reduce((sum, r) => sum + r.amount, 0))} ریال</span>
          <span className="flex-1" />
          <button type="button" onClick={() => void approve(chosen)} disabled={busy} className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-black bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60">
            <CheckCheck className="w-4 h-4" /> {chosen.length === 1 ? 'تأیید' : chosen.length === 2 ? 'تأیید هر دو' : `تأیید هر ${toPersianDigits(chosen.length)}`}
          </button>
          <button type="button" onClick={() => setPicked(new Set())} className="px-4 py-2 rounded-xl text-sm font-bold bg-white text-ink">
            لغو انتخاب
          </button>
        </div>
      )}
      {shown.length === 0 ? (
        <EmptyState icon={<Inbox />} title={view === 'waiting' ? 'چیزی منتظر شما نیست.' : 'درخواستی در این فهرست نیست.'} />
      ) : (
        <div className="rounded-3xl border border-line bg-white overflow-hidden">
          <div className={`${INBOX_COLUMNS} hidden px-4 py-2.5 bg-surface-soft border-b border-line text-xs font-bold text-muted`}>
            <span className="flex items-center justify-center">
              {bulkable.length > 1 && (
                <input
                  type="checkbox"
                  checked={chosen.length === bulkable.length}
                  onChange={(e) => setPicked(e.target.checked ? new Set(bulkable.map((r) => r.id)) : new Set())}
                  aria-label={`انتخاب همهٔ مساعده‌ها (${toPersianDigits(bulkable.length)})`}
                  className="accent-red-700 w-4 h-4"
                />
              )}
            </span>
            <span>درخواست</span>
            <span>از طرف</span>
            <span>مبلغ / مدت</span>
            <span>{view === 'waiting' ? 'نزد شما از' : 'کجاست'}</span>
            <span />
          </div>
          {bulkable.length > 1 && (
            <label className="md:hidden flex items-center gap-2 px-3 py-2.5 bg-surface-soft border-b border-line text-xs font-bold cursor-pointer">
              <input
                type="checkbox"
                checked={chosen.length === bulkable.length}
                onChange={(e) => setPicked(e.target.checked ? new Set(bulkable.map((r) => r.id)) : new Set())}
                className="accent-red-700 w-4 h-4"
              />
              انتخاب همهٔ مساعده‌ها ({toPersianDigits(bulkable.length)})
            </label>
          )}
          <ul>
            {shown.map((r) => (
              <InboxRow
                key={r.id}
                request={r}
                busy={busy}
                onOpen={() => open(r.id)}
                selectable={bulkable.length > 1 && bulkable.includes(r) ? { checked: picked.has(r.id), onChange: (v) => toggle(r.id, v) } : undefined}
                onApprove={bulkable.includes(r) ? () => void approve([r]) : undefined}
              />
            ))}
          </ul>
        </div>
      )}
      {view === 'all' && older > 0 && (
        <button type="button" onClick={onOlder} className="text-xs font-bold text-red-800 hover:underline">
          درخواست‌های تمام‌شدهٔ قدیمی‌تر ({toPersianDigits(older)})
        </button>
      )}
    </div>
  );
};

/** «درخواست‌های من»: the ones on their way as trackers, then the finished ones as single lines. */
const MyRequests: React.FC<{ requests: HrRequestView[]; open: (id: string) => void; onNew: () => void; extra?: React.ReactNode }> = ({ requests, open, onNew, extra }) => {
  const { currentUser } = usePortal();
  const mine = requests.filter((r) => r.mine).sort(order);
  const going = mine.filter(onItsWay);
  const finished = mine.filter((r) => !onItsWay(r));
  const [allFinished, setAllFinished] = useState(false);
  const { data: ratings } = useMyRatings(mine.length > 0);
  const ratingOf = (id: string): RatingScore | 'pending' | undefined => (ratings?.pending.includes(id) ? 'pending' : ratings?.scores[id]);
  if (mine.length === 0 && extra) return <div className="space-y-3" role="tabpanel">{extra}</div>;
  if (mine.length === 0) {
    return (
      <EmptyState
        icon={<UserRound />}
        title="هنوز درخواستی نفرستاده‌اید."
        action={
          <button type="button" onClick={onNew} className={secondaryButtonClass}>
            <Plus className="w-4 h-4" /> درخواست تازه
          </button>
        }
      />
    );
  }
  const shownFinished = allFinished ? finished : finished.slice(0, 8);
  return (
    <div className="space-y-5" role="tabpanel">
      {going.length > 0 && (
        <ul className="space-y-3" aria-label="در جریان">
          {going.map((r) => (
            <RequestTracker key={r.id} request={r} me={currentUser?.id} onOpen={() => open(r.id)} />
          ))}
        </ul>
      )}
      {extra}
      {finished.length > 0 && (
        <section className="space-y-2" aria-labelledby="hr-mine-finished">
          <h3 id="hr-mine-finished" className="text-xs font-black text-faint">
            تمام‌شده
          </h3>
          <ul className="space-y-2">
            {shownFinished.map((r) => (
              <DoneRow key={r.id} request={r} me={currentUser?.id} onOpen={() => open(r.id)} rating={ratingOf(r.id)} />
            ))}
          </ul>
          {finished.length > shownFinished.length && (
            <button type="button" onClick={() => setAllFinished(true)} className="text-xs font-bold text-red-800 hover:underline">
              همه ({toPersianDigits(finished.length)})
            </button>
          )}
        </section>
      )}
    </div>
  );
};

const HrHome: React.FC<{ summary: HrSummary }> = ({ summary }) => {
  const { focusId, setActiveTab, featureOn } = usePortal();
  // Finance reads its lists and missions in one place, and they leave its inbox.
  const payments = featureOn('paymentsList') && summary.finance;
  const { recruitment, hostsRecruitment } = useHrSection();
  const canRequestStaff = hostsRecruitment && Boolean(recruitment?.canCreate);
  const [query, setQuery] = useState('');
  const [finished, setFinished] = useState(FINISHED_PAGE);
  const { data, error } = useHrRequests(true, useDeferredValue(query.trim()), finished);
  const requests = useMemo(() => data?.requests ?? [], [data]);
  const [tab, setTab] = useState<Tab | null>(null);
  const [form, setForm] = useState<{ form: HrFormId; request?: HrRequestView; forColleague?: boolean } | null>(null);
  // «ویژهٔ مدیران» (cases/): the forms managers start; they show next to the requests in each tab.
  const managers = useManagerCases(true);
  const [caseForm, setCaseForm] = useState<{ def: CaseFormDef; existing?: CaseView } | null>(null);
  const caseId = focusId?.startsWith('case-') ? focusId.slice(5) : null;
  const showInbox = summary.approver || summary.waiting > 0 || requests.some((r) => !r.mine) || Boolean(managers.summary?.approver) || managers.cases.some((c) => !c.mine);
  const myOpenCount = requests.filter((r) => r.mine && onItsWay(r)).length + managers.cases.filter((c) => c.mine && (c.status === 'pending' || c.status === 'returned')).length;
  const myOpen = myOpenCount > 0;
  const batchId = focusId?.startsWith('list-') ? focusId.slice(5) : null;
  const current: Tab =
    tab ??
    (focusId === 'new' || focusId === 'mine' || focusId === 'inbox'
      ? focusId
      : focusId === 'list' || batchId
      ? 'lists'
      : summary.waiting > 0 && (payments ? summary.paymentsWaiting === summary.waiting : summary.items.every((i) => i.kind === 'batch')) && summary.seesLists
        ? 'lists'
        : summary.waiting > 0 && showInbox
          ? 'inbox'
          : myOpen
            ? 'mine'
            : 'new');
  const requestId = focusId && !['new', 'mine', 'inbox', 'list', 'settings', 'ratings', 'forms', 'leaving', 'new-advance', 'new-mission', 'new-insurance'].includes(focusId) && !focusId.startsWith('forms-') && !focusId.startsWith('leaving-') && !batchId && !caseId ? focusId : null;
  const newForm: HrFormId | null = focusId === 'new-advance' ? 'advance' : focusId === 'new-mission' ? 'mission' : focusId === 'new-insurance' ? 'insurance' : null;
  // A new insurance form starts from the colleague's last one: the family and the account rarely change.
  const lastInsurance = requests.find((r) => r.mine && r.form === 'insurance' && r.subject.id === r.requester.id);
  const openRequest = (id: string) => setActiveTab('hr', id);
  const start = (f: HrFormId, options?: { forColleague?: boolean }) => setForm({ form: f, forColleague: options?.forColleague });

  return (
    <HrFrame
      current={current}
      showInbox={showInbox}
      myOpen={data ? myOpenCount : undefined}
      onSelect={(t) => {
        if (t === 'recruitment') return setActiveTab('recruitment');
        setTab(t);
        if (focusId) setActiveTab('hr');
      }}
    >
      {current === 'new' ? (
        <Catalog
          summary={summary}
          onStart={start}
          onStaffRequest={canRequestStaff ? () => setActiveTab('recruitment', 'new') : null}
          cases={{ summary: managers.summary, onStart: (def) => setCaseForm({ def }) }}
        />
      ) : current === 'lists' ? (
        payments ? (
          <PaymentsView pool={summary.canPrepareList ? <PoolSection /> : null} open={(kind, id) => setActiveTab('hr', kind === 'list' ? `list-${id}` : id)} />
        ) : (
          <AdvanceListsView openBatch={(id) => setActiveTab('hr', `list-${id}`)} />
        )
      ) : !data ? (
        <p className="text-sm text-muted text-center py-10" role="status">
          {error ? 'فهرست درخواست‌ها دریافت نشد.' : 'در حال دریافت…'}
        </p>
      ) : current === 'inbox' ? (
        <div className="space-y-4">
          <DelegationBar />
          <Inbox_ requests={payments ? requests.filter((r) => !(r.waitingOnMe && atFinance(r))) : requests} open={openRequest} query={query} setQuery={setQuery} older={data.older} onOlder={() => setFinished(finished + FINISHED_PAGE)} extra={<CaseList cases={managers.cases} mode="inbox" />} />
        </div>
      ) : (
        <MyRequests requests={requests} open={openRequest} onNew={() => setTab('new')} extra={<CaseList cases={managers.cases} mode="mine" />} />
      )}

      {requestId && (
        <HrRequestModal
          id={requestId}
          onClose={() => setActiveTab('hr')}
          onEdit={(detail) => {
            setForm({ form: detail.form, request: detail });
          }}
        />
      )}
      {caseId && <CaseModal id={caseId} onClose={() => setActiveTab('hr')} onEdit={(detail) => setCaseForm({ def: detail.def, existing: detail })} />}
      {caseForm && managers.summary && (
        <CaseFormModal
          def={caseForm.def}
          summary={managers.summary}
          existing={caseForm.existing}
          onClose={() => setCaseForm(null)}
          onSaved={(id) => {
            setCaseForm(null);
            setTab('mine');
            setActiveTab('hr', `case-${id}`);
          }}
        />
      )}
      {batchId && <BatchModal id={batchId} onClose={() => setActiveTab('hr')} onOpenRequest={openRequest} />}
      {focusId === 'ratings' && summary.seesRatings && <RatingReportModal onClose={() => setActiveTab('hr')} />}
      {(form?.form ?? newForm) === 'insurance' && (
        <InsuranceFormModal
          summary={summary}
          request={form?.request}
          previous={lastInsurance}
          onClose={() => {
            setForm(null);
            if (newForm) setActiveTab('hr');
          }}
          onSaved={(id) => {
            setForm(null);
            setTab('mine');
            setActiveTab('hr', id);
          }}
        />
      )}
      {(form || newForm) && (form?.form ?? newForm) !== 'insurance' && (
        <HrFormModal
          form={form?.form ?? newForm!}
          summary={summary}
          request={form?.request}
          forColleague={form?.forColleague}
          onClose={() => {
            setForm(null);
            if (newForm) setActiveTab('hr');
          }}
          onSaved={(id) => {
            setForm(null);
            setTab('mine');
            setActiveTab('hr', id);
          }}
        />
      )}
    </HrFrame>
  );
};

/** «اداری و منابع انسانی»: every signed-in colleague sends and follows their requests here; approvers decide here. */
export const HrPage: React.FC = () => {
  const { focusId, isGuest } = usePortal();
  const summary = useHrSummary();
  const leaving = useSeesLeaving(summary);
  if (isGuest) return null;
  if (!summary) return <p className="text-sm text-muted text-center py-10" role="status">در حال دریافت…</p>;
  if (summary.canBuildForms && (focusId === 'forms' || focusId?.startsWith('forms-'))) return <FormsPage formId={focusId === 'forms' ? null : focusId.slice(6)} />;
  if (leaving && (focusId === 'leaving' || focusId?.startsWith('leaving-'))) return <LeavingPage openId={focusId === 'leaving' ? null : focusId.slice(8)} />;
  return focusId === 'settings' && summary.canManage ? <MovedToSettings page="roles" /> : <HrHome summary={summary} />;
};
