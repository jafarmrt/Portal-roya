import React, { useId } from 'react';
import { Check, Circle, Clock, MinusCircle } from 'lucide-react';
import { inputClass, labelClass } from '../common/Modal';
import { JALALI_MONTH_NAMES, toJalali, toLatinDigits, toPersianDigits } from '../../lib/jalali';
import {
  AMOUNT_MAX,
  batchLabel,
  formatRial,
  HR_FORMS,
  HR_STEP_LABELS,
  HR_STEP_SIGNERS,
  type HrFormId,
  type HrStatus,
  hrStatusLabel,
  isSettlementStep,
  type MissionData,
  rialWords,
} from '../../../shared/hrServices';
import type { ChainPreview, HrRequestView, HrStepView } from './hrStore';

/** «آذر ۱۴۰۵» for 'YYYY/MM'. */
export const monthLabel = (month: string) => {
  const [y, m] = month.split('/').map(Number);
  return y && m ? `${JALALI_MONTH_NAMES[m - 1]} ${toPersianDigits(y)}` : '';
};

/** The current month and the next ones, 'YYYY/MM'. */
export function monthsFrom(current: string, count: number) {
  const [y, m] = current.split('/').map(Number);
  return Array.from({ length: count }, (_, i) => {
    const total = y * 12 + (m - 1) + i;
    return `${Math.floor(total / 12)}/${String((total % 12) + 1).padStart(2, '0')}`;
  });
}

/**
 * An amount in rials: typed with or without separators (Persian digits too), shown with them, with the
 * amount in words underneath so a missing zero is noticed at once.
 */
export const AmountInput: React.FC<{
  id?: string;
  label: string;
  value: number;
  onChange: (value: number) => void;
  hint?: React.ReactNode;
  disabled?: boolean;
  compact?: boolean;
}> = ({ id, label, value, onChange, hint, disabled, compact }) => {
  const own = useId();
  const inputId = id ?? own;
  return (
    <div>
      {label && (
        <label htmlFor={inputId} className={labelClass}>
          {label}
        </label>
      )}
      <div className="relative">
        <input
          id={inputId}
          inputMode="numeric"
          dir="ltr"
          value={value ? formatRial(value) : ''}
          placeholder="۰"
          disabled={disabled}
          onChange={(e) => {
            const digits = toLatinDigits(e.target.value).replace(/\D/g, '');
            const next = digits ? Math.min(Number(digits), AMOUNT_MAX) : 0;
            onChange(next);
          }}
          className={`${inputClass} pl-12 text-left font-bold tabular-nums`}
        />
        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-muted pointer-events-none">ریال</span>
      </div>
      {!compact && <p className="mt-1 text-xs text-ink-soft min-h-4">{value > 0 ? rialWords(value) : hint}</p>}
      {compact && value > 0 && <p className="mt-0.5 text-[12px] text-muted">{rialWords(value)}</p>}
    </div>
  );
};

const STATUS_STYLES: Record<HrStatus, string> = {
  pending: 'bg-amber-100 text-amber-900',
  returned: 'bg-orange-100 text-orange-900',
  rejected: 'bg-danger-100 text-danger-900',
  cancelled: 'bg-surface-strong text-muted',
  approved: 'bg-sky-100 text-sky-900',
  done: 'bg-emerald-100 text-emerald-900',
};

export const HrStatusPill: React.FC<{ request: Pick<HrRequestView, 'form' | 'status' | 'batch' | 'currentStep'> }> = ({ request: r }) => (
  <span className={`shrink-0 px-2 py-0.5 rounded-full text-xs font-bold ${STATUS_STYLES[r.status]}`}>{hrStatusLabel(r.form, r.status, Boolean(r.batch), r.currentStep)}</span>
);

/** Whether a mission's last day is behind; its settlement report is asked for after it. */
export const tripOver = (r: Pick<HrRequestView, 'data'>) => {
  const toDate = (r.data as Partial<MissionData>).toDate;
  return !toDate || toDate < toJalali(new Date());
};

/** One short line on where a request is: with whom and for how long, or what happened to it. */
export function whereItIs(r: HrRequestView): { text: string; mine: boolean } {
  if (r.status === 'returned') return { text: r.waitingOnMe ? 'برای اصلاح نزد شماست' : 'برگشت برای اصلاح', mine: r.waitingOnMe };
  if (r.status === 'pending' && r.currentStep) {
    if (r.currentStep === 'report' && !tripOver(r)) {
      const until = toPersianDigits((r.data as Partial<MissionData>).toDate ?? '');
      return { text: r.waitingOnMe ? `پس از برگشت (${until})، گزارش تسویه را بفرستید` : `در مأموریت تا ${until}`, mine: false };
    }
    if (r.waitingOnMe) {
      const text =
        r.currentStep === 'receipt'
          ? 'دریافت مساعده را تأیید کنید'
          : r.currentStep === 'payment'
            ? 'منتظر پرداخت شما'
            : r.currentStep === 'report'
              ? 'گزارش تسویهٔ مأموریت را بفرستید'
              : r.currentStep === 'settle'
                ? 'منتظر تسویهٔ شما'
                : r.currentStep === 'reportHead' || r.currentStep === 'reportHr'
                  ? 'هزینه‌های مأموریت منتظر تأیید شما'
                  : 'منتظر تأیید شما';
      return { text, mine: true };
    }
    if (r.stuck) return { text: `${HR_STEP_SIGNERS[r.currentStep]} تعیین نشده است`, mine: false };
    const who = r.waitingOn.map((p) => (p.for ? `${p.name} (جانشین ${p.for})` : p.name)).join('، ');
    if (r.currentStep === 'report') return { text: `منتظر گزارش تسویهٔ ${who || r.subject.name}`, mine: false };
    const days = r.daysWaiting > 0 ? ` · ${toPersianDigits(r.daysWaiting)} روز` : '';
    return { text: `نزد ${who || HR_STEP_SIGNERS[r.currentStep]}${days}`, mine: false };
  }
  if (r.status === 'approved' && r.form === 'advance') {
    return { text: r.batch ? `در ${batchLabel(r.batch.number)}، نزد مالی` : `در فهرست ${toPersianDigits(r.nextListDate ?? '')} برای مالی می‌رود`, mine: false };
  }
  return { text: hrStatusLabel(r.form, r.status, Boolean(r.batch)), mine: false };
}

/** What the request is about, in a few words. */
export function requestTitle(r: Pick<HrRequestView, 'form' | 'data' | 'amount' | 'subject' | 'mine'>) {
  if (r.form === 'mission') {
    const d = r.data as { destination?: string };
    return `${HR_FORMS.mission.label} به ${d.destination ?? ''}`;
  }
  if (r.form === 'insurance') {
    const d = r.data as { dependents?: unknown[] };
    const count = 1 + (d.dependents?.length ?? 0);
    return `${HR_FORMS.insurance.label} برای ${toPersianDigits(count)} نفر`;
  }
  return `${HR_FORMS.advance.label} ${formatRial(r.amount)} ریال`;
}

const StepIcon: React.FC<{ state: HrStepView['state'] }> = ({ state }) =>
  state === 'done' ? (
    <span className="w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
      <Check className="w-3.5 h-3.5" />
    </span>
  ) : state === 'current' ? (
    <span className="w-5 h-5 rounded-full bg-amber-500 text-white flex items-center justify-center shrink-0">
      <Clock className="w-3.5 h-3.5" />
    </span>
  ) : state === 'skipped' ? (
    <MinusCircle className="w-5 h-5 text-faint shrink-0" />
  ) : (
    <Circle className="w-5 h-5 text-line-strong shrink-0" />
  );

/**
 * The request's way, like a parcel tracker: the steps behind it, the one it waits on (with whom), and the
 * ones ahead. A mission's money steps are grouped after its approvals.
 */
export const ProgressLine: React.FC<{ request: HrRequestView; compact?: boolean }> = ({ request: r, compact }) => {
  const steps = r.steps.filter((s) => s.state !== 'skipped');
  const ended = r.status === 'rejected' || r.status === 'cancelled';
  return (
    <ol className={`flex ${compact ? 'gap-1' : 'flex-wrap gap-x-1 gap-y-2'} items-center`} aria-label="مسیر درخواست">
      <li className="flex items-center gap-1 text-xs text-emerald-800 font-bold">
        <StepIcon state="done" /> {compact ? '' : 'ارسال'}
      </li>
      {steps.map((s, i) => {
        const state = ended && s.state !== 'done' ? 'later' : s.state;
        // The settlement after the trip reads as its own stretch of the way.
        const settlementStarts = isSettlementStep(s.step) && (i === 0 || !isSettlementStep(steps[i - 1].step));
        return (
          <React.Fragment key={s.step}>
          {settlementStarts && !compact && (
            <li className="flex items-center gap-1 text-xs font-bold text-muted pr-1" aria-hidden="true">
              <span className="h-0.5 w-4 bg-line-strong" />
              تسویه:
            </li>
          )}
          <li className="flex items-center gap-1 text-xs min-w-0">
            <span className={`h-0.5 ${compact ? 'w-3' : 'w-4'} ${state === 'done' ? 'bg-emerald-600' : 'bg-line-strong'}`} aria-hidden="true" />
            <StepIcon state={state} />
            {!compact && (
              <span className={state === 'current' ? 'font-bold text-amber-900' : state === 'done' ? 'text-ink-soft' : 'text-faint'}>{HR_STEP_SIGNERS[s.step]}</span>
            )}
            <span className="sr-only">
              {HR_STEP_LABELS[s.step]}: {state === 'done' ? 'انجام شد' : state === 'current' ? 'در جریان' : 'بعداً'}
            </span>
          </li>
          </React.Fragment>
        );
      })}
    </ol>
  );
};

/** Before a form is sent: who it will go past, by name. */
export const ChainPreviewList: React.FC<{ preview: ChainPreview | null; hasMoney: boolean; form: HrFormId }> = ({ preview, hasMoney, form }) => {
  if (!preview) return <p className="text-xs text-muted">در حال دریافت مسیر…</p>;
  const steps = preview.steps.filter((s) => (hasMoney || !['finance', 'payment', 'receipt'].includes(s.step)) && !isSettlementStep(s.step));
  const settles = preview.steps.some((s) => isSettlementStep(s.step));
  return (
    <ol className="space-y-1.5" aria-label="مسیر تأیید">
      {steps.map((s, i) => (
        <li key={s.step} className="flex items-start gap-2 text-xs">
          <span className="w-5 h-5 rounded-full bg-surface-strong text-ink font-bold flex items-center justify-center shrink-0">{toPersianDigits(i + 1)}</span>
          <span className="min-w-0">
            <span className="font-bold text-ink">{HR_STEP_LABELS[s.step]}</span>
            <span className={`block ${s.approvers.length || s.passes ? 'text-muted' : 'text-danger-800 font-bold'}`}>
              {s.passes ? 'خودتان این مرحله را دارید؛ مستقیم به مرحلهٔ بعد می‌رود.' : s.approvers.length ? s.approvers.map((p) => p.name).join('، ') : 'کسی تعیین نشده است'}
            </span>
          </span>
        </li>
      ))}
      {settles && (
        <li className="flex items-start gap-2 text-xs">
          <span className="w-5 h-5 rounded-full bg-surface-strong text-ink font-bold flex items-center justify-center shrink-0">{toPersianDigits(steps.length + 1)}</span>
          <span>
            <span className="font-bold text-ink">بعد از برگشت: گزارش هزینه‌ها و تسویه</span>
            <span className="block text-muted">هزینه‌های واقعی را می‌نویسید؛ مدیر واحد و منابع انسانی تأیید می‌کنند و مالی تفاوت با مساعده را تسویه می‌کند.</span>
          </span>
        </li>
      )}
      {form === 'advance' && (
        <li className="flex items-start gap-2 text-xs">
          <span className="w-5 h-5 rounded-full bg-surface-strong text-ink font-bold flex items-center justify-center shrink-0">{toPersianDigits(steps.length + 1)}</span>
          <span>
            <span className="font-bold text-ink">فهرست مساعده برای مالی</span>
            <span className="block text-muted">تأیید مدیر مالی و واریز</span>
          </span>
        </li>
      )}
    </ol>
  );
};
