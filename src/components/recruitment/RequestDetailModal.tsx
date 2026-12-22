import React, { useEffect, useId, useState } from 'react';
import toast from 'react-hot-toast';
import { Ban, Check, CheckCircle2, Circle, Clock, FileText, Lock, Pencil, Printer, RotateCcw, XCircle } from 'lucide-react';
import { Modal, inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { usePortal } from '../../context/PortalContext';
import { PrintPortal } from '../common/PrintSheet';
import { api, errorMessage } from '../../lib/api';
import { showFieldErrors } from '../../lib/fieldErrors';
import { formatDateTime, toPersianDigits } from '../../lib/jalali';
import {
  ACTION_LABELS,
  COMMENT_MAX,
  type Decision,
  GRADES,
  type Grade,
  gradeLabel,
  originLabel,
} from '../../../shared/recruitment';
import { recruitmentChanged, useRequestDetail, type StaffingRequestDetail } from './recruitmentStore';
import { currentRound, RequestStatusPill, signaturesOf } from './parts';
import { StaffingRequestSheet } from './StaffingRequestSheet';
import { CandidatesPanel } from './CandidatesPanel';
import { HiringPlanPanel, HiringPlanSheet, PlanStatusPill } from './HiringPlanPanel';
import { useHiringPlan } from './hiringStore';

const Field: React.FC<{ label: string; children: React.ReactNode; wide?: boolean }> = ({ label, children, wide }) => (
  <div className={wide ? 'sm:col-span-2' : undefined}>
    <dt className="text-xs font-bold text-muted">{label}</dt>
    <dd className="text-sm text-ink whitespace-pre-line">{children || <span className="text-faint">—</span>}</dd>
  </div>
);

/** The unit's own request, then each step: signed, waiting (on whom, since when) or still ahead. */
const StepList: React.FC<{ detail: StaffingRequestDetail }> = ({ detail }) => {
  const round = currentRound(detail);
  const sent = round[0];
  return (
    <ol className="space-y-2" aria-label="گردش تأیید">
      <li className="flex items-start gap-2.5">
        <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
        <div className="text-sm">
          <span className="font-bold text-ink">درخواست واحد</span>
          <span className="text-muted"> · {detail.requester.name}{sent ? ` · ${formatDateTime(sent.at)}` : ''}</span>
        </div>
      </li>
      {detail.steps.filter((s) => s.state !== 'skipped').map((s) => {
        const signed = signaturesOf(round, s.step);
        const current = s.state === 'current' && detail.status === 'pending';
        const icon =
          s.state === 'done' || (signed.length > 0 && !current) ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
          ) : current ? (
            <Clock className="w-5 h-5 text-amber-600 shrink-0" />
          ) : (
            <Circle className="w-5 h-5 text-faint shrink-0" />
          );
        return (
          <li key={s.step} className="flex items-start gap-2.5">
            {icon}
            <div className="text-sm min-w-0">
              <span className="font-bold text-ink">{s.label}</span>
              {signed.map((e) => (
                <span key={e.id} className="block text-xs text-muted">
                  {e.action === 'auto_approved' ? 'با ثبت درخواست' : 'تأیید'}: {e.actorName} · {formatDateTime(e.at)}
                </span>
              ))}
              {current && (
                <span className="block text-xs text-amber-800">
                  منتظر {detail.waitingOn.map((p) => (p.for ? `${p.name} (جانشین ${p.for})` : p.name)).join('، ') || 'تأییدکننده'}
                  {s.rule === 'all' && s.approvers.length > 1 ? ' (همه باید تأیید کنند)' : s.approvers.length > 1 ? ' (تأیید یکی کافی است)' : ''}
                  {detail.daysWaiting > 0 ? ` · ${toPersianDigits(detail.daysWaiting)} روز` : ''}
                </span>
              )}
              {s.state === 'later' && s.approvers.length > 0 && <span className="block text-xs text-faint">{s.approvers.map((p) => p.name).join('، ')}</span>}
            </div>
          </li>
        );
      })}
      {detail.stuck && (
        <li role="alert" className="p-2.5 rounded-xl bg-red-50 text-red-800 text-xs font-bold">
          برای این مرحله کسی که بتواند تأیید کند تعیین نشده است. مدیر جذب باید در «تنظیمات جذب» یا منابع انسانی در «ساختار سازمانی» آن را درست کند.
        </li>
      )}
    </ol>
  );
};

const History: React.FC<{ detail: StaffingRequestDetail }> = ({ detail }) => (
  <ol className="space-y-2 text-xs" aria-label="تاریخچه">
    {detail.events.map((e) => (
      <li key={e.id} className="flex flex-wrap gap-x-2 gap-y-0.5 border-r-2 border-line pr-2.5">
        <span className="font-bold text-ink">{ACTION_LABELS[e.action]}</span>
        {e.signer && <span className="text-muted">({e.signer})</span>}
        <span className="text-ink-soft">{e.actorName}</span>
        <span className="text-faint">{formatDateTime(e.at)}</span>
        {e.grade && <span className="text-ink-soft">ردهٔ قطعی: {gradeLabel(e.grade)}</span>}
        {e.comment && <span className="basis-full text-ink-soft whitespace-pre-line">«{e.comment}»</span>}
      </li>
    ))}
  </ol>
);

/** The approver's box: a comment, the grade at the HR step, and approve, return or reject. */
const DecisionBox: React.FC<{ detail: StaffingRequestDetail; onDone: () => void }> = ({ detail, onDone }) => {
  const { currentUser } = usePortal();
  const id = useId();
  const [comment, setComment] = useState('');
  const [grade, setGrade] = useState<Grade>(detail.grade ?? detail.proposedGrade);
  const [busy, setBusy] = useState<Decision | null>(null);
  const decide = async (decision: Decision) => {
    const why = decision === 'reject' ? 'علت رد را بنویسید.' : 'بنویسید چه چیزی باید اصلاح شود.';
    if (showFieldErrors({ [`${id}-comment`]: decision !== 'approve' && !comment.trim() && why })) return;
    setBusy(decision);
    try {
      await api.post(`/api/recruitment/requests/${detail.id}/decision`, { decision, comment: comment.trim(), ...(detail.can.setGrade ? { grade } : {}) });
      toast.success(decision === 'approve' ? 'تأیید شما ثبت شد.' : decision === 'reject' ? 'درخواست رد شد.' : 'درخواست برای اصلاح برگشت.');
      recruitmentChanged();
      onDone();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };
  const step = detail.steps.find((s) => s.step === detail.currentStep);
  const inPlaceOf = detail.waitingOn.find((p) => p.id === currentUser?.id)?.for;
  return (
    <section className="p-4 rounded-2xl border-2 border-amber-300 bg-amber-50/60 space-y-3" aria-label="تصمیم شما">
      <h3 className="text-sm font-black text-ink">{step?.label ?? 'تصمیم شما'}</h3>
      {inPlaceOf && <p className="text-xs font-bold text-ink-soft">به جانشینی از {inPlaceOf}</p>}
      {step?.hint && <p className="text-xs text-ink-soft">{step.hint}</p>}
      {detail.can.setGrade && (
        <fieldset>
          <legend className={labelClass}>ردهٔ قطعی <span className="font-normal text-faint">(پیشنهاد واحد: {gradeLabel(detail.proposedGrade)})</span></legend>
          <div className="flex flex-wrap gap-4 text-sm">
            {GRADES.map((g) => (
              <label key={g.id} className="flex items-center gap-1.5 cursor-pointer">
                <input type="radio" name={`${id}-grade`} checked={grade === g.id} onChange={() => setGrade(g.id)} className="accent-red-700" />
                {g.label} <span className="text-xs text-muted">({g.hint})</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <div>
        <label htmlFor={`${id}-comment`} className={labelClass}>بررسی و نظر <span className="font-normal text-faint">(برای رد یا برگشت الزامی است)</span></label>
        <textarea id={`${id}-comment`} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={COMMENT_MAX} rows={3} className={inputClass} />
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => decide('approve')} disabled={busy !== null} className={primaryButtonClass}>
          <Check className="w-4 h-4" /> {step?.approveLabel || 'تأیید'}
        </button>
        {detail.can.decisions.includes('return') && (
          <button type="button" onClick={() => decide('return')} disabled={busy !== null} className={secondaryButtonClass}>
            <RotateCcw className="w-4 h-4" /> برگشت برای اصلاح
          </button>
        )}
        {detail.can.decisions.includes('reject') && (
          <button type="button" onClick={() => decide('reject')} disabled={busy !== null} className={`${secondaryButtonClass} text-danger-800`}>
            <XCircle className="w-4 h-4" /> رد
          </button>
        )}
      </div>
      <p className="text-xs text-muted flex items-center gap-1">
        <Lock className="w-3.5 h-3.5" /> تأیید شما با نام و زمان به‌جای امضا ثبت می‌شود و بعداً ویرایش نمی‌شود.
      </p>
    </section>
  );
};

/** Cancelling a request or closing a post, with the reason that goes into the history. */
const EndBox: React.FC<{ detail: StaffingRequestDetail; kind: 'cancel' | 'close'; onDone: () => void; onBack: () => void }> = ({ detail, kind, onDone, onBack }) => {
  const id = useId();
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!comment.trim()) return;
    setBusy(true);
    try {
      await api.post(`/api/recruitment/requests/${detail.id}/${kind}`, { comment: comment.trim() });
      toast.success(kind === 'cancel' ? 'درخواست لغو شد.' : 'پست بسته شد.');
      recruitmentChanged();
      onDone();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="p-4 rounded-2xl border border-line-strong bg-surface space-y-3">
      <label htmlFor={`${id}-why`} className={labelClass}>{kind === 'cancel' ? 'علت لغو درخواست' : 'علت بستن پست (مثلاً استخدام شد)'}</label>
      <textarea id={`${id}-why`} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={COMMENT_MAX} rows={2} className={inputClass} />
      <div className="flex gap-2">
        <button type="button" onClick={submit} disabled={busy || !comment.trim()} className={primaryButtonClass}>
          {kind === 'cancel' ? 'لغو درخواست' : 'بستن پست'}
        </button>
        <button type="button" onClick={onBack} className={secondaryButtonClass}>انصراف</button>
      </div>
    </section>
  );
};

interface Props {
  id: string;
  onClose: () => void;
  onEdit: (detail: StaffingRequestDetail) => void;
  /** Opens on the candidates of an approved post (from the candidates list or a review notification). */
  initialTab?: 'form' | 'candidates' | 'plan';
}

/** One request: the form's fields, where it is in its chain, its history, and what this person may do. */
export const RequestDetailModal: React.FC<Props> = ({ id, onClose, onEdit, initialTab }) => {
  const { data: detail, error } = useRequestDetail(id);
  const [ending, setEnding] = useState<'cancel' | 'close' | null>(null);
  useEffect(() => setEnding(null), [detail?.status]);
  // An approved post has its candidates; they open first, since that is where the work is.
  const hasCandidates = detail?.status === 'approved' || detail?.status === 'closed';
  const [tab, setTab] = useState<'form' | 'candidates' | 'plan' | null>(null);
  // A grade-1 post has its hiring plan (F-HR-011); a plan waiting on this person opens first.
  const { data: plan, error: planError } = useHiringPlan(hasCandidates ? id : null);
  const hasPlan = hasCandidates && Boolean(plan?.applies);
  const shownTab = hasCandidates ? (tab ?? initialTab ?? (plan?.can.decide ? 'plan' : detail?.status === 'approved' ? 'candidates' : 'form')) : 'form';

  return (
    <Modal
      title={detail ? `درخواست نیروی ${toPersianDigits(detail.number)}` : 'درخواست نیرو'}
      subtitle={detail ? `${detail.jobTitle} · ${detail.department}` : undefined}
      icon={<FileText className="w-5 h-5" />}
      onClose={onClose}
      size="xl"
      footer={
        <div className="w-full flex flex-wrap justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            {detail?.can.edit && (
              <button type="button" onClick={() => onEdit(detail)} className={primaryButtonClass}>
                <Pencil className="w-4 h-4" /> اصلاح و ارسال دوباره
              </button>
            )}
            {detail?.can.cancel && !ending && (
              <button type="button" onClick={() => setEnding('cancel')} className={secondaryButtonClass}>
                <Ban className="w-4 h-4" /> لغو درخواست
              </button>
            )}
            {detail?.can.close && !ending && (
              <button type="button" onClick={() => setEnding('close')} className={secondaryButtonClass}>
                <Lock className="w-4 h-4" /> بستن پست
              </button>
            )}
          </div>
          <div className="flex gap-2">
            {detail && (
              <button type="button" onClick={() => window.print()} className={secondaryButtonClass}>
                <Printer className="w-4 h-4" /> چاپ فرم
              </button>
            )}
            <button type="button" onClick={onClose} className={secondaryButtonClass}>بستن</button>
          </div>
        </div>
      }
    >
      {!detail ? (
        <p className="py-10 text-center text-sm text-muted" role="status">
          {error ? 'این درخواست پیدا نشد یا اجازهٔ دیدن آن را ندارید.' : 'در حال دریافت…'}
        </p>
      ) : (
        <div className="space-y-5">
          {hasCandidates && (
            <div className="flex gap-2" role="tablist" aria-label="بخش‌های درخواست">
              {(
                [
                  ['form', 'فرم درخواست'],
                  ...(hasPlan ? ([['plan', 'طرح‌ریزی مسیر جذب']] as const) : []),
                  ['candidates', 'متقاضیان'],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={shownTab === value}
                  onClick={() => setTab(value)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${shownTab === value ? 'bg-action text-white border-action' : 'bg-white text-ink border-line-strong hover:bg-surface'}`}
                >
                  {label}
                  {value === 'plan' && plan?.plan && (
                    <span className="mr-1.5 inline-block align-middle">
                      <PlanStatusPill status={plan.plan.status} />
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
          {shownTab === 'candidates' ? (
            <CandidatesPanel requestId={detail.id} />
          ) : shownTab === 'plan' ? (
            <HiringPlanPanel requestId={detail.id} data={plan} error={planError} />
          ) : (
          <>
          <div className="flex flex-wrap items-center gap-2">
            <RequestStatusPill status={detail.status} />
            <span className="text-xs text-muted">
              {detail.formCode}، بازنگری {toPersianDigits(detail.formRevision)}
            </span>
          </div>

          {detail.can.decide && <DecisionBox detail={detail} onDone={() => undefined} />}
          {ending && <EndBox detail={detail} kind={ending} onDone={() => setEnding(null)} onBack={() => setEnding(null)} />}

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
            <Field label="شغل مورد نیاز">{detail.jobTitle}</Field>
            <Field label="تعداد نیروی مورد نیاز">{toPersianDigits(detail.headcount)}</Field>
            <Field label="واحد درخواست‌کننده">{detail.department}</Field>
            <Field label="درخواست‌کننده">{detail.requester.name}</Field>
            <Field label="تاریخ درخواست">{toPersianDigits(detail.requestDate)}</Field>
            <Field label="منشأ">{originLabel(detail.origin)}</Field>
            <Field label="ردهٔ پیشنهادی">{gradeLabel(detail.proposedGrade)}</Field>
            <Field label="ردهٔ قطعی">{detail.grade ? gradeLabel(detail.grade) : 'هنوز تعیین نشده'}</Field>
            <Field label="توضیحات" wide>{detail.jobNotes}</Field>
            <Field label="علت درخواست نیرو" wide>{detail.reason}</Field>
          </dl>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <section>
              <h3 className="text-sm font-black text-ink mb-2">گردش تأیید</h3>
              <StepList detail={detail} />
            </section>
            <section>
              <h3 className="text-sm font-black text-ink mb-2">تاریخچه</h3>
              <History detail={detail} />
            </section>
          </div>
          </>
          )}
          <PrintPortal>
            {shownTab === 'plan' && plan?.plan ? <HiringPlanSheet data={plan} number={detail.number} jobTitle={detail.jobTitle} /> : <StaffingRequestSheet detail={detail} />}
          </PrintPortal>
        </div>
      )}
    </Modal>
  );
};
