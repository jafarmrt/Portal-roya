import React from 'react';
import moment from 'moment-jalaali';
import { ChevronLeft, UserRoundCheck } from 'lucide-react';
import type { InboxItem } from '../../../shared/inbox';
import { inboxGroup } from '../../../shared/inbox';
import { usePortal } from '../../context/PortalContext';
import { answerInbox } from '../../lib/inboxStore';
import { dayLabel, toPersianDigits, todayJalali } from '../../lib/jalali';
import { ModuleIcon } from '../../moduleIcons';

const PILL = {
  overdue: 'bg-danger-100 text-danger-800',
  today: 'bg-danger-50 text-danger-700 ring-1 ring-danger-200',
  week: 'bg-amber-100 text-amber-900',
  later: 'bg-surface text-muted',
  none: 'bg-surface text-muted',
} as const;

const DAY_MS = 86_400_000;

/** «عقب‌افتاده», «امروز», «تا شنبه ۵ دی», or how long something without a date has waited. */
export const DuePill: React.FC<{ due: string | null; since: string }> = ({ due, since }) => {
  const today = todayJalali();
  const group = inboxGroup(due, today);
  let text: string;
  let title: string | undefined;
  if (!due) {
    const days = Math.floor((Date.now() - new Date(since).getTime()) / DAY_MS);
    // A row about several things may have no day of its own.
    if (new Date(since).getTime() < DAY_MS) return null;
    text = days < 1 ? 'تازه' : `${toPersianDigits(days)} روز`;
    title = days < 1 ? 'امروز به شما رسیده است' : `${toPersianDigits(days)} روز است منتظر شماست`;
  } else if (group === 'overdue') {
    const days = moment(today, 'jYYYY/jMM/jDD').diff(moment(due, 'jYYYY/jMM/jDD'), 'days');
    text = `${toPersianDigits(days)} روز عقب‌افتاده`;
    title = `مهلت: ${toPersianDigits(due)}`;
  } else {
    text = group === 'today' ? 'امروز' : `تا ${dayLabel(due)}`;
    title = `مهلت: ${toPersianDigits(due)}`;
  }
  return (
    <span title={title} className={`shrink-0 px-2 py-0.5 rounded-lg text-xs font-bold whitespace-nowrap ${PILL[group]}`}>
      {text}
    </span>
  );
};

/** The frame of a row in all three lists: what it is and its day, its title, and one line about it. */
export const RowFrame: React.FC<{
  /** Without a link the row only tells: it is not this person's to open. */
  item: Pick<InboxItem, 'module' | 'kind' | 'title' | 'detail'> & { link?: InboxItem['link'] };
  about?: string;
  pill: React.ReactNode;
  children?: React.ReactNode;
}> = ({ item, about, pill, children }) => {
  const { setActiveTab } = usePortal();
  const { link } = item;
  return (
    <li className="flex flex-col lg:flex-row lg:items-center gap-3 lg:gap-4 p-4 bg-white border border-line rounded-2xl shadow-xs hover:border-line-strong transition-colors">
      <div className="flex-1 min-w-0 flex gap-3">
        <span className="hidden sm:flex shrink-0 w-9 h-9 items-center justify-center rounded-xl bg-brand-soft text-brand-strong" aria-hidden="true">
          <ModuleIcon id={item.module} className="w-4.5 h-4.5" />
        </span>
        <div className="flex-1 min-w-0 space-y-1">
          <div className="flex items-center gap-2">
            <p className="flex-1 lg:flex-none min-w-0 truncate text-xs text-muted">
              {item.kind}
              {about && <> · {about}</>}
            </p>
            {pill}
          </div>
          {link ? (
            <button type="button" onClick={() => setActiveTab(link.tab, link.id)} className="block w-full text-right text-sm font-bold text-ink hover:text-brand-strong leading-relaxed line-clamp-2">
              {item.title}
            </button>
          ) : (
            <p className="text-sm font-bold text-ink leading-relaxed line-clamp-2">{item.title}</p>
          )}
          {item.detail && <p className="text-xs text-muted leading-relaxed line-clamp-2">{item.detail}</p>}
        </div>
      </div>
      {children && <div className="flex flex-wrap items-center gap-2 lg:justify-end lg:shrink-0 sm:pr-12 lg:pr-0">{children}</div>}
    </li>
  );
};

const button = 'inline-flex items-center justify-center gap-1 min-h-10 px-4 rounded-xl text-xs font-bold transition-colors disabled:opacity-60';
const loud = `${button} bg-action hover:bg-action-hover text-white`;
const quiet = `${button} bg-white border border-line-strong hover:border-brand hover:text-brand-strong text-ink-soft`;

/** One thing that waits: answered here with a button, or opened where it is answered. */
export const InboxRow: React.FC<{ item: InboxItem; busy: boolean }> = ({ item, busy }) => {
  const { setActiveTab } = usePortal();
  const answered = item.actions.some((a) => a.primary);
  return (
    <RowFrame item={item} about={item.from} pill={<DuePill due={item.due} since={item.since} />}>
      {item.standingFor && (
        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-violet-50 text-violet-800 text-xs font-bold">
          <UserRoundCheck className="w-3.5 h-3.5" /> به جای {item.standingFor}
        </span>
      )}
      {item.actions.map((a) => (
        <button key={a.id} type="button" disabled={busy} onClick={() => answerInbox(item, a)} className={a.primary ? loud : quiet} aria-label={`${a.label}: ${item.title}`}>
          {a.label}
        </button>
      ))}
      {item.open && (
        <button type="button" onClick={() => setActiveTab(item.link.tab, item.link.id)} className={answered ? quiet : loud} aria-label={`${item.open}: ${item.title}`}>
          {item.open}
          {!answered && <ChevronLeft className="w-3.5 h-3.5" />}
        </button>
      )}
    </RowFrame>
  );
};

const answerButton = 'shrink-0 inline-flex items-center justify-center min-h-9 min-w-16 px-3 rounded-xl text-xs font-bold transition-colors disabled:opacity-60';
const loudAnswer = `${answerButton} bg-action hover:bg-action-hover text-white`;
const quietAnswer = `${answerButton} bg-white border border-line-strong hover:border-brand hover:text-brand-strong text-ink-soft`;

/** The one button of a row on the home page: its first answer, or the way to the page where it is answered. */
export const FirstAnswer: React.FC<{ item: InboxItem; busy: boolean }> = ({ item, busy }) => {
  const { setActiveTab } = usePortal();
  const answer = item.actions.find((a) => a.primary) ?? (item.open ? undefined : item.actions[0]);
  const label = answer?.label ?? item.open ?? 'باز کردن';
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => (answer ? answerInbox(item, answer) : setActiveTab(item.link.tab, item.link.id))}
      aria-label={`${label}: ${item.title}`}
      className={answer?.primary ? loudAnswer : quietAnswer}
    >
      {label}
    </button>
  );
};
