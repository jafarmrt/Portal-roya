import React, { useId } from 'react';
import { ChevronLeft } from 'lucide-react';
import { toPersianDigits } from '../../../lib/jalali';

/**
 * How a card stands today: `loading` keeps its place, `empty` folds it into one line, `none` means there is
 * nothing of it for this person at all.
 */
export type HomeStatus = 'loading' | 'filled' | 'empty' | 'none';

export const homeRow = 'w-full flex items-center gap-3 px-2 py-2 rounded-xl text-right hover:bg-surface transition-colors';

/** The frame of a card on the home page: its icon, name and number, one way further, and its content. */
export const HomeCard: React.FC<{
  icon: React.ReactNode;
  title: string;
  /** How many things wait in it. */
  count?: number;
  /** A word beside the title («پیش‌نمایش», «پس از اتصال»). */
  mark?: React.ReactNode;
  action?: { label: string; onClick: () => void };
  /** Buttons of its own, in the place of `action`. */
  tools?: React.ReactNode;
  children: React.ReactNode;
}> = ({ icon, title, count, mark, action, tools, children }) => {
  const id = useId();
  return (
    <section aria-labelledby={id} className="h-full flex flex-col gap-2 bg-white border border-line/70 shadow-card rounded-3xl p-4">
      <div className="flex items-center gap-2.5 pb-2.5 border-b border-line">
        <span className="shrink-0 w-9 h-9 flex items-center justify-center rounded-xl bg-brand-soft text-brand-strong [&>svg]:w-4.5 [&>svg]:h-4.5" aria-hidden="true">
          {icon}
        </span>
        <h2 id={id} className="min-w-0 truncate text-base font-black text-ink">
          {title}
        </h2>
        {count !== undefined && count > 0 && <span className="shrink-0 min-w-6 px-1.5 py-0.5 text-center text-xs font-bold bg-amber-400 text-amber-950 rounded-full">{toPersianDigits(count)}</span>}
        {mark}
        {action && (
          <button type="button" onClick={action.onClick} className="tap-area ms-auto shrink-0 flex items-center gap-0.5 text-xs font-bold text-brand hover:underline">
            {action.label} <ChevronLeft className="w-3.5 h-3.5" />
          </button>
        )}
        {tools && <div className="ms-auto shrink-0 flex items-center gap-1">{tools}</div>}
      </div>
      {children}
    </section>
  );
};
