import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { ClipboardCheck, Gavel, Play, RotateCcw, Send } from 'lucide-react';
import { inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { Letterhead } from '../common/PrintSheet';
import { api, errorMessage } from '../../lib/api';
import { formatDate, formatDateTime, toPersianDigits } from '../../lib/jalali';
import {
  CONTRACT_TYPES,
  type ContractType,
  type Outcome,
  outcomeLabel,
  OUTCOMES,
  REVIEW_CRITERIA,
  REVIEW_FORM,
  REVIEW_STATUS_LABELS,
  REVIEW_TEXT_MAX,
  reviewerLabel,
  type ReviewerRole,
  type Score,
  scoreLabel,
  SCORES,
  WORK_TEXT_MAX,
} from '../../../shared/probation';
import { recruitmentChanged, waitingNames } from './recruitmentStore';
import type { OnboardingDetail, ProbationReviewEntry, ProbationReviewView } from './onboardingStore';
import { InPlaceOf } from './parts';

// Phase 4: the probation review of a new colleague (F-HR-005): each reviewer scores and recommends, HR sends
// the results to the CEO, and the CEO hires, extends the probation (never past three months) or ends it.

async function send(method: 'post' | 'put', url: string, body: unknown, done: string) {
  try {
    await (method === 'post' ? api.post(url, body) : api.put(url, body));
    toast.success(done);
    recruitmentChanged();
    return true;
  } catch (err) {
    toast.error(errorMessage(err));
    return false;
  }
}

const contractLabel = (c: ContractType | null) => CONTRACT_TYPES.find((x) => x.id === c)?.label ?? '';

const ReviewForm: React.FC<{ planId: string; role: ReviewerRole; review: ProbationReviewEntry | null }> = ({ planId, role, review }) => {
  const [scores, setScores] = useState<Record<string, Score | ''>>(review?.scores ?? {});
  const [recommendation, setRecommendation] = useState<Outcome | ''>(review?.recommendation ?? '');
  const [workRelated, setWorkRelated] = useState(review?.workRelated ?? '');
  const [workUnrelated, setWorkUnrelated] = useState(review?.workUnrelated ?? '');
  const [comment, setComment] = useState(review?.comment ?? '');
  const filled = Object.fromEntries(Object.entries(scores).filter(([, v]) => v));
  return (
    <div className="space-y-3">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-muted">
              <th className="text-right font-bold py-1">معیار</th>
              {SCORES.map((s) => (
                <th key={s.id} className="font-bold px-1">
                  {s.label}
                </th>
              ))}
              <th className="font-bold px-1">نامرتبط</th>
            </tr>
          </thead>
          <tbody>
            {REVIEW_CRITERIA.map((c) => (
              <tr key={c.id} className="border-t border-line">
                <td className="py-1 text-ink">{c.label}</td>
                {[...SCORES.map((s) => s.id), ''].map((v) => (
                  <td key={v || 'none'} className="text-center">
                    <input
                      type="radio"
                      name={`${planId}-${role}-${c.id}`}
                      aria-label={`${c.label}: ${v ? scoreLabel(v as Score) : 'نامرتبط'}`}
                      checked={(scores[c.id] ?? '') === v}
                      onChange={() => setScores({ ...scores, [c.id]: v as Score | '' })}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        <label className={labelClass}>
          سابقهٔ کار مرتبط
          <input value={workRelated} maxLength={WORK_TEXT_MAX} onChange={(e) => setWorkRelated(e.target.value)} className={inputClass} />
        </label>
        <label className={labelClass}>
          سابقهٔ کار غیرمرتبط
          <input value={workUnrelated} maxLength={WORK_TEXT_MAX} onChange={(e) => setWorkUnrelated(e.target.value)} className={inputClass} />
        </label>
      </div>
      <fieldset>
        <legend className={labelClass}>پیشنهاد شما</legend>
        <div className="flex flex-wrap gap-3 text-sm">
          {OUTCOMES.map((o) => (
            <label key={o.id} className="flex items-center gap-1.5">
              <input type="radio" name={`${planId}-${role}-rec`} checked={recommendation === o.id} onChange={() => setRecommendation(o.id)} />
              {o.label}
            </label>
          ))}
        </div>
      </fieldset>
      <label className={labelClass}>
        توضیح
        <textarea rows={2} value={comment} maxLength={REVIEW_TEXT_MAX} onChange={(e) => setComment(e.target.value)} className={inputClass} />
      </label>
      <button
        type="button"
        disabled={!recommendation || Object.keys(filled).length === 0}
        onClick={() =>
          send('put', `/api/recruitment/onboarding/${planId}/review/${role}`, { scores: filled, recommendation, workRelated, workUnrelated, comment }, 'ارزیابی شما ثبت شد.')
        }
        className={primaryButtonClass}
      >
        <ClipboardCheck className="w-4 h-4" /> ثبت ارزیابی {reviewerLabel(role)}
      </button>
    </div>
  );
};

const ReviewSummary: React.FC<{ review: ProbationReviewEntry }> = ({ review }) => (
  <div className="text-sm space-y-1">
    <p className="text-ink">
      {REVIEW_CRITERIA.filter((c) => review.scores[c.id])
        .map((c) => `${c.label}: ${scoreLabel(review.scores[c.id])}`)
        .join('، ')}
    </p>
    <p className="text-ink">
      پیشنهاد: <b>{outcomeLabel(review.recommendation)}</b>
      {review.comment && <span>، {review.comment}</span>}
    </p>
    <p className="text-xs text-faint">
      {review.reviewerName} · {formatDateTime(review.at)}
    </p>
  </div>
);

const CeoDecision: React.FC<{ planId: string; view: ProbationReviewView }> = ({ planId, view }) => {
  const [outcome, setOutcome] = useState<Outcome | ''>('');
  const [extendMonths, setExtendMonths] = useState(1);
  const [contractType, setContractType] = useState<ContractType | ''>('');
  const [contractMonths, setContractMonths] = useState(12);
  const [comment, setComment] = useState('');
  return (
    <section className="p-3 rounded-2xl border border-amber-300 bg-amber-50 space-y-3">
      <p className="text-sm font-bold text-ink">نتیجهٔ ارزیابی منتظر تصمیم شماست.</p>
      <InPlaceOf name={view.decidesInPlaceOf} />
      <div className="flex flex-wrap gap-3 text-sm">
        {OUTCOMES.map((o) => (
          <label key={o.id} className="flex items-center gap-1.5">
            <input type="radio" name={`${planId}-outcome`} checked={outcome === o.id} disabled={o.id === 'extend' && view.extensionRoom === 0} onChange={() => setOutcome(o.id)} />
            {o.label}
          </label>
        ))}
      </div>
      {view.extensionRoom === 0 && <p className="text-xs text-muted">دورهٔ آزمایشی به سقف سه ماه رسیده و دیگر تمدید نمی‌شود.</p>}
      {outcome === 'extend' && (
        <label className={labelClass}>
          مدت تمدید (ماه، حداکثر {toPersianDigits(view.extensionRoom)})
          <input type="number" min={1} max={view.extensionRoom} value={extendMonths} onChange={(e) => setExtendMonths(Number(e.target.value))} className={inputClass} />
        </label>
      )}
      {outcome === 'hire' && (
        <div className="grid sm:grid-cols-2 gap-3">
          <label className={labelClass}>
            نوع قرارداد
            <select value={contractType} onChange={(e) => setContractType(e.target.value as ContractType)} className={inputClass}>
              <option value="">انتخاب کنید</option>
              {CONTRACT_TYPES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          {contractType === 'temporary' && (
            <label className={labelClass}>
              مدت قرارداد (ماه)
              <input type="number" min={1} max={120} value={contractMonths} onChange={(e) => setContractMonths(Number(e.target.value))} className={inputClass} />
            </label>
          )}
        </div>
      )}
      <label className={labelClass}>
        توضیح {outcome === 'end' && '(لازم است)'}
        <textarea rows={2} value={comment} maxLength={REVIEW_TEXT_MAX} onChange={(e) => setComment(e.target.value)} className={inputClass} />
      </label>
      <button
        type="button"
        disabled={!outcome}
        onClick={() => {
          if (outcome !== 'extend' && !window.confirm(`«${outcomeLabel(outcome as Outcome)}» ثبت شود؟ این تصمیم برنامه را می‌بندد.`)) return;
          void send(
            'post',
            `/api/recruitment/onboarding/${planId}/review/decision`,
            {
              outcome,
              comment,
              ...(outcome === 'extend' ? { extendMonths } : {}),
              ...(outcome === 'hire' && contractType ? { contractType, ...(contractType === 'temporary' ? { contractMonths } : {}) } : {}),
            },
            'تصمیم ثبت شد.',
          );
        }}
        className={primaryButtonClass}
      >
        <Gavel className="w-4 h-4" /> ثبت تصمیم
      </button>
    </section>
  );
};

export const ProbationSection: React.FC<{ plan: OnboardingDetail; view: ProbationReviewView | null; onPrint: () => void }> = ({ plan, view, onPrint }) => {
  if (!plan.review || !view) return null;
  const open = view.status === 'open';
  return (
    <section className="p-3 rounded-2xl border border-line space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-black text-ink flex items-center gap-1.5">
          <ClipboardCheck className="w-4 h-4" /> ارزیابی پایان دورهٔ آزمایشی ({REVIEW_FORM.code})
        </h3>
        <span className="text-xs text-muted">
          {REVIEW_STATUS_LABELS[view.status]}
          {view.round > 1 && ` · دور ${toPersianDigits(view.round)}`} · پایان {formatDate(view.probationEnd)}
          {view.extendedMonths > 0 && ` (با ${toPersianDigits(view.extendedMonths)} ماه تمدید)`}
        </span>
      </div>
      {view.status === 'none' && <p className="text-sm text-muted">یک هفته پیش از پایان دورهٔ آزمایشی، ارزیابی خودکار برای ارزیابان باز می‌شود.</p>}
      {view.roles.length > 0 && view.status !== 'none' && (
        <ul className="space-y-3">
          {view.roles.map((r) => (
            <li key={r.role} className="p-3 rounded-xl bg-surface space-y-2">
              <p className="text-xs font-bold text-muted">
                {reviewerLabel(r.role)}: {waitingNames(r.people) || '—'}
              </p>
              {r.canWrite && <InPlaceOf name={r.inPlaceOf} />}
              {r.canWrite ? <ReviewForm planId={plan.id} role={r.role} review={r.review} /> : r.review ? <ReviewSummary review={r.review} /> : <p className="text-sm text-faint">{r.hidden ? 'ثبت شده است؛ متن آن را فقط مدیرعامل و مدیر منابع انسانی می‌بینند.' : 'هنوز ثبت نشده است.'}</p>}
            </li>
          ))}
        </ul>
      )}
      {open && view.missing.length > 0 && <p className="text-xs text-muted">برای فرستادن به مدیرعامل، ارزیابی {view.missing.map(reviewerLabel).join(' و ')} لازم است.</p>}
      {view.can.decide && <CeoDecision planId={plan.id} view={view} />}
      {view.decisions.length > 0 && (
        <ol className="space-y-1 text-sm">
          {view.decisions.map((d) => (
            <li key={d.round}>
              <span className="font-bold text-ink">
                دور {toPersianDigits(d.round)}: {outcomeLabel(d.outcome)}
              </span>
              {d.extendMonths && <span className="text-ink"> ({toPersianDigits(d.extendMonths)} ماه)</span>}
              {d.contractType && <span className="text-ink"> ({contractLabel(d.contractType)}{d.contractMonths ? `، ${toPersianDigits(d.contractMonths)} ماه` : ''})</span>}
              {d.comment && <span className="text-ink">: {d.comment}</span>}
              <span className="text-xs text-muted"> · {d.decidedByName} · {formatDateTime(d.at)}</span>
            </li>
          ))}
        </ol>
      )}
      <div className="flex flex-wrap gap-2">
        {view.can.open && (
          <button type="button" onClick={() => send('post', `/api/recruitment/onboarding/${plan.id}/review/open`, {}, 'ارزیابی برای ارزیابان باز شد.')} className={secondaryButtonClass}>
            <Play className="w-4 h-4" /> شروع ارزیابی
          </button>
        )}
        {view.can.send && (
          <button type="button" onClick={() => send('post', `/api/recruitment/onboarding/${plan.id}/review/send`, {}, 'نتیجه برای مدیرعامل فرستاده شد.')} className={primaryButtonClass}>
            <Send className="w-4 h-4" /> ارسال برای مدیرعامل
          </button>
        )}
        {view.can.reopen && (
          <button type="button" onClick={() => send('post', `/api/recruitment/onboarding/${plan.id}/review/reopen`, {}, 'ارزیابی برای تکمیل باز شد.')} className={secondaryButtonClass}>
            <RotateCcw className="w-4 h-4" /> بازگرداندن برای تکمیل
          </button>
        )}
        {plan.can.full && view.status !== 'none' && (
          <button type="button" onClick={onPrint} className={secondaryButtonClass}>
            چاپ {REVIEW_FORM.code}
          </button>
        )}
      </div>
    </section>
  );
};

/** F-HR-005 as printed: a column per reviewer, the scores, the recommendations and the CEO's decision. */
export const ReviewSheet: React.FC<{ plan: OnboardingDetail; view: ProbationReviewView }> = ({ plan, view }) => {
  const written = view.roles.filter((r) => r.review);
  const decision = view.decisions.find((d) => d.round === view.round) ?? view.decisions[view.decisions.length - 1];
  return (
    <div className="sheet-page staff-form">
      <Letterhead title={REVIEW_FORM.title} />
      <div className="staff-meta">
        شمارهٔ سند: {REVIEW_FORM.code} · شمارهٔ بازنگری: {toPersianDigits(REVIEW_FORM.revision)} · {plan.personName} · {plan.jobTitle} ({plan.department}) · شروع {formatDate(plan.startDate)} · پایان دورهٔ آزمایشی{' '}
        {formatDate(view.probationEnd)}
        {view.round > 1 && ` · دور ${toPersianDigits(view.round)}`}
      </div>
      <table className="staff-grid">
        <thead>
          <tr>
            <th>ردیف</th>
            <th>معیار</th>
            {written.map((r) => (
              <th key={r.role}>{reviewerLabel(r.role)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {REVIEW_CRITERIA.map((c, n) => (
            <tr key={c.id}>
              <td>{toPersianDigits(n + 1)}</td>
              <td>{c.label}</td>
              {written.map((r) => (
                <td key={r.role}>{scoreLabel(r.review?.scores[c.id]) || '—'}</td>
              ))}
            </tr>
          ))}
          <tr>
            <td />
            <td>سابقهٔ کار مرتبط / غیرمرتبط</td>
            {written.map((r) => (
              <td key={r.role}>
                {r.review?.workRelated || '—'} / {r.review?.workUnrelated || '—'}
              </td>
            ))}
          </tr>
          <tr>
            <td />
            <td>پیشنهاد</td>
            {written.map((r) => (
              <td key={r.role}>
                <b>{outcomeLabel(r.review?.recommendation)}</b>
                {r.review?.comment && <div>{r.review.comment}</div>}
              </td>
            ))}
          </tr>
          <tr>
            <td />
            <td>ثبت الکترونیکی</td>
            {written.map((r) => (
              <td key={r.role}>
                {r.review?.reviewerName} · {formatDateTime(r.review?.at ?? null)}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
      <section className="staff-box">
        <div className="staff-box-title">تصمیم مدیرعامل:</div>
        <div className="staff-box-body">
          {decision ? (
            <p>
              {outcomeLabel(decision.outcome)}
              {decision.extendMonths && ` به مدت ${toPersianDigits(decision.extendMonths)} ماه`}
              {decision.contractType && `، نوع قرارداد: ${contractLabel(decision.contractType)}${decision.contractMonths ? ` (${toPersianDigits(decision.contractMonths)} ماه)` : ''}`}
              {decision.comment && `. ${decision.comment}`}
            </p>
          ) : (
            <p>☐ ادامهٔ همکاری · ☐ تمدید دورهٔ آزمایشی · ☐ پایان همکاری</p>
          )}
        </div>
        <div className="staff-sign">
          {decision ? <span>تأیید الکترونیکی: {decision.decidedByName} · {formatDateTime(decision.at)}</span> : <span className="staff-sign-empty">تاریخ و امضاء</span>}
        </div>
      </section>
    </div>
  );
};
