import React from 'react';
import { CheckCircle2, ChevronLeft, ListChecks } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { featureInPreview } from '../../lib/features';
import { useInbox } from '../../lib/inboxStore';
import { toPersianDigits, todayJalali } from '../../lib/jalali';
import { primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { usePlans } from '../dashboard/home/TodayCard';
import { DuePill } from './InboxRow';

/** «۲ جلسه امروز», «۱ یادداشت برای امروز»: the rest of the person's day, in the numbers of «امروز و فردا». */
function useDay(): string[] {
  const { todos, featureOn } = usePortal();
  const today = todayJalali();
  const plans = usePlans().filter((p) => p.date === today && p.kind !== 'notes');
  const notes = featureOn('todos') ? todos.filter((t) => !t.doneAt && t.dueDate !== null && t.dueDate <= today).length : 0;
  return [
    ...(plans.length > 0 ? [`${toPersianDigits(plans.length)} ${plans.every((p) => p.kind === 'meeting') ? 'جلسه' : 'برنامه'} امروز`] : []),
    ...(notes > 0 ? [`${toPersianDigits(notes)} یادداشت برای امروز`] : []),
  ];
}

/**
 * «کار امروز من» at the head of the first page: how many things wait, the most pressing one by name, and the way
 * to «میز من», where they are answered. It never lists them, so nothing is done in two places; on a quiet
 * day it is one low line. Nobody can hide it.
 */
export const TodayWorkCard: React.FC = () => {
  const { setActiveTab, appSettings } = usePortal();
  const inbox = useInbox();
  const day = useDay();
  if (!inbox) return null;
  if (!inbox.loaded) return <div className="skeleton rounded-3xl h-24" aria-busy="true" aria-label="در حال بارگذاری" />;
  const [first] = inbox.waiting;
  // The whole card leads to the desk; the button is what a keyboard and a screen reader meet.
  const go = (label: string, look: string) => (
    <button type="button" onClick={() => setActiveTab('work')} className={`${look} shrink-0 justify-center after:absolute after:inset-0 after:rounded-3xl`}>
      {label} <ChevronLeft className="w-4 h-4" />
    </button>
  );
  const preview = featureInPreview(appSettings, 'myDesk') && <span className="shrink-0 px-2 py-0.5 text-xs font-bold bg-violet-100 text-violet-800 rounded-full">پیش‌نمایش</span>;

  if (!first) {
    return (
      <section aria-labelledby="today-work-title" className="relative flex items-center gap-3 px-4 py-2.5 bg-white border border-line/70 hover:border-line-strong shadow-card rounded-3xl transition-colors">
        <CheckCircle2 className={`w-5 h-5 shrink-0 ${inbox.error ? 'text-faint' : 'text-emerald-600'}`} aria-hidden="true" />
        <h2 id="today-work-title" className="sr-only">کار امروز من</h2>
        <p className="flex-1 min-w-0 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm">
          <span className="font-bold text-ink">{inbox.error ? 'فهرست کارها این بار خوانده نشد.' : 'کاری منتظر شما نیست ☕'}</span>
          {day.length > 0 && <span className="text-xs text-muted">{day.join(' · ')}</span>}
          {preview}
        </p>
        {go('میز من', secondaryButtonClass)}
      </section>
    );
  }
  return (
    <section aria-labelledby="today-work-title" className="relative flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-5 p-4 sm:px-6 bg-white border border-amber-300 hover:border-amber-500 shadow-card rounded-3xl transition-colors">
      <span className="hidden sm:flex shrink-0 w-12 h-12 items-center justify-center rounded-2xl bg-amber-100 text-amber-800" aria-hidden="true">
        <ListChecks className="w-6 h-6" />
      </span>
      <div className="flex-1 min-w-0 space-y-1">
        <div className="flex items-center gap-2">
          <h2 id="today-work-title" className="text-xs font-bold text-muted">کار امروز من</h2>
          {preview}
        </div>
        <p className="text-lg font-black text-ink">{toPersianDigits(inbox.count)} کار منتظر شماست</p>
        <p className="flex items-center gap-2 text-sm text-ink-soft">
          <span className="min-w-0 truncate" title={first.title}>
            {/* What has no last day comes first only when nothing has one: then it is the oldest. */}
            {first.due ? 'فوری‌ترین' : 'قدیمی‌ترین'}: <b className="text-ink">{first.title}</b>
          </span>
          <DuePill due={first.due} since={first.since} />
        </p>
        {day.length > 0 && <p className="text-xs text-muted">{day.join(' · ')}</p>}
      </div>
      {go('برو به میز من', primaryButtonClass)}
    </section>
  );
};
