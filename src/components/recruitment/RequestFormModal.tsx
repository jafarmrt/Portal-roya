import React, { useEffect, useId, useState } from 'react';
import toast from 'react-hot-toast';
import { Send, UserPlus } from 'lucide-react';
import { Modal, inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { api, errorMessage } from '../../lib/api';
import { toLatinDigits, toPersianDigits } from '../../lib/jalali';
import {
  COMMENT_MAX,
  GRADES,
  type Grade,
  HEADCOUNT_MAX,
  JOB_TITLE_MAX,
  ORIGINS,
  type RequestOrigin,
  STAFFING_FORM,
  TEXT_MAX,
} from '../../../shared/recruitment';
import { type PathPreview, recruitmentChanged, type StaffingRequestView } from './recruitmentStore';

interface Props {
  /** Units this person may ask staff for. */
  departments: string[];
  /** A request returned for correction; without it a new one is sent. */
  request?: StaffingRequestView;
  onClose: () => void;
  onSaved: (id: string) => void;
}

/** «فرم درخواست نیرو» (F-HR-010): sent at once into its approval chain, or corrected and sent again. */
export const RequestFormModal: React.FC<Props> = ({ departments, request, onClose, onSaved }) => {
  const formId = useId();
  const [department, setDepartment] = useState(request?.department ?? (departments.length === 1 ? departments[0] : ''));
  const [jobTitle, setJobTitle] = useState(request?.jobTitle ?? '');
  const [headcount, setHeadcount] = useState(request ? String(request.headcount) : '1');
  const [proposedGrade, setProposedGrade] = useState<Grade | null>(request?.proposedGrade ?? null);
  const [origin, setOrigin] = useState<RequestOrigin>(request?.origin ?? 'unit');
  const [jobNotes, setJobNotes] = useState(request?.jobNotes ?? '');
  const [reason, setReason] = useState(request?.reason ?? '');
  const [comment, setComment] = useState('');
  const [saving, setSaving] = useState(false);

  const count = Number(toLatinDigits(headcount));
  const countOk = Number.isInteger(count) && count >= 1 && count <= HEADCOUNT_MAX;
  const ready = Boolean(department && jobTitle.trim() && reason.trim() && proposedGrade && countOk);
  // Where the request will go, as the form's version and the settings say now.
  const [path, setPath] = useState<PathPreview | null>(null);
  const requestId = request?.id;
  useEffect(() => {
    if (!department) return;
    let alive = true;
    const query = new URLSearchParams({ department, origin, ...(proposedGrade ? { grade: String(proposedGrade) } : {}), ...(countOk ? { headcount: String(count) } : {}), ...(requestId ? { id: requestId } : {}) });
    api
      .get<PathPreview>(`/api/recruitment/preview?${query}`)
      .then((p) => alive && setPath(p))
      .catch(() => alive && setPath(null));
    return () => {
      alive = false;
    };
  }, [department, origin, proposedGrade, countOk, count, requestId]);
  const choices = request && !departments.includes(request.department) ? [request.department, ...departments] : departments;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready || saving) return;
    setSaving(true);
    const body = { department, jobTitle: jobTitle.trim(), headcount: count, proposedGrade, origin, jobNotes: jobNotes.trim(), reason: reason.trim() };
    try {
      const saved = request
        ? await api.put<StaffingRequestView>(`/api/recruitment/requests/${request.id}`, { ...body, comment: comment.trim() })
        : await api.post<StaffingRequestView>('/api/recruitment/requests', body);
      toast.success(request ? 'درخواست اصلاح شد و دوباره فرستاده شد.' : `درخواست نیرو با شمارهٔ ${toPersianDigits(saved.number)} فرستاده شد.`);
      recruitmentChanged();
      onSaved(saved.id);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={request ? `اصلاح درخواست نیروی ${toPersianDigits(request.number)}` : 'درخواست نیروی تازه'}
      subtitle={`${STAFFING_FORM.title} (${STAFFING_FORM.code}، بازنگری ${toPersianDigits(STAFFING_FORM.revision)})`}
      icon={<UserPlus className="w-5 h-5" />}
      onClose={onClose}
      size="lg"
      footer={
        <div className="w-full flex justify-end gap-2">
          <button type="button" onClick={onClose} className={secondaryButtonClass}>انصراف</button>
          <button type="submit" form={formId} disabled={!ready || saving} className={primaryButtonClass}>
            <Send className="w-4 h-4" />
            {request ? 'ارسال دوباره' : 'ثبت و ارسال'}
          </button>
        </div>
      }
    >
      <form id={formId} onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label htmlFor={`${formId}-job`} className={labelClass}>شغل مورد نیاز</label>
            <input id={`${formId}-job`} value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} maxLength={JOB_TITLE_MAX} className={inputClass} placeholder="مثلاً کارشناس فروش" required />
          </div>
          <div>
            <label htmlFor={`${formId}-count`} className={labelClass}>تعداد نیروی مورد نیاز</label>
            <input
              id={`${formId}-count`}
              inputMode="numeric"
              value={toPersianDigits(headcount)}
              onChange={(e) => setHeadcount(toLatinDigits(e.target.value).replace(/\D/g, '').slice(0, 2))}
              className={inputClass}
              aria-invalid={!countOk}
              required
            />
          </div>
        </div>

        <div>
          <label htmlFor={`${formId}-unit`} className={labelClass}>واحد درخواست‌کننده</label>
          {choices.length === 1 ? (
            <p id={`${formId}-unit`} className="p-2.5 rounded-xl bg-surface text-sm font-bold text-ink">{choices[0]}</p>
          ) : (
            <select id={`${formId}-unit`} value={department} onChange={(e) => setDepartment(e.target.value)} className={inputClass} required>
              <option value="">انتخاب واحد…</option>
              {choices.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          )}
        </div>

        <fieldset>
          <legend className={labelClass}>ردهٔ پیشنهادی <span className="font-normal text-faint">(مدیر منابع انسانی اصلاح و قطعی می‌کند)</span></legend>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {GRADES.map((g) => (
              <label key={g.id} className={`flex items-start gap-2 p-3 rounded-xl border cursor-pointer ${proposedGrade === g.id ? 'border-red-600 bg-brand-soft' : 'border-line-strong bg-white'}`}>
                <input type="radio" name={`${formId}-grade`} checked={proposedGrade === g.id} onChange={() => setProposedGrade(g.id)} className="mt-1 accent-red-700" />
                <span>
                  <span className="block text-sm font-bold text-ink">{g.label}</span>
                  <span className="block text-xs text-muted">{g.hint}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className={labelClass}>منشأ درخواست</legend>
          <div className="flex flex-wrap gap-4 text-sm">
            {ORIGINS.map((o) => (
              <label key={o.id} className="flex items-center gap-1.5 cursor-pointer">
                <input type="radio" name={`${formId}-origin`} checked={origin === o.id} onChange={() => setOrigin(o.id)} className="accent-red-700" />
                {o.label}
              </label>
            ))}
          </div>
        </fieldset>

        <div>
          <label htmlFor={`${formId}-notes`} className={labelClass}>توضیحات</label>
          <p className="text-xs text-muted mb-1.5">اگر علاوه بر شناسنامهٔ شغل در طرح طبقه‌بندی مشاغل، موارد دیگری در زمینهٔ تجربه، مهارت‌های شغل و تحصیلات مدنظر است، اینجا بنویسید.</p>
          <textarea id={`${formId}-notes`} value={jobNotes} onChange={(e) => setJobNotes(e.target.value)} maxLength={TEXT_MAX} rows={3} className={inputClass} />
        </div>

        <div>
          <label htmlFor={`${formId}-reason`} className={labelClass}>علت درخواست نیرو (علت نیاز به نیرو)</label>
          <textarea id={`${formId}-reason`} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={TEXT_MAX} rows={3} className={inputClass} required />
        </div>

        {request && (
          <div>
            <label htmlFor={`${formId}-comment`} className={labelClass}>توضیح اصلاح <span className="font-normal text-faint">(اختیاری)</span></label>
            <input id={`${formId}-comment`} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={COMMENT_MAX} className={inputClass} placeholder="مثلاً تعداد را طبق نظر معاونت یک نفر کردم" />
          </div>
        )}

        {department && path && path.steps.length > 0 && (
          <div className="p-3 rounded-xl bg-surface text-xs text-ink-soft leading-relaxed">
            <span className="font-bold text-ink">مسیر تأیید: </span>
            {path.steps.map((s) => `${s.signer} (${s.approvers.map((p) => p.name).join('، ') || 'تعیین نشده'})`).join(' ← ')}
          </div>
        )}
      </form>
    </Modal>
  );
};
