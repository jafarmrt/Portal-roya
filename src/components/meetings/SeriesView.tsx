import React, { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Lock, Pencil, Plus, Repeat, X } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { api, errorMessage } from '../../lib/api';
import { toPersianDigits } from '../../lib/jalali';
import { MEETING_KINDS, MEETING_TEXT_MAX, MEETING_TITLE_MAX, SERIES_RECURRENCES, recurrenceLabel, type MeetingKind, type MeetingRole, type SeriesRecurrence } from '../../../shared/meetings';
import { EmptyState, SkeletonRows } from '../common/Placeholder';
import { Modal, inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { SearchableSelect } from '../common/SearchableSelect';
import { KindPill, PersonChip, card, pill } from './parts';
import { refreshMeetings, useMeetingsLive, type SeriesView as Series } from './meetingsStore';

interface SeriesForm {
  title: string;
  kind: MeetingKind;
  hostDepartment: string;
  location: string;
  place: string;
  party: string;
  startTime: string;
  endTime: string;
  recurrence: SeriesRecurrence;
  secretaryId: string;
  chairId: string;
  confidential: boolean;
  members: { employeeId: string; role: MeetingRole }[];
  agendaTemplate: string;
  active: boolean;
}

const fromSeries = (s: Series): SeriesForm => ({
  title: s.title,
  kind: s.kind,
  hostDepartment: s.hostDepartment,
  location: s.location,
  place: s.place,
  party: s.party,
  startTime: s.startTime ?? '',
  endTime: s.endTime ?? '',
  recurrence: s.recurrence,
  secretaryId: s.secretary?.id ?? '',
  chairId: s.chair?.id ?? '',
  confidential: s.confidential,
  members: s.members,
  agendaTemplate: s.agendaTemplate,
  active: s.active,
});

/** A series («کمیته»): its usual members, secretary, chair, place, time, how often it meets and its agenda. */
const SeriesEditor: React.FC<{ series: Series | null; onClose: () => void }> = ({ series, onClose }) => {
  const { employees, currentUser, appSettings } = usePortal();
  const [form, setForm] = useState<SeriesForm>(() =>
    series
      ? fromSeries(series)
      : {
          title: '',
          kind: 'internal',
          hostDepartment: currentUser?.department ?? '',
          location: currentUser?.location ?? '',
          place: '',
          party: '',
          startTime: '',
          endTime: '',
          recurrence: 'weekly',
          secretaryId: currentUser?.id ?? '',
          chairId: '',
          confidential: false,
          members: [],
          agendaTemplate: '',
          active: true,
        },
  );
  const [busy, setBusy] = useState(false);
  const people = useMemo(() => employees.filter((e) => e.isActive && e.hasAccount).sort((a, b) => a.lastName.localeCompare(b.lastName, 'fa')), [employees]);
  const nameOf = (id: string) => {
    const e = employees.find((x) => x.id === id);
    return e ? `${e.firstName} ${e.lastName}` : '';
  };
  const patch = (p: Partial<SeriesForm>) => setForm((f) => ({ ...f, ...p }));
  const addMember = (employeeId: string, role: MeetingRole) => {
    if (!employeeId || form.members.some((m) => m.employeeId === employeeId)) return;
    patch({ members: [...form.members, { employeeId, role }] });
  };
  const personSelect = (id: string, value: string, onChange: (v: string) => void, placeholder: string, exclude: string[] = []) => (
    <SearchableSelect id={id} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder}>
      <option value="">{placeholder}</option>
      {people.filter((p) => !exclude.includes(p.id)).map((p) => (
        <option key={p.id} value={p.id}>{`${p.firstName} ${p.lastName}`} — {p.department}</option>
      ))}
    </SearchableSelect>
  );

  const save = async () => {
    setBusy(true);
    const body = { ...form, startTime: form.startTime || null, endTime: form.endTime || null, secretaryId: form.secretaryId || null, chairId: form.chairId || null };
    try {
      if (series) await api.put(`/api/meetings/series/${series.id}`, body);
      else await api.post('/api/meetings/series', body);
      toast.success(series ? 'سری جلسه ذخیره شد.' : 'سری جلسه ساخته شد.');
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
      title={series ? `ویرایش سری «${series.title}»` : 'سری جلسهٔ تازه'}
      subtitle="جلسه‌ای که تکرار می‌شود و اعضای ثابت دارد؛ هر جلسهٔ تازهٔ سری از همین‌ها شروع می‌شود."
      onClose={onClose}
      size="lg"
      footer={
        <>
          <button type="button" onClick={onClose} className={secondaryButtonClass}>انصراف</button>
          <button type="button" onClick={save} disabled={busy || !form.title.trim()} className={primaryButtonClass}>ذخیره</button>
        </>
      }
    >
      <div className="grid sm:grid-cols-2 gap-3">
        <div className="sm:col-span-2">
          <label className={labelClass} htmlFor="s-title">نام سری</label>
          <input id="s-title" className={inputClass} maxLength={MEETING_TITLE_MAX} value={form.title} onChange={(e) => patch({ title: e.target.value })} placeholder="کمیتهٔ مدیریت هفتگی" />
        </div>
        <div>
          <label className={labelClass} htmlFor="s-kind">نوع</label>
          <select id="s-kind" className={inputClass} value={form.kind} onChange={(e) => patch({ kind: e.target.value as MeetingKind })}>
            {MEETING_KINDS.map((k) => <option key={k.id} value={k.id}>جلسهٔ {k.label}</option>)}
          </select>
        </div>
        <div>
          <label className={labelClass} htmlFor="s-rec">دورهٔ تکرار</label>
          <select id="s-rec" className={inputClass} value={form.recurrence} onChange={(e) => patch({ recurrence: e.target.value as SeriesRecurrence })}>
            {SERIES_RECURRENCES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
          </select>
        </div>
        {form.kind === 'external' && (
          <div className="sm:col-span-2">
            <label className={labelClass} htmlFor="s-party">طرف جلسه</label>
            <input id="s-party" className={inputClass} maxLength={300} value={form.party} onChange={(e) => patch({ party: e.target.value })} />
          </div>
        )}
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className={labelClass} htmlFor="s-start">از ساعت</label>
            <input id="s-start" type="time" dir="ltr" className={inputClass} value={form.startTime} onChange={(e) => patch({ startTime: e.target.value })} />
          </div>
          <div>
            <label className={labelClass} htmlFor="s-end">تا ساعت</label>
            <input id="s-end" type="time" dir="ltr" className={inputClass} value={form.endTime} onChange={(e) => patch({ endTime: e.target.value })} />
          </div>
        </div>
        <div>
          <label className={labelClass} htmlFor="s-place">محل یا پیوند برخط</label>
          <input id="s-place" className={inputClass} maxLength={300} value={form.place} onChange={(e) => patch({ place: e.target.value })} />
        </div>
        <div>
          <label className={labelClass} htmlFor="s-loc">شعبه</label>
          <select id="s-loc" className={inputClass} value={form.location} onChange={(e) => patch({ location: e.target.value })}>
            <option value="">—</option>
            {[...new Set([...(appSettings?.locations ?? []), ...(form.location ? [form.location] : [])])].map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
        </div>
        <div>
          <label className={labelClass} htmlFor="s-host">واحد میزبان</label>
          <select id="s-host" className={inputClass} value={form.hostDepartment} onChange={(e) => patch({ hostDepartment: e.target.value })}>
            <option value="">—</option>
            {[...new Set([...(appSettings?.departments ?? []), ...(form.hostDepartment ? [form.hostDepartment] : [])])].map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
        </div>
        <div>
          <label className={labelClass} htmlFor="s-sec">دبیر</label>
          {personSelect('s-sec', form.secretaryId, (v) => patch({ secretaryId: v }), 'دبیر')}
        </div>
        <div>
          <label className={labelClass} htmlFor="s-chair">رئیس جلسه (اختیاری)</label>
          {personSelect('s-chair', form.chairId, (v) => patch({ chairId: v }), 'رئیس جلسه')}
        </div>
        <div className="sm:col-span-2 space-y-1.5">
          <span className={labelClass}>اعضای همیشگی</span>
          {form.members.map((m, i) => (
            <div key={m.employeeId} className="flex items-center gap-2 bg-surface rounded-xl px-3 py-1.5">
              <span className="text-xs font-bold text-ink flex-1">{nameOf(m.employeeId)}</span>
              <select
                className="p-2 border border-line-strong rounded-xl bg-white text-xs"
                aria-label="نقش"
                value={m.role}
                onChange={(e) => patch({ members: form.members.map((x, j) => (j === i ? { ...x, role: e.target.value as MeetingRole } : x)) })}
              >
                <option value="attendee">شرکت‌کننده</option>
                <option value="informed">رونوشت</option>
              </select>
              <button type="button" aria-label="حذف" className="p-1.5 rounded-lg text-faint hover:text-ink" onClick={() => patch({ members: form.members.filter((_, j) => j !== i) })}>
                <X className="w-4 h-4" />
              </button>
            </div>
          ))}
          <div className="grid sm:grid-cols-2 gap-2">
            {personSelect('s-add', '', (v) => addMember(v, 'attendee'), '+ افزودن شرکت‌کننده', form.members.map((m) => m.employeeId))}
            {personSelect('s-add-cc', '', (v) => addMember(v, 'informed'), '+ افزودن رونوشت', form.members.map((m) => m.employeeId))}
          </div>
        </div>
        <div className="sm:col-span-2">
          <label className={labelClass} htmlFor="s-agenda">دستور جلسهٔ همیشگی</label>
          <textarea id="s-agenda" className={inputClass} rows={3} maxLength={MEETING_TEXT_MAX} value={form.agendaTemplate} onChange={(e) => patch({ agendaTemplate: e.target.value })} placeholder="۱. مرور مصوبات جلسهٔ قبل&#10;۲. گزارش واحدها" />
        </div>
        <label className="flex items-center gap-2 text-xs font-bold text-ink-soft cursor-pointer">
          <input type="checkbox" className="accent-red-700" checked={form.confidential} onChange={(e) => patch({ confidential: e.target.checked })} />
          جلسه‌های این سری محرمانه باشند
        </label>
        {series && (
          <label className="flex items-center gap-2 text-xs font-bold text-ink-soft cursor-pointer">
            <input type="checkbox" className="accent-red-700" checked={form.active} onChange={(e) => patch({ active: e.target.checked })} />
            سری فعال است
          </label>
        )}
      </div>
    </Modal>
  );
};

/** «سری جلسات»: the committees that meet again and again; a new meeting of one starts from its defaults. */
export const SeriesListView: React.FC<{ onNewMeeting: (s: Series) => void }> = ({ onNewMeeting }) => {
  const { data, error } = useMeetingsLive(true, () => api.get<Series[]>('/api/meetings/series'));
  const [editing, setEditing] = useState<Series | 'new' | null>(null);
  return (
    <div className="space-y-3">
      <div className="flex justify-between items-center gap-2">
        <p className="text-xs text-muted">در جلسهٔ تازهٔ هر سری، اقدام‌های باز جلسه‌های قبلی همان سری برای پیگیری می‌آید.</p>
        <button type="button" onClick={() => setEditing('new')} className={secondaryButtonClass}>
          <Plus className="w-4 h-4" /> سری تازه
        </button>
      </div>
      {error && <p className="text-sm text-red-700">فهرست سری‌ها بار نشد.</p>}
      {!data && !error && <SkeletonRows rows={3} tall />}
      {data && data.length === 0 && <EmptyState icon={<Repeat />} title="هنوز سری جلسه‌ای ندارید" hint="برای کمیته‌ها و جلسه‌های تکراری یک سری بسازید." />}
      <ul className="space-y-2">
        {data?.map((s) => (
          <li key={s.id} className={`${card} p-4 space-y-2 ${s.active ? '' : 'opacity-60'}`}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-black text-ink flex-1 min-w-0">{s.title}</span>
              <KindPill kind={s.kind} />
              <span className={`${pill} bg-sky-50 text-sky-900`}>{recurrenceLabel(s.recurrence)}</span>
              {s.confidential && <Lock className="w-4 h-4 text-faint" aria-label="محرمانه" />}
              {!s.active && <span className={`${pill} bg-stone-100 text-stone-600`}>غیرفعال</span>}
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
              <PersonChip person={s.secretary} prefix="دبیر" />
              {s.chair && <PersonChip person={s.chair} prefix="رئیس" />}
              <span>{toPersianDigits(s.members.length)} عضو</span>
              <span>{toPersianDigits(s.meetingCount)} جلسه{s.lastDate ? ` · آخرین ${toPersianDigits(s.lastDate)}` : ''}</span>
              {s.nextDate && <span className="font-bold text-ink-soft">بعدی: {toPersianDigits(s.nextDate)}</span>}
            </div>
            <div className="flex flex-wrap gap-2">
              {s.active && s.canEdit && (
                <button type="button" onClick={() => onNewMeeting(s)} className={primaryButtonClass}>
                  <Plus className="w-4 h-4" /> جلسهٔ تازهٔ این سری
                </button>
              )}
              {s.canEdit && (
                <button type="button" onClick={() => setEditing(s)} className={secondaryButtonClass}>
                  <Pencil className="w-4 h-4" /> ویرایش
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {editing && <SeriesEditor series={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
};
