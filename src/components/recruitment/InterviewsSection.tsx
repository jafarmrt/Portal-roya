import React, { useId, useState } from 'react';
import toast from 'react-hot-toast';
import { Ban, CalendarClock, Check, Gavel, Lock, Pencil, Send, UserCheck } from 'lucide-react';
import { inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { JalaliDateInput } from '../common/JalaliDateInput';
import { api, errorMessage } from '../../lib/api';
import { showFieldErrors } from '../../lib/fieldErrors';
import { toPersianDigits } from '../../lib/jalali';
import {
  DURATION_MAX,
  DURATION_MIN,
  givesVerdict,
  INTERVIEW_KINDS,
  INTERVIEW_RATINGS,
  INTERVIEW_STATUS_LABELS,
  type InterviewKind,
  type InterviewRating,
  INTERVIEWERS_MAX,
  interviewKindLabel,
  LOCATION_MAX,
  OPINION_MAX,
  PROBATION_MAX,
  PROBATION_MIN,
  REASON_MAX,
  type Verdict,
  verdictLabel,
  VERDICTS,
} from '../../../shared/candidates';
import { recruitmentChanged, waitingNames } from './recruitmentStore';
import { type ApplicationInterviews, type InterviewView, useApplicationInterviews } from './candidatesStore';
import { InPlaceOf, PeoplePicker } from './parts';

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

/** A new interview, or new time and interviewers for one; it goes on the interviewers' calendar. */
const InterviewForm: React.FC<{ applicationId: string; interview?: InterviewView; plan?: ApplicationInterviews['plan']; onDone: () => void }> = ({ applicationId, interview, plan, onDone }) => {
  const id = useId();
  // A new interview starts with the people the approved hiring plan (F-HR-011) names for its kind.
  const planned = (kind: InterviewKind) => (kind === 'technical' ? (plan?.interviewerIds ?? []) : kind === 'psych' ? (plan?.psychologistIds ?? []) : []);
  const [form, setForm] = useState({
    kind: interview?.kind ?? ('technical' as InterviewKind),
    date: interview?.date ?? '',
    time: interview?.time ?? '10:00',
    durationMinutes: interview?.durationMinutes ?? 45,
    location: interview?.location ?? '',
    interviewerIds: interview?.interviewers.map((p) => p.id) ?? planned('technical'),
  });
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (showFieldErrors({ [`${id}-people`]: form.interviewerIds.length === 0 && 'دست‌کم یک مصاحبه‌کننده انتخاب کنید.' })) return;
    setBusy(true);
    const ok = interview
      ? await send('put', `/api/recruitment/interviews/${interview.id}`, form, 'زمان مصاحبه عوض شد و به مصاحبه‌کننده‌ها خبر داده شد.')
      : await send('post', `/api/recruitment/applications/${applicationId}/interviews`, form, 'مصاحبه در تقویم مصاحبه‌کننده‌ها گذاشته شد.');
    setBusy(false);
    if (ok) onDone();
  };
  return (
    <form onSubmit={submit} className="p-4 rounded-2xl border border-line bg-surface/60 grid grid-cols-1 sm:grid-cols-2 gap-3" aria-label={interview ? 'تغییر مصاحبه' : 'مصاحبهٔ تازه'}>
      <div className="sm:col-span-2">
        <label htmlFor={`${id}-kind`} className={labelClass}>نوع مصاحبه</label>
        <select id={`${id}-kind`} value={form.kind} disabled={Boolean(interview)} onChange={(e) => {
            const kind = e.target.value as InterviewKind;
            // Untouched people follow the kind: the plan's specialists, its psychologist, or nobody yet.
            const untouched = form.interviewerIds.join() === planned(form.kind).join();
            setForm({ ...form, kind, interviewerIds: untouched ? planned(kind) : form.interviewerIds });
          }} className={inputClass}>
          {INTERVIEW_KINDS.map((k) => (
            <option key={k.id} value={k.id}>
              {k.label} ({k.hint})
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor={`${id}-date`} className={labelClass}>تاریخ</label>
        <JalaliDateInput id={`${id}-date`} value={form.date} onChange={(date) => setForm({ ...form, date })} required />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label htmlFor={`${id}-time`} className={labelClass}>ساعت</label>
          <input id={`${id}-time`} type="time" required value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} className={inputClass} dir="ltr" />
        </div>
        <div>
          <label htmlFor={`${id}-duration`} className={labelClass}>مدت (دقیقه)</label>
          <input
            id={`${id}-duration`}
            type="number"
            min={DURATION_MIN}
            max={DURATION_MAX}
            step={5}
            value={form.durationMinutes}
            onChange={(e) => setForm({ ...form, durationMinutes: Number(e.target.value) })}
            className={inputClass}
            dir="ltr"
          />
        </div>
      </div>
      <div className="sm:col-span-2">
        <label htmlFor={`${id}-location`} className={labelClass}>مکان</label>
        <input id={`${id}-location`} maxLength={LOCATION_MAX} value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} className={inputClass} placeholder="مثلاً اتاق جلسات طبقهٔ دوم" />
      </div>
      <div className="sm:col-span-2">
        <span className={labelClass}>مصاحبه‌کننده‌ها <span className="font-normal text-faint">(تا {toPersianDigits(INTERVIEWERS_MAX)} نفر؛ مشاور بیرونی هم با حساب پرتال خودش)</span></span>
        <PeoplePicker id={`${id}-people`} value={form.interviewerIds} onChange={(interviewerIds) => setForm({ ...form, interviewerIds })} max={INTERVIEWERS_MAX} label="مصاحبه‌کننده‌ها" />
      </div>
      <div className="sm:col-span-2 flex gap-2">
        <button type="submit" disabled={busy} className={primaryButtonClass}>
          <CalendarClock className="w-4 h-4" /> {interview ? 'ذخیرهٔ تغییر' : 'گذاشتن در تقویم'}
        </button>
        <button type="button" onClick={onDone} className={secondaryButtonClass}>انصراف</button>
      </div>
    </form>
  );
};

/** The interviewer's own result (F-HR-003): an opinion and an A–D rating, or a verdict. */
const ResultForm: React.FC<{ interview: InterviewView; myId: string }> = ({ interview, myId }) => {
  const id = useId();
  const mine = interview.results.find((r) => r.interviewerId === myId);
  const verdictKind = givesVerdict(interview.kind);
  const [opinion, setOpinion] = useState(mine?.opinion ?? '');
  const [rating, setRating] = useState<InterviewRating | ''>(mine?.rating ?? '');
  const [verdict, setVerdict] = useState<Verdict | ''>(mine?.verdict ?? '');
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    await send(
      'post',
      `/api/recruitment/interviews/${interview.id}/result`,
      { opinion, rating: verdictKind ? null : rating || null, verdict: verdictKind ? verdict || null : null },
      'نتیجهٔ شما ثبت شد.',
    );
    setBusy(false);
  };
  return (
    <form onSubmit={submit} className="mt-2 p-3 rounded-xl border-2 border-amber-300 bg-amber-50/60 space-y-2" aria-label="نتیجهٔ مصاحبهٔ شما">
      <h4 className="text-xs font-black text-ink">{mine ? 'نتیجهٔ شما (تا تصمیم نهایی قابل اصلاح است)' : 'نتیجهٔ مصاحبهٔ شما'}</h4>
      <div>
        <label htmlFor={`${id}-opinion`} className={labelClass}>نظر تشریحی</label>
        <textarea id={`${id}-opinion`} required value={opinion} onChange={(e) => setOpinion(e.target.value)} maxLength={OPINION_MAX} rows={3} className={inputClass} />
      </div>
      <fieldset>
        <legend className={labelClass}>{verdictKind ? 'نظر' : 'ارزیابی کلی'}</legend>
        <div className="flex flex-wrap gap-3 text-sm">
          {verdictKind
            ? VERDICTS.map((v) => (
                <label key={v.id} className="flex items-center gap-1.5 cursor-pointer">
                  <input type="radio" name={`${id}-verdict`} checked={verdict === v.id} onChange={() => setVerdict(v.id)} className="accent-red-700" />
                  {v.label}
                </label>
              ))
            : INTERVIEW_RATINGS.map((r) => (
                <label key={r.id} className="flex items-center gap-1.5 cursor-pointer">
                  <input type="radio" name={`${id}-rating`} checked={rating === r.id} onChange={() => setRating(r.id)} className="accent-red-700" />
                  {r.label}
                </label>
              ))}
        </div>
      </fieldset>
      <button type="submit" disabled={busy} className={primaryButtonClass}>
        <Check className="w-4 h-4" /> ثبت نتیجه
      </button>
    </form>
  );
};

const InterviewCard: React.FC<{ interview: InterviewView; applicationId: string; myId: string }> = ({ interview: i, applicationId, myId }) => {
  const [editing, setEditing] = useState(false);
  const cancel = async () => {
    const comment = window.prompt('علت لغو مصاحبه (اختیاری):');
    if (comment === null) return;
    await send('post', `/api/recruitment/interviews/${i.id}/cancel`, { comment }, 'مصاحبه لغو شد و از تقویم برداشته شد.');
  };
  if (editing) return <InterviewForm applicationId={applicationId} interview={i} onDone={() => setEditing(false)} />;
  return (
    <li className={`p-3 rounded-2xl border ${i.status === 'cancelled' ? 'border-line bg-surface/40 opacity-70' : 'border-line bg-white'}`}>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-black text-ink">{interviewKindLabel(i.kind)}</span>
        <span className="text-muted">
          {toPersianDigits(`${i.date} ساعت ${i.time}`)}
          {i.location ? ` · ${i.location}` : ''}
        </span>
        <span className="text-xs px-2 py-0.5 rounded-full bg-surface text-muted font-bold">{INTERVIEW_STATUS_LABELS[i.status]}</span>
        <span className="flex-1" />
        {i.canEdit && (
          <>
            <button type="button" onClick={() => setEditing(true)} className="p-1.5 rounded-lg hover:bg-surface" aria-label="تغییر زمان یا مصاحبه‌کننده‌ها">
              <Pencil className="w-4 h-4" />
            </button>
            <button type="button" onClick={cancel} className="p-1.5 rounded-lg hover:bg-danger-50 text-danger-800" aria-label="لغو مصاحبه">
              <Ban className="w-4 h-4" />
            </button>
          </>
        )}
      </div>
      <p className="mt-1 text-xs text-muted">
        مصاحبه‌کننده‌ها:{' '}
        {i.interviewers.map((p, n) => (
          <span key={p.id}>
            {n > 0 && '، '}
            {p.name}
            {p.submitted ? ' ✓' : ''}
          </span>
        ))}
      </p>
      {i.results.length > 0 && (
        <ul className="mt-2 space-y-2">
          {i.results.map((r) => (
            <li key={r.id} className="text-sm border-r-2 border-violet-300 pr-2">
              <span className="font-bold text-ink">{r.interviewerName}</span>
              <span className="text-xs font-bold text-violet-800"> · {r.rating ? `ارزیابی ${r.rating}` : verdictLabel(r.verdict)}</span>
              <span className="block text-muted whitespace-pre-line">{r.opinion}</span>
            </li>
          ))}
        </ul>
      )}
      {i.hiddenResults > 0 && (
        <p className="mt-1 text-xs text-faint">
          {toPersianDigits(i.hiddenResults)} نتیجهٔ دیگر{' '}
          {i.mine && !i.results.some((r) => r.interviewerId === myId) ? 'بعد از ثبت نتیجهٔ خودتان دیده می‌شود.' : 'برای شما نمایش داده نمی‌شود.'}
        </p>
      )}
      {i.canResult && <ResultForm interview={i} myId={myId} />}
    </li>
  );
};

/** F-HR-003 «نظر نهایی»: hire, do not hire, or the waiting list. */
const DecideBox: React.FC<{ applicationId: string; myId: string; data: ApplicationInterviews }> = ({ applicationId, myId, data }) => {
  const id = useId();
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const decide = async (decision: Verdict) => {
    if (showFieldErrors({ [`${id}-comment`]: decision === 'reject' && !comment.trim() && 'علت را بنویسید.' })) return;
    setBusy(true);
    await send('post', `/api/recruitment/applications/${applicationId}/decide`, { decision, comment: comment.trim() }, `تصمیم شما ثبت شد: ${verdictLabel(decision)}`);
    setBusy(false);
  };
  return (
    <section className="p-4 rounded-2xl border-2 border-amber-300 bg-amber-50/60 space-y-3" aria-label="تصمیم نهایی">
      <h3 className="text-sm font-black text-ink flex items-center gap-1.5">
        <Gavel className="w-4 h-4" /> تصمیم نهایی {data.grade === 1 ? '(ردهٔ ۱)' : '(ردهٔ ۲)'}
      </h3>
      <InPlaceOf name={data.deciders.find((p) => p.id === myId)?.for} />
      <div>
        <label htmlFor={`${id}-comment`} className={labelClass}>توضیح <span className="font-normal text-faint">(برای عدم تأیید الزامی است)</span></label>
        <textarea id={`${id}-comment`} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={REASON_MAX} rows={2} className={inputClass} />
      </div>
      <div className="flex flex-wrap gap-2">
        {VERDICTS.map((v) => (
          <button key={v.id} type="button" disabled={busy} onClick={() => decide(v.id)} className={v.id === 'approve' ? primaryButtonClass : `${secondaryButtonClass} ${v.id === 'reject' ? 'text-danger-800' : ''}`}>
            {v.label}
          </button>
        ))}
      </div>
    </section>
  );
};

/** The hire (P-HR-001 5-5): first working day, probation and the check of the degrees. */
const HireForm: React.FC<{ applicationId: string; probationMonths?: number }> = ({ applicationId, probationMonths }) => {
  const id = useId();
  const [form, setForm] = useState({ startDate: '', probationMonths: probationMonths ?? PROBATION_MIN, degreeVerified: false, comment: '' });
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    await send('post', `/api/recruitment/applications/${applicationId}/hire`, form, 'استخدام ثبت شد و به مسئول واحد خبر داده شد. پیش‌نویس برنامهٔ جامعه‌پذیری در زبانهٔ «جامعه‌پذیری» ساخته شد.');
    setBusy(false);
  };
  return (
    <form onSubmit={submit} className="p-4 rounded-2xl border-2 border-emerald-300 bg-emerald-50/60 grid grid-cols-1 sm:grid-cols-2 gap-3" aria-label="ثبت استخدام">
      <h3 className="sm:col-span-2 text-sm font-black text-ink flex items-center gap-1.5">
        <UserCheck className="w-4 h-4" /> ثبت استخدام
      </h3>
      <div>
        <label htmlFor={`${id}-start`} className={labelClass}>تاریخ شروع به کار</label>
        <JalaliDateInput id={`${id}-start`} value={form.startDate} onChange={(startDate) => setForm({ ...form, startDate })} required />
      </div>
      <div>
        <label htmlFor={`${id}-probation`} className={labelClass}>دورهٔ آزمایشی (ماه)</label>
        <select id={`${id}-probation`} value={form.probationMonths} onChange={(e) => setForm({ ...form, probationMonths: Number(e.target.value) })} className={inputClass}>
          {Array.from({ length: PROBATION_MAX - PROBATION_MIN + 1 }, (_, n) => PROBATION_MIN + n).map((m) => (
            <option key={m} value={m}>
              {toPersianDigits(m)} ماه
            </option>
          ))}
        </select>
      </div>
      <label className="sm:col-span-2 flex items-center gap-2 text-sm cursor-pointer">
        <input type="checkbox" checked={form.degreeVerified} onChange={(e) => setForm({ ...form, degreeVerified: e.target.checked })} className="accent-red-700" />
        مدارک تحصیلی استعلام شد
      </label>
      <div className="sm:col-span-2">
        <label htmlFor={`${id}-comment`} className={labelClass}>توضیح</label>
        <input id={`${id}-comment`} maxLength={REASON_MAX} value={form.comment} onChange={(e) => setForm({ ...form, comment: e.target.value })} className={inputClass} />
      </div>
      <div className="sm:col-span-2">
        <button type="submit" disabled={busy} className={primaryButtonClass}>
          <UserCheck className="w-4 h-4" /> ثبت استخدام
        </button>
      </div>
      <p className="sm:col-span-2 text-xs text-muted">قرارداد و حکم مثل همیشه در راهکاران ثبت می‌شود. وقتی تعداد استخدام‌ها به تعداد درخواست برسد، پست خودکار بسته می‌شود.</p>
    </form>
  );
};

/** A candidate's interviews and results, the final decision and the hire, as this person may see and act on them. */
export const InterviewsSection: React.FC<{ applicationId: string; myId: string }> = ({ applicationId, myId }) => {
  const { data } = useApplicationInterviews(applicationId);
  const [scheduling, setScheduling] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!data) return null;
  const toDecision = async () => {
    setBusy(true);
    await send('post', `/api/recruitment/applications/${applicationId}/to-decision`, {}, `برای تصمیم نهایی نزد ${waitingNames(data.deciders) || 'تصمیم‌گیرنده'} رفت.`);
    setBusy(false);
  };
  if (data.interviews.length === 0 && !data.can.schedule && !data.decision && !data.hire) return null;
  return (
    <section className="space-y-3" aria-label="مصاحبه‌ها">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-black text-ink">مصاحبه‌ها</h3>
        <span className="flex-1" />
        {data.can.schedule && !scheduling && (
          <button type="button" onClick={() => setScheduling(true)} className={secondaryButtonClass}>
            <CalendarClock className="w-4 h-4" /> مصاحبهٔ تازه
          </button>
        )}
        {data.can.toDecision && (
          <button type="button" onClick={toDecision} disabled={busy} className={secondaryButtonClass}>
            <Send className="w-4 h-4" /> ارسال برای تصمیم نهایی
          </button>
        )}
      </div>
      {scheduling && <InterviewForm applicationId={applicationId} plan={data.plan} onDone={() => setScheduling(false)} />}
      {data.interviews.length > 0 ? (
        <ul className="space-y-2">
          {data.interviews.map((i) => (
            <InterviewCard key={i.id} interview={i} applicationId={applicationId} myId={myId} />
          ))}
        </ul>
      ) : (
        !scheduling && <p className="text-xs text-muted">هنوز مصاحبه‌ای برنامه‌ریزی نشده است.</p>
      )}
      {data.decision && (
        <p className="text-sm">
          <span className="font-black text-ink">تصمیم نهایی: {data.decision.label}</span>
          <span className="text-muted"> · {data.decision.by}</span>
          {data.decision.comment && <span className="block text-xs text-muted">«{data.decision.comment}»</span>}
        </p>
      )}
      {data.can.decide && <DecideBox applicationId={applicationId} myId={myId} data={data} />}
      {data.can.hire && <HireForm applicationId={applicationId} probationMonths={data.plan?.probationMonths} />}
      {data.hire && (
        <p className="text-sm text-emerald-900 flex items-center gap-1.5">
          <Lock className="w-4 h-4" /> استخدام از {toPersianDigits(data.hire.startDate ?? '')}، دورهٔ آزمایشی {toPersianDigits(data.hire.probationMonths ?? 0)} ماه
          {data.hire.degreeVerified ? '، مدارک تحصیلی استعلام شد' : ''}
        </p>
      )}
    </section>
  );
};
