import React, { useId, useState } from 'react';
import toast from 'react-hot-toast';
import { Plus, UserRoundCheck } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { JalaliDateInput } from '../common/JalaliDateInput';
import { EmptyState } from '../common/Placeholder';
import { labelClass, Modal, primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { api, errorMessage } from '../../lib/api';
import { formatDate, todayJalali, toPersianDigits } from '../../lib/jalali';
import { recruitmentChanged } from './recruitmentStore';
import { useOnboardingList } from './onboardingStore';
import { OnboardingModal, OnboardingStatusPill } from './OnboardingModal';
import { REVIEW_STATUS_LABELS } from '../../../shared/probation';
import { PersonSelect } from './HiringPlanPanel';

// Phase 3: the onboarding plans HR, the CEO and the units' heads follow; a tap opens one.

const RenewalForm: React.FC<{ onClose: () => void; onMade: (id: string) => void }> = ({ onClose, onMade }) => {
  const id = useId();
  const [employeeId, setEmployeeId] = useState<string | null>(null);
  const [startDate, setStartDate] = useState(todayJalali());
  const [busy, setBusy] = useState(false);
  const make = async () => {
    if (!employeeId) return;
    setBusy(true);
    try {
      const made = await api.post<{ id: string }>('/api/recruitment/onboarding', { employeeId, startDate });
      recruitmentChanged();
      onMade(made.id);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title="تجدید جامعه‌پذیری"
      subtitle="برنامه‌ای از روی الگو، برای همکاری که الان در شرکت است"
      icon={<UserRoundCheck className="w-5 h-5" />}
      onClose={onClose}
      size="md"
      footer={
        <>
          <button type="button" onClick={make} disabled={!employeeId || busy} className={primaryButtonClass}>
            <Plus className="w-4 h-4" /> ساخت برنامه
          </button>
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            انصراف
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div>
          <label htmlFor={`${id}-who`} className={labelClass}>همکار</label>
          <PersonSelect id={`${id}-who`} value={employeeId} onChange={setEmployeeId} empty="انتخاب کنید" />
        </div>
        <div>
          <label htmlFor={`${id}-start`} className={labelClass}>شروع برنامه</label>
          <JalaliDateInput id={`${id}-start`} value={startDate} onChange={setStartDate} required />
        </div>
      </div>
    </Modal>
  );
};

export const OnboardingView: React.FC = () => {
  const { focusId, setActiveTab } = usePortal();
  const { data, error } = useOnboardingList(true);
  const [renewal, setRenewal] = useState(false);
  const openId = focusId?.startsWith('onboarding-') ? focusId.slice('onboarding-'.length) : null;
  const plans = [...(data?.plans ?? [])].sort((a, b) => Number(b.waitingOnMe) - Number(a.waitingOnMe) || b.startDate.localeCompare(a.startDate));
  return (
    <div className="space-y-3" role="tabpanel">
      {data?.canCreate && (
        <div className="flex justify-end">
          <button type="button" onClick={() => setRenewal(true)} className={secondaryButtonClass}>
            <Plus className="w-4 h-4" /> تجدید جامعه‌پذیری همکار فعلی
          </button>
        </div>
      )}
      {!data ? (
        <p className="text-sm text-muted text-center py-10" role="status">{error ? 'برنامه‌ها دریافت نشد.' : 'در حال دریافت…'}</p>
      ) : plans.length === 0 ? (
        <EmptyState icon={<UserRoundCheck />} title="هنوز برنامهٔ جامعه‌پذیری‌ای نیست." hint="با ثبت استخدام هر متقاضی، پیش‌نویس برنامهٔ او خودکار ساخته می‌شود." />
      ) : (
        <ul className="space-y-2">
          {plans.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => setActiveTab('recruitment', `onboarding-${p.id}`)}
                className={`w-full text-right p-4 rounded-2xl border bg-white hover:bg-surface flex flex-wrap items-center gap-x-3 gap-y-1 ${p.waitingOnMe ? 'border-amber-400' : 'border-line'}`}
              >
                <span className="font-black text-ink">{p.personName}</span>
                <span className="text-sm text-muted">
                  {p.jobTitle} · {p.department}
                </span>
                <OnboardingStatusPill status={p.status} />
                {(p.reviewStatus === 'open' || p.reviewStatus === 'ceo') && (
                  <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-violet-100 text-violet-900">{REVIEW_STATUS_LABELS[p.reviewStatus]}</span>
                )}
                {p.waitingOnMe && <span className="text-xs font-bold text-amber-800">منتظر شما</span>}
                <span className="flex-1" />
                <span className="text-xs text-muted">
                  شروع {formatDate(p.startDate)} · {toPersianDigits(p.progress.done)}/{toPersianDigits(p.progress.total)}
                  {p.progress.overdue > 0 && <span className="text-danger-700 font-bold"> · {toPersianDigits(p.progress.overdue)} عقب</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {openId && <OnboardingModal id={openId} onClose={() => setActiveTab('recruitment', 'onboarding')} />}
      {renewal && (
        <RenewalForm
          onClose={() => setRenewal(false)}
          onMade={(id) => {
            setRenewal(false);
            setActiveTab('recruitment', `onboarding-${id}`);
          }}
        />
      )}
    </div>
  );
};
