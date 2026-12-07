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

type View = 'waiting' | 'open' | 'approved' | 'all';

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
          <span className="flex items-center gap-1 text-red-800 font-bold">
            <AlertTriangle className="w-3.5 h-3.5" /> تأییدکننده تعیین نشده
          </span>
        )}
      </div>
    </button>
  </li>
);

/** The requests this person may read, with the ones waiting on them first, and a new request for unit heads. */
const RequestsView: React.FC = () => {
  const { focusId, setActiveTab, appSettings } = usePortal();
  const summary = useRecruitmentSummary();
  const { data, error } = useRequestList(true);
  const [view, setView] = useState<View | null>(null);
  const [form, setForm] = useState<{ request?: StaffingRequestView } | null>(null);
  const requests = useMemo(() => data?.requests ?? [], [data]);
  const waitingCount = requests.filter((r) => r.waitingOnMe).length;
  const current = view ?? (waitingCount > 0 ? 'waiting' : 'open');
  const shown = requests
    .filter(VIEWS.find((v) => v.id === current)!.matches)
    .sort((a, b) => Number(b.waitingOnMe) - Number(a.waitingOnMe) || b.createdAt.localeCompare(a.createdAt));
  const openId = focusId && focusId !== 'settings' ? focusId : null;

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<Briefcase />}
        title="جذب و استخدام"
        description="درخواست نیروی واحدها (F-HR-010) و گردش تأیید آن: مسئول واحد، معاونت، مدیر منابع انسانی و مدیرعامل یا قائم‌مقام."
      >
        {featureInPreview(appSettings, 'recruitment') && <span className="self-center px-2 py-0.5 text-xs font-bold bg-violet-100 text-violet-800 rounded-full">پیش‌نمایش</span>}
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
      </PageHeader>

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="درخواست‌ها">
        {VIEWS.map((v) => {
          const count = requests.filter(v.matches).length;
          return (
            <button
              key={v.id}
              type="button"
              role="tab"
              aria-selected={current === v.id}
              onClick={() => setView(v.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${current === v.id ? 'bg-brand-deep text-white border-brand-deep' : 'bg-white text-ink border-line-strong hover:bg-surface'}`}
            >
              {v.label} {count > 0 && <span className="opacity-80">({toPersianDigits(count)})</span>}
            </button>
          );
        })}
      </div>

      {!data ? (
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
      {form && data && (
        <RequestFormModal
          departments={data.departments}
          request={form.request}
          onClose={() => setForm(null)}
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
  return focusId === 'settings' ? <RecruitmentSettingsView /> : <RequestsView />;
};
