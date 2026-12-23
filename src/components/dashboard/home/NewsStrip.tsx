import React from 'react';
import { ChevronLeft, Newspaper } from 'lucide-react';
import { usePortal } from '../../../context/PortalContext';
import type { HomeStatus } from './HomeCard';

const SHOWN = 3;
const useLatest = () => {
  const { news } = usePortal();
  return news.filter((n) => n.status === 'published').slice(0, SHOWN);
};

export const useNewsStatus = (): HomeStatus => (useLatest().length > 0 ? 'filled' : 'none');

/** «خبرهای سازمان» in one line under all cards: the newest titles, those not read yet with a dot. */
export const NewsStrip: React.FC = () => {
  const { setActiveTab } = usePortal();
  const latest = useLatest();
  return (
    <section aria-labelledby="home-news-title" className="flex flex-col lg:flex-row lg:items-center gap-1 lg:gap-6 bg-white border border-line/70 shadow-card rounded-3xl px-4 py-3">
      <div className="flex items-center gap-2 shrink-0">
        <Newspaper className="w-4.5 h-4.5 text-brand-strong" aria-hidden="true" />
        <h2 id="home-news-title" className="text-sm font-black text-ink">
          خبرهای سازمان
        </h2>
      </div>
      <ul className="flex-1 min-w-0 flex flex-col lg:flex-row lg:gap-6">
        {latest.map((n) => (
          <li key={n.id} className="min-w-0 lg:max-w-[34%]">
            <button type="button" onClick={() => setActiveTab('news', n.id)} title={n.title} className="w-full flex items-center gap-1.5 py-2 text-right text-sm text-ink-soft hover:text-brand-strong">
              {!n.isRead && <span className="w-2 h-2 shrink-0 rounded-full bg-red-600" role="img" aria-label="نخوانده" />}
              <span className="truncate">{n.title}</span>
            </button>
          </li>
        ))}
      </ul>
      <button type="button" onClick={() => setActiveTab('news')} className="tap-area shrink-0 self-start lg:self-auto flex items-center gap-0.5 text-xs font-bold text-brand hover:underline">
        همهٔ خبرها <ChevronLeft className="w-3.5 h-3.5" />
      </button>
    </section>
  );
};
