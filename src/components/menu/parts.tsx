import React from 'react';
import { ExternalLink } from 'lucide-react';
import type { MenuItem } from '../../lib/useMenu';
import { toPersianDigits } from '../../lib/jalali';

const MARKS = { new: 'bg-emerald-100 text-emerald-900', preview: 'bg-violet-100 text-violet-800', live: 'bg-amber-400 text-amber-950' } as const;

/** The menu's one number: how many things wait on this person. */
export const CountPill: React.FC<{ count: number; className?: string }> = ({ count, className = '' }) =>
  count > 0 ? (
    <span className={`inline-flex items-center justify-center min-w-5 h-5 px-1.5 rounded-full bg-amber-400 text-amber-950 text-xs font-bold ${className}`} aria-label={`${toPersianDigits(count)} منتظر`}>
      {toPersianDigits(count > 99 ? '99+' : count)}
    </span>
  ) : null;

/** What stands after a page's name on a white list: its number, what it is, or a dot for something new. */
export const ItemEnd: React.FC<{ item: MenuItem }> = ({ item }) => (
  <>
    {item.href && <ExternalLink className="w-3.5 h-3.5 shrink-0 text-faint" aria-label="در پنجرهٔ تازه باز می‌شود" />}
    {item.mark && <span className={`shrink-0 px-2 py-0.5 rounded-full text-xs font-bold ${MARKS[item.mark.tone]}`}>{item.mark.text}</span>}
    <CountPill count={item.count ?? 0} className="shrink-0" />
    {item.news && (
      <span className="shrink-0 w-2 h-2 rounded-full bg-red-600" title={item.news}>
        <span className="sr-only">{item.news}</span>
      </span>
    )}
  </>
);
