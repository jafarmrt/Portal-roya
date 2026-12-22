import React, { useEffect, useMemo, useState } from 'react';
import { FileSearch, Search, X } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { api } from '../../lib/api';
import { toPersianDigits, todayJalali } from '../../lib/jalali';
import { MEETING_KINDS, MEETING_STATUSES } from '../../../shared/meetings';
import { EmptyState, SkeletonRows } from '../common/Placeholder';
import { JalaliDateInput } from '../common/JalaliDateInput';
import { inputClass } from '../common/Modal';
import { KindPill, MeetingStatusPill, PersonChip, card, meetingNo, pill } from './parts';
import { useMeetingsLive, type MeetingListItem } from './meetingsStore';

export interface MeetingFilters {
  q: string;
  kind: string;
  status: string;
  location: string;
  year: string;
  from: string;
  to: string;
  /** Meetings of one secretary or chair, picked by their name on a meeting. */
  person: string;
}

/** Meetings listed at a time. */
const PAGE = 50;

export const NO_FILTERS: MeetingFilters = { q: '', kind: '', status: '', location: '', year: '', from: '', to: '', person: '' };

/** «جلسات»: search through everything written in the minutes, with filters. */
export const MeetingsList: React.FC<{ filters: MeetingFilters; onFilters: (f: MeetingFilters) => void; onOpen: (id: string) => void }> = ({ filters, onFilters, onOpen }) => {
  const { appSettings, employees } = usePortal();
  const [q, setQ] = useState(filters.q);
  useEffect(() => {
    const t = setTimeout(() => q !== filters.q && onFilters({ ...filters, q }), 300);
    return () => clearTimeout(t);
  }, [q, filters, onFilters]);
  const filterKey = new URLSearchParams(Object.entries(filters).filter(([, v]) => v) as [string, string][]).toString();
  // A page at a time: one row more than shown says whether there are more.
  const [shown, setShown] = useState(PAGE);
  useEffect(() => setShown(PAGE), [filterKey]);
  const query = `${filterKey}${filterKey ? '&' : ''}limit=${shown + 1}`;
  const { data: fetched, error } = useMeetingsLive(true, () => api.get<MeetingListItem[]>(`/api/meetings?${query}`), query);
  const more = Boolean(fetched && fetched.length > shown);
  const data = useMemo(() => (fetched ? fetched.slice(0, shown) : null), [fetched, shown]);
  // Every year seen so far stays in the list: picking one year does not take the others away.
  const [seenYears, setSeenYears] = useState<number[]>(() => {
    const now = Number(todayJalali().slice(0, 4));
    return [now, now - 1, now - 2];
  });
  useEffect(() => {
    if (data?.length) setSeenYears((y) => [...new Set([...y, ...data.map((m) => m.year)])]);
  }, [data]);
  const years = useMemo(() => [...new Set([...seenYears, ...(filters.year ? [Number(filters.year)] : [])])].sort((a, b) => b - a), [seenYears, filters.year]);
  const personName = useMemo(() => {
    const e = employees.find((x) => x.id === filters.person);
    return e ? `${e.firstName} ${e.lastName}` : '';
  }, [employees, filters.person]);
  const set = (key: keyof MeetingFilters) => (e: { target: { value: string } }) => onFilters({ ...filters, [key]: e.target.value });
  const select = 'p-2 border border-line-strong rounded-xl bg-white text-xs';
  return (
    <div className="space-y-4">
      <div className={`${card} p-3 space-y-2`}>
        <div className="relative">
          <Search className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 text-faint" />
          <input className={`${inputClass} pr-9`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="جستجو در شماره، عنوان، مصوبات، مسئولان، حاضران و متن اسکن‌ها" aria-label="جستجو در صورت‌جلسات" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select className={select} value={filters.kind} onChange={set('kind')} aria-label="نوع جلسه">
            <option value="">داخلی و خارجی</option>
            {MEETING_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
          </select>
          <select className={select} value={filters.status} onChange={set('status')} aria-label="وضعیت">
            <option value="">همهٔ وضعیت‌ها</option>
            {MEETING_STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
          {(appSettings?.locations ?? []).length > 0 && (
            <select className={select} value={filters.location} onChange={set('location')} aria-label="شعبه">
              <option value="">همهٔ شعبه‌ها</option>
              {(appSettings?.locations ?? []).map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
          )}
          <select className={select} value={filters.year} onChange={set('year')} aria-label="سال">
            <option value="">همهٔ سال‌ها</option>
            {years.map((y) => <option key={y} value={y}>{toPersianDigits(y)}</option>)}
          </select>
          <div className="flex items-center gap-1 text-xs text-muted">
            از <div className="w-32"><JalaliDateInput value={filters.from} onChange={(v) => onFilters({ ...filters, from: v })} placeholder="تاریخ" /></div>
            تا <div className="w-32"><JalaliDateInput value={filters.to} onChange={(v) => onFilters({ ...filters, to: v })} placeholder="تاریخ" /></div>
          </div>
          {filters.person && (
            <button type="button" className={`${pill} bg-sky-100 text-sky-900 inline-flex items-center gap-1`} onClick={() => onFilters({ ...filters, person: '' })} aria-label="برداشتن فیلتر دبیر یا رئیس">
              دبیر یا رئیس: {personName || 'همکار'} <X className="w-3 h-3" />
            </button>
          )}
          {Object.values(filters).some(Boolean) && (
            <button type="button" className="text-xs font-bold text-red-700 hover:underline" onClick={() => { setQ(''); onFilters(NO_FILTERS); }}>
              پاک کردن فیلترها
            </button>
          )}
        </div>
      </div>
      {error && <p className="text-sm text-danger-700">فهرست جلسه‌ها بار نشد.</p>}
      {!data && !error && <SkeletonRows rows={5} tall />}
      {data && data.length === 0 && (
        <EmptyState icon={<FileSearch />} title={filters.q ? 'چیزی پیدا نشد' : 'هنوز جلسه‌ای ثبت نشده است'} hint={filters.q ? 'واژهٔ دیگری را امتحان کنید یا فیلترها را کم کنید.' : 'با «جلسهٔ تازه» اولین صورت‌جلسه را بنویسید.'} />
      )}
      {data && data.length > 0 && (
        <>
          <p className="text-xs text-muted">{more ? `${toPersianDigits(data.length)} جلسهٔ نخست` : `${toPersianDigits(data.length)} جلسه`}</p>
          <ul className="space-y-2">
            {data.map((m) => (
              <li key={m.id} className={`${card} hover:border-brand-deep transition-colors`}>
                <button type="button" onClick={() => onOpen(m.id)} className="w-full text-right p-4 pb-2 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-black text-ink tabular-nums">{meetingNo(m.number)}</span>
                    <span className="text-sm font-bold text-ink flex-1 min-w-0 truncate">{m.title}</span>
                    <KindPill kind={m.kind} confidential={m.confidential} />
                    <MeetingStatusPill status={m.status} />
                    {m.myApproval === 'pending' && <span className={`${pill} bg-amber-400 text-amber-950`}>منتظر تأیید شما</span>}
                    {m.toRead && <span className={`${pill} bg-violet-200 text-violet-950`}>رونوشت برای مطالعهٔ شما</span>}
                    {m.status === 'draft' && m.invited && m.myRole === 'attendee' && m.myRsvp === 'none' && <span className={`${pill} bg-sky-200 text-sky-950`}>دعوت: پاسخ دهید</span>}
                    {m.status === 'draft' && m.invited && !m.myRole && <span className={`${pill} bg-sky-50 text-sky-900`}>دعوت فرستاده شد</span>}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
                    {m.date && <span>{toPersianDigits(m.date)}{m.startTime ? ` · ${toPersianDigits(m.startTime)}` : ''}</span>}
                    {m.location && <span>{m.location}</span>}
                    {m.party && <span>با {m.party}</span>}
                    {m.hostDepartment && <span>میزبان: {m.hostDepartment}</span>}
                    {m.actions.total > 0 && (
                      <span>
                        {toPersianDigits(m.actions.total)} اقدام · {toPersianDigits(m.actions.done)} انجام‌شده
                        {m.actions.open > 0 && ` · ${toPersianDigits(m.actions.open)} باز`}
                        {m.actions.late > 0 && <span className="text-red-700 font-bold"> · {toPersianDigits(m.actions.late)} عقب‌افتاده</span>}
                      </span>
                    )}
                    {m.imported && <span className={`${pill} bg-stone-100 text-stone-700`}>از سوابق</span>}
                  </div>
                  {m.snippet && <p className="text-xs text-ink-soft bg-surface rounded-lg px-2 py-1 truncate">{m.snippetFromFile && <b className="text-muted">در متن پیوست: </b>}{toPersianDigits(m.snippet)}</p>}
                </button>
                {m.secretary && (
                  <div className="px-4 pb-3">
                    <button
                      type="button"
                      className="rounded-full hover:bg-surface px-1"
                      title="جلسه‌های همین دبیر"
                      aria-label={`نمایش جلسه‌های ${m.secretary.name}`}
                      onClick={() => onFilters({ ...filters, person: m.secretary!.id })}
                    >
                      <PersonChip person={m.secretary} prefix="دبیر" />
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
          {more && (
            <div className="text-center">
              <button type="button" className="text-sm font-bold text-brand-deep hover:underline px-4 py-2" onClick={() => setShown((n) => n + PAGE)}>
                جلسه‌های بیشتر
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
};
