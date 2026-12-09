import React, { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { AlertTriangle, Banknote, CalendarClock, CheckCheck, ExternalLink, FileText, Inbox, Plane, Plus, ShieldPlus, Smile, UserPlus, UserRound } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { EmptyState } from '../common/Placeholder';
import { primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { api, errorMessage } from '../../lib/api';
import { toPersianDigits } from '../../lib/jalali';
import { BULK_FORMS, formatRial, HR_FORMS, type HrFormId } from '../../../shared/hrServices';
import { hrChanged, type HrRequestView, type HrSummary, useHrRequests, useHrSummary, useMyRatings } from './hrStore';

import { HrStatusPill, ProgressLine, requestTitle, whereItIs } from './parts';
import { HrFormModal } from './HrFormModal';
import { HrRequestModal } from './HrRequestModal';
import { AdvanceListsView, BatchModal } from './AdvanceListsView';
import { HrSettingsView } from './HrSettingsView';
import type { CaseFormId } from '../../../shared/hrCases';
import type { CaseSummary, CaseView } from './cases/caseStore';
import { CaseFormModal } from './cases/CaseFormModal';
import { CaseModal } from './cases/CaseModal';
import { CaseCards, CaseList, useManagerCases } from './cases/ManagerForms';
import { HrFrame, type HrTab } from './HrFrame';
import { InsuranceFormModal } from './InsuranceFormModal';
import { RatingReportModal } from './RatingParts';
import { RATING_LABELS, type RatingScore } from '../../../shared/hrRating';
import { useHrSection } from './hrSection';
import { DelegationBar } from './Delegations';

type Tab = Exclude<HrTab, 'recruitment'>;
type InboxView = 'waiting' | 'open' | 'all';

const FORM_ICONS: Record<HrFormId, React.ReactNode> = { advance: <Banknote className="w-6 h-6" />, mission: <Plane className="w-6 h-6" />, insurance: <ShieldPlus className="w-6 h-6" /> };

/** One card of the catalog: what it is for, how long it takes, and why it cannot be sent now. */
const CatalogCard: React.FC<{ icon: React.ReactNode; title: string; meta: string; hint: string; blocked?: string | null; action: string; onStart: () => void }> = ({
  icon,
  title,
  meta,
  hint,
  blocked = null,
  action,
  onStart,
}) => (
  <li className="flex flex-col gap-3 p-5 rounded-3xl border border-line bg-white">
    <div className="flex items-start gap-3">
      <span className="p-2.5 rounded-2xl bg-brand-soft text-brand-strong shrink-0">{icon}</span>
      <div className="min-w-0">
        <h3 className="text-base font-black text-ink">{title}</h3>
        <p className="text-xs text-muted">{meta}</p>
      </div>
    </div>
    <p className="text-sm text-ink-soft leading-relaxed flex-1">{hint}</p>
    {blocked && <p className="text-xs font-bold text-amber-900 bg-amber-50 rounded-xl p-2.5">{blocked}</p>}
    <button type="button" onClick={onStart} disabled={Boolean(blocked)} className={`${primaryButtonClass} self-start`}>
      <Plus className="w-4 h-4" /> {action}
    </button>
  </li>
);

const FormCard: React.FC<{ form: HrFormId; blocked: string | null; onStart: () => void }> = ({ form, blocked, onStart }) => {
  const info = HR_FORMS[form];
  return (
    <CatalogCard
      icon={FORM_ICONS[form]}
      title={info.label}
      meta={`${info.code} · حدود ${toPersianDigits(info.minutes)} دقیقه`}
      hint={info.hint}
      blocked={blocked}
      action={`درخواست ${info.label}`}
      onStart={onStart}
    />
  );
};

const GroupTitle: React.FC<{ id: string; children: React.ReactNode }> = ({ id, children }) => (
  <h3 id={id} className="text-sm font-black text-muted">
    {children}
  </h3>
);

/**
 * «درخواست تازه»: the forms this part runs, then the managers' own forms (a new hire, unit training,
 * transfer, salary change, clearance and handover), and where the others are asked for.
 */
const Catalog: React.FC<{
  summary: HrSummary;
  onStart: (form: HrFormId) => void;
  onStaffRequest: (() => void) | null;
  cases: { summary: CaseSummary | null; onStart: (form: CaseFormId) => void };
}> = ({ summary, onStart, onStaffRequest, cases }) => {
  const managers = Boolean(onStaffRequest) || Boolean(cases.summary?.canStart);
  return (
  <div className="space-y-4" role="tabpanel">
    <section aria-labelledby={managers ? 'hr-forms-all' : undefined} className="space-y-3">
      {managers && <GroupTitle id="hr-forms-all">برای همهٔ همکاران</GroupTitle>}
      <ul className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <FormCard form="advance" blocked={summary.forms.advance.blocked} onStart={() => onStart('advance')} />
        <FormCard form="mission" blocked={summary.forms.mission.blocked} onStart={() => onStart('mission')} />
        <FormCard form="insurance" blocked={summary.forms.insurance?.blocked ?? null} onStart={() => onStart('insurance')} />
      </ul>
    </section>
    {managers && (
      <section aria-labelledby="hr-forms-managers" className="space-y-3">
        <GroupTitle id="hr-forms-managers">ویژهٔ مدیران</GroupTitle>
        <ul className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {onStaffRequest && (
            <CatalogCard
              icon={<UserPlus className="w-6 h-6" />}
              title="درخواست نیرو"
              meta="F-HR-010 · برای واحدهای زیر نظر شما"
              hint="نیروی تازه برای واحد خود. پس از تأییدها، منابع انسانی مسیر جذب را شروع می‌کند و پیشرفت آن در «جذب و استخدام» دیده می‌شود."
              action="درخواست نیرو"
              onStart={onStaffRequest}
            />
          )}
          {cases.summary?.canStart && <CaseCards onStart={cases.onStart} />}
        </ul>
      </section>
    )}
    <ul className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {summary.attendanceUrl && (
        <li>
          <a
            href={summary.attendanceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-start gap-3 p-4 rounded-3xl border border-line bg-white hover:border-red-300 transition-colors h-full"
          >
            <span className="p-2 rounded-xl bg-surface-strong text-ink shrink-0">
              <CalendarClock className="w-5 h-5" />
            </span>
            <span className="min-w-0">
              <span className="flex items-center gap-1 text-sm font-black text-ink">
                مرخصی، اضافه‌کار و مأموریت درون‌شهری <ExternalLink className="w-3.5 h-3.5" />
              </span>
              <span className="block text-xs text-muted">در سامانهٔ حضور و غیاب ثبت می‌شود.</span>
            </span>
          </a>
        </li>
      )}
      <li className="flex items-start gap-3 p-4 rounded-3xl border border-dashed border-line-strong">
        <span className="p-2 rounded-xl bg-surface-strong text-ink shrink-0">
          <FileText className="w-5 h-5" />
        </span>
        <span className="min-w-0">
          <span className="block text-sm font-black text-ink">گواهی اشتغال به کار</span>
          <span className="block text-xs text-muted">از اتوماسیون اداری درخواست کنید؛ واحد اداری و منابع انسانی آن را صادر می‌کند.</span>
        </span>
      </li>
    </ul>
  </div>
  );
};

const RequestCard: React.FC<{ request: HrRequestView; onOpen: () => void; selectable?: { checked: boolean; onChange: (v: boolean) => void }; rating?: RatingScore | 'pending' }> = ({
  request: r,
  onOpen,
  selectable,
  rating,
}) => {
  const where = whereItIs(r);
  return (
    <li className={`flex items-stretch rounded-2xl border bg-white transition-colors hover:border-red-300 ${where.mine ? 'border-amber-300' : 'border-line'}`}>
      {selectable && (
        <label className="flex items-center px-3 border-l border-line cursor-pointer">
          <input type="checkbox" checked={selectable.checked} onChange={(e) => selectable.onChange(e.target.checked)} aria-label={`انتخاب ${requestTitle(r)} ${r.subject.name}`} className="accent-red-700 w-4 h-4" />
        </label>
      )}
      <button type="button" onClick={onOpen} className="flex-1 min-w-0 text-right p-4 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-faint" dir="ltr">
            {toPersianDigits(r.number)}
          </span>
          <span className="text-sm font-black text-ink">{requestTitle(r)}</span>
          {!r.mine && <span className="text-xs text-muted">· {r.subject.name} · {r.department}</span>}
          <span className="flex-1" />
          <HrStatusPill request={r} />
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <ProgressLine request={r} compact />
          <span className={`text-xs ${where.mine ? 'font-bold text-amber-800' : 'text-muted'}`}>{where.text}</span>
          {r.stuck && (
            <span className="flex items-center gap-1 text-xs text-red-800 font-bold">
              <AlertTriangle className="w-3.5 h-3.5" /> نیاز به تنظیم
            </span>
          )}
          {rating === 'pending' ? (
            <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-violet-100 text-violet-900 text-xs font-bold">
              <Smile className="w-3.5 h-3.5" /> امتیاز بدهید
            </span>
          ) : rating ? (
            <span className="flex items-center gap-1 text-xs text-muted">
              <Smile className="w-3.5 h-3.5" /> نظر شما: {RATING_LABELS[rating]}
            </span>
          ) : null}
        </div>
      </button>
    </li>
  );
};

const order = (a: HrRequestView, b: HrRequestView) => Number(b.waitingOnMe) - Number(a.waitingOnMe) || b.createdAt.localeCompare(a.createdAt);

/** «کارتابل»: what waits on this person, the requests in progress they can see, and all of them. */
const Inbox_: React.FC<{ requests: HrRequestView[]; open: (id: string) => void; extra?: React.ReactNode }> = ({ requests, open, extra }) => {
  const others = requests.filter((r) => !r.mine || r.waitingOnMe);
  const waiting = others.filter((r) => r.waitingOnMe);
  const [view, setView] = useState<InboxView>(waiting.length > 0 ? 'waiting' : 'open');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const views: { id: InboxView; label: string; list: HrRequestView[] }[] = [
    { id: 'waiting', label: 'منتظر من', list: waiting },
    { id: 'open', label: 'در جریان', list: others.filter((r) => r.status === 'pending' || r.status === 'returned' || r.status === 'approved') },
    { id: 'all', label: 'همه', list: others },
  ];
  const q = query.trim();
  const shown = (views.find((v) => v.id === view)?.list ?? []).filter((r) => !q || `${r.subject.name} ${r.department} ${r.number} ${requestTitle(r)}`.includes(q)).sort(order);
  const bulkable = shown.filter((r) => r.waitingOnMe && r.status === 'pending' && BULK_FORMS.includes(r.form) && r.currentStep !== 'payment' && r.currentStep !== 'receipt');
  const chosen = bulkable.filter((r) => picked.has(r.id));
  const approveAll = async () => {
    setBusy(true);
    try {
      const result = await api.post<{ approved: number; failed: string[] }>('/api/hr/decisions', { ids: chosen.map((r) => r.id) });
      if (result.approved) toast.success(`${toPersianDigits(result.approved)} درخواست تأیید شد.`);
      if (result.failed.length) toast.error(`${toPersianDigits(result.failed.length)} درخواست تأیید نشد؛ آن‌ها را یکی‌یکی باز کنید.`);
      setPicked(new Set());
      hrChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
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
            className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${view === v.id ? 'bg-ink text-white border-ink' : 'bg-white text-ink border-line-strong hover:bg-surface'}`}
          >
            {v.label} {v.list.length > 0 && <span className="opacity-80">({toPersianDigits(v.list.length)})</span>}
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
      {bulkable.length > 1 && (
        <div className="flex flex-wrap items-center gap-3 p-3 rounded-2xl bg-surface">
          <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
            <input
              type="checkbox"
              checked={chosen.length === bulkable.length}
              onChange={(e) => setPicked(e.target.checked ? new Set(bulkable.map((r) => r.id)) : new Set())}
              className="accent-red-700 w-4 h-4"
            />
            انتخاب همهٔ مساعده‌ها ({toPersianDigits(bulkable.length)})
          </label>
          {chosen.length > 0 && (
            <>
              <span className="text-xs text-muted">جمع: {formatRial(chosen.reduce((s, r) => s + r.amount, 0))} ریال</span>
              <button type="button" onClick={approveAll} disabled={busy} className={primaryButtonClass}>
                <CheckCheck className="w-4 h-4" /> تأیید {toPersianDigits(chosen.length)} درخواست
              </button>
            </>
          )}
        </div>
      )}
      {shown.length === 0 ? (
        <EmptyState icon={<Inbox />} title={view === 'waiting' ? 'چیزی منتظر شما نیست.' : 'درخواستی در این فهرست نیست.'} />
      ) : (
        <ul className="space-y-3">
          {shown.map((r) => (
            <RequestCard
              key={r.id}
              request={r}
              onOpen={() => open(r.id)}
              selectable={bulkable.length > 1 && bulkable.includes(r) ? { checked: picked.has(r.id), onChange: (v) => setPicked((p) => { const next = new Set(p); if (v) next.add(r.id); else next.delete(r.id); return next; }) } : undefined}
            />
          ))}
        </ul>
      )}
    </div>
  );
};

const MyRequests: React.FC<{ requests: HrRequestView[]; open: (id: string) => void; onNew: () => void; extra?: React.ReactNode }> = ({ requests, open, onNew, extra }) => {
  const mine = requests.filter((r) => r.mine).sort(order);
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
  return (
    <div className="space-y-3" role="tabpanel">
      {extra}
      <ul className="space-y-3">
        {mine.map((r) => (
          <RequestCard key={r.id} request={r} onOpen={() => open(r.id)} rating={ratingOf(r.id)} />
        ))}
      </ul>
    </div>
  );
};

const HrHome: React.FC<{ summary: HrSummary }> = ({ summary }) => {
  const { focusId, setActiveTab } = usePortal();
  const { recruitment, hostsRecruitment } = useHrSection();
  const canRequestStaff = hostsRecruitment && Boolean(recruitment?.canCreate);
  const { data, error } = useHrRequests(true);
  const requests = useMemo(() => data?.requests ?? [], [data]);
  const [tab, setTab] = useState<Tab | null>(null);
  const [form, setForm] = useState<{ form: HrFormId; request?: HrRequestView } | null>(null);
  // «ویژهٔ مدیران» (cases/): the forms managers start; they show next to the requests in each tab.
  const managers = useManagerCases(true);
  const [caseForm, setCaseForm] = useState<{ form: CaseFormId; existing?: CaseView } | null>(null);
  const caseId = focusId?.startsWith('case-') ? focusId.slice(5) : null;
  const showInbox = summary.approver || summary.waiting > 0 || requests.some((r) => !r.mine) || Boolean(managers.summary?.approver) || managers.cases.some((c) => !c.mine);
  const myOpen = requests.some((r) => r.mine && (r.status === 'pending' || r.status === 'returned' || r.status === 'approved'));
  const batchId = focusId?.startsWith('list-') ? focusId.slice(5) : null;
  const current: Tab =
    tab ??
    (focusId === 'new' || focusId === 'mine' || focusId === 'inbox'
      ? focusId
      : focusId === 'list' || batchId
      ? 'lists'
      : summary.waiting > 0 && summary.items.every((i) => i.kind === 'batch') && summary.seesLists
        ? 'lists'
        : summary.waiting > 0 && showInbox
          ? 'inbox'
          : myOpen
            ? 'mine'
            : 'new');
  const requestId = focusId && !['new', 'mine', 'inbox', 'list', 'settings', 'ratings', 'new-advance', 'new-mission', 'new-insurance'].includes(focusId) && !batchId && !caseId ? focusId : null;
  const newForm: HrFormId | null = focusId === 'new-advance' ? 'advance' : focusId === 'new-mission' ? 'mission' : focusId === 'new-insurance' ? 'insurance' : null;
  // A new insurance form starts from the colleague's last one: the family and the account rarely change.
  const lastInsurance = requests.find((r) => r.mine && r.form === 'insurance' && r.subject.id === r.requester.id);
  const openRequest = (id: string) => setActiveTab('hr', id);
  const start = (f: HrFormId) => setForm({ form: f });

  return (
    <HrFrame
      current={current}
      showInbox={showInbox}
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
          cases={{ summary: managers.summary, onStart: (f) => setCaseForm({ form: f }) }}
        />
      ) : current === 'lists' ? (
        <AdvanceListsView openBatch={(id) => setActiveTab('hr', `list-${id}`)} />
      ) : !data ? (
        <p className="text-sm text-muted text-center py-10" role="status">
          {error ? 'فهرست درخواست‌ها دریافت نشد.' : 'در حال دریافت…'}
        </p>
      ) : current === 'inbox' ? (
        <div className="space-y-4">
          <DelegationBar />
          <Inbox_ requests={requests} open={openRequest} extra={<CaseList cases={managers.cases} mode="inbox" />} />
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
      {caseId && <CaseModal id={caseId} onClose={() => setActiveTab('hr')} onEdit={(detail) => setCaseForm({ form: detail.form, existing: detail })} />}
      {caseForm && managers.summary && (
        <CaseFormModal
          form={caseForm.form}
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
      {focusId === 'ratings' && summary.canPrepareList && <RatingReportModal onClose={() => setActiveTab('hr')} />}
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
  if (isGuest) return null;
  if (summary === null) return <p className="text-sm text-muted text-center py-10" role="status">در حال دریافت…</p>;
  return focusId === 'settings' ? <HrSettingsView /> : <HrHome summary={summary} />;
};
