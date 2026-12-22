import React, { useId, useState } from 'react';
import toast from 'react-hot-toast';
import { Check, Gavel, Pencil, Plus, Printer, RotateCcw, Send, Trash2, Users } from 'lucide-react';
import { EmptyState } from '../common/Placeholder';
import { JalaliDateInput } from '../common/JalaliDateInput';
import { inputClass, labelClass, Modal, primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { Letterhead, PrintPortal } from '../common/PrintSheet';
import { usePortal } from '../../context/PortalContext';
import { api, errorMessage } from '../../lib/api';
import { formatDateTime, toPersianDigits } from '../../lib/jalali';
import { REASON_MAX, type Verdict, verdictLabel, VERDICTS } from '../../../shared/candidates';
import { type CommitteeId, committeeLabel, GUESTS_MAX, MINUTES_STATUS_LABELS, MINUTES_TEXT_MAX, type MinutesStatus } from '../../../shared/hiring';
import { COMMENT_MAX } from '../../../shared/recruitment';
import { recruitmentChanged, useRequestList, waitingNames } from './recruitmentStore';
import { useRequestApplications } from './candidatesStore';
import { type CommitteeView, type MeetingView, useCommittees } from './hiringStore';
import { InPlaceOf, PeoplePicker } from './parts';

const TONES: Record<MinutesStatus, string> = {
  draft: 'bg-stone-200 text-stone-700',
  pending: 'bg-amber-100 text-amber-900',
  approved: 'bg-emerald-100 text-emerald-900',
  returned: 'bg-orange-100 text-orange-900',
};

interface Draft {
  committee: CommitteeId;
  date: string;
  requestId: string | null;
  attendeeIds: string[];
  guests: string;
  agenda: string;
  decisions: string;
  candidateDecisions: { applicationId: string; verdict: Verdict; comment: string }[];
}

/** The candidates of the post discussed, each with the committee's opinion, or none. */
const CandidateOpinions: React.FC<{ requestId: string; value: Draft['candidateDecisions']; onChange: (v: Draft['candidateDecisions']) => void }> = ({ requestId, value, onChange }) => {
  const { data } = useRequestApplications(requestId);
  // Those past the screening: the ones a committee talks about.
  const shown = (data?.applications ?? []).filter((a) => a.managerReview === 'approved' || value.some((v) => v.applicationId === a.id));
  if (!data) return <p className="text-xs text-muted" role="status">در حال دریافت متقاضیان…</p>;
  if (shown.length === 0) return <p className="text-xs text-muted">متقاضی تأییدشده‌ای در این پست نیست.</p>;
  return (
    <ul className="space-y-2">
      {shown.map((a) => {
        const current = value.find((v) => v.applicationId === a.id);
        const set = (next: Partial<Draft['candidateDecisions'][number]> | null) =>
          onChange(
            next === null
              ? value.filter((v) => v.applicationId !== a.id)
              : current
                ? value.map((v) => (v.applicationId === a.id ? { ...v, ...next } : v))
                : [...value, { applicationId: a.id, verdict: 'approve', comment: '', ...next }],
          );
        return (
          <li key={a.id} className="p-2.5 rounded-xl border border-line bg-white space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-bold text-ink">{a.candidate.fullName}</span>
              <span className="flex-1" />
              <select aria-label={`نظر کمیته دربارهٔ ${a.candidate.fullName}`} value={current?.verdict ?? ''} onChange={(e) => set(e.target.value ? { verdict: e.target.value as Verdict } : null)} className={`${inputClass} w-40`}>
                <option value="">بدون نظر</option>
                {VERDICTS.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>
            {current && (
              <input
                aria-label={`توضیح نظر دربارهٔ ${a.candidate.fullName}`}
                placeholder={current.verdict === 'reject' ? 'علت عدم تأیید (لازم)' : 'توضیح (اختیاری)'}
                value={current.comment}
                onChange={(e) => set({ comment: e.target.value })}
                maxLength={REASON_MAX}
                className={inputClass}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
};

/** A meeting's minutes, written by the committee's secretary or a member. */
const MinutesForm: React.FC<{ committees: CommitteeView[]; meeting?: MeetingView; onClose: () => void }> = ({ committees, meeting, onClose }) => {
  const id = useId();
  const writable = committees.filter((c) => c.canWrite);
  const { data: requests } = useRequestList(true);
  const posts = (requests?.requests ?? []).filter((r) => r.status === 'approved' || r.status === 'closed');
  const [form, setForm] = useState<Draft>(
    meeting
      ? {
          committee: meeting.committee,
          date: meeting.date,
          requestId: meeting.request?.id ?? null,
          attendeeIds: meeting.attendees.map((p) => p.id),
          guests: meeting.guests,
          agenda: meeting.agenda,
          decisions: meeting.decisions,
          candidateDecisions: meeting.candidateDecisions.map(({ applicationId, verdict, comment }) => ({ applicationId, verdict, comment })),
        }
      : { committee: writable[0]?.id ?? 'technical', date: '', requestId: null, attendeeIds: [], guests: '', agenda: '', decisions: '', candidateDecisions: [] },
  );
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (meeting) await api.put(`/api/recruitment/committee-meetings/${meeting.id}`, form);
      else await api.post('/api/recruitment/committee-meetings', form);
      toast.success('صورتجلسه ذخیره شد. برای تأیید رئیس کمیته، «ارسال برای تأیید» را بزنید.');
      recruitmentChanged();
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title={meeting ? 'ویرایش صورتجلسه' : 'صورتجلسهٔ تازه'}
      icon={<Gavel className="w-5 h-5" />}
      onClose={onClose}
      size="lg"
      footer={
        <div className="flex gap-2">
          <button type="submit" form={`${id}-form`} disabled={busy} className={primaryButtonClass}>
            <Check className="w-4 h-4" /> ذخیره
          </button>
          <button type="button" onClick={onClose} className={secondaryButtonClass}>انصراف</button>
        </div>
      }
    >
      <form id={`${id}-form`} onSubmit={save} className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor={`${id}-committee`} className={labelClass}>کمیته</label>
            <select id={`${id}-committee`} value={form.committee} disabled={Boolean(meeting)} onChange={(e) => setForm({ ...form, committee: e.target.value as CommitteeId })} className={inputClass}>
              {(meeting ? committees.filter((c) => c.id === meeting.committee) : writable).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={`${id}-date`} className={labelClass}>تاریخ جلسه</label>
            <JalaliDateInput id={`${id}-date`} value={form.date} onChange={(date) => setForm({ ...form, date })} required />
          </div>
        </div>
        <div>
          <label htmlFor={`${id}-post`} className={labelClass}>پست مورد بحث (اختیاری)</label>
          <select id={`${id}-post`} value={form.requestId ?? ''} onChange={(e) => setForm({ ...form, requestId: e.target.value || null, candidateDecisions: [] })} className={inputClass}>
            <option value="">بدون پست مشخص</option>
            {posts.map((r) => (
              <option key={r.id} value={r.id}>
                {toPersianDigits(r.number)} · {r.jobTitle} · {r.department}
              </option>
            ))}
          </select>
        </div>
        <div>
          <span className={labelClass}>حاضران</span>
          <PeoplePicker value={form.attendeeIds} onChange={(attendeeIds) => setForm({ ...form, attendeeIds })} max={40} label="حاضران جلسه" />
        </div>
        <div>
          <label htmlFor={`${id}-guests`} className={labelClass}>مهمانان بیرونی (با نام)</label>
          <input id={`${id}-guests`} value={form.guests} onChange={(e) => setForm({ ...form, guests: e.target.value })} maxLength={GUESTS_MAX} className={inputClass} />
        </div>
        <div>
          <label htmlFor={`${id}-agenda`} className={labelClass}>دستور جلسه</label>
          <textarea id={`${id}-agenda`} rows={3} value={form.agenda} onChange={(e) => setForm({ ...form, agenda: e.target.value })} maxLength={MINUTES_TEXT_MAX} className={inputClass} />
        </div>
        <div>
          <label htmlFor={`${id}-decisions`} className={labelClass}>مصوبات</label>
          <textarea id={`${id}-decisions`} rows={4} value={form.decisions} onChange={(e) => setForm({ ...form, decisions: e.target.value })} maxLength={MINUTES_TEXT_MAX} className={inputClass} />
        </div>
        {form.requestId && (
          <fieldset className="space-y-2">
            <legend className={labelClass}>نظر کمیته دربارهٔ متقاضیان</legend>
            {form.committee === 'high' && <p className="text-xs text-muted">اگر در طرح‌ریزی این پست «تصمیم‌گیرنده» کمیتهٔ عالی باشد، با تأیید صورتجلسه این نظرها تصمیم نهایی متقاضیانِ منتظر تصمیم ثبت می‌شوند.</p>}
            <CandidateOpinions requestId={form.requestId} value={form.candidateDecisions} onChange={(candidateDecisions) => setForm({ ...form, candidateDecisions })} />
          </fieldset>
        )}
      </form>
    </Modal>
  );
};

/** The minutes on paper, with the chair's electronic approval in place of the signature. */
const MinutesSheet: React.FC<{ m: MeetingView }> = ({ m }) => (
  <div className="sheet-page staff-form">
    <Letterhead title={`صورتجلسهٔ ${committeeLabel(m.committee)}`} date={m.date} />
    <div className="staff-meta">
      تاریخ جلسه: {toPersianDigits(m.date)}
      {m.request ? ` · پست: ${m.request.jobTitle} (${toPersianDigits(m.request.number)})` : ''} · وضعیت: {MINUTES_STATUS_LABELS[m.status]}
    </div>
    <section className="staff-box">
      <div className="staff-box-title">حاضران:</div>
      <div className="staff-box-body">{[m.attendees.map((p) => p.name).join('، '), m.guests].filter(Boolean).join('، ')}</div>
    </section>
    {m.agenda && (
      <section className="staff-box">
        <div className="staff-box-title">دستور جلسه:</div>
        <div className="staff-box-body whitespace-pre-line">{m.agenda}</div>
      </section>
    )}
    <section className="staff-box">
      <div className="staff-box-title">مصوبات:</div>
      <div className="staff-box-body whitespace-pre-line">
        {m.decisions}
        {m.candidateDecisions.map((d) => (
          <p key={d.applicationId}>
            {d.candidateName}: {verdictLabel(d.verdict)}
            {d.comment ? ` (${d.comment})` : ''}
          </p>
        ))}
      </div>
    </section>
    <section className="staff-box">
      <div className="staff-box-title">دبیر: {m.createdBy}</div>
      <div className="staff-sign">
        {m.approvedAt ? <span>تأیید الکترونیکی رئیس کمیته: {m.approvedBy} · {formatDateTime(m.approvedAt)}</span> : <span className="staff-sign-empty">امضاء رئیس کمیته</span>}
      </div>
    </section>
  </div>
);

const MeetingCard: React.FC<{ m: MeetingView; onEdit: () => void; onPrint: () => void }> = ({ m, onEdit, onPrint }) => {
  const { currentUser } = usePortal();
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const act = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(done);
      recruitmentChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className={`p-4 rounded-2xl border bg-white space-y-2 ${m.can.decide ? 'border-amber-300' : 'border-line'}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-black text-ink">{committeeLabel(m.committee)}</span>
        <span className="text-xs text-muted">{toPersianDigits(m.date)}</span>
        {m.request && (
          <span className="text-xs text-muted">
            · {m.request.jobTitle} ({toPersianDigits(m.request.number)})
          </span>
        )}
        <span className="flex-1" />
        <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${TONES[m.status]}`}>{MINUTES_STATUS_LABELS[m.status]}</span>
      </div>
      <p className="text-xs text-muted">
        حاضران: {[m.attendees.map((p) => p.name).join('، '), m.guests].filter(Boolean).join('، ') || '—'} · دبیر: {m.createdBy}
        {m.approvedAt ? ` · تأیید ${m.approvedBy}، ${formatDateTime(m.approvedAt)}` : ''}
      </p>
      {m.decisions && <p className="text-sm text-ink whitespace-pre-line">{m.decisions}</p>}
      {m.candidateDecisions.length > 0 && (
        <ul className="text-xs text-ink-soft space-y-0.5">
          {m.candidateDecisions.map((d) => (
            <li key={d.applicationId}>
              <b>{d.candidateName}</b>: {verdictLabel(d.verdict)}
              {d.comment ? ` (${d.comment})` : ''}
            </li>
          ))}
        </ul>
      )}
      {m.status === 'returned' && m.returnNote && <p className="text-xs font-bold text-orange-800">برگشت رئیس کمیته: «{m.returnNote}»</p>}
      {m.waitingOn.length > 0 && <p className="text-xs font-bold text-amber-800">منتظر {waitingNames(m.waitingOn)}</p>}
      {m.can.decide && (
        <div className="p-3 rounded-xl bg-amber-50 space-y-2">
          <InPlaceOf name={m.waitingOn.find((p) => p.id === currentUser?.id)?.for} />
          <label className="sr-only" htmlFor={`note-${m.id}`}>نظر رئیس کمیته</label>
          <input id={`note-${m.id}`} placeholder="برای برگشت بنویسید چه چیزی اصلاح شود" value={comment} onChange={(e) => setComment(e.target.value)} maxLength={COMMENT_MAX} className={inputClass} />
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => act(() => api.post(`/api/recruitment/committee-meetings/${m.id}/decision`, { decision: 'approve', comment }), 'صورتجلسه تأیید شد.')} className={primaryButtonClass}>
              <Check className="w-4 h-4" /> تأیید صورتجلسه
            </button>
            <button type="button" disabled={busy} onClick={() => act(() => api.post(`/api/recruitment/committee-meetings/${m.id}/decision`, { decision: 'return', comment }), 'صورتجلسه برای اصلاح برگشت.')} className={secondaryButtonClass}>
              <RotateCcw className="w-4 h-4" /> برگشت
            </button>
          </div>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {m.can.edit && (
          <button type="button" onClick={onEdit} className={secondaryButtonClass}>
            <Pencil className="w-4 h-4" /> ویرایش
          </button>
        )}
        {m.can.submit && (
          <button type="button" disabled={busy} onClick={() => act(() => api.post(`/api/recruitment/committee-meetings/${m.id}/submit`), 'صورتجلسه برای تأیید رئیس کمیته فرستاده شد.')} className={primaryButtonClass}>
            <Send className="w-4 h-4" /> ارسال برای تأیید
          </button>
        )}
        {m.can.remove && (
          <button
            type="button"
            disabled={busy}
            onClick={() => window.confirm('این پیش‌نویس حذف شود؟') && void act(() => api.delete(`/api/recruitment/committee-meetings/${m.id}`), 'پیش‌نویس حذف شد.')}
            className={`${secondaryButtonClass} text-danger-800`}
          >
            <Trash2 className="w-4 h-4" /> حذف
          </button>
        )}
        <button type="button" onClick={onPrint} className={secondaryButtonClass}>
          <Printer className="w-4 h-4" /> چاپ
        </button>
      </div>
    </li>
  );
};

/** «کمیته‌ها»: the HR committees and their minutes (P-HR-001 5-4-2). */
export const CommitteesView: React.FC = () => {
  const { data, error } = useCommittees(true);
  const [editing, setEditing] = useState<MeetingView | 'new' | null>(null);
  const [printing, setPrinting] = useState<MeetingView | null>(null);
  if (!data) return <p className="text-sm text-muted text-center py-10" role="status">{error ? 'کمیته‌ها دریافت نشد.' : 'در حال دریافت…'}</p>;
  const canWrite = data.committees.some((c) => c.canWrite);
  const print = (m: MeetingView) => {
    setPrinting(m);
    setTimeout(() => window.print(), 50);
  };
  return (
    <div className="space-y-4" role="tabpanel">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {data.committees.map((c) => (
          <section key={c.id} className="p-4 rounded-2xl border border-line bg-white text-xs text-ink-soft space-y-1">
            <h3 className="text-sm font-black text-ink flex items-center gap-1.5">
              <Users className="w-4 h-4" /> {c.label}
            </h3>
            <p>رئیس: {c.chair?.name ?? <span className="text-amber-800 font-bold">تعیین نشده</span>}</p>
            <p>دبیر: {c.secretary?.name ?? '—'}</p>
            <p>اعضا: {c.members.map((p) => p.name).join('، ') || '—'}</p>
          </section>
        ))}
      </div>
      {canWrite && (
        <button type="button" onClick={() => setEditing('new')} className={primaryButtonClass}>
          <Plus className="w-4 h-4" /> صورتجلسهٔ تازه
        </button>
      )}
      {data.meetings.length === 0 ? (
        <EmptyState icon={<Gavel />} title="صورتجلسه‌ای ثبت نشده است." hint={canWrite ? 'دبیر کمیته بعد از هر جلسه، حاضران و مصوبات را ثبت می‌کند و رئیس کمیته تأیید می‌کند.' : undefined} />
      ) : (
        <ul className="space-y-3">
          {data.meetings.map((m) => (
            <MeetingCard key={m.id} m={m} onEdit={() => setEditing(m)} onPrint={() => print(m)} />
          ))}
        </ul>
      )}
      {editing && <MinutesForm committees={data.committees} meeting={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      {printing && (
        <PrintPortal>
          <MinutesSheet m={printing} />
        </PrintPortal>
      )}
    </div>
  );
};
