import React, { useEffect, useId, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Check, Download, Eye, FileText, History, Pencil, ShieldCheck, Trash2, Upload, UserRound, X } from 'lucide-react';
import { Modal, inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { api, errorMessage } from '../../lib/api';
import { showFieldErrors } from '../../lib/fieldErrors';
import { formatDateTime, toPersianDigits } from '../../lib/jalali';
import {
  APPLICATION_ACTION_LABELS,
  APPLICATION_STATUS_LABELS,
  type ApplicationStatus,
  CANDIDATE_FILE_ACCEPT,
  type CandidateFileKind,
  EMAIL_MAX,
  FILE_KIND_LABELS,
  MANUAL_STAGES,
  MOBILE_MAX,
  NAME_MAX,
  REASON_MAX,
  RESUME_GRADES,
  type ResumeGrade,
  stageLabel,
  type Verdict,
  verdictLabel,
} from '../../../shared/candidates';
import { recruitmentChanged, useCloseWhenGone } from './recruitmentStore';
import { type AccessLogEntry, type ApplicationDetail, fileUrl, useApplicationDetail } from './candidatesStore';
import { InPlaceOf } from './parts';
import { ApplicationStatusPill, formatSize, ReviewPill, ScreeningPill } from './candidateParts';
import { InterviewsSection } from './InterviewsSection';
import { OrgResumeSection } from './OrgResumeSection';
import { usePortal } from '../../context/PortalContext';

async function act(url: string, body: unknown, done: string) {
  try {
    await api.post(url, body);
    toast.success(done);
    recruitmentChanged();
    return true;
  } catch (err) {
    toast.error(errorMessage(err));
    return false;
  }
}

/** HR's screening: a grade against F-HR-011's criteria, and accepted or rejected with the reason. */
const ScreenBox: React.FC<{ detail: ApplicationDetail }> = ({ detail }) => {
  const id = useId();
  const [grade, setGrade] = useState<ResumeGrade | ''>(detail.resumeGrade ?? '');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const screen = async (decision: 'accepted' | 'rejected') => {
    const wrong = showFieldErrors({
      [`${id}-grade`]: !grade && 'گرید رزومه (A تا E) را انتخاب کنید.',
      [`${id}-reason`]: decision === 'rejected' && !reason.trim() && 'علت رد رزومه را بنویسید؛ در ممیزی لازم است.',
    });
    if (wrong) return;
    setBusy(true);
    await act(`/api/recruitment/applications/${detail.id}/screen`, { decision, grade, reason: reason.trim() }, decision === 'accepted' ? 'رزومه قبول شد.' : 'رزومه رد شد.');
    setBusy(false);
  };
  return (
    <section className="p-4 rounded-2xl border-2 border-sky-200 bg-sky-50/60 space-y-3" aria-label="گریدبندی رزومه">
      <h3 className="text-sm font-black text-ink">گریدبندی رزومه</h3>
      <fieldset id={`${id}-grade`}>
        <legend className={labelClass}>گرید <span className="font-normal text-faint">(طبق معیارهای F-HR-011)</span></legend>
        <div className="flex flex-wrap gap-3 text-sm">
          {RESUME_GRADES.map((g) => (
            <label key={g} className="flex items-center gap-1.5 cursor-pointer">
              <input type="radio" name={`${id}-grade`} checked={grade === g} onChange={() => setGrade(g)} className="accent-red-700" />
              {g}
            </label>
          ))}
        </div>
      </fieldset>
      <div>
        <label htmlFor={`${id}-reason`} className={labelClass}>علت رد <span className="font-normal text-faint">(برای رد الزامی است)</span></label>
        <textarea id={`${id}-reason`} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={REASON_MAX} rows={2} className={inputClass} />
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => screen('accepted')} disabled={busy} className={primaryButtonClass}>
          <Check className="w-4 h-4" /> قبول
        </button>
        <button type="button" onClick={() => screen('rejected')} disabled={busy} className={`${secondaryButtonClass} text-danger-800`}>
          <X className="w-4 h-4" /> مردود
        </button>
      </div>
    </section>
  );
};

/** The unit head's look at a resume HR accepted. */
const ReviewBox: React.FC<{ detail: ApplicationDetail }> = ({ detail }) => {
  const id = useId();
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const review = async (decision: 'approve' | 'reject') => {
    if (showFieldErrors({ [`${id}-comment`]: decision === 'reject' && !comment.trim() && 'علت رد را بنویسید.' })) return;
    setBusy(true);
    await act(`/api/recruitment/applications/${detail.id}/review`, { decision, comment: comment.trim() }, decision === 'approve' ? 'تأیید شما ثبت شد.' : 'رزومه رد شد.');
    setBusy(false);
  };
  return (
    <section className="p-4 rounded-2xl border-2 border-amber-300 bg-amber-50/60 space-y-3" aria-label="نظر مسئول واحد">
      <h3 className="text-sm font-black text-ink">نظر شما به‌عنوان مسئول واحد</h3>
      <p className="text-xs text-muted">منابع انسانی این رزومه را قبول کرده است. اگر متقاضی برای مصاحبه دعوت شود، «تأیید» را بزنید.</p>
      <div>
        <label htmlFor={`${id}-comment`} className={labelClass}>توضیح <span className="font-normal text-faint">(برای رد الزامی است)</span></label>
        <textarea id={`${id}-comment`} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={REASON_MAX} rows={2} className={inputClass} />
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => review('approve')} disabled={busy} className={primaryButtonClass}>
          <Check className="w-4 h-4" /> تأیید برای مصاحبه
        </button>
        <button type="button" onClick={() => review('reject')} disabled={busy} className={`${secondaryButtonClass} text-danger-800`}>
          <X className="w-4 h-4" /> رد
        </button>
      </div>
    </section>
  );
};

/** HR moves an approved candidate between contact and the interviews, or ends or parks their application. */
const ProgressBox: React.FC<{ detail: ApplicationDetail }> = ({ detail }) => {
  const id = useId();
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (url: string, body: Record<string, unknown>, done: string) => {
    setBusy(true);
    if (await act(url, { ...body, comment: comment.trim() }, done)) setComment('');
    setBusy(false);
  };
  const setStatus = (status: ApplicationStatus) => {
    if (showFieldErrors({ [`${id}-comment`]: (status === 'rejected' || status === 'withdrawn') && !comment.trim() && 'علت را بنویسید.' })) return;
    void run(`/api/recruitment/applications/${detail.id}/status`, { status }, `وضعیت: ${APPLICATION_STATUS_LABELS[status]}`);
  };
  return (
    <section className="p-4 rounded-2xl border border-line bg-surface/60 space-y-3" aria-label="پیشبرد پرونده">
      {detail.can.stage && (
        <div>
          <span className={labelClass}>مرحله</span>
          <div className="flex flex-wrap gap-2">
            {MANUAL_STAGES.map((stage) => (
              <button
                key={stage}
                type="button"
                disabled={busy || detail.stage === stage}
                onClick={() => run(`/api/recruitment/applications/${detail.id}/stage`, { stage }, `مرحله: ${stageLabel(stage)}`)}
                className={detail.stage === stage ? primaryButtonClass : secondaryButtonClass}
              >
                {stageLabel(stage)}
              </button>
            ))}
          </div>
          <p className="mt-1 text-xs text-faint">فرم‌های مصاحبه و تصمیم نهایی در نسخهٔ بعد اضافه می‌شوند.</p>
        </div>
      )}
      <div>
        <label htmlFor={`${id}-comment`} className={labelClass}>توضیح <span className="font-normal text-faint">(برای مردود و انصراف الزامی است)</span></label>
        <textarea id={`${id}-comment`} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={REASON_MAX} rows={2} className={inputClass} />
      </div>
      <div className="flex flex-wrap gap-2">
        {detail.status !== 'active' ? (
          <button type="button" disabled={busy} onClick={() => setStatus('active')} className={secondaryButtonClass}>بازگشت به جریان</button>
        ) : (
          <>
            <button type="button" disabled={busy} onClick={() => setStatus('waitlist')} className={secondaryButtonClass}>لیست انتظار</button>
            <button type="button" disabled={busy} onClick={() => setStatus('withdrawn')} className={secondaryButtonClass}>انصراف متقاضی</button>
            <button type="button" disabled={busy} onClick={() => setStatus('rejected')} className={`${secondaryButtonClass} text-danger-800`}>مردود</button>
          </>
        )}
      </div>
    </section>
  );
};

const EditCandidate: React.FC<{ detail: ApplicationDetail; onDone: () => void }> = ({ detail, onDone }) => {
  const id = useId();
  const [form, setForm] = useState({ fullName: detail.candidate.fullName, mobile: detail.candidate.mobile, email: detail.candidate.email });
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.put(`/api/recruitment/candidates/${detail.candidate.id}`, form);
      toast.success('مشخصات متقاضی ذخیره شد.');
      recruitmentChanged();
      onDone();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="grid grid-cols-1 sm:grid-cols-3 gap-3" aria-label="ویرایش مشخصات">
      <div>
        <label htmlFor={`${id}-name`} className={labelClass}>نام و نام خانوادگی</label>
        <input id={`${id}-name`} required minLength={2} maxLength={NAME_MAX} value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className={inputClass} />
      </div>
      <div>
        <label htmlFor={`${id}-mobile`} className={labelClass}>موبایل</label>
        <input id={`${id}-mobile`} dir="ltr" maxLength={MOBILE_MAX} value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} className={inputClass} />
      </div>
      <div>
        <label htmlFor={`${id}-email`} className={labelClass}>ایمیل</label>
        <input id={`${id}-email`} dir="ltr" type="email" maxLength={EMAIL_MAX} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={inputClass} />
      </div>
      <div className="sm:col-span-3 flex gap-2">
        <button type="submit" disabled={busy} className={primaryButtonClass}>ذخیره</button>
        <button type="button" onClick={onDone} className={secondaryButtonClass}>انصراف</button>
      </div>
    </form>
  );
};

/** The candidate's files: open or download (each one logged), and for HR, add or remove. */
const Files: React.FC<{ detail: ApplicationDetail }> = ({ detail }) => {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<CandidateFileKind>('resume');
  const [busy, setBusy] = useState(false);
  const upload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBusy(true);
    try {
      const form = new FormData();
      form.append('kind', kind);
      Array.from(files).forEach((f) => form.append('files', f));
      await api.post(`/api/recruitment/candidates/${detail.candidate.id}/files`, form);
      toast.success('فایل اضافه شد.');
      recruitmentChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };
  const remove = async (fileId: string, name: string) => {
    if (!window.confirm(`فایل «${name}» حذف شود؟`)) return;
    try {
      await api.delete(`/api/recruitment/files/${fileId}`);
      recruitmentChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  const viewable = (mime: string) => mime === 'application/pdf' || mime.startsWith('image/');
  return (
    <section>
      <h3 className="text-sm font-black text-ink mb-2">فایل‌ها</h3>
      {detail.files.length === 0 ? (
        <p className="text-xs text-muted">فایلی پیوست نشده است.</p>
      ) : (
        <ul className="space-y-1.5">
          {detail.files.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center gap-2 text-sm">
              <FileText className="w-4 h-4 text-muted shrink-0" />
              <span className="font-bold text-ink break-all">{f.name}</span>
              <span className="text-xs text-faint">
                {FILE_KIND_LABELS[f.kind]} · {formatSize(f.size)}
                {f.fromCandidate && ' · فرستادهٔ متقاضی'}
              </span>
              <span className="flex-1" />
              {viewable(f.mimeType) && (
                <a href={fileUrl(f.id, true)} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-xs font-bold text-brand-strong hover:underline">
                  <Eye className="w-3.5 h-3.5" /> دیدن
                </a>
              )}
              <a href={fileUrl(f.id)} className="flex items-center gap-1 text-xs font-bold text-brand-strong hover:underline">
                <Download className="w-3.5 h-3.5" /> دانلود
              </a>
              {detail.can.files && (
                <button type="button" onClick={() => remove(f.id, f.name)} aria-label={`حذف ${f.name}`} className="p-1 rounded-lg text-danger-800 hover:bg-danger-50">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {detail.can.files && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <label htmlFor={`${id}-kind`} className="sr-only">نوع فایل</label>
          <select id={`${id}-kind`} value={kind} onChange={(e) => setKind(e.target.value as CandidateFileKind)} className={`${inputClass} w-auto`}>
            {(Object.keys(FILE_KIND_LABELS) as CandidateFileKind[]).map((k) => (
              <option key={k} value={k}>
                {FILE_KIND_LABELS[k]}
              </option>
            ))}
          </select>
          <input ref={input} id={`${id}-file`} type="file" multiple accept={CANDIDATE_FILE_ACCEPT} onChange={(e) => upload(e.target.files)} className="sr-only" />
          <label htmlFor={`${id}-file`} className={`${secondaryButtonClass} cursor-pointer ${busy ? 'opacity-60' : ''}`}>
            <Upload className="w-4 h-4" /> افزودن فایل
          </label>
        </div>
      )}
    </section>
  );
};

/** Who opened this candidate's file and their files; shown to recruitment's managers and admins on request. */
const AccessLog: React.FC<{ candidateId: string }> = ({ candidateId }) => {
  const [rows, setRows] = useState<AccessLogEntry[] | null>(null);
  useEffect(() => {
    api.get<AccessLogEntry[]>(`/api/recruitment/candidates/${candidateId}/access-log`).then(setRows, () => setRows([]));
  }, [candidateId]);
  if (!rows) return <p className="text-xs text-muted" role="status">در حال دریافت…</p>;
  if (rows.length === 0) return <p className="text-xs text-muted">هنوز کسی این پرونده را باز نکرده است.</p>;
  return (
    <ul className="space-y-1 text-xs text-muted max-h-48 overflow-y-auto">
      {rows.map((r) => (
        <li key={r.id}>
          <span className="font-bold text-ink">{r.actorName}</span> {r.action === 'view' ? 'پرونده را باز کرد' : `«${r.detail}» را دانلود کرد`} · {formatDateTime(r.createdAt)}
        </li>
      ))}
    </ul>
  );
};

/** One candidate in one post: details, files, what HR or the unit's head can do now, and the history. */
export const ApplicationModal: React.FC<{ id: string; onClose: () => void }> = ({ id, onClose }) => {
  const { data: detail, error, gone } = useApplicationDetail(id);
  useCloseWhenGone(gone, detail, onClose);
  const { currentUser } = usePortal();
  const [editing, setEditing] = useState(false);
  const [showLog, setShowLog] = useState(false);
  return (
    <Modal
      title={detail?.candidate.fullName ?? 'متقاضی'}
      subtitle={detail ? `${detail.request.jobTitle} · ${detail.request.department} · درخواست ${toPersianDigits(detail.request.number)}` : undefined}
      icon={<UserRound className="w-5 h-5" />}
      onClose={onClose}
      size="xl"
      footer={
        <button type="button" onClick={onClose} className={secondaryButtonClass}>
          بستن
        </button>
      }
    >
      {!detail ? (
        <p className="py-10 text-center text-sm text-muted" role="status">{error ? 'این متقاضی پیدا نشد یا اجازهٔ دیدن آن را ندارید.' : 'در حال دریافت…'}</p>
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <ApplicationStatusPill application={detail} />
            <ScreeningPill screening={detail.screening} grade={detail.resumeGrade} />
            <ReviewPill review={detail.managerReview} />
            {detail.status === 'active' && detail.stage !== 'received' && <span className="text-xs text-muted">مرحله: {stageLabel(detail.stage)}</span>}
          </div>

          {editing ? (
            <EditCandidate detail={detail} onDone={() => setEditing(false)} />
          ) : (
            <dl className="grid grid-cols-1 sm:grid-cols-3 gap-x-6 gap-y-3 text-sm">
              <div>
                <dt className="text-xs font-bold text-muted">منبع رزومه</dt>
                <dd className="text-ink">{detail.source || '—'}</dd>
              </div>
              {(detail.candidate.mobile || detail.candidate.email || detail.can.edit) && (
                <>
                  <div>
                    <dt className="text-xs font-bold text-muted">موبایل</dt>
                    <dd className="text-ink" dir="ltr">{detail.candidate.mobile ? toPersianDigits(detail.candidate.mobile) : '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-xs font-bold text-muted">ایمیل</dt>
                    <dd className="text-ink break-all" dir="ltr">{detail.candidate.email || '—'}</dd>
                  </div>
                </>
              )}
              {detail.rejectReason && (
                <div className="sm:col-span-3">
                  <dt className="text-xs font-bold text-muted">علت رد</dt>
                  <dd className="text-danger-800">{detail.rejectReason}</dd>
                </div>
              )}
              {detail.can.edit && (
                <div className="sm:col-span-3">
                  <button type="button" onClick={() => setEditing(true)} className={secondaryButtonClass}>
                    <Pencil className="w-4 h-4" /> اصلاح مشخصات
                  </button>
                </div>
              )}
            </dl>
          )}

          {detail.can.screen && <ScreenBox detail={detail} />}
          {detail.can.review && <InPlaceOf name={detail.reviewsInPlaceOf} />}
          {detail.can.review && <ReviewBox detail={detail} />}
          {(detail.can.stage || (detail.can.status && !detail.can.screen)) && <ProgressBox detail={detail} />}

          <InterviewsSection applicationId={detail.id} myId={currentUser?.id ?? ''} />

          <OrgResumeSection detail={detail} />

          <Files detail={detail} />

          {detail.others.length > 0 && (
            <section>
              <h3 className="text-sm font-black text-ink mb-2">پست‌های دیگر همین متقاضی</h3>
              <ul className="space-y-1 text-sm">
                {detail.others.map((o) => (
                  <li key={o.id} className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-faint">{toPersianDigits(o.number)}</span>
                    <span className="text-ink">{o.jobTitle} · {o.department}</span>
                    <ApplicationStatusPill application={o} />
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section>
            <h3 className="text-sm font-black text-ink mb-2 flex items-center gap-1.5">
              <History className="w-4 h-4" /> تاریخچه
            </h3>
            <ol className="space-y-1.5 text-sm">
              {detail.events.map((e) => (
                <li key={e.id}>
                  <span className="font-bold text-ink">{APPLICATION_ACTION_LABELS[e.action]}</span>
                  {e.action === 'stage' && e.value && <span className="text-ink">: {stageLabel(e.value as (typeof MANUAL_STAGES)[number])}</span>}
                  {e.action === 'screened' && e.value && <span className="text-ink"> (گرید {e.value})</span>}
                  {e.action === 'decided' && e.value && <span className="text-ink">: {verdictLabel(e.value as Verdict)}</span>}
                  <span className="text-xs text-muted"> · {e.actorName} · {formatDateTime(e.createdAt)}</span>
                  {e.comment && <span className="block text-xs text-muted whitespace-pre-line">«{e.comment}»</span>}
                </li>
              ))}
            </ol>
          </section>

          {detail.can.accessLog && (
            <section>
              <button type="button" onClick={() => setShowLog(!showLog)} className="flex items-center gap-1.5 text-xs font-bold text-brand-strong hover:underline">
                <ShieldCheck className="w-4 h-4" /> {showLog ? 'پنهان کردن گزارش دسترسی' : 'چه کسانی این پرونده را دیده‌اند؟'}
              </button>
              {showLog && (
                <div className="mt-2">
                  <AccessLog candidateId={detail.candidate.id} />
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </Modal>
  );
};
