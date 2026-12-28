import React, { useState } from 'react';
import moment from 'moment-jalaali';
import { CheckCircle2, ChevronLeft, ListChecks } from 'lucide-react';
import type { ModuleId } from '../../../shared/modules';
import { usePortal } from '../../context/PortalContext';
import { tabOn } from '../../lib/features';
import { useInbox } from '../../lib/inboxStore';
import { dayLabel, toPersianDigits, todayJalali } from '../../lib/jalali';
import { ModuleIcon } from '../../moduleIcons';
import { SkeletonRows } from '../common/Placeholder';
import { DuePill, FirstAnswer } from './InboxRow';

/** Rows of the list on the dashboard; the rest are behind «همه». */
const SHOWN = 5;
const WEEK_SHOWN = 4;
const WEEK_EVENTS = new Set(['meeting', 'event', 'holiday']);

const rowClass = 'w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-right hover:bg-surface transition-colors';

/** What this person attends in the coming seven days: their courses and the events for them. */
function useWeek() {
  const { trainings, calendarEvents } = usePortal();
  const today = todayJalali();
  const last = moment().add(7, 'days').format('jYYYY/jMM/jDD');
  const inWeek = (date: string) => date >= today && date <= last;
  const rows: { key: string; tab: ModuleId; id: string; title: string; date: string; time: string }[] = [
    ...trainings.filter((t) => t.myStatus && inWeek(t.date)).map((t) => ({ key: `t-${t.id}`, tab: 'training' as const, id: t.id, title: t.title, date: t.date, time: t.time ?? '' })),
    ...calendarEvents
      .filter((e) => e.forMe && !e.trainingId && WEEK_EVENTS.has(e.type) && inWeek(e.date) && e.myRsvp !== false)
      .map((e) => ({ key: `e-${e.id}`, tab: 'calendar' as const, id: e.id, title: e.title, date: e.date, time: e.time ?? '' })),
  ];
  return rows.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
}

/**
 * «منتظر من» on the dashboard: the top of «کار من» with its own number, and the week's programme under it;
 * with `answers` each row has the button of its first answer, and without `programme` the week is left to the calendar.
 */
export const InboxCard: React.FC<{ answers?: boolean; programme?: boolean }> = ({ answers = false, programme = true }) => {
  const { setActiveTab, appSettings } = usePortal();
  const inbox = useInbox('waitingCard');
  // Without the page «کار من» the whole list opens here.
  const page = tabOn(appSettings, 'work');
  const [all, setAll] = useState(false);
  const week = useWeek();
  if (!inbox) return null;
  return (
    <section className={`bg-white border shadow-card rounded-3xl p-4 space-y-2 ${inbox.count > 0 ? 'border-amber-300' : 'border-line/70'}`} aria-labelledby="inbox-card-title">
      <div className="flex items-center gap-2">
        <span className="p-1.5 bg-amber-100 text-amber-800 rounded-xl">
          <ListChecks className="w-4 h-4" />
        </span>
        <h2 id="inbox-card-title" className="text-sm font-black text-ink">
          منتظر من
        </h2>
        {inbox.count > 0 && <span className="px-2 py-0.5 text-xs font-bold bg-amber-400 text-amber-950 rounded-full">{toPersianDigits(inbox.count)}</span>}
        {(page || inbox.count > SHOWN) && (
          <button type="button" onClick={() => (page ? setActiveTab('work') : setAll(!all))} className="tap-area mr-auto text-xs font-bold text-brand hover:underline">
            {all ? 'کمتر' : 'همه'}
          </button>
        )}
      </div>

      {!inbox.loaded ? (
        <SkeletonRows rows={3} />
      ) : inbox.count === 0 ? (
        <p className="flex items-center gap-2 text-sm font-bold text-ink-soft">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" /> {inbox.error ? 'فهرست این بار خوانده نشد.' : 'کاری منتظر شما نیست ☕'}
        </p>
      ) : (
        <ul className="-mx-1.5">
          {inbox.waiting.slice(0, all ? undefined : SHOWN).map((i) => (
            <li key={i.key} className={answers ? 'flex items-center gap-1 pe-1.5' : ''}>
              <button type="button" onClick={() => setActiveTab(i.link.tab, i.link.id)} title={`${i.kind}: ${i.title}`} className={`${rowClass} min-w-0`}>
                <span className="shrink-0 text-brand-strong" aria-hidden="true">
                  <ModuleIcon id={i.module} />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-xs font-bold text-ink truncate">{i.title}</span>
                  <span className="flex items-center gap-1.5 text-xs text-muted">
                    <span className="truncate">{i.standingFor ? `به جای ${i.standingFor} · ${i.kind}` : i.kind}</span>
                    {answers && <DuePill due={i.due} since={i.since} />}
                  </span>
                </span>
                {!answers && <DuePill due={i.due} since={i.since} />}
              </button>
              {answers && <FirstAnswer item={i} busy={inbox.busy.has(i.key)} />}
            </li>
          ))}
        </ul>
      )}

      {programme && week.length > 0 && (
        <div className="pt-2 border-t border-line">
          <h3 className="text-xs font-bold text-muted">این هفته</h3>
          <ul className="-mx-1.5">
            {week.slice(0, WEEK_SHOWN).map((w) => (
              <li key={w.key}>
                <button type="button" onClick={() => setActiveTab(w.tab, w.id)} className={rowClass}>
                  <span className="shrink-0 text-muted" aria-hidden="true">
                    <ModuleIcon id={w.tab} />
                  </span>
                  <span className="flex-1 min-w-0 text-xs font-bold text-ink truncate">{w.title}</span>
                  <span className="shrink-0 text-xs text-muted whitespace-nowrap">
                    {dayLabel(w.date)}
                    {w.time && `، ${toPersianDigits(w.time)}`}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {week.length > WEEK_SHOWN && (
            <button type="button" onClick={() => setActiveTab('calendar')} className="flex items-center gap-1 text-xs font-bold text-muted hover:text-brand">
              {toPersianDigits(week.length - WEEK_SHOWN)} برنامهٔ دیگر <ChevronLeft className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}
    </section>
  );
};
