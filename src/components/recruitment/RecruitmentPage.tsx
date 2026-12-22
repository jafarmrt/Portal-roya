import React, { useMemo, useState } from 'react';
import { AlertTriangle, Briefcase, Clock, Plus, Settings2 } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { PageHeader } from '../common/PageHeader';
import { EmptyState } from '../common/Placeholder';
import { primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { featureInPreview } from '../../lib/features';
import { toPersianDigits } from '../../lib/jalali';
import { gradeLabel, STEP_SIGNERS } from '../../../shared/recruitment';
import { useRecruitmentSummary, useRequestList, type StaffingRequestView } from './recruitmentStore';
import { RequestStatusPill } from './parts';
import { RequestFormModal } from './RequestFormModal';
import { RequestDetailModal } from './RequestDetailModal';
import { RecruitmentSettingsView } from './RecruitmentSettingsView';
import { type ApplicationView, type MyInterview, useAllApplications, useMyInterviews } from './candidatesStore';
import { interviewKindLabel } from '../../../shared/candidates';
import { ApplicationStatusPill, ReviewPill, ScreeningPill } from './candidateParts';
import { ApplicationModal } from './ApplicationModal';
import { CommitteesView } from './CommitteesView';
import { TrackerView } from './TrackerView';
import { OnboardingView } from './OnboardingView';
import { HrFrame } from '../hr/HrFrame';
import { useHrSection } from '../hr/hrSection';

type View = 'waiting' | 'open' | 'approved' | 'all' | 'candidates' | 'interviews' | 'committees' | 'tracker' | 'onboarding';

const VIEWS: { id: View; label: string; matches: (r: StaffingRequestView) => boolean }[] = [
  { id: 'waiting', label: 'منتظر من', matches: (r) => r.waitingOnMe },
  { id: 'open', label: 'در جریان', matches: (r) => r.status === 'pending' || r.status === 'returned' },
  { id: 'approved', label: 'پست‌های باز', matches: (r) => r.status === 'approved' },
  { id: 'all', label: 'همه', matches: () => true },
];

const RequestCard: React.FC<{ request: StaffingRequestView; onOpen: () => void; focused: boolean }> = ({ request: r, onOpen, focused }) => (
  <li>
    <button
      type="button"
      onClick={onOpen}
      className={`w-full text-right p-4 rounded-2xl border bg-white hover:border-red-300 transition-colors ${r.waitingOnMe ? 'border-amber-300' : 'border-line'} ${focused ? 'ring-2 ring-violet-400' : ''}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-bold text-faint" dir="ltr">{toPersianDigits(r.number)}</span>
        <span className="text-sm font-black text-ink">{r.jobTitle}</span>
        <span className="text-xs text-muted">· {toPersianDigits(r.headcount)} نفر · {r.department}</span>
        <span className="flex-1" />
        <RequestStatusPill status={r.status} />
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
        <span>درخواست: {r.requester.name} · {toPersianDigits(r.requestDate)}</span>
        <span>{r.grade ? `ردهٔ قطعی: ${gradeLabel(r.grade)}` : `ردهٔ پیشنهادی: ${gradeLabel(r.proposedGrade)}`}</span>
        {r.status === 'pending' && r.currentStep && (
          <span className={`flex items-center gap-1 ${r.waitingOnMe ? 'text-amber-800 font-bold' : ''}`}>
            <Clock className="w-3.5 h-3.5" />
            {r.waitingOnMe ? 'منتظر تصمیم شما' : `نزد ${STEP_SIGNERS[r.currentStep]}${r.waitingOn.length ? ` (${r.waitingOn.map((p) => p.name).join('، ')})` : ''}`}
            {r.daysWaiting > 0 && ` · ${toPersianDigits(r.daysWaiting)} روز`}
          </span>
        )}
        {r.status === 'returned' && <span className={r.waitingOnMe ? 'text-amber-800 font-bold' : ''}>{r.waitingOnMe ? 'برای اصلاح نزد شماست' : 'نزد درخواست‌کننده برای اصلاح'}</span>}
        {r.stuck && (
          <span className="flex items-center gap-1 text-danger-800 font-bold">
            <AlertTriangle className="w-3.5 h-3.5" /> تأییدکننده تعیین نشده
          </span>
        )}
      </div>
    </button>
  </li>
);

const candidateOrder = (a: ApplicationView) => (a.waitingOnMe ? 0 : a.status === 'active' ? 1 : a.status === 'waitlist' ? 2 : 3);

/** Every candidate this person may see, across posts: the ones waiting on them first, then the ones still in the running. */
const CandidatesList: React.FC<{ applications: ApplicationView[] }> = ({ applications }) => {
  const [open, setOpen] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const shown = applications
    .filter((a) => !query.trim() || `${a.candidate.fullName} ${a.request.jobTitle} ${a.request.department}`.includes(query.trim()))
    .sort((a, b) => candidateOrder(a) - candidateOrder(b) || b.updatedAt.localeCompare(a.updatedAt));
  return (
    <div className="space-y-3" role="tabpanel">
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="جست‌وجوی نام متقاضی، شغل یا واحد…"
        aria-label="جست‌وجوی متقاضیان"
        className="w-full sm:w-80 px-3 py-2 rounded-xl border border-line-strong text-sm bg-white"
      />
      {shown.length === 0 ? (
        <EmptyState icon={<Briefcase />} title="متقاضی‌ای در این فهرست نیست." hint="متقاضیان هر پست باز از صفحهٔ همان درخواست، بخش «متقاضیان»، ثبت می‌شوند." />
      ) : (
        <ul className="divide-y divide-line border border-line rounded-2xl overflow-hidden bg-white">
          {shown.map((a) => (
            <li key={a.id}>
              <button type="button" onClick={() => setOpen(a.id)} className={`w-full text-right px-4 py-3 hover:bg-surface flex flex-wrap items-center gap-2 ${a.waitingOnMe ? 'bg-amber-50' : ''}`}>
                <span className="text-sm font-bold text-ink">{a.candidate.fullName}</span>
                <span className="text-xs text-muted">
                  {a.request.jobTitle} · {a.request.department} · {toPersianDigits(a.request.number)}
                </span>
                <span className="flex-1" />
                {a.waitingOnMe && <span className="text-xs font-bold text-amber-800">منتظر نظر شما</span>}
                <ScreeningPill screening={a.screening} grade={a.resumeGrade} />
                <ReviewPill review={a.managerReview} />
                <ApplicationStatusPill application={a} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && <ApplicationModal id={open} onClose={() => setOpen(null)} />}
    </div>
  );
};

/** The interviews this person takes: results due first, then the coming ones, then the past. */
const MyInterviewsList: React.FC<{ interviews: MyInterview[] }> = ({ interviews }) => {
  const [open, setOpen] = useState<string | null>(null);
  const rank = (i: MyInterview) => (i.due ? 0 : i.submitted ? 2 : 1);
  const shown = [...interviews].sort((a, b) => rank(a) - rank(b) || `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
  return (
    <div className="space-y-3" role="tabpanel">
      {shown.length === 0 ? (
        <EmptyState icon={<Briefcase />} title="مصاحبه‌ای به شما سپرده نشده است." />
      ) : (
        <ul className="divide-y divide-line border border-line rounded-2xl overflow-hidden bg-white">
          {shown.map((i) => (
            <li key={i.id}>
              <button type="button" onClick={() => setOpen(i.applicationId)} className={`w-full text-right px-4 py-3 hover:bg-surface flex flex-wrap items-center gap-2 ${i.due ? 'bg-amber-50' : ''}`}>
                <span className="text-sm font-bold text-ink">{i.candidate}</span>
                <span className="text-xs text-muted">
                  {interviewKindLabel(i.kind)} · {i.request.jobTitle} · {i.request.department}
                </span>
                <span className="flex-1" />
                <span className="text-xs text-muted">
                  {toPersianDigits(`${i.date} ساعت ${i.time}`)}
                  {i.location ? ` · ${i.location}` : ''}
                </span>
                {i.due && <span className="text-xs font-bold text-amber-800">منتظر نتیجهٔ شما</span>}
                {i.submitted && <span className="text-xs font-bold text-emerald-800">نتیجه ثبت شد</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && <ApplicationModal id={open} onClose={() => setOpen(null)} />}
    </div>
  );
};

/** The requests this person may read, with the ones waiting on them first, and a new request for unit heads. */
const RequestsView: React.FC<{ framed: boolean }> = ({ framed }) => {
  const { focusId, setActiveTab, appSettings } = usePortal();
  const summary = useRecruitmentSummary();
  const { data, error } = useRequestList(true);
  const [view, setView] = useState<View | null>(null);
  const [form, setForm] = useState<{ request?: StaffingRequestView } | null>(null);
  const requests = useMemo(() => data?.requests ?? [], [data]);
  const { data: candidateData } = useAllApplications(true);
  const applications = candidateData?.applications ?? [];
  const waitingCount = requests.filter((r) => r.waitingOnMe).length;
  const reviewsWaiting = applications.filter((a) => a.waitingOnMe).length;
  const { data: myInterviews } = useMyInterviews(Boolean(summary?.interviews));
  const interviewsDue = (myInterviews ?? []).filter((i) => i.due).length;
  const onlyInterviews = data !== null && requests.length === 0 && (myInterviews?.length ?? 0) > 0;
  const current =
    view ??
    (focusId === 'committees'
      ? 'committees'
      : focusId === 'onboarding' || focusId?.startsWith('onboarding-')
      ? 'onboarding'
      : focusId === 'interviews' || onlyInterviews
      ? 'interviews'
      : waitingCount > 0
        ? 'waiting'
        : reviewsWaiting > 0
          ? 'candidates'
          : interviewsDue > 0
            ? 'interviews'
            : 'open');
  const shown = requests
    .filter(VIEWS.find((v) => v.id === current)?.matches ?? (() => false))
    .sort((a, b) => Number(b.waitingOnMe) - Number(a.waitingOnMe) || b.createdAt.localeCompare(a.createdAt));
  const openId =
    focusId && focusId !== 'settings' && focusId !== 'new' && focusId !== 'interviews' && focusId !== 'committees' && !focusId.startsWith('onboarding') ? focusId : null;
  // «درخواست نیرو» in «اداری و منابع انسانی» opens the form straight away.
  const wantsNew = focusId === 'new' && Boolean(data && data.departments.length > 0);
  const tab = (id: View, label: React.ReactNode) => (
    <button
      key={id}
      type="button"
      role="tab"
      aria-selected={current === id}
      onClick={() => setView(id)}
      className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${current === id ? 'bg-action text-white border-action' : 'bg-white text-ink border-line-strong hover:bg-surface'}`}
    >
      {label}
    </button>
  );

  const actions = (
    <>
      {featureInPreview(appSettings, 'recruitment') && !(framed && featureInPreview(appSettings, 'hrServices')) && <span className="self-center px-2 py-0.5 text-xs font-bold bg-violet-100 text-violet-800 rounded-full">پیش‌نمایش</span>}
      {summary?.canManage && (
        <button type="button" onClick={() => setActiveTab('recruitment', 'settings')} className={secondaryButtonClass}>
          <Settings2 className="w-4 h-4" /> تنظیمات جذب
        </button>
      )}
      {data && data.departments.length > 0 && (
        <button type="button" onClick={() => setForm({})} className={primaryButtonClass}>
          <Plus className="w-4 h-4" /> درخواست نیروی تازه
        </button>
      )}
    </>
  );

  return (
    <div className="space-y-6">
      {/* Inside «اداری و منابع انسانی» the section's head is above; only the actions stay, beside the filters. */}
      {!framed && (
        <PageHeader
          icon={<Briefcase />}
          title="جذب و استخدام"
          description="درخواست نیرو (F-HR-010)، طرح‌ریزی مسیر جذب (F-HR-011)، متقاضیان، مصاحبه‌ها، کمیته‌ها، وضعیت جذب (F-HR-024) و جامعه‌پذیری (F-HR-033)."
        >
          {actions}
        </PageHeader>
      )}

      <div className="flex flex-wrap items-start gap-2">
        <div className="flex flex-wrap gap-2 flex-1" role="tablist" aria-label="درخواست‌ها">
          {VIEWS.map((v) => {
            const count = requests.filter(v.matches).length;
            return (
              <button
                key={v.id}
                type="button"
                role="tab"
                aria-selected={current === v.id}
                onClick={() => setView(v.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${current === v.id ? 'bg-action text-white border-action' : 'bg-white text-ink border-line-strong hover:bg-surface'}`}
              >
                {v.label} {count > 0 && <span className="opacity-80">({toPersianDigits(count)})</span>}
              </button>
            );
          })}
          {applications.length > 0 && (
            <button
              type="button"
              role="tab"
              aria-selected={current === 'candidates'}
              onClick={() => setView('candidates')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${current === 'candidates' ? 'bg-action text-white border-action' : 'bg-white text-ink border-line-strong hover:bg-surface'}`}
            >
              متقاضیان <span className="opacity-80">({toPersianDigits(applications.length)}{reviewsWaiting > 0 ? `، ${toPersianDigits(reviewsWaiting)} منتظر شما` : ''})</span>
            </button>
          )}
          {(myInterviews?.length ?? 0) > 0 && (
            <button
              type="button"
              role="tab"
              aria-selected={current === 'interviews'}
              onClick={() => setView('interviews')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${current === 'interviews' ? 'bg-action text-white border-action' : 'bg-white text-ink border-line-strong hover:bg-surface'}`}
            >
              مصاحبه‌های من <span className="opacity-80">({toPersianDigits(myInterviews!.length)}{interviewsDue > 0 ? `، ${toPersianDigits(interviewsDue)} منتظر نتیجه` : ''})</span>
            </button>
          )}
          {summary?.committees && tab('committees', 'کمیته‌ها')}
          {summary?.tracker && tab('tracker', 'وضعیت جذب (F-HR-024)')}
          {summary?.onboarding && tab('onboarding', 'جامعه‌پذیری')}
        </div>
        {framed && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>

      {current === 'onboarding' ? (
        <OnboardingView />
      ) : current === 'committees' ? (
        <CommitteesView />
      ) : current === 'tracker' ? (
        <TrackerView />
      ) : current === 'interviews' ? (
        <MyInterviewsList interviews={myInterviews ?? []} />
      ) : current === 'candidates' ? (
        <CandidatesList applications={applications} />
      ) : !data ? (
        <p className="text-sm text-muted text-center py-10" role="status">{error ? 'فهرست درخواست‌ها دریافت نشد.' : 'در حال دریافت…'}</p>
      ) : shown.length === 0 ? (
        <EmptyState
          icon={<Briefcase />}
          title={current === 'waiting' ? 'درخواستی منتظر شما نیست.' : 'درخواستی در این فهرست نیست.'}
          hint={data.departments.length > 0 ? 'برای نیروی تازه، «درخواست نیروی تازه» را بزنید.' : undefined}
        />
      ) : (
        <ul className="space-y-3" role="tabpanel">
          {shown.map((r) => (
            <RequestCard key={r.id} request={r} focused={r.id === openId} onOpen={() => setActiveTab('recruitment', r.id)} />
          ))}
        </ul>
      )}

      {openId && (
        <RequestDetailModal
          id={openId}
          onClose={() => setActiveTab('recruitment')}
          onEdit={(detail) => setForm({ request: detail })}
        />
      )}
      {(form || wantsNew) && data && (
        <RequestFormModal
          departments={data.departments}
          request={form?.request}
          onClose={() => {
            setForm(null);
            if (focusId === 'new') setActiveTab('recruitment');
          }}
          onSaved={(id) => {
            setForm(null);
            setActiveTab('recruitment', id);
          }}
        />
      )}
    </div>
  );
};

/** «جذب و استخدام»: only managers and the people of a request reach it; others are told so. */
export const RecruitmentPage: React.FC = () => {
  const { focusId, isGuest } = usePortal();
  const summary = useRecruitmentSummary();
  const { hostsRecruitment } = useHrSection();
  if (isGuest) return null;
  if (summary === null) return <p className="text-sm text-muted text-center py-10" role="status">در حال دریافت…</p>;
  if (!summary.canSee && !summary.canManage) {
    return (
      <EmptyState
        icon={<Briefcase />}
        title="این بخش فقط برای مدیران است."
        hint="درخواست نیرو را مسئول هر واحد ثبت می‌کند و فقط مدیران و کسانی که در یک درخواست نقش دارند آن را می‌بینند."
      />
    );
  }
  if (focusId === 'settings') return <RecruitmentSettingsView />;
  // Once «اداری و منابع انسانی» is on, this is one tab of it.
  return hostsRecruitment ? (
    <HrFrame current="recruitment">
      <RequestsView framed />
    </HrFrame>
  ) : (
    <RequestsView framed={false} />
  );
};
