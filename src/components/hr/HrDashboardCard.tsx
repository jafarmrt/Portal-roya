import React from 'react';
import { Banknote, ChevronLeft, ClipboardList, FileSignature, Plane } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { tabOn } from '../../lib/features';
import { HomeCard } from '../dashboard/home/HomeCard';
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
  // With «کار من» or its card on, what waits on this person is there.
  const inboxOn = tabOn(appSettings, 'work') || featureOn('waitingCard');
  const waiting = inboxOn ? [] : summary.items.slice(0, 4);
  const mine = summary.mine.filter((r) => !summary.items.some((i) => i.id === r.id)).slice(0, 3);
  return (
    <HomeCard icon={<FileSignature />} title="اداری و منابع انسانی" count={inboxOn ? 0 : summary.waiting} action={{ label: 'همه', onClick: () => setActiveTab('hr') }}>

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
    </HomeCard>
  );
};
