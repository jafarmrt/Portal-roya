import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { Ban, CalendarPlus, Check, CheckCircle2, ClipboardCheck, Eye, History, Lock, MailPlus, MessageSquareWarning, Pencil, Printer, Repeat, RotateCcw, Send, ShieldCheck, Trash2, Tv, X } from 'lucide-react';
import { api, errorMessage } from '../../lib/api';
import { formatDateTime, toPersianDigits } from '../../lib/jalali';
import { actionStatus, attendanceLabel, meetingKindLabel, REASON_MAX } from '../../../shared/meetings';
import { ClashNote } from '../calendar/ClashNote';
import { Modal, inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { Letterhead, PrintPortal } from '../common/PrintSheet';
import { SkeletonRows } from '../common/Placeholder';
import { AnswerModal } from './ActionViews';
import { MeetingFiles } from './FileTexts';
import { ScreenRemote } from './ScreenRemote';
import { ActionStatusPill, DueText, FileLinks, History_, KindPill, MeetingStatusPill, OwnerLabel, PersonChip, meetingNo, pill } from './parts';
import { refreshMeetings, useMeetingsLive, type ActionOwnerView, type ActionRow, type MeetingDetail as Detail, type MeetingsSummary } from './meetingsStore';

const approvalBadge: Record<string, { label: string; tone: string }> = {
  pending: { label: 'منتظر تأیید', tone: 'bg-amber-100 text-amber-900' },
  approved: { label: 'تأیید کرد', tone: 'bg-emerald-100 text-emerald-900' },
  commented: { label: 'نظر داد', tone: 'bg-red-100 text-red-800' },
};

const personName = (p: Detail['people'][number]) => p.person?.name ?? p.guestName;

const rsvpBadge: Record<string, { label: string; tone: string }> = {
  yes: { label: 'می‌آید', tone: 'bg-emerald-100 text-emerald-900' },
  no: { label: 'نمی‌آید', tone: 'bg-red-100 text-red-800' },
  none: { label: 'پاسخ نداده', tone: 'bg-stone-100 text-stone-600' },
};

const ownerName = (o: ActionOwnerView) => (o.kind === 'person' ? o.responder?.name ?? o.label : o.label);

/** The printed minutes, on the company letterhead, with a place for each attendee's signature. */
export const MeetingSheet: React.FC<{ m: Detail }> = ({ m }) => {
  const present = m.people.filter((p) => p.role === 'attendee' && p.attendance === 'present');
  const absent = m.people.filter((p) => p.role === 'attendee' && p.attendance !== 'present');
  const informed = m.people.filter((p) => p.role === 'informed');
  let row = 0;
  return (
    <div className="sheet-page minutes-sheet">
      <Letterhead title={`صورت‌جلسهٔ ${meetingKindLabel(m.kind)} ${meetingNo(m.number)}`} />
      <table className="minutes-head">
        <tbody>
          <tr>
            <th>عنوان جلسه</th>
            <td colSpan={3}>{m.title}</td>
          </tr>
          <tr>
            <th>تاریخ</th>
            <td>{toPersianDigits(m.date ?? '')}{m.startTime ? ` · ساعت ${toPersianDigits(m.startTime)}${m.endTime ? ` تا ${toPersianDigits(m.endTime)}` : ''}` : ''}</td>
            <th>محل</th>
            <td>{[m.location, m.place].filter(Boolean).join(' · ')}</td>
          </tr>
          <tr>
            <th>{m.kind === 'external' ? 'طرف جلسه' : 'میزبان'}</th>
            <td>{m.kind === 'external' ? m.party : m.hostDepartment}</td>
            <th>دبیر</th>
            <td>{m.secretary?.name ?? ''}{m.chair ? ` · رئیس جلسه: ${m.chair.name}` : ''}</td>
          </tr>
          <tr>
            <th>حاضران</th>
            <td colSpan={3}>{present.map(personName).join('، ')}</td>
          </tr>
          {absent.length > 0 && (
            <tr>
              <th>غایبان</th>
              <td colSpan={3}>{absent.map((p) => `${personName(p)}${p.attendance === 'excused' ? ' (با اطلاع)' : ''}`).join('، ')}</td>
            </tr>
          )}
          {informed.length > 0 && (
            <tr>
              <th>رونوشت</th>
              <td colSpan={3}>{informed.map(personName).join('، ')}</td>
            </tr>
          )}
        </tbody>
      </table>
      {m.agenda && (
        <section className="minutes-agenda">
          <strong>دستور جلسه:</strong> {m.agenda}
        </section>
      )}
      <table className="minutes-decisions">
        <thead>
          <tr>
            <th>ردیف</th>
            <th>مصوبه</th>
            <th>مسئول اجرا</th>
            <th>موعد</th>
          </tr>
        </thead>
        <tbody>
          {m.items.flatMap((item) => [
            ...(item.title || item.discussion
              ? [
                  <tr key={`${item.id}-h`} className="minutes-item">
                    <td colSpan={4}>
                      {item.title && <strong>{item.title}</strong>}
                      {item.discussion && <div>{item.discussion}</div>}
                    </td>
                  </tr>,
                ]
              : []),
            ...item.decisions.map((d) => {
              row++;
              return (
                <tr key={d.id}>
                  <td>{toPersianDigits(row)}</td>
                  <td>{d.text}</td>
                  <td>{d.owners.map((o) => (o.kind === 'person' ? o.responder?.name ?? o.label : o.label)).join('، ') || '—'}</td>
                  <td>{d.owners.map((o) => toPersianDigits(o.dueDate ?? '')).filter(Boolean).join('، ') || '—'}</td>
                </tr>
              );
            }),
          ])}
        </tbody>
      </table>
      {m.carryOver.length > 0 && (
        <table className="minutes-decisions">
          <thead>
            <tr>
              <th colSpan={4}>پیگیری مصوبات جلسات قبل</th>
            </tr>
            <tr>
              <th>جلسه</th>
              <th>مصوبه</th>
              <th>مسئول اجرا</th>
              <th>وضعیت</th>
            </tr>
          </thead>
          <tbody>
            {m.carryOver.map((r) => (
              <tr key={r.id}>
                <td>{meetingNo(r.meeting.number)}</td>
                <td>{r.decision}</td>
                <td>{ownerName(r)}</td>
                <td>{actionStatus(r.status).label}{r.status === 'open' && r.dueDate ? ` · موعد ${toPersianDigits(r.dueDate)}` : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <section className="minutes-signatures">
        {present.map((p) => (
          <div key={p.id}>
            <div>{personName(p)}</div>
            <div className="minutes-sign">{p.approval === 'approved' ? 'تأیید در پرتال' : 'امضا'}</div>
          </div>
        ))}
      </section>
    </div>
  );
};

const OwnerRowView: React.FC<{ o: ActionOwnerView; onAnswer: (o: ActionOwnerView) => void }> = ({ o, onAnswer }) => (
  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-surface rounded-xl px-3 py-2">
    <OwnerLabel owner={o} />
    <DueText owner={o} />
    <ActionStatusPill status={o.status} late={o.lateDays} />
    {o.result && <span className="text-xs text-muted">{o.result}</span>}
    <FileLinks files={o.evidence} />
    <div className="flex-1" />
    <History_ events={o.history} />
    {o.can.answer && (
      <button type="button" onClick={() => onAnswer(o)} className={`${primaryButtonClass} !py-1 !px-3`}>
        <ClipboardCheck className="w-4 h-4" /> پاسخ
      </button>
    )}
  </div>
);

/** One meeting: its minutes, who approved them, its actions and the buttons of the stage it is in. */
export const MeetingDetailModal: React.FC<{ id: string; summary: MeetingsSummary | null; onClose: () => void; onEdit: (m: Detail) => void; onNextInSeries: (seriesId: string) => void }> = ({
  id,
  summary,
  onClose,
  onEdit,
  onNextInSeries,
}) => {
  const { data: m, error } = useMeetingsLive(true, () => api.get<Detail>(`/api/meetings/${encodeURIComponent(id)}`), id);
  const [busy, setBusy] = useState(false);
  const [comment, setComment] = useState('');
  const [commenting, setCommenting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [revision, setRevision] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  const [answering, setAnswering] = useState<ActionRow | null>(null);
  const [remote, setRemote] = useState(false);

  const run = async (call: () => Promise<unknown>, done: string, close = false) => {
    setBusy(true);
    try {
      await call();
      toast.success(done);
      refreshMeetings();
      if (close) onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (error) {
    return (
      <Modal title="صورت‌جلسه" onClose={onClose} size="md">
        <p className="text-sm text-red-700">این جلسه پیدا نشد یا اجازهٔ دیدنش را ندارید.</p>
      </Modal>
    );
  }
  if (!m) {
    return (
      <Modal title="صورت‌جلسه" onClose={onClose} size="xl">
        <SkeletonRows rows={6} tall />
      </Modal>
    );
  }
  const approvers = m.people.filter((p) => p.approval !== 'none');
  const approved = approvers.filter((p) => p.approval === 'approved').length;
  const comments = approvers.filter((p) => p.approval === 'commented');
  const toRow = (o: ActionOwnerView, text: string): ActionRow => ({ ...o, decision: text, meeting: { id: m.id, number: m.number, title: m.title, date: m.date, kind: m.kind, secretary: m.secretary } });

  const footer = (
    <>
      <button type="button" onClick={() => window.print()} className={secondaryButtonClass} disabled={m.mineOnly || m.invitation}>
        <Printer className="w-4 h-4" /> چاپ
      </button>
      {m.date && m.status !== 'cancelled' && (
        <a href={`/api/meetings/${encodeURIComponent(m.id)}/ics`} download className={secondaryButtonClass}>
          <CalendarPlus className="w-4 h-4" /> افزودن به Outlook
        </a>
      )}
      {m.can.nextInSeries && m.series && (
        <button type="button" onClick={() => onNextInSeries(m.series!.id)} className={secondaryButtonClass}>
          <Repeat className="w-4 h-4" /> جلسهٔ بعدی سری
        </button>
      )}
      {m.can.invite && (
        <button type="button" disabled={busy} onClick={() => run(() => api.post(`/api/meetings/${m.id}/invite`), m.invitedAt ? 'دعوت دوباره فرستاده شد.' : 'دعوت برای شرکت‌کنندگان فرستاده شد و جلسه به تقویمشان رفت.')} className={secondaryButtonClass}>
          <MailPlus className="w-4 h-4" /> {m.invitedAt ? 'فرستادن دوبارهٔ دعوت' : 'فرستادن دعوت'}
        </button>
      )}
      {m.can.screen && (
        <button type="button" onClick={() => setRemote(true)} className={secondaryButtonClass}>
          <Tv className="w-4 h-4" /> صفحهٔ بزرگ{m.screen?.connected ? ` (${toPersianDigits(m.screen.connected)})` : ''}
        </button>
      )}
      {m.can.remove && (
        <button
          type="button"
          disabled={busy}
          onClick={() => window.confirm('این پیش‌نویس با همهٔ بندها و مصوبه‌هایش پاک شود؟ برگشت ندارد.') && run(() => api.delete(`/api/meetings/${m.id}`), 'پیش‌نویس پاک شد.', true)}
          className={secondaryButtonClass}
        >
          <Trash2 className="w-4 h-4" /> پاک کردن
        </button>
      )}
      {m.can.cancel && m.status !== 'draft' && (
        <button type="button" disabled={busy} onClick={() => setCancelling(true)} className={secondaryButtonClass}>
          <Ban className="w-4 h-4" /> لغو جلسه
        </button>
      )}
      {m.can.restore && (
        <button type="button" disabled={busy} onClick={() => setRestoring(true)} className={secondaryButtonClass}>
          <RotateCcw className="w-4 h-4" /> برگرداندن از لغو
        </button>
      )}
      {m.can.edit && (
        <button type="button" onClick={() => onEdit(m)} className={secondaryButtonClass}>
          <Pencil className="w-4 h-4" /> {m.status === 'final' ? 'اصلاح' : 'ویرایش'}
        </button>
      )}
      {m.can.send && (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            // Nobody with an account to approve: sending makes the minutes final at once, so it is asked first.
            if (m.approverCount === 0 && !window.confirm('هیچ‌کدام از حاضران حساب پرتال ندارد که صورت‌جلسه را تأیید کند؛ با فرستادن، صورت‌جلسه همین حالا نهایی می‌شود و اقدام‌ها به مسئولان می‌رسد. ادامه می‌دهید؟')) return;
            void run(() => api.post(`/api/meetings/${m.id}/send`), m.approverCount === 0 ? 'صورت‌جلسه نهایی شد و اقدام‌ها به مسئولان رسید.' : m.status === 'review' ? 'دوباره برای تأیید فرستاده شد.' : 'برای تأیید حاضران فرستاده شد.');
          }}
          className={m.status === 'draft' ? primaryButtonClass : secondaryButtonClass}
        >
          <Send className="w-4 h-4" /> {m.status === 'review' ? 'فرستادن دوباره' : 'فرستادن برای تأیید حاضران'}
        </button>
      )}
      {m.can.finalize && m.status === 'review' && (
        <button
          type="button"
          disabled={busy || Boolean(m.finalizeHint) || comments.length > 0}
          title={m.finalizeHint || undefined}
          onClick={() => window.confirm('صورت‌جلسه نهایی شود؟ اقدام‌ها به مسئولانشان می‌رسد و از این پس فقط با نوشتن دلیل اصلاح می‌شود.') && run(() => api.post(`/api/meetings/${m.id}/finalize`), 'صورت‌جلسه نهایی شد و اقدام‌ها به مسئولان رسید.')}
          className={primaryButtonClass}
        >
          <ShieldCheck className="w-4 h-4" /> نهایی کردن
        </button>
      )}
    </>
  );

  return (
    <Modal title={`صورت‌جلسهٔ ${meetingNo(m.number)}`} subtitle={m.title} onClose={onClose} size="xl" footer={footer}>
      <div className="space-y-5 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <KindPill kind={m.kind} confidential={m.confidential} />
          <MeetingStatusPill status={m.status} />
          {m.imported && <span className={`${pill} bg-stone-100 text-stone-700`}>از سوابق</span>}
          {m.date && <span className="text-xs text-muted">{toPersianDigits(m.date)}{m.startTime ? ` · ${m.endTime ? `از ساعت ${toPersianDigits(m.startTime)} تا ${toPersianDigits(m.endTime)}` : `ساعت ${toPersianDigits(m.startTime)}`}` : ''}</span>}
          {(m.location || m.place) && <span className="text-xs text-muted">{[m.location, m.place].filter(Boolean).join(' · ')}</span>}
          {m.party && <span className="text-xs text-muted">با {m.party}</span>}
          {m.hostDepartment && <span className="text-xs text-muted">میزبان: {m.hostDepartment}</span>}
        </div>
        <div className="flex flex-wrap gap-4">
          <PersonChip person={m.secretary} prefix="دبیر" />
          {m.chair && <PersonChip person={m.chair} prefix="رئیس جلسه" />}
        </div>
        {m.mineOnly && (
          <p className="flex items-center gap-1.5 text-xs bg-surface rounded-xl px-3 py-2 text-muted">
            <Lock className="w-4 h-4" /> فقط اقدام‌هایی که به شما سپرده شده نشان داده می‌شود.
          </p>
        )}

        {m.series && (
          <p className="flex items-center gap-1.5 text-xs text-muted">
            <Repeat className="w-4 h-4" /> از سری «{m.series.title}»
            {m.nextDate && <span>· جلسهٔ بعدی پیشنهادی: {toPersianDigits(m.nextDate)}</span>}
          </p>
        )}

        {(m.invitation || m.can.rsvp) && (
          <div className="rounded-2xl border border-sky-200 bg-sky-50 p-3 space-y-2">
            <p className="text-xs font-bold text-sky-950">
              به این جلسه دعوت شده‌اید
              {m.invitation ? '؛ صورت‌جلسه پس از برگزاری اینجا می‌آید.' : '.'}
            </p>
            {m.can.rsvp && (
              <div className="flex flex-wrap gap-2">
                <button type="button" aria-pressed={m.myRsvp === 'yes'} disabled={busy} onClick={() => run(() => api.post(`/api/meetings/${m.id}/rsvp`, { attending: true }), 'پاسخ شما ثبت شد.')} className={m.myRsvp === 'yes' ? primaryButtonClass : secondaryButtonClass}>
                  <Check className="w-4 h-4" /> شرکت می‌کنم
                </button>
                <button type="button" aria-pressed={m.myRsvp === 'no'} disabled={busy} onClick={() => run(() => api.post(`/api/meetings/${m.id}/rsvp`, { attending: false }), 'پاسخ شما ثبت شد و دبیر باخبر شد.')} className={m.myRsvp === 'no' ? primaryButtonClass : secondaryButtonClass}>
                  <X className="w-4 h-4" /> شرکت نمی‌کنم
                </button>
              </div>
            )}
          </div>
        )}

        {m.can.read && (
          <div className="rounded-2xl border border-violet-200 bg-violet-50 p-3 flex flex-wrap items-center gap-2">
            <p className="text-xs font-bold text-violet-950 flex-1 min-w-48">
              رونوشت این صورت‌جلسه برای مطالعهٔ شما فرستاده شده است.
              {m.myReadAt && <span className="font-normal"> {formatDateTime(m.myReadAt)} خوانده‌اید.</span>}
            </p>
            {!m.myReadAt && (
              <button type="button" disabled={busy} onClick={() => run(() => api.post(`/api/meetings/${m.id}/read`), 'ثبت شد که صورت‌جلسه را خوانده‌اید.')} className={primaryButtonClass}>
                <Eye className="w-4 h-4" /> خواندم
              </button>
            )}
          </div>
        )}

        {m.status === 'review' && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3 space-y-2">
            <p className="text-xs text-amber-900 font-bold">
              {toPersianDigits(approved)} از {toPersianDigits(approvers.length)} نفر تأیید کرده‌اند
              {m.approvalDeadline ? `؛ تا ${toPersianDigits(m.approvalDeadline)} پاسخی نیاید، تأییدشده به حساب می‌آید.` : '.'}
            </p>
            {m.finalizeHint && <p className="text-xs text-amber-900">نهایی کردن هنوز ممکن نیست: {m.finalizeHint}</p>}
            {comments.map((c) => (
              <p key={c.id} className="text-xs text-red-800 flex gap-1.5">
                <MessageSquareWarning className="w-4 h-4 shrink-0" /> <strong>{personName(c)}:</strong> {c.comment}
              </p>
            ))}
            {m.can.approve && !commenting && (
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy} onClick={() => run(() => api.post(`/api/meetings/${m.id}/approve`, { approve: true }), 'تأیید شما ثبت شد.')} className={primaryButtonClass}>
                  <CheckCircle2 className="w-4 h-4" /> {m.myApproval === 'approved' ? 'تأیید کرده‌اید' : 'تأیید می‌کنم'}
                </button>
                <button type="button" onClick={() => setCommenting(true)} className={secondaryButtonClass}>
                  <MessageSquareWarning className="w-4 h-4" /> نظر یا اصلاحیه دارم
                </button>
              </div>
            )}
            {commenting && (
              <div className="space-y-2">
                <textarea className={inputClass} rows={3} maxLength={REASON_MAX * 2} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="چه چیزی باید در صورت‌جلسه اصلاح شود؟" aria-label="نظر" />
                <div className="flex gap-2">
                  <button type="button" onClick={() => setCommenting(false)} className={secondaryButtonClass}>انصراف</button>
                  <button
                    type="button"
                    disabled={busy || comment.trim().length < 3}
                    onClick={() => run(() => api.post(`/api/meetings/${m.id}/approve`, { approve: false, comment }), 'نظر شما برای دبیر فرستاده شد.').then(() => setCommenting(false))}
                    className={primaryButtonClass}
                  >
                    فرستادن نظر
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {cancelling && (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-3 space-y-2">
            <label className={labelClass} htmlFor="cancel-reason">چرا جلسه لغو می‌شود؟ اقدام‌های باز هم لغو می‌شوند.</label>
            <textarea id="cancel-reason" className={inputClass} rows={2} maxLength={REASON_MAX} value={reason} onChange={(e) => setReason(e.target.value)} />
            <div className="flex gap-2">
              <button type="button" onClick={() => setCancelling(false)} className={secondaryButtonClass}>انصراف</button>
              <button type="button" disabled={busy || reason.trim().length < 3} onClick={() => run(() => api.post(`/api/meetings/${m.id}/cancel`, { reason }), 'جلسه لغو شد.').then(() => setCancelling(false))} className={primaryButtonClass}>
                لغو جلسه
              </button>
            </div>
          </div>
        )}

        {restoring && (
          <div className="rounded-2xl border border-sky-200 bg-sky-50 p-3 space-y-2">
            <label className={labelClass} htmlFor="restore-reason">چرا جلسه برمی‌گردد؟ اقدام‌هایی که با لغو بسته شدند دوباره باز می‌شوند.</label>
            <textarea id="restore-reason" className={inputClass} rows={2} maxLength={REASON_MAX} value={reason} onChange={(e) => setReason(e.target.value)} />
            <div className="flex gap-2">
              <button type="button" onClick={() => setRestoring(false)} className={secondaryButtonClass}>انصراف</button>
              <button type="button" disabled={busy || reason.trim().length < 3} onClick={() => run(() => api.post(`/api/meetings/${m.id}/restore`, { reason }), 'جلسه از لغو برگشت.').then(() => setRestoring(false))} className={primaryButtonClass}>
                برگرداندن
              </button>
            </div>
          </div>
        )}

        {m.can.invite && m.date && (
          <ClashNote
            date={m.date}
            startTime={m.startTime}
            endTime={m.endTime}
            people={[...new Set([m.secretary?.id, m.chair?.id, ...m.people.filter((p) => p.role === 'attendee' && p.attendance === 'present' && p.rsvp !== 'no').map((p) => p.employeeId)].filter((id): id is string => Boolean(id)))]}
            exceptMeeting={m.id}
          />
        )}

        {m.people.length > 0 && (
          <section className="space-y-2">
            <h3 className="text-xs font-bold text-muted">حاضران و رونوشت</h3>
            <div className="flex flex-wrap gap-1.5">
              {m.people.map((p) => (
                <span key={p.id} className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-xl border text-xs ${p.attendance === 'present' && p.role === 'attendee' ? 'border-line bg-white' : 'border-dashed border-line bg-surface text-muted'}`}>
                  {personName(p)}
                  <span className="text-faint">{p.role === 'informed' ? 'رونوشت' : attendanceLabel(p.attendance)}</span>
                  {approvalBadge[p.approval] && <span className={`${pill} ${approvalBadge[p.approval].tone}`}>{approvalBadge[p.approval].label}</span>}
                  {m.invitedAt && m.status === 'draft' && p.role === 'attendee' && p.employeeId && p.employeeId !== m.secretary?.id && <span className={`${pill} ${rsvpBadge[p.rsvp].tone}`}>{rsvpBadge[p.rsvp].label}</span>}
                  {m.status === 'final' && p.role === 'informed' && p.employeeId && (
                    <span className={`${pill} ${p.readAt ? 'bg-emerald-100 text-emerald-900' : 'bg-stone-100 text-stone-600'}`}>{p.readAt ? 'خواند' : 'نخوانده'}</span>
                  )}
                </span>
              ))}
            </div>
          </section>
        )}

        {m.agenda && (
          <section>
            <h3 className="text-xs font-bold text-muted mb-1">دستور جلسه</h3>
            <p className="whitespace-pre-line leading-relaxed">{m.agenda}</p>
          </section>
        )}

        {m.carryOver.length > 0 && (
          <section className="space-y-2" aria-label="پیگیری مصوبات جلسات قبل">
            <h3 className="text-sm font-black text-ink flex items-center gap-1.5">
              <History className="w-4 h-4" /> پیگیری مصوبات جلسات قبل
            </h3>
            <p className="text-xs text-muted">اقدام‌های باز جلسه‌های قبلی این سری، و آن‌هایی که از جلسهٔ قبل تا حالا انجام شده‌اند.</p>
            <ol className="space-y-2">
              {m.carryOver.map((r) => (
                <li key={r.id} className="border border-line rounded-2xl p-3 space-y-2">
                  <div className="flex flex-wrap items-start gap-2">
                    <p className="flex-1 min-w-0 font-bold text-ink leading-relaxed">{r.decision}</p>
                    <span className="text-xs text-muted whitespace-nowrap">
                      جلسهٔ {meetingNo(r.meeting.number)}
                      {r.meeting.date ? ` · ${toPersianDigits(r.meeting.date)}` : ''}
                    </span>
                  </div>
                  <OwnerRowView o={r} onAnswer={() => setAnswering(r)} />
                </li>
              ))}
            </ol>
          </section>
        )}

        {!m.invitation && (
        <section className="space-y-4">
          {m.items.map((item, i) => (
            <div key={item.id} className="space-y-2">
              {(item.title || m.items.length > 1) && <h3 className="text-sm font-black text-ink">{item.title || `بند ${toPersianDigits(i + 1)}`}</h3>}
              {item.discussion && <p className="text-ink-soft whitespace-pre-line leading-relaxed">{item.discussion}</p>}
              <ol className="space-y-2">
                {item.decisions.map((d) => (
                  <li key={d.id} className="border border-line rounded-2xl p-3 space-y-2">
                    <div className="flex flex-wrap items-start gap-2">
                      <p className="flex-1 min-w-0 font-bold text-ink leading-relaxed">{d.text}</p>
                      {d.tags.map((t) => <span key={t} className={`${pill} bg-violet-50 text-violet-800`}>#{t}</span>)}
                      {!d.followUp && <span className={`${pill} bg-stone-100 text-stone-600`}>بدون پیگیری</span>}
                    </div>
                    {d.owners.map((o) => <OwnerRowView key={o.id} o={o} onAnswer={(own) => setAnswering(toRow(own, d.text))} />)}
                  </li>
                ))}
              </ol>
            </div>
          ))}
          {m.items.length === 0 && <p className="text-muted text-xs">مصوبه‌ای ثبت نشده است.</p>}
        </section>
        )}

        {m.files.length > 0 && (
          <section className="space-y-1.5">
            <h3 className="text-xs font-bold text-muted">پیوست‌ها و اسکن صورت‌جلسه</h3>
            <MeetingFiles meetingId={m.id} files={m.files} states={m.fileTexts} canReread={m.can.edit} />
          </section>
        )}

        {m.revisions.length > 0 && (
          <section className="space-y-1">
            <h3 className="text-xs font-bold text-muted">اصلاحیه‌ها</h3>
            {m.revisions.map((r, i) => (
              <p key={r.at} className="text-xs text-ink-soft flex flex-wrap items-center gap-x-2">
                <span>{formatDateTime(r.at)} · {r.by}: {r.reason}</span>
                <button type="button" className="font-bold text-sky-800 hover:underline" onClick={() => setRevision(i)}>
                  دیدن نسخهٔ پیش از آن
                </button>
              </p>
            ))}
          </section>
        )}

        {m.removedActions.length > 0 && (
          <section className="space-y-2" aria-label="اقدام‌های برداشته‌شده">
            <h3 className="text-xs font-bold text-muted">اقدام‌های برداشته‌شده</h3>
            <p className="text-xs text-muted">این اقدام‌ها با اصلاح صورت‌جلسهٔ نهایی از آن برداشته شدند؛ پاسخ و سابقه‌شان اینجا می‌ماند.</p>
            <ol className="space-y-2">
              {m.removedActions.map((r) => (
                <li key={r.id} className="border border-line rounded-2xl p-3 space-y-1.5 text-xs">
                  <p className="font-bold text-ink leading-relaxed">{r.decision}</p>
                  <p className="text-ink-soft flex flex-wrap items-center gap-1.5">
                    <ActionStatusPill status={r.action.status} />
                    <span>{r.action.label}</span>
                    {r.action.responder && r.action.responder !== r.action.label && <span>(پاسخ‌گو: {r.action.responder})</span>}
                    {r.action.dueDate && <span>موعد {toPersianDigits(r.action.dueDate)}</span>}
                  </p>
                  {r.action.result && <p className="text-ink-soft whitespace-pre-line">نتیجه: {r.action.result}</p>}
                  {r.action.evidence.length > 0 && <FileLinks files={r.action.evidence} />}
                  <p className="text-muted">
                    برداشته شد در {formatDateTime(r.removedAt)}
                    {r.removedBy ? ` · ${r.removedBy}` : ''}
                    {r.reason ? `: ${r.reason}` : ''}
                  </p>
                  <History_ events={r.action.history} />
                </li>
              ))}
            </ol>
          </section>
        )}
      </div>
      {remote && <ScreenRemote m={m} onClose={() => setRemote(false)} />}
      {answering && <AnswerModal row={answering} rules={summary?.rules ?? null} onClose={() => setAnswering(null)} />}
      {revision !== null && <RevisionView m={m} index={revision} onClose={() => setRevision(null)} />}
      {!m.mineOnly && !m.invitation && (
        <PrintPortal>
          <MeetingSheet m={m} />
        </PrintPortal>
      )}
    </Modal>
  );
};

interface RevisionSnapshot {
  at: string;
  by: string;
  reason: string;
  title: string;
  date: string | null;
  agenda: string;
  people: { id: string; person: { name: string } | null; guestName: string; role: string }[];
  items: { id: string; title: string; discussion: string; decisions: { id: string; text: string; owners: { id: string; label: string; dueDate: string | null }[] }[] }[];
}

/**
 * The minutes as they stood before a correction. What the correction changed is marked: a decision that is not in
 * the minutes now, and one whose text is new since.
 */
const RevisionView: React.FC<{ m: Detail; index: number; onClose: () => void }> = ({ m, index, onClose }) => {
  const { data, error } = useMeetingsLive(true, () => api.get<RevisionSnapshot>(`/api/meetings/${m.id}/revisions/${index}`), `${m.id}|${index}`);
  const now = new Set(m.items.flatMap((i) => i.decisions.map((d) => d.text.trim())));
  const then = new Set((data?.items ?? []).flatMap((i) => i.decisions.map((d) => d.text.trim())));
  const added = m.items.flatMap((i) => i.decisions).filter((d) => !then.has(d.text.trim()));
  return (
    <Modal title="نسخهٔ پیش از اصلاح" subtitle={data ? `${formatDateTime(data.at)} · ${data.by}: ${data.reason}` : undefined} onClose={onClose} size="lg">
      {error && <p className="text-sm text-danger-700">این نسخه بار نشد.</p>}
      {!data && !error && <SkeletonRows rows={4} tall />}
      {data && (
        <div className="space-y-4 text-sm">
          <p className="text-xs text-muted">
            {data.title}
            {data.date ? ` · ${toPersianDigits(data.date)}` : ''}
            {data.title !== m.title && <span className={`${pill} bg-amber-100 text-amber-900 mr-1`}>عنوان عوض شد</span>}
          </p>
          {data.agenda && <p className="text-xs text-ink-soft whitespace-pre-line">دستور جلسه: {data.agenda}</p>}
          {data.items.map((item, i) => (
            <section key={item.id ?? i} className="space-y-1.5">
              <h4 className="text-xs font-black text-ink">بند {toPersianDigits(i + 1)}{item.title ? `: ${item.title}` : ''}</h4>
              {item.discussion && <p className="text-xs text-ink-soft whitespace-pre-line">{item.discussion}</p>}
              <ol className="space-y-1">
                {item.decisions.map((d) => (
                  <li key={d.id} className={`text-xs rounded-xl px-3 py-2 ${now.has(d.text.trim()) ? 'bg-surface' : 'bg-red-50 text-red-950'}`}>
                    {!now.has(d.text.trim()) && <span className={`${pill} bg-red-100 text-red-800 ml-1`}>در نسخهٔ فعلی نیست</span>}
                    {d.text}
                    {d.owners.length > 0 && <span className="text-muted"> — {d.owners.map((o) => `${o.label}${o.dueDate ? ` (${toPersianDigits(o.dueDate)})` : ''}`).join('، ')}</span>}
                  </li>
                ))}
              </ol>
            </section>
          ))}
          {added.length > 0 && (
            <section className="space-y-1">
              <h4 className="text-xs font-black text-emerald-900">پس از این نسخه اضافه یا بازنویسی شد</h4>
              {added.map((d) => (
                <p key={d.id} className="text-xs rounded-xl px-3 py-2 bg-emerald-50 text-emerald-950">{d.text}</p>
              ))}
            </section>
          )}
        </div>
      )}
    </Modal>
  );
};
