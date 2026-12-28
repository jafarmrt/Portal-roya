import React, { useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, Megaphone } from 'lucide-react';
import type { ModuleId } from '../../../../shared/modules';
import { addJalaliDays } from '../../../../shared/todos';
import { usePortal } from '../../../context/PortalContext';
import { cardFeatureOn } from '../../../lib/features';
import { toPersianDigits, todayJalali } from '../../../lib/jalali';
import { Modal } from '../../common/Modal';
import { NoticeBoard } from '../../notices/NoticeBoard';
import { HomeCard, homeRow, type HomeStatus } from './HomeCard';

/** Rows of the programme; the rest are in the calendar. */
const SHOWN = 4;
const EVENTS = new Set(['meeting', 'event', 'holiday']);

interface Plan {
  key: string;
  kind: 'meeting' | 'other' | 'notes';
  tab: ModuleId;
  id?: string;
  title: string;
  about: string;
  date: string;
  time: string;
}

/** What this person attends today and tomorrow, and their notes of these days in one row. */
export function usePlans(): Plan[] {
  const { trainings, calendarEvents, todos, featureOn } = usePortal();
  const today = todayJalali();
  const notesOn = featureOn('todos');
  return useMemo(() => {
    const tomorrow = addJalaliDays(today, 1);
    const near = (date: string | null) => date === today || date === tomorrow;
    const notes = notesOn ? todos.filter((t) => !t.doneAt && near(t.dueDate)) : [];
    const plans: Plan[] = [
      ...calendarEvents
        .filter((e) => e.forMe && !e.trainingId && EVENTS.has(e.type) && near(e.date) && e.myRsvp !== false)
        .map((e): Plan => ({
          key: `e-${e.id}`,
          kind: e.type === 'meeting' ? 'meeting' : 'other',
          tab: e.meetingId ? 'meetings' : 'calendar',
          id: e.meetingId ?? e.id,
          title: e.title,
          about: e.location || (e.type === 'holiday' ? 'تعطیل' : e.type === 'meeting' ? 'جلسه' : 'رویداد'),
          date: e.date,
          time: e.time ?? '',
        })),
      ...trainings.filter((t) => t.myStatus && near(t.date)).map((t): Plan => ({ key: `t-${t.id}`, kind: 'other', tab: 'training', id: t.id, title: t.title, about: 'دورهٔ آموزشی', date: t.date, time: t.time ?? '' })),
      ...[today, tomorrow].flatMap((date): Plan[] => {
        const own = notes.filter((n) => n.dueDate === date);
        if (own.length === 0) return [];
        return [{ key: `n-${date}`, kind: 'notes', tab: 'todos', title: own[0].title, about: own.length > 1 ? `یادداشت من، و ${toPersianDigits(own.length - 1)} یادداشت دیگر` : 'یادداشت من', date, time: '' }];
      }),
    ];
    // What has an hour comes in its order; the rest of the day after it.
    return plans.sort((a, b) => a.date.localeCompare(b.date) || (a.time || '99').localeCompare(b.time || '99'));
  }, [trainings, calendarEvents, todos, today, notesOn]);
}

/** Notices on the board that this person has not folded away yet. */
function useOpenNotices() {
  const { notices, appSettings } = usePortal();
  if (appSettings?.dashboardCards?.notices === false || !cardFeatureOn(appSettings, 'notices')) return null;
  return notices.filter((n) => !n.seen && new Date(n.endsAt).getTime() > Date.now());
}

export function useTodayStatus(): HomeStatus {
  const plans = usePlans();
  const notices = useOpenNotices();
  return plans.length > 0 || (notices?.length ?? 0) > 0 ? 'filled' : 'empty';
}

/**
 * «امروز و فردا»: the programme of the two days, and the board's first notice in one line under it; without
 * `board` where «تابلوی اعلانات» stands on the page itself.
 */
export const TodayCard: React.FC<{ board?: boolean }> = ({ board: withBoard = true }) => {
  const { setActiveTab, setNoticeSeen, can } = usePortal();
  const plans = usePlans();
  const open = useOpenNotices();
  const notices = withBoard ? open : null;
  const [board, setBoard] = useState(false);
  const today = todayJalali();
  const notice = notices?.[0];
  return (
    <HomeCard icon={<CalendarDays />} title="امروز و فردا" action={{ label: 'تقویم', onClick: () => setActiveTab('calendar') }}>
      {plans.length === 0 && <p className="py-2 text-sm text-muted">برای امروز و فردا برنامه‌ای ندارید.</p>}
      <ul className="-mx-2">
        {plans.slice(0, SHOWN).map((p) => (
          <li key={p.key}>
            <button type="button" onClick={() => setActiveTab(p.tab, p.id)} className={homeRow}>
              <span className="shrink-0 w-12 text-sm font-black text-brand-strong">{p.date === today ? (p.time ? toPersianDigits(p.time) : 'امروز') : 'فردا'}</span>
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-bold text-ink truncate">{p.title}</span>
                <span className="block text-xs text-muted truncate">{p.date !== today && p.time ? `ساعت ${toPersianDigits(p.time)} · ${p.about}` : p.about}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {plans.length > SHOWN && (
        <button type="button" onClick={() => setActiveTab('calendar')} className="tap-area self-start flex items-center gap-1 text-xs font-bold text-muted hover:text-brand">
          {toPersianDigits(plans.length - SHOWN)} برنامهٔ دیگر <ChevronLeft className="w-3.5 h-3.5" />
        </button>
      )}
      {notice ? (
        <div className={`mt-auto flex items-center gap-2 p-2.5 rounded-xl text-xs ${notice.important ? 'bg-amber-50 text-amber-950' : 'bg-surface text-ink-soft'}`}>
          <button type="button" onClick={() => setBoard(true)} className="flex-1 min-w-0 text-right leading-relaxed line-clamp-2 hover:text-brand-strong">
            <b>تابلو:</b> {notice.text}
          </button>
          {notices.length > 1 ? (
            <button type="button" onClick={() => setBoard(true)} className="tap-area shrink-0 font-bold text-brand hover:underline">
              {toPersianDigits(notices.length)} اطلاعیه
            </button>
          ) : (
            <button type="button" onClick={() => void setNoticeSeen(notice.id, true)} className="tap-area shrink-0 font-bold text-brand hover:underline">
              دیدم
            </button>
          )}
        </div>
      ) : (
        notices &&
        can('news.manage') && (
          <button type="button" onClick={() => setBoard(true)} className="tap-area mt-auto self-start flex items-center gap-1.5 text-xs font-bold text-muted hover:text-brand">
            <Megaphone className="w-3.5 h-3.5" /> تابلوی اعلانات
          </button>
        )
      )}
      {board && (
        <Modal title="تابلوی اعلانات" icon={<Megaphone className="w-5 h-5" />} onClose={() => setBoard(false)} size="lg">
          <NoticeBoard />
        </Modal>
      )}
    </HomeCard>
  );
};
