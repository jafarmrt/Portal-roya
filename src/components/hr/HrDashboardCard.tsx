import React from 'react';
import { Banknote, ChevronLeft, ClipboardList, FileSignature, Plane } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { toPersianDigits } from '../../lib/jalali';
import { tabOn } from '../../lib/features';
import { useHrSummary } from './hrStore';
import { requestTitle, whereItIs } from './parts';

/**
 * «اداری و منابع انسانی» on the dashboard: what waits on this person, where their own requests are, and
 * the two forms one tap away.
 */
export const HrDashboardCard: React.FC = () => {
  const { setActiveTab, appSettings, featureOn } = usePortal();
  const summary = useHrSummary();
  if (!summary || !tabOn(appSettings, 'hr')) return null;
  // With «کار من» on, what waits on this person is in its card.
  const inboxOn = featureOn('myWork');
  const waiting = inboxOn ? [] : summary.items.slice(0, 4);
  const mine = summary.mine.filter((r) => !summary.items.some((i) => i.id === r.id)).slice(0, 3);
  return (
    <section className="bg-white border border-line/70 shadow-card rounded-3xl p-4 space-y-3" aria-labelledby="hr-card-title">
      <button type="button" onClick={() => setActiveTab('hr')} className="flex items-center gap-2 w-full text-right group">
        <span className="p-1.5 bg-surface-strong text-brand-strong rounded-xl">
          <FileSignature className="w-4 h-4" />
        </span>
        <h2 id="hr-card-title" className="text-sm font-black text-ink flex-1 group-hover:underline">
          اداری و منابع انسانی
        </h2>
        {!inboxOn && summary.waiting > 0 && <span className="px-2 py-0.5 rounded-full bg-amber-400 text-amber-950 text-xs font-bold">{toPersianDigits(summary.waiting)} منتظر شما</span>}
      </button>

      {waiting.length > 0 && (
        <ul className="space-y-1" aria-label="منتظر شما">
          {waiting.map((item) => (
            <li key={`${item.kind}-${item.id}`}>
              <button
                type="button"
                onClick={() => setActiveTab('hr', item.kind === 'batch' ? `list-${item.id}` : item.id)}
                className="w-full text-right flex items-center gap-2 px-2 py-2 rounded-xl bg-amber-50 hover:bg-amber-100"
              >
                {item.kind === 'batch' ? <ClipboardList className="w-4 h-4 text-amber-800 shrink-0" /> : null}
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-bold text-ink truncate">{item.title}</span>
                  <span className="block text-xs text-amber-800 font-bold">{item.detail}</span>
                </span>
                <ChevronLeft className="w-4 h-4 text-faint shrink-0" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {mine.length > 0 && (
        <ul className="space-y-1" aria-label="درخواست‌های من">
          {mine.map((r) => {
            const where = whereItIs(r);
            return (
              <li key={r.id}>
                <button type="button" onClick={() => setActiveTab('hr', r.id)} className="w-full text-right flex items-center gap-2 px-2 py-2 rounded-xl hover:bg-surface">
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-bold text-ink truncate">{requestTitle(r)}</span>
                    <span className={`block text-xs ${where.mine ? 'text-amber-800 font-bold' : 'text-muted'}`}>{where.text}</span>
                  </span>
                  <ChevronLeft className="w-4 h-4 text-faint shrink-0" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('hr', 'new-advance')}
          disabled={Boolean(summary.forms.advance.blocked)}
          title={summary.forms.advance.blocked ?? undefined}
          className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-line-strong text-xs font-bold text-ink hover:bg-surface disabled:opacity-50"
        >
          <Banknote className="w-4 h-4" /> مساعدهٔ حقوق
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('hr', 'new-mission')}
          className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-line-strong text-xs font-bold text-ink hover:bg-surface"
        >
          <Plane className="w-4 h-4" /> مأموریت
        </button>
      </div>
    </section>
  );
};
