import React from 'react';
import { CalendarClock, ScrollText } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { api } from '../../lib/api';
import { toPersianDigits, todayJalali } from '../../lib/jalali';
import { shortDue } from '../todos/todoText';
import { useMeetingsLive, type ActionRow } from './meetingsStore';

/** Rows shown before the rest are behind «همه در صورت‌جلسات». */
const SHOWN = 4;

/**
 * The open actions this person answers from meetings' minutes, read-only, where they look every day: on the
 * «یادداشت‌های من» card and on «کارهای ارجاعی». Answering stays in «صورت‌جلسات», where the rules for a new
 * date, evidence and the secretary's approval are; a row opens that action there.
 */
export const MeetingActionsStrip: React.FC<{ wide?: boolean }> = ({ wide }) => {
  const { currentUser, featureOn, setActiveTab } = usePortal();
  const enabled = Boolean(currentUser) && featureOn('meetings');
  const { data } = useMeetingsLive(enabled, () => api.get<ActionRow[]>('/api/meetings/actions/mine'), currentUser?.id);
  if (!enabled || !data) return null;
  const today = todayJalali();
  const open = data
    .filter((a) => a.status === 'open' || a.status === 'extension')
    .sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'));
  if (open.length === 0) return null;
  const late = open.filter((a) => a.status === 'open' && a.dueDate && a.dueDate < today).length;

  return (
    <div role="group" aria-label="اقدام‌های صورت‌جلسه" className={wide ? 'bg-white border border-line/70 shadow-card rounded-2xl p-3 sm:p-4 space-y-2' : 'space-y-1'}>
      <h3 className={`${wide ? 'text-sm' : 'text-xs'} font-black text-sky-900 flex flex-wrap items-center gap-x-1`}>
        از صورت‌جلسه‌ها <span className="font-bold">({toPersianDigits(open.length)})</span>
        {late > 0 && <span className="font-bold text-red-700">· {toPersianDigits(late)} عقب‌افتاده</span>}
        <span className="font-normal text-faint">· پاسخ در «صورت‌جلسات»</span>
      </h3>
      <ul className={wide ? 'grid grid-cols-1 lg:grid-cols-2 gap-1.5' : 'space-y-1'}>
        {open.slice(0, wide ? 8 : SHOWN).map((a) => {
          const overdue = a.status === 'open' && Boolean(a.dueDate && a.dueDate < today);
          return (
            <li key={a.id}>
              <button
                type="button"
                onClick={() => setActiveTab('meetings', `action:${a.id}`)}
                className={`w-full text-right rounded-xl border px-2 py-1.5 hover:underline ${overdue ? 'bg-danger-50 border-danger-200' : 'bg-sky-50/60 border-sky-200'}`}
                title={a.decision}
              >
                <span className="line-clamp-2 break-words text-xs font-bold text-ink">{a.decision}</span>
                <span className="flex items-center gap-1 text-[11px] min-w-0">
                  <span className="px-1.5 rounded-full bg-sky-100 text-sky-900 font-bold shrink-0">صورت‌جلسه</span>
                  <span className="text-muted truncate">جلسهٔ {toPersianDigits(a.meeting.number || a.meeting.title)}</span>
                  {a.status === 'extension' ? (
                    <span className="whitespace-nowrap shrink-0 text-amber-800 font-bold">منتظر تأیید تمدید</span>
                  ) : (
                    a.dueDate && (
                      <span className={`whitespace-nowrap shrink-0 flex items-center gap-0.5 ${overdue ? 'text-danger-700 font-bold' : a.dueDate === today ? 'text-amber-800 font-bold' : 'text-muted'}`}>
                        <CalendarClock className="w-3 h-3" aria-hidden="true" />
                        {shortDue(a.dueDate, today)}
                      </span>
                    )
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <button type="button" onClick={() => setActiveTab('meetings', 'mine')} className="tap-area text-xs font-bold text-sky-900 hover:underline flex items-center gap-1">
        <ScrollText className="w-3.5 h-3.5" />
        {open.length > (wide ? 8 : SHOWN) ? `همه در «صورت‌جلسات» (${toPersianDigits(open.length)})` : 'پاسخ، تمدید و مدرک در «صورت‌جلسات»'}
      </button>
    </div>
  );
};
