import React, { useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Ban, CheckCircle2, ClipboardCheck, MessageSquarePlus, Pencil, RotateCcw, Search, ThumbsDown, ThumbsUp, XCircle } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { api, errorMessage } from '../../lib/api';
import { toPersianDigits, todayJalali } from '../../lib/jalali';
import { addJalaliDays } from '../../../shared/todos';
import { MEETING_FILES_ENDPOINT, REASON_MAX, ordinalFa } from '../../../shared/meetings';
import { EmptyState, SkeletonRows } from '../common/Placeholder';
import { FileUpload, DOCUMENT_ACCEPT, IMAGE_ACCEPT } from '../common/FileUpload';
import { JalaliDateInput } from '../common/JalaliDateInput';
import { Modal, inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { SearchableSelect } from '../common/SearchableSelect';
import { ActionStatusPill, DueText, FileLinks, History_, HolidayHint, OwnerLabel, card, meetingNo, pill } from './parts';
import { refreshMeetings, useMeetingsLive, type ActionRow, type MeetingFileView, type MeetingsSummary } from './meetingsStore';

const ring = (on: boolean) => (on ? ' ring-2 ring-sky-400 border-sky-300' : '');

/** One action: what was decided, in which meeting, its date and what can be done with it. */
const ActionCard: React.FC<{
  row: ActionRow;
  focused: boolean;
  showResponder?: boolean;
  onOpenMeeting: (id: string) => void;
  onAnswer: (row: ActionRow) => void;
  onManage?: (row: ActionRow) => void;
  onDecide?: (row: ActionRow) => void;
  onNote: (row: ActionRow) => void;
}> = ({ row, focused, showResponder, onOpenMeeting, onAnswer, onManage, onDecide, onNote }) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focused) ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [focused]);
  return (
    <div ref={ref} className={`${card} p-4 space-y-2${ring(focused)}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="text-sm font-bold text-ink leading-relaxed flex-1 min-w-0">{row.decision}</p>
        <div className="flex flex-wrap items-center gap-1.5">
          {row.responderInactive && <span className={`${pill} bg-rose-50 text-rose-900`} title="پاسخ‌گوی این اقدام دیگر حساب فعال ندارد؛ آن را به کس دیگری بسپارید.">بی‌پاسخ‌گو</span>}
          <ActionStatusPill status={row.status} late={row.lateDays} />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <DueText owner={row} />
        <button type="button" onClick={() => onOpenMeeting(row.meeting.id)} className="text-xs text-sky-800 hover:underline truncate max-w-full">
          جلسهٔ {meetingNo(row.meeting.number)} · {row.meeting.title}
        </button>
        {showResponder ? <OwnerLabel owner={row} /> : row.kind !== 'person' && <OwnerLabel owner={row} />}
      </div>
      {row.status === 'extension' && (
        <p className="text-xs text-amber-900 bg-amber-50 rounded-xl px-3 py-2">
          تاریخ تازهٔ {toPersianDigits(row.requestedDue ?? '')} خواسته شده و منتظر تأیید است. دلیل: {row.requestReason}
        </p>
      )}
      {row.status === 'done' && (
        <p className="text-xs text-emerald-900">
          {row.doneAt ? `انجام شد در ${toPersianDigits(row.doneAt)}` : 'انجام شد'}
          {row.doneOnTime === false ? ' (پس از موعد)' : row.doneOnTime ? ' (در موعد)' : ''}
          {row.result ? ` — ${row.result}` : ''}
        </p>
      )}
      {row.status !== 'done' && row.result && <p className="text-xs text-muted">{row.result}</p>}
      <FileLinks files={row.evidence} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <History_ events={row.history} />
        <div className="flex flex-wrap gap-1.5">
          {row.can.answer && (
            <>
              <button type="button" onClick={() => onNote(row)} className={secondaryButtonClass}>
                <MessageSquarePlus className="w-4 h-4" /> یادداشت
              </button>
              <button type="button" onClick={() => onAnswer(row)} className={row.can.onBehalf ? secondaryButtonClass : primaryButtonClass}>
                <ClipboardCheck className="w-4 h-4" /> {row.can.onBehalf ? 'ثبت از طرف پاسخ‌گو' : 'پاسخ'}
              </button>
            </>
          )}
          {row.can.decide && onDecide && (
            <button type="button" onClick={() => onDecide(row)} className={primaryButtonClass}>
              تصمیم دربارهٔ تمدید
            </button>
          )}
          {row.can.manage && onManage && (
            <button type="button" onClick={() => onManage(row)} className={secondaryButtonClass}>
              <Pencil className="w-4 h-4" /> تغییر
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

/** «انجام شد؟»: done with a note (and proof when the setting asks), or not done with why and a new date. */
export const AnswerModal: React.FC<{ row: ActionRow; rules: MeetingsSummary['rules'] | null; onClose: () => void }> = ({ row, rules, onClose }) => {
  const [done, setDone] = useState<boolean | null>(null);
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const [newDue, setNewDue] = useState(addJalaliDays(todayJalali(), 7));
  const [evidence, setEvidence] = useState<MeetingFileView[]>([]);
  const [busy, setBusy] = useState(false);
  const free = rules?.freeExtensions ?? 1;
  const needsSecretary = row.extensions >= free;
  const submit = async () => {
    if (done === null) return;
    setBusy(true);
    try {
      await api.post(`/api/meetings/actions/${row.id}/answer`, done ? { done: true, note, evidence } : { done: false, reason, newDue });
      toast.success(done ? 'ثبت شد؛ دبیر جلسه باخبر شد.' : needsSecretary ? 'درخواست تمدید برای دبیر فرستاده شد.' : 'تاریخ تازه ثبت شد.');
      refreshMeetings();
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title="این اقدام انجام شد؟"
      subtitle={row.decision}
      onClose={onClose}
      size="md"
      footer={
        <>
          <button type="button" onClick={onClose} className={secondaryButtonClass}>انصراف</button>
          <button type="button" onClick={submit} disabled={busy || done === null || (done === false && reason.trim().length < 3)} className={primaryButtonClass}>
            ثبت پاسخ
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="پاسخ">
          {[
            { v: true, label: 'بله، انجام شد', icon: <CheckCircle2 className="w-5 h-5" />, tone: 'border-emerald-500 bg-emerald-50 text-emerald-900' },
            { v: false, label: 'نه، انجام نشد', icon: <XCircle className="w-5 h-5" />, tone: 'border-red-500 bg-red-50 text-red-900' },
          ].map((o) => (
            <button
              key={String(o.v)}
              type="button"
              role="radio"
              aria-checked={done === o.v}
              onClick={() => setDone(o.v)}
              className={`p-3 rounded-xl border-2 text-sm font-bold flex items-center justify-center gap-2 ${done === o.v ? o.tone : 'border-line bg-white text-ink-soft'}`}
            >
              {o.icon} {o.label}
            </button>
          ))}
        </div>
        {done === true && (
          <div className="space-y-3">
            <div>
              <label className={labelClass} htmlFor="answer-note">نتیجه (اختیاری)</label>
              <textarea id="answer-note" className={inputClass} rows={3} maxLength={REASON_MAX * 2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="چه شد؟ مثلاً شمارهٔ نامه یا نتیجهٔ کار" />
            </div>
            <div className="space-y-2">
              <span className={labelClass}>مدرک {rules?.requireEvidence ? '(لازم)' : '(اختیاری)'}</span>
              <FileLinks files={evidence} />
              <FileUpload endpoint={MEETING_FILES_ENDPOINT} accept={`${IMAGE_ACCEPT},${DOCUMENT_ACCEPT}`} label="پیوست فایل یا عکس" onUploaded={(f) => setEvidence((list) => [...list, f])} />
            </div>
          </div>
        )}
        {done === false && (
          <div className="space-y-3">
            <div>
              <label className={labelClass} htmlFor="answer-reason">چرا انجام نشد؟</label>
              <textarea id="answer-reason" className={inputClass} rows={3} maxLength={REASON_MAX} value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>
            <div>
              <label className={labelClass} htmlFor="answer-due">تا چه تاریخی انجام می‌دهید؟</label>
              <JalaliDateInput id="answer-due" value={newDue} onChange={setNewDue} required />
              <HolidayHint date={newDue} className="mt-1" />
            </div>
            <p className={`text-xs rounded-xl px-3 py-2 ${needsSecretary ? 'bg-amber-50 text-amber-900' : 'bg-surface text-muted'}`}>
              {needsSecretary
                ? `این تمدید ${ordinalFa(row.extensions + 1)} است؛ تاریخ تازه پس از تأیید دبیر جلسه ثبت می‌شود.`
                : `این تمدید ${ordinalFa(row.extensions + 1)} است و بدون تأیید دبیر ثبت می‌شود${free > 1 ? ` (${toPersianDigits(free)} تمدید نخست آزاد است)` : ''}؛ دبیر باخبر می‌شود.`}
            </p>
          </div>
        )}
      </div>
    </Modal>
  );
};

const NoteModal: React.FC<{ row: ActionRow; onClose: () => void }> = ({ row, onClose }) => {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      await api.post(`/api/meetings/actions/${row.id}/note`, { text });
      refreshMeetings();
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title="یادداشت پیشرفت"
      subtitle={row.decision}
      onClose={onClose}
      size="md"
      footer={
        <>
          <button type="button" onClick={onClose} className={secondaryButtonClass}>انصراف</button>
          <button type="button" onClick={submit} disabled={busy || text.trim().length < 2} className={primaryButtonClass}>ثبت</button>
        </>
      }
    >
      <textarea className={inputClass} rows={4} maxLength={REASON_MAX} value={text} onChange={(e) => setText(e.target.value)} placeholder="کار تا کجا پیش رفته است؟" aria-label="یادداشت" />
    </Modal>
  );
};

/** The secretary approves or refuses a new date. */
const DecideModal: React.FC<{ row: ActionRow; onClose: () => void }> = ({ row, onClose }) => {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const decide = async (approve: boolean) => {
    setBusy(true);
    try {
      await api.post(`/api/meetings/actions/${row.id}/extension`, { approve, reason });
      toast.success(approve ? 'تمدید تأیید شد.' : 'تمدید رد شد.');
      refreshMeetings();
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title="درخواست تمدید"
      subtitle={row.decision}
      onClose={onClose}
      size="md"
      footer={
        <>
          <button type="button" onClick={() => decide(false)} disabled={busy || reason.trim().length < 3} className={secondaryButtonClass}>
            <ThumbsDown className="w-4 h-4" /> رد تمدید
          </button>
          <button type="button" onClick={() => decide(true)} disabled={busy} className={primaryButtonClass}>
            <ThumbsUp className="w-4 h-4" /> تأیید تاریخ تازه
          </button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <p>
          <strong>{row.responder?.name ?? row.label}</strong> می‌خواهد موعد از {toPersianDigits(row.dueDate ?? '')} به <strong>{toPersianDigits(row.requestedDue ?? '')}</strong> برود
          (تا حالا {toPersianDigits(row.extensions)} بار تمدید شده است).
        </p>
        <p className="bg-surface rounded-xl px-3 py-2">دلیل: {row.requestReason}</p>
        <div>
          <label className={labelClass} htmlFor="decide-reason">توضیح شما (برای رد لازم است)</label>
          <textarea id="decide-reason" className={inputClass} rows={2} maxLength={REASON_MAX} value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
      </div>
    </Modal>
  );
};

/** The secretary changes the date or who answers, cancels, or opens a finished action again. */
const ManageModal: React.FC<{ row: ActionRow; onClose: () => void }> = ({ row, onClose }) => {
  const { employees } = usePortal();
  const open = row.status === 'open' || row.status === 'extension';
  const [action, setAction] = useState<'change' | 'cancel' | 'reopen'>(open ? 'change' : 'reopen');
  const [responderId, setResponderId] = useState(row.responderId ?? '');
  // A change keeps the date as it is unless the secretary picks another; opening again needs a date from today on.
  const [dueDate, setDueDate] = useState(open ? (row.dueDate ?? addJalaliDays(todayJalali(), 7)) : addJalaliDays(todayJalali(), 7));
  const dueChanged = action === 'reopen' || dueDate !== row.dueDate;
  const responderChanged = Boolean(responderId) && responderId !== row.responderId;
  const nothing = action === 'change' && !dueChanged && !responderChanged;
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const people = useMemo(() => employees.filter((e) => e.isActive && e.hasAccount).sort((a, b) => a.lastName.localeCompare(b.lastName, 'fa')), [employees]);
  const submit = async () => {
    setBusy(true);
    try {
      await api.post(`/api/meetings/actions/${row.id}/manage`, {
        action,
        reason,
        ...(action !== 'cancel' && dueChanged ? { dueDate } : {}),
        ...(action === 'change' && responderChanged ? { responderId } : {}),
      });
      toast.success('ثبت شد.');
      refreshMeetings();
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title="تغییر اقدام"
      subtitle={row.decision}
      onClose={onClose}
      size="md"
      footer={
        <>
          <button type="button" onClick={onClose} className={secondaryButtonClass}>انصراف</button>
          <button type="button" onClick={submit} disabled={busy || nothing || reason.trim().length < 3} className={primaryButtonClass}>ثبت</button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="کار">
          {(open
            ? [
                { id: 'change' as const, label: 'تغییر موعد یا مسئول', icon: <Pencil className="w-4 h-4" /> },
                { id: 'cancel' as const, label: 'لغو اقدام', icon: <Ban className="w-4 h-4" /> },
              ]
            : [{ id: 'reopen' as const, label: 'باز کردن دوباره', icon: <RotateCcw className="w-4 h-4" /> }]
          ).map((o) => (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={action === o.id}
              onClick={() => setAction(o.id)}
              className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 ${action === o.id ? 'border-brand-deep bg-brand-deep text-white' : 'border-line bg-white text-ink-soft'}`}
            >
              {o.icon} {o.label}
            </button>
          ))}
        </div>
        {action !== 'cancel' && (
          <div>
            <label className={labelClass} htmlFor="manage-due">موعد</label>
            <JalaliDateInput id="manage-due" value={dueDate} onChange={setDueDate} />
            <HolidayHint date={dueDate} className="mt-1" />
            {action === 'change' && (
              <p className="text-xs text-muted mt-1">
                {dueChanged ? `موعد از ${toPersianDigits(row.dueDate ?? '—')} به ${toPersianDigits(dueDate)} تغییر می‌کند.` : 'موعد همان می‌ماند.'}
              </p>
            )}
          </div>
        )}
        {action === 'change' && (
          <div>
            <label className={labelClass} htmlFor="manage-responder">پاسخ‌گو</label>
            <SearchableSelect id="manage-responder" value={responderId} onChange={(e) => setResponderId(e.target.value)}>
              {people.map((p) => (
                <option key={p.id} value={p.id}>{`${p.firstName} ${p.lastName}`} — {p.department}</option>
              ))}
            </SearchableSelect>
          </div>
        )}
        <div>
          <label className={labelClass} htmlFor="manage-reason">دلیل</label>
          <textarea id="manage-reason" className={inputClass} rows={2} maxLength={REASON_MAX} value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
      </div>
    </Modal>
  );
};

function useDialogs(summary: MeetingsSummary | null) {
  const [answering, setAnswering] = useState<ActionRow | null>(null);
  const [noting, setNoting] = useState<ActionRow | null>(null);
  const [deciding, setDeciding] = useState<ActionRow | null>(null);
  const [managing, setManaging] = useState<ActionRow | null>(null);
  const dialogs = (
    <>
      {answering && <AnswerModal row={answering} rules={summary?.rules ?? null} onClose={() => setAnswering(null)} />}
      {noting && <NoteModal row={noting} onClose={() => setNoting(null)} />}
      {deciding && <DecideModal row={deciding} onClose={() => setDeciding(null)} />}
      {managing && <ManageModal row={managing} onClose={() => setManaging(null)} />}
    </>
  );
  return { dialogs, setAnswering, setNoting, setDeciding, setManaging };
}

/** «اقدامات من»: what this person answers, open first; finished ones of the last two months below. */
export const MyActionsView: React.FC<{ summary: MeetingsSummary | null; focusAction: string | null; onOpenMeeting: (id: string) => void; onNotMine: () => void }> = ({
  summary,
  focusAction,
  onOpenMeeting,
  onNotMine,
}) => {
  const { data, error } = useMeetingsLive(true, () => api.get<ActionRow[]>('/api/meetings/actions/mine'));
  const { dialogs, setAnswering, setNoting } = useDialogs(summary);
  const missing = Boolean(data && focusAction && !data.some((r) => r.id === focusAction));
  useEffect(() => {
    if (missing) onNotMine();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missing]);
  if (error) return <p className="text-sm text-red-700">فهرست اقدام‌ها بار نشد.</p>;
  if (!data) return <SkeletonRows rows={4} tall />;
  const open = data.filter((r) => r.status === 'open' || r.status === 'extension');
  const closed = data.filter((r) => !(r.status === 'open' || r.status === 'extension'));
  return (
    <div className="space-y-5">
      {open.length === 0 ? (
        <EmptyState icon={<ClipboardCheck />} title="اقدام بازی ندارید" hint="وقتی در صورت‌جلسه‌ای کاری به شما سپرده شود، اینجا می‌آید و پیش از موعدش یادآوری می‌شود." />
      ) : (
        <div className="space-y-3">
          {open.map((r) => (
            <ActionCard key={r.id} row={r} focused={focusAction === r.id} onOpenMeeting={onOpenMeeting} onAnswer={setAnswering} onNote={setNoting} />
          ))}
        </div>
      )}
      {closed.length > 0 && (
        <div className="space-y-2">
          <h2 className="text-sm font-bold text-muted">بسته‌شده در دو ماه گذشته</h2>
          {closed.map((r) => (
            <ActionCard key={r.id} row={r} focused={focusAction === r.id} onOpenMeeting={onOpenMeeting} onAnswer={setAnswering} onNote={setNoting} />
          ))}
        </div>
      )}
      {dialogs}
    </div>
  );
};

/** Hands all open actions of one person on to another (someone left or is away for long). */
const ReassignModal: React.FC<{ from: { id: string; name: string }[]; fromId: string; onClose: () => void }> = ({ from, fromId: initial, onClose }) => {
  const { employees } = usePortal();
  const [fromId, setFromId] = useState(initial);
  const [toId, setToId] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const people = useMemo(() => employees.filter((e) => e.isActive && e.hasAccount && e.id !== fromId).sort((a, b) => a.lastName.localeCompare(b.lastName, 'fa')), [employees, fromId]);
  const submit = async () => {
    setBusy(true);
    try {
      const { moved } = await api.post<{ moved: number }>('/api/meetings/actions/reassign', { fromId, toId, reason });
      toast.success(`${toPersianDigits(moved)} اقدام واگذار شد.`);
      refreshMeetings();
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title="واگذاری اقدام‌ها"
      subtitle="همهٔ اقدام‌های باز یک نفر، یک‌جا به کس دیگری سپرده می‌شود."
      onClose={onClose}
      size="md"
      footer={
        <>
          <button type="button" onClick={onClose} className={secondaryButtonClass}>انصراف</button>
          <button type="button" onClick={submit} disabled={busy || !fromId || !toId || reason.trim().length < 3} className={primaryButtonClass}>واگذاری</button>
        </>
      }
    >
      <div className="space-y-3">
        <div>
          <label className={labelClass} htmlFor="reassign-from">از</label>
          <select id="reassign-from" className={inputClass} value={fromId} onChange={(e) => setFromId(e.target.value)}>
            {from.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelClass} htmlFor="reassign-to">به</label>
          <SearchableSelect id="reassign-to" value={toId} onChange={(e) => setToId(e.target.value)}>
            <option value="">انتخاب کنید</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>{`${p.firstName} ${p.lastName}`} — {p.department}</option>
            ))}
          </SearchableSelect>
        </div>
        <div>
          <label className={labelClass} htmlFor="reassign-reason">دلیل</label>
          <textarea id="reassign-reason" className={inputClass} rows={2} maxLength={REASON_MAX} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="مثلاً: از شرکت رفته است" />
        </div>
      </div>
    </Modal>
  );
};

export type FollowFilter = 'open' | 'late' | 'extension' | 'done' | 'all';

/** «پیگیری مصوبات»: every action of the secretary's meetings (all meetings for the person in charge). */
export const FollowUpView: React.FC<{ summary: MeetingsSummary | null; focusAction: string | null; initialFilter?: FollowFilter | null; onOpenMeeting: (id: string) => void }> = ({
  summary,
  focusAction,
  initialFilter,
  onOpenMeeting,
}) => {
  const [status, setStatus] = useState<FollowFilter>(initialFilter ?? (summary?.extensionsToDecide ? 'extension' : 'open'));
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setQuery(q), 300);
    return () => clearTimeout(t);
  }, [q]);
  const { data, error } = useMeetingsLive(true, () => api.get<ActionRow[]>(`/api/meetings/actions?status=${status}&q=${encodeURIComponent(query)}`), `${status}|${query}`);
  const { dialogs, setAnswering, setNoting, setDeciding, setManaging } = useDialogs(summary);
  const filters: { id: FollowFilter; label: string }[] = [
    { id: 'open', label: 'باز' },
    { id: 'late', label: 'عقب‌افتاده' },
    { id: 'extension', label: 'منتظر تأیید تمدید' },
    { id: 'done', label: 'انجام‌شده' },
    { id: 'all', label: 'همه' },
  ];
  // By who answers, so the secretary sees each person's load.
  const byPerson = useMemo(() => {
    const map = new Map<string, { name: string; open: number; late: number }>();
    for (const r of data ?? []) {
      const key = r.responder?.id ?? r.label;
      const entry = map.get(key) ?? { name: r.responder?.name ?? r.label, open: 0, late: 0 };
      if (r.status === 'open' || r.status === 'extension') entry.open++;
      if (r.lateDays > 0) entry.late++;
      map.set(key, entry);
    }
    return [...map.values()].filter((e) => e.open > 0).sort((a, b) => b.late - a.late || b.open - a.open);
  }, [data]);
  // People who answer open actions here, for «واگذاری»; those without an account any more first.
  const responders = useMemo(() => {
    const map = new Map<string, { id: string; name: string; inactive: boolean; count: number }>();
    for (const r of data ?? []) {
      if (!r.responder || !(r.status === 'open' || r.status === 'extension') || !r.can.manage) continue;
      const entry = map.get(r.responder.id) ?? { id: r.responder.id, name: r.responder.name, inactive: Boolean(r.responderInactive), count: 0 };
      entry.count++;
      map.set(r.responder.id, entry);
    }
    return [...map.values()].sort((a, b) => Number(b.inactive) - Number(a.inactive) || a.name.localeCompare(b.name, 'fa'));
  }, [data]);
  const inactive = responders.filter((r) => r.inactive);
  const [reassigning, setReassigning] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      <div className={`${card} p-3 flex flex-wrap items-center gap-2`}>
        <div className="relative flex-1 min-w-48">
          <Search className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 text-faint" />
          <input className={`${inputClass} pr-9`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="جستجو در مصوبه، مسئول یا جلسه" aria-label="جستجو" />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {filters.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatus(f.id)}
              aria-pressed={status === f.id}
              className={`px-3 py-1.5 rounded-full border text-xs font-bold ${status === f.id ? 'bg-brand-deep text-white border-brand-deep' : 'bg-white text-ink-soft border-line'}`}
            >
              {f.label}
              {f.id === 'extension' && summary?.extensionsToDecide ? ` (${toPersianDigits(summary.extensionsToDecide)})` : ''}
            </button>
          ))}
        </div>
      </div>
      {byPerson.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          {byPerson.slice(0, 12).map((p) => (
            <span key={p.name} className={`${pill} ${p.late ? 'bg-red-50 text-red-800' : 'bg-surface text-ink-soft'}`}>
              {p.name}: {toPersianDigits(p.open)} باز{p.late ? `، ${toPersianDigits(p.late)} عقب` : ''}
            </span>
          ))}
        </div>
      )}
      {inactive.length > 0 && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-950 flex flex-wrap items-center justify-between gap-2">
          <span>
            {inactive.map((r) => `${r.name} (${toPersianDigits(r.count)} اقدام)`).join('، ')} دیگر حساب فعال {inactive.length > 1 ? 'ندارند' : 'ندارد'}؛ این اقدام‌ها پاسخ‌گو ندارند.
          </span>
          <button type="button" onClick={() => setReassigning(inactive[0].id)} className={secondaryButtonClass}>واگذاری به دیگری</button>
        </div>
      )}
      {inactive.length === 0 && responders.length > 0 && (
        <div className="flex justify-end">
          <button type="button" onClick={() => setReassigning(responders[0].id)} className="text-xs font-bold text-sky-800 hover:underline">
            واگذاری همهٔ اقدام‌های یک نفر به دیگری
          </button>
        </div>
      )}
      {reassigning && <ReassignModal from={responders} fromId={reassigning} onClose={() => setReassigning(null)} />}
      {error && <p className="text-sm text-red-700">فهرست بار نشد.</p>}
      {!data && !error && <SkeletonRows rows={4} tall />}
      {data && data.length === 0 && <EmptyState icon={<ClipboardCheck />} title="اقدامی در این فهرست نیست" />}
      {data && data.length > 0 && (
        <div className="space-y-3">
          {data.map((r) => (
            <ActionCard
              key={r.id}
              row={r}
              showResponder
              focused={focusAction === r.id}
              onOpenMeeting={onOpenMeeting}
              onAnswer={setAnswering}
              onNote={setNoting}
              onDecide={setDeciding}
              onManage={setManaging}
            />
          ))}
        </div>
      )}
      {dialogs}
    </div>
  );
};
