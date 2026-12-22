import React, { useId, useState } from 'react';
import toast from 'react-hot-toast';
import { Angry, Frown, Laugh, Meh, MessageSquareText, Smile } from 'lucide-react';
import { Modal, inputClass, labelClass, secondaryButtonClass } from '../common/Modal';
import { api, errorMessage } from '../../lib/api';
import { toPersianDigits } from '../../lib/jalali';
import { HR_FORMS } from '../../../shared/hrServices';
import { HR_SURVEY_FORM, RATING_COMMENT_MAX, RATING_LABELS, RATING_SCORES, type RatingScore, type RatingTally } from '../../../shared/hrRating';
import { hrChanged, useRatingReport, useRequestRating } from './hrStore';
import { monthLabel } from './parts';

const FACES: Record<RatingScore, React.ReactNode> = {
  5: <Laugh className="w-6 h-6" />,
  4: <Smile className="w-6 h-6" />,
  3: <Meh className="w-6 h-6" />,
  2: <Frown className="w-6 h-6" />,
  1: <Angry className="w-6 h-6" />,
};
const FACE_TONES: Record<RatingScore, string> = {
  5: 'border-emerald-600 bg-emerald-50 text-emerald-900',
  4: 'border-lime-600 bg-lime-50 text-lime-900',
  3: 'border-amber-500 bg-amber-50 text-amber-900',
  2: 'border-orange-600 bg-orange-50 text-orange-900',
  1: 'border-danger-700 bg-danger-50 text-danger-900',
};

/** «امتیاز بدهید» on a closed request: one tap saves the score; a comment can follow. */
export const RatingBox: React.FC<{ requestId: string; enabled: boolean }> = ({ requestId, enabled }) => {
  const id = useId();
  const { data } = useRequestRating(requestId, enabled);
  const [comment, setComment] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!data || (!data.canRate && !data.rating)) return null;
  const score = data.rating?.score ?? null;
  const save = async (next: RatingScore, text = data.rating?.comment ?? '') => {
    setBusy(true);
    try {
      await api.put(`/api/hr/requests/${requestId}/rating`, { score: next, comment: text.trim() });
      if (!score) toast.success('ممنون؛ نظرتان ثبت شد.');
      hrChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="p-4 rounded-2xl border border-line bg-white space-y-3" aria-labelledby={`${id}-t`}>
      <div>
        <h4 id={`${id}-t`} className="text-sm font-black text-ink">
          {score ? 'نظر شما دربارهٔ این درخواست' : 'از رسیدگی به این درخواست راضی بودید؟'}
        </h4>
        <p className="text-xs text-muted">
          {data.canRate ? 'با یک لمس بگویید. منابع انسانی نظرها را بی‌نام و با هم می‌بیند.' : 'زمان تغییر امتیاز گذشته است.'}
        </p>
      </div>
      <div className="grid grid-cols-5 gap-1.5" role="radiogroup" aria-label="امتیاز رضایت">
        {RATING_SCORES.map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={score === s}
            disabled={busy || !data.canRate}
            onClick={() => save(s)}
            className={`flex flex-col items-center gap-1 min-h-16 p-2 rounded-2xl border-2 text-xs font-bold transition-colors disabled:cursor-default ${
              score === s ? FACE_TONES[s] : 'border-line text-ink-soft hover:border-line-strong'
            }`}
          >
            {FACES[s]}
            {RATING_LABELS[s]}
          </button>
        ))}
      </div>
      {score && data.canRate && comment === null && (
        <button type="button" onClick={() => setComment(data.rating?.comment ?? '')} className="flex items-center gap-1 text-xs font-bold text-brand-strong hover:underline">
          <MessageSquareText className="w-3.5 h-3.5" /> {data.rating?.comment ? 'ویرایش توضیح' : 'توضیحی هم دارید؟'}
        </button>
      )}
      {score && comment !== null && (
        <div className="space-y-2">
          <label htmlFor={`${id}-c`} className={labelClass}>
            توضیح (اختیاری)
          </label>
          <textarea id={`${id}-c`} rows={2} value={comment} maxLength={RATING_COMMENT_MAX} onChange={(e) => setComment(e.target.value)} className={inputClass} />
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              await save(score, comment);
              setComment(null);
              toast.success('توضیح شما ثبت شد.');
            }}
            className={secondaryButtonClass}
          >
            ثبت توضیح
          </button>
        </div>
      )}
      {score && comment === null && data.rating?.comment && <p className="text-xs text-ink-soft">«{data.rating.comment}»</p>}
    </section>
  );
};

const percent = (n: number) => `${toPersianDigits(n)}٪`;

/** One tally: the average, the satisfied share, and a bar for each of the five answers. */
const Tally: React.FC<{ title: string; tally: RatingTally }> = ({ title, tally }) => (
  <section className="p-4 rounded-2xl border border-line space-y-3">
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <h4 className="text-sm font-black text-ink">{title}</h4>
      <span className="text-xs text-muted">{toPersianDigits(tally.count)} نظر</span>
      <span className="flex-1" />
      {tally.average !== null && (
        <span className="text-sm">
          میانگین <b className="tabular-nums">{toPersianDigits(tally.average.toFixed(1))}</b> از ۵
        </span>
      )}
      {tally.satisfied !== null && <span className="text-sm text-emerald-800 font-bold">راضی: {percent(tally.satisfied)}</span>}
    </div>
    <ul className="space-y-1.5">
      {RATING_SCORES.map((s) => {
        const share = tally.count ? Math.round((tally.scores[s] / tally.count) * 100) : 0;
        return (
          <li key={s} className="flex items-center gap-2 text-xs">
            <span className="w-16 shrink-0 text-ink-soft">{RATING_LABELS[s]}</span>
            <span className="flex-1 h-2.5 rounded-full bg-surface-strong overflow-hidden" aria-hidden="true">
              <span className="block h-full rounded-full bg-brand-strong" style={{ width: `${share}%` }} />
            </span>
            <span className="w-16 shrink-0 text-left tabular-nums text-muted">
              {toPersianDigits(tally.scores[s])} ({percent(share)})
            </span>
          </li>
        );
      })}
    </ul>
  </section>
);

/** «رضایت همکاران» for HR: how the requests' handling was rated (F-HR-045), by form, with the comments. */
export const RatingReportModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { data, error } = useRatingReport(true);
  return (
    <Modal title="رضایت همکاران" subtitle={`${HR_SURVEY_FORM.title} · ${HR_SURVEY_FORM.code}`} icon={<Smile className="w-5 h-5" />} onClose={onClose} size="lg">
      {!data ? (
        <p className="text-sm text-muted text-center py-10" role="status">
          {error ? 'گزارش دریافت نشد.' : 'در حال دریافت…'}
        </p>
      ) : data.total.count === 0 ? (
        <p className="text-sm text-muted text-center py-10">هنوز کسی به درخواستی امتیاز نداده است. بعد از پایان هر درخواست، از همکار نظر خواسته می‌شود.</p>
      ) : (
        <div className="space-y-4">
          <p className="text-xs text-muted">{toPersianDigits(data.months)} ماه گذشته. نظرها بی‌نام نشان داده می‌شوند.</p>
          <Tally title="همهٔ درخواست‌ها" tally={data.total} />
          {data.byForm.length > 1 && data.byForm.map((f) => <Tally key={f.form} title={HR_FORMS[f.form].label} tally={f.tally} />)}
          {data.comments.length > 0 && (
            <section className="space-y-2">
              <h4 className="text-sm font-black text-ink">توضیح‌های همکاران</h4>
              <ul className="space-y-2">
                {data.comments.map((c, i) => (
                  <li key={i} className="p-3 rounded-xl bg-surface text-sm space-y-1">
                    <p className="text-ink whitespace-pre-line">{c.comment}</p>
                    <p className="text-xs text-muted">
                      {RATING_LABELS[c.score]} · {HR_FORMS[c.form].label} · {monthLabel(c.month)}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </Modal>
  );
};
