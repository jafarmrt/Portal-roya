import React, { useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { ArrowDown, ArrowUp, Plus, Trash2, UserPlus, X } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { api, ApiError, errorMessage } from '../../lib/api';
import { toPersianDigits, todayJalali } from '../../lib/jalali';
import { addJalaliDays } from '../../../shared/todos';
import {
  ATTENDANCE,
  DECISION_MAX,
  MEETING_FILES_ENDPOINT,
  MEETING_KINDS,
  MEETING_TEXT_MAX,
  MEETING_TITLE_MAX,
  OWNER_KINDS,
  REASON_MAX,
  type Attendance,
  type MeetingKind,
  type MeetingRole,
  type OwnerKind,
} from '../../../shared/meetings';
import { ClashNote } from '../calendar/ClashNote';
import { DOCUMENT_ACCEPT, FileUpload, IMAGE_ACCEPT } from '../common/FileUpload';
import { JalaliDateInput } from '../common/JalaliDateInput';
import { TimeInput } from '../common/TimeInput';
import { Modal, inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { SearchableSelect } from '../common/SearchableSelect';
import { FileLinks, HolidayHint, meetingNo } from './parts';
import { refreshMeetings, useMeetingsLive, type MeetingDetail, type MeetingFileView, type SeriesView } from './meetingsStore';

interface OwnerForm {
  id?: string;
  /** Kept with the row, so taking a row out of the middle does not shift the values of those after it. */
  key: string;
  kind: OwnerKind;
  employeeId: string;
  department: string;
  label: string;
  responderId: string;
  dueDate: string;
}
interface DecisionForm {
  id?: string;
  key: string;
  text: string;
  followUp: boolean;
  tags: string;
  owners: OwnerForm[];
}
interface ItemForm {
  id?: string;
  key: string;
  title: string;
  discussion: string;
  decisions: DecisionForm[];
}
interface PersonForm {
  employeeId: string;
  guestName: string;
  role: MeetingRole;
  attendance: Attendance;
}
interface Form {
  kind: MeetingKind;
  title: string;
  date: string;
  startTime: string;
  endTime: string;
  location: string;
  place: string;
  hostDepartment: string;
  party: string;
  agenda: string;
  secretaryId: string;
  chairId: string;
  confidential: boolean;
  people: PersonForm[];
  items: ItemForm[];
  files: MeetingFileView[];
  seriesId: string;
  reason: string;
}

let counter = 0;
const key = () => `k${++counter}`;
const newOwner = (due: string): OwnerForm => ({ key: key(), kind: 'person', employeeId: '', department: '', label: '', responderId: '', dueDate: due });
// A decision to follow up starts with an empty row for who does it.
const newDecision = (due: string): DecisionForm => ({ key: key(), text: '', followUp: true, tags: '', owners: [newOwner(due)] });
const newItem = (due: string): ItemForm => ({ key: key(), title: '', discussion: '', decisions: [newDecision(due)] });

function fromDetail(m: MeetingDetail): Form {
  return {
    kind: m.kind,
    title: m.title,
    date: m.date ?? todayJalali(),
    startTime: m.startTime ?? '',
    endTime: m.endTime ?? '',
    location: m.location,
    place: m.place,
    hostDepartment: m.hostDepartment,
    party: m.party,
    agenda: m.agenda,
    secretaryId: m.secretary?.id ?? '',
    chairId: m.chair?.id ?? '',
    confidential: m.confidential,
    people: m.people.map((p) => ({ employeeId: p.employeeId ?? '', guestName: p.guestName, role: p.role, attendance: p.attendance })),
    items: m.items.map((i) => ({
      id: i.id,
      key: key(),
      title: i.title,
      discussion: i.discussion,
      decisions: i.decisions.map((d) => ({
        id: d.id,
        key: key(),
        text: d.text,
        followUp: d.followUp,
        tags: d.tags.join('، '),
        owners: d.owners.map((o) => ({ id: o.id, key: key(), kind: o.kind, employeeId: o.employeeId ?? '', department: o.department, label: o.label, responderId: o.responderId ?? '', dueDate: o.dueDate ?? '' })),
      })),
    })),
    files: m.files,
    seriesId: m.series?.id ?? '',
    reason: '',
  };
}

/** A new meeting of a series starts from its usual members, secretary, chair, place, time and agenda. */
function fromSeries(f: Form, s: SeriesView, me: string | undefined): Form {
  const people: PersonForm[] = [];
  const add = (employeeId: string | undefined | null, role: MeetingRole) => {
    if (employeeId && !people.some((p) => p.employeeId === employeeId)) people.push({ employeeId, guestName: '', role, attendance: role === 'informed' ? 'absent' : 'present' });
  };
  add(s.secretary?.id ?? me, 'attendee');
  add(s.chair?.id, 'attendee');
  for (const m of s.members) add(m.employeeId, m.role);
  return {
    ...f,
    seriesId: s.id,
    kind: s.kind,
    title: f.title || s.title,
    date: s.nextDate && s.nextDate >= todayJalali() ? s.nextDate : f.date,
    startTime: s.startTime ?? f.startTime,
    endTime: s.endTime ?? f.endTime,
    location: s.location || f.location,
    place: s.place || f.place,
    hostDepartment: s.hostDepartment || f.hostDepartment,
    party: s.party,
    agenda: s.agendaTemplate || f.agenda,
    secretaryId: s.secretary?.id ?? f.secretaryId,
    chairId: s.chair?.id ?? '',
    confidential: s.confidential,
    people,
  };
}

/** Writing or correcting the minutes: the meeting, who was there, its topics and what was decided, by whom and by when. */
export const MeetingEditor: React.FC<{ meeting: MeetingDetail | null; series?: SeriesView | null; date?: string; onClose: () => void; onSaved: (id: string) => void }> = ({ meeting, series, date, onClose, onSaved }) => {
  const { employees, currentUser, appSettings } = usePortal();
  const { data: seriesList } = useMeetingsLive(true, () => api.get<SeriesView[]>('/api/meetings/series'));
  const [form, setForm] = useState<Form>(() => {
    if (meeting) return fromDetail(meeting);
    const blank: Form = {
          kind: 'internal',
          title: '',
          date: date || todayJalali(),
          startTime: '',
          endTime: '',
          location: currentUser?.location ?? '',
          place: '',
          hostDepartment: currentUser?.department ?? '',
          party: '',
          agenda: '',
          secretaryId: currentUser?.id ?? '',
          chairId: '',
          confidential: false,
          people: currentUser ? [{ employeeId: currentUser.id, guestName: '', role: 'attendee', attendance: 'present' }] : [],
          items: [newItem(addJalaliDays(todayJalali(), 7))],
          files: [],
          seriesId: '',
          reason: '',
        };
    return series ? fromSeries(blank, series, currentUser?.id) : blank;
  });
  const [guest, setGuest] = useState('');
  const [busy, setBusy] = useState(false);
  // What the form held when it opened: closing with changes asks first, so typed minutes are not lost.
  const opened = useRef(JSON.stringify(form));
  const close = () => {
    if (JSON.stringify(form) !== opened.current && !window.confirm('تغییرهای این صورت‌جلسه ذخیره نشده است. بسته شود و تغییرها از بین برود؟')) return;
    onClose();
  };
  const final = meeting?.status === 'final';
  const inReview = meeting?.status === 'review';
  // A small correction while the attendees approve keeps the approvals already given; any other change asks again.
  const [keepApprovals, setKeepApprovals] = useState(false);
  const people = useMemo(() => employees.filter((e) => e.isActive && e.hasAccount).sort((a, b) => a.lastName.localeCompare(b.lastName, 'fa')), [employees]);
  const nameOf = (id: string) => {
    const e = employees.find((x) => x.id === id);
    return e ? `${e.firstName} ${e.lastName}` : '';
  };
  const departments = appSettings?.departments ?? [];
  const defaultDue = addJalaliDays(form.date || todayJalali(), 7);

  const patch = (p: Partial<Form>) => setForm((f) => ({ ...f, ...p }));
  const patchItem = (i: number, p: Partial<ItemForm>) => setForm((f) => ({ ...f, items: f.items.map((it, j) => (j === i ? { ...it, ...p } : it)) }));
  const patchDecision = (i: number, d: number, p: Partial<DecisionForm>) =>
    patchItem(i, { decisions: form.items[i].decisions.map((x, j) => (j === d ? { ...x, ...p } : x)) });
  const patchOwner = (i: number, d: number, o: number, p: Partial<OwnerForm>) =>
    patchDecision(i, d, { owners: form.items[i].decisions[d].owners.map((x, j) => (j === o ? { ...x, ...p } : x)) });
  const move = <T,>(list: T[], from: number, to: number) => {
    if (to < 0 || to >= list.length) return list;
    const copy = [...list];
    const [x] = copy.splice(from, 1);
    copy.splice(to, 0, x);
    return copy;
  };

  const addPerson = (employeeId: string, role: MeetingRole) => {
    if (!employeeId || form.people.some((p) => p.employeeId === employeeId)) return;
    patch({ people: [...form.people, { employeeId, guestName: '', role, attendance: role === 'informed' ? 'absent' : 'present' }] });
  };

  const save = async () => {
    setBusy(true);
    const body = {
      ...form,
      startTime: form.startTime || null,
      endTime: form.endTime || null,
      secretaryId: form.secretaryId || null,
      chairId: form.chairId || null,
      seriesId: form.seriesId || null,
      party: form.kind === 'external' ? form.party : '',
      reason: final ? form.reason : undefined,
      keepApprovals: inReview ? keepApprovals : undefined,
      people: form.people.map((p) => ({ employeeId: p.employeeId || null, guestName: p.guestName, role: p.role, attendance: p.attendance })),
      items: form.items
        .map((it) => ({
          id: it.id,
          title: it.title,
          discussion: it.discussion,
          decisions: it.decisions
            .filter((d) => d.text.trim())
            .map((d) => ({
              id: d.id,
              text: d.text,
              followUp: d.followUp,
              tags: d.tags.split(/[،,]/).map((t) => t.trim().replace(/^#/, '')).filter(Boolean).slice(0, 10),
              owners: d.followUp
                ? d.owners.map((o) => ({
                    id: o.id,
                    kind: o.kind,
                    employeeId: o.kind === 'person' ? o.employeeId || null : null,
                    department: o.kind === 'unit' ? o.department : undefined,
                    label: o.kind === 'external' ? o.label : undefined,
                    responderId: o.kind === 'person' ? null : o.responderId || null,
                    dueDate: o.dueDate || null,
                  }))
                : [],
            })),
        }))
        .filter((it) => it.title || it.discussion || it.decisions.length > 0),
    };
    const send = (confirmRemoval?: boolean) =>
      meeting ? api.put<MeetingDetail>(`/api/meetings/${meeting.id}`, { ...body, confirmRemoval }) : api.post<MeetingDetail>('/api/meetings', body);
    try {
      let saved: MeetingDetail;
      try {
        saved = await send();
      } catch (err) {
        // A correction that takes answered actions off final minutes is confirmed first; their answers and
        // history stay with the meeting.
        if (!(err instanceof ApiError && err.code === 'confirm_removal')) throw err;
        if (!window.confirm(`${err.message}\n\nادامه می‌دهید؟`)) return;
        saved = await send(true);
      }
      toast.success(meeting ? 'صورت‌جلسه ذخیره شد.' : saved.number ? `جلسهٔ ${meetingNo(saved.number)} ثبت شد.` : 'پیش‌نویس جلسه ثبت شد؛ شماره هنگام فرستادن داده می‌شود.');
      refreshMeetings();
      onSaved(saved.id);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const personSelect = (id: string, value: string, onChange: (v: string) => void, placeholder = 'انتخاب همکار', exclude: string[] = []) => (
    <SearchableSelect id={id} className={inputClass} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder}>
      <option value="">{placeholder}</option>
      {people.filter((p) => !exclude.includes(p.id)).map((p) => (
        <option key={p.id} value={p.id}>{`${p.firstName} ${p.lastName}`} — {p.department}</option>
      ))}
    </SearchableSelect>
  );
  const small = 'p-2 border border-line-strong rounded-xl bg-white text-xs';
  const iconButton = 'p-1.5 rounded-lg text-faint hover:text-ink hover:bg-line disabled:opacity-30';

  return (
    <Modal
      title={meeting ? (final ? `اصلاح صورت‌جلسهٔ ${meetingNo(meeting.number)}` : `ویرایش صورت‌جلسهٔ ${meetingNo(meeting.number)}`) : 'جلسهٔ تازه'}
      subtitle={meeting ? meeting.title : 'شمارهٔ جلسه وقتی داده می‌شود که آن را برای تأیید بفرستید یا دعوتش را بفرستید.'}
      onClose={close}
      size="xl"
      footer={
        <>
          <button type="button" onClick={close} className={secondaryButtonClass}>انصراف</button>
          <button type="button" onClick={save} disabled={busy || !form.title.trim() || (final && form.reason.trim().length < 3)} className={primaryButtonClass}>
            {meeting ? 'ذخیره' : 'ثبت پیش‌نویس'}
          </button>
        </>
      }
    >
      <div className="space-y-6">
        <section className="grid sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2 flex flex-wrap gap-2" role="radiogroup" aria-label="نوع جلسه">
            {MEETING_KINDS.map((k) => (
              <button
                key={k.id}
                type="button"
                role="radio"
                aria-checked={form.kind === k.id}
                disabled={Boolean(meeting && meeting.status !== 'draft')}
                onClick={() => patch({ kind: k.id })}
                className={`px-4 py-2 rounded-xl border text-xs font-bold disabled:opacity-60 ${form.kind === k.id ? 'bg-action border-action text-white' : 'bg-white border-line text-ink-soft'}`}
              >
                جلسهٔ {k.label}
              </button>
            ))}
          </div>
          {(seriesList?.some((x) => x.active) || form.seriesId) && (
            <div className="sm:col-span-2">
              <label className={labelClass} htmlFor="m-series">سری جلسه (کمیته)</label>
              <select
                id="m-series"
                className={inputClass}
                value={form.seriesId}
                onChange={(e) => {
                  const picked = seriesList?.find((x) => x.id === e.target.value);
                  // A new meeting takes the series' members and defaults; written minutes only change the series.
                  if (picked && !meeting) setForm((f) => fromSeries({ ...f, title: '' }, picked, currentUser?.id));
                  else patch({ seriesId: e.target.value });
                }}
              >
                <option value="">جلسهٔ تک‌باره (بدون سری)</option>
                {(seriesList ?? [])
                  .filter((x) => x.active || x.id === form.seriesId)
                  .map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
              </select>
              {form.seriesId && <p className="text-xs text-muted mt-1">اقدام‌های باز جلسه‌های قبلی این سری در صورت‌جلسه زیر «پیگیری مصوبات جلسات قبل» می‌آید.</p>}
            </div>
          )}
          <div className="sm:col-span-2">
            <label className={labelClass} htmlFor="m-title">عنوان جلسه</label>
            <input id="m-title" className={inputClass} maxLength={MEETING_TITLE_MAX} value={form.title} onChange={(e) => patch({ title: e.target.value })} />
          </div>
          {form.kind === 'external' && (
            <div className="sm:col-span-2">
              <label className={labelClass} htmlFor="m-party">طرف جلسه (شرکت یا شخص بیرونی)</label>
              <input id="m-party" className={inputClass} maxLength={300} value={form.party} onChange={(e) => patch({ party: e.target.value })} />
            </div>
          )}
          <div>
            <label className={labelClass} htmlFor="m-date">تاریخ</label>
            <JalaliDateInput id="m-date" value={form.date} onChange={(v) => patch({ date: v })} required />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={labelClass} htmlFor="m-start">از ساعت</label>
              <TimeInput id="m-start" value={form.startTime} onChange={(v) => patch({ startTime: v })} />
            </div>
            <div>
              <label className={labelClass} htmlFor="m-end">تا ساعت</label>
              <TimeInput id="m-end" value={form.endTime} onChange={(v) => patch({ endTime: v })} placeholder="۱۱:۳۰" />
            </div>
          </div>
          <div>
            <label className={labelClass} htmlFor="m-location">شعبه</label>
            <select id="m-location" className={inputClass} value={form.location} onChange={(e) => patch({ location: e.target.value })}>
              <option value="">—</option>
              {[...new Set([...(appSettings?.locations ?? []), ...(form.location ? [form.location] : [])])].map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
          </div>
          <div>
            <label className={labelClass} htmlFor="m-place">محل یا پیوند جلسهٔ برخط</label>
            <input id="m-place" className={inputClass} maxLength={300} value={form.place} onChange={(e) => patch({ place: e.target.value })} placeholder="اتاق جلسات طبقهٔ دوم" />
          </div>
          <div>
            <label className={labelClass} htmlFor="m-host">واحد میزبان</label>
            <select id="m-host" className={inputClass} value={form.hostDepartment} onChange={(e) => patch({ hostDepartment: e.target.value })}>
              <option value="">—</option>
              {[...new Set([...departments, ...(form.hostDepartment ? [form.hostDepartment] : [])])].map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </div>
          <div>
            <label className={labelClass} htmlFor="m-secretary">دبیر جلسه</label>
            {personSelect('m-secretary', form.secretaryId, (v) => patch({ secretaryId: v }), 'دبیر')}
          </div>
          <div>
            <label className={labelClass} htmlFor="m-chair">رئیس جلسه (اختیاری)</label>
            {personSelect('m-chair', form.chairId, (v) => patch({ chairId: v }), 'رئیس جلسه')}
          </div>
          <label className="flex items-center gap-2 text-xs font-bold text-ink-soft cursor-pointer self-end pb-2">
            <input type="checkbox" className="accent-red-700" checked={form.confidential} onChange={(e) => patch({ confidential: e.target.checked })} />
            محرمانه: فقط کسانی که در جلسه نامشان هست می‌بینند
          </label>
          <div className="sm:col-span-2">
            <label className={labelClass} htmlFor="m-agenda">دستور جلسه</label>
            <textarea id="m-agenda" className={inputClass} rows={2} maxLength={MEETING_TEXT_MAX} value={form.agenda} onChange={(e) => patch({ agenda: e.target.value })} />
          </div>
        </section>

        <section className="space-y-2">
          <h3 className="text-sm font-black text-ink">حاضران و رونوشت</h3>
          <p className="text-xs text-muted">حاضرانِ دارای حساب پس از فرستادن صورت‌جلسه آن را تأیید می‌کنند؛ رونوشت‌ها فقط باخبر می‌شوند.</p>
          <div className="space-y-1.5">
            {form.people.map((p, i) => (
              <div key={`${p.employeeId}-${p.guestName}-${i}`} className="flex flex-wrap items-center gap-2 bg-surface rounded-xl px-3 py-1.5">
                <span className="text-xs font-bold text-ink flex-1 min-w-32">{p.employeeId ? nameOf(p.employeeId) : `${p.guestName} (مهمان)`}</span>
                <select className={small} value={p.role} aria-label="نقش" onChange={(e) => patch({ people: form.people.map((x, j) => (j === i ? { ...x, role: e.target.value as MeetingRole, attendance: e.target.value === 'informed' ? 'absent' : 'present' } : x)) })}>
                  <option value="attendee">شرکت‌کننده</option>
                  <option value="informed">رونوشت</option>
                </select>
                {p.role === 'attendee' && (
                  <select className={small} value={p.attendance} aria-label="حضور" onChange={(e) => patch({ people: form.people.map((x, j) => (j === i ? { ...x, attendance: e.target.value as Attendance } : x)) })}>
                    {ATTENDANCE.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
                  </select>
                )}
                <button type="button" className={iconButton} aria-label="حذف" onClick={() => patch({ people: form.people.filter((_, j) => j !== i) })}>
                  <X className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
          <div className="grid sm:grid-cols-3 gap-2">
            <div>{personSelect('m-add-attendee', '', (v) => addPerson(v, 'attendee'), '+ افزودن شرکت‌کننده', form.people.map((p) => p.employeeId))}</div>
            <div>{personSelect('m-add-informed', '', (v) => addPerson(v, 'informed'), '+ افزودن رونوشت', form.people.map((p) => p.employeeId))}</div>
            <div className="flex gap-1.5">
              <input className={inputClass} value={guest} onChange={(e) => setGuest(e.target.value)} placeholder="مهمان بیرونی" aria-label="نام مهمان" maxLength={200} />
              <button
                type="button"
                className={secondaryButtonClass}
                disabled={!guest.trim()}
                onClick={() => {
                  patch({ people: [...form.people, { employeeId: '', guestName: guest.trim(), role: 'attendee', attendance: 'present' }] });
                  setGuest('');
                }}
              >
                <UserPlus className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>

        {(!meeting || meeting.status === 'draft') && (
          <ClashNote
            date={form.date}
            startTime={form.startTime}
            endTime={form.endTime}
            people={[...new Set([form.secretaryId, form.chairId, ...form.people.filter((p) => p.role === 'attendee' && p.attendance === 'present').map((p) => p.employeeId)].filter(Boolean))]}
            exceptMeeting={meeting?.id}
          />
        )}

        <section className="space-y-3">
          <h3 className="text-sm font-black text-ink">بندها و مصوبات</h3>
          {form.items.map((item, i) => (
            <div key={item.key} className="border border-line rounded-2xl p-3 space-y-3">
              <div className="flex items-center gap-2">
                <span className="text-xs font-black text-muted">بند {toPersianDigits(i + 1)}</span>
                <input className={`${inputClass} flex-1`} value={item.title} onChange={(e) => patchItem(i, { title: e.target.value })} placeholder="موضوع (اختیاری)" aria-label="موضوع بند" maxLength={MEETING_TITLE_MAX} />
                <button type="button" className={iconButton} aria-label="بالا" disabled={i === 0} onClick={() => patch({ items: move(form.items, i, i - 1) })}><ArrowUp className="w-4 h-4" /></button>
                <button type="button" className={iconButton} aria-label="پایین" disabled={i === form.items.length - 1} onClick={() => patch({ items: move(form.items, i, i + 1) })}><ArrowDown className="w-4 h-4" /></button>
                <button
                  type="button"
                  className={iconButton}
                  aria-label="حذف بند"
                  onClick={() => {
                    const written = item.title.trim() || item.discussion.trim() || item.decisions.some((d) => d.text.trim());
                    if (written && !window.confirm(`بند ${toPersianDigits(i + 1)} با گفت‌وگو و مصوبه‌هایش برداشته شود؟`)) return;
                    patch({ items: form.items.filter((_, j) => j !== i) });
                  }}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
              <textarea className={inputClass} rows={2} value={item.discussion} onChange={(e) => patchItem(i, { discussion: e.target.value })} placeholder="خلاصهٔ گفت‌وگو (اختیاری)" aria-label="خلاصهٔ گفت‌وگو" maxLength={MEETING_TEXT_MAX} />
              {item.decisions.map((d, di) => (
                <div key={d.key} className="bg-surface rounded-xl p-3 space-y-2">
                  <div className="flex items-start gap-2">
                    <textarea className={`${inputClass} flex-1`} rows={2} value={d.text} onChange={(e) => patchDecision(i, di, { text: e.target.value })} placeholder="مصوبه" aria-label="متن مصوبه" maxLength={DECISION_MAX} />
                    <button
                      type="button"
                      className={iconButton}
                      aria-label="حذف مصوبه"
                      onClick={() => {
                        // A decision already saved with its actions is asked about; a blank one just goes.
                        if (d.id && d.text.trim() && !window.confirm(`مصوبهٔ «${d.text.trim().slice(0, 60)}» برداشته شود؟`)) return;
                        patchItem(i, { decisions: item.decisions.filter((_, j) => j !== di) });
                      }}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="flex items-center gap-1.5 text-xs font-bold text-ink-soft cursor-pointer">
                      <input
                        type="checkbox"
                        className="accent-red-700"
                        checked={d.followUp}
                        onChange={(e) => patchDecision(i, di, { followUp: e.target.checked, owners: e.target.checked && d.owners.length === 0 ? [newOwner(defaultDue)] : d.owners })}
                      />
                      نیاز به پیگیری دارد
                    </label>
                    <input className={`${small} flex-1 min-w-40`} value={d.tags} onChange={(e) => patchDecision(i, di, { tags: e.target.value })} placeholder="برچسب‌ها، با ویرگول" aria-label="برچسب‌ها" />
                  </div>
                  {d.followUp && (
                    <div className="space-y-2">
                      {d.owners.map((o, oi) => (
                        <div key={o.key} className="grid sm:grid-cols-[7rem_1fr_1fr_8.5rem_auto] gap-2 items-center bg-white rounded-xl p-2 border border-line">
                          <select className={small} value={o.kind} aria-label="مسئول از" onChange={(e) => patchOwner(i, di, oi, { kind: e.target.value as OwnerKind })}>
                            {OWNER_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
                          </select>
                          {o.kind === 'person' && <div className="sm:col-span-2">{personSelect(`o-${d.key}-${oi}`, o.employeeId, (v) => patchOwner(i, di, oi, { employeeId: v }), 'مسئول')}</div>}
                          {o.kind === 'unit' && (
                            <>
                              <select className={small} value={o.department} aria-label="واحد" onChange={(e) => patchOwner(i, di, oi, { department: e.target.value })}>
                                <option value="">واحد</option>
                                {departments.map((dep) => <option key={dep} value={dep}>{dep}</option>)}
                              </select>
                              {personSelect(`r-${d.key}-${oi}`, o.responderId, (v) => patchOwner(i, di, oi, { responderId: v }), 'پاسخ‌گو: مدیر واحد')}
                            </>
                          )}
                          {o.kind === 'external' && (
                            <>
                              <input className={small} value={o.label} onChange={(e) => patchOwner(i, di, oi, { label: e.target.value })} placeholder="نام شرکت یا شخص" aria-label="طرف بیرونی" maxLength={200} />
                              {personSelect(`f-${d.key}-${oi}`, o.responderId, (v) => patchOwner(i, di, oi, { responderId: v }), 'پیگیر داخلی')}
                            </>
                          )}
                          <JalaliDateInput value={o.dueDate} onChange={(v) => patchOwner(i, di, oi, { dueDate: v })} placeholder="موعد" />
                          <button type="button" className={iconButton} aria-label="حذف مسئول" onClick={() => patchDecision(i, di, { owners: d.owners.filter((_, j) => j !== oi) })}><X className="w-4 h-4" /></button>
                          <HolidayHint date={o.dueDate} className="sm:col-span-5" />
                        </div>
                      ))}
                      <button type="button" className="text-xs font-bold text-sky-800 hover:underline flex items-center gap-1" onClick={() => patchDecision(i, di, { owners: [...d.owners, newOwner(d.owners.at(-1)?.dueDate || defaultDue)] })}>
                        <Plus className="w-3.5 h-3.5" /> {d.owners.length ? 'مسئول دیگر' : 'افزودن مسئول'}
                      </button>
                    </div>
                  )}
                </div>
              ))}
              <button type="button" className={secondaryButtonClass} onClick={() => patchItem(i, { decisions: [...item.decisions, newDecision(defaultDue)] })}>
                <Plus className="w-4 h-4" /> مصوبهٔ دیگر
              </button>
            </div>
          ))}
          <button type="button" className={secondaryButtonClass} onClick={() => patch({ items: [...form.items, newItem(defaultDue)] })}>
            <Plus className="w-4 h-4" /> بند تازه
          </button>
        </section>

        <section className="space-y-2">
          <h3 className="text-sm font-black text-ink">پیوست‌ها</h3>
          {form.files.length > 0 && (
            <ul className="space-y-1">
              {form.files.map((f) => (
                <li key={f.url} className="flex items-center gap-2">
                  <FileLinks files={[f]} />
                  <button type="button" className={iconButton} aria-label={`حذف پیوست ${f.name}`} onClick={() => patch({ files: form.files.filter((x) => x.url !== f.url) })}>
                    <X className="w-4 h-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <FileUpload endpoint={MEETING_FILES_ENDPOINT} accept={`${IMAGE_ACCEPT},${DOCUMENT_ACCEPT}`} label="پیوست فایل یا اسکن صورت‌جلسهٔ امضاشده" onUploaded={(f) => patch({ files: [...form.files, f] })} />
        </section>

        {inReview && (
          <section className="space-y-1">
            <label className="flex items-center gap-2 text-xs font-bold text-ink-soft cursor-pointer">
              <input type="checkbox" className="accent-red-700" checked={keepApprovals} onChange={(e) => setKeepApprovals(e.target.checked)} />
              فقط اصلاح جزئی است (مثل غلط املایی)؛ تأییدهای حاضران بماند
            </label>
            <p className="text-xs text-muted">
              {keepApprovals ? 'این اصلاح در سابقهٔ صورت‌جلسه ثبت می‌شود و از حاضران دوباره تأیید خواسته نمی‌شود.' : 'با ذخیرهٔ هر تغییری، تأییدهای قبلی پاک می‌شود و حاضران دوباره خبر می‌گیرند.'}
            </p>
          </section>
        )}

        {final && (
          <section>
            <label className={labelClass} htmlFor="m-reason">دلیل اصلاح صورت‌جلسهٔ نهایی (به حاضران گفته می‌شود)</label>
            <textarea id="m-reason" className={inputClass} rows={2} maxLength={REASON_MAX} value={form.reason} onChange={(e) => patch({ reason: e.target.value })} />
          </section>
        )}
      </div>
    </Modal>
  );
};
