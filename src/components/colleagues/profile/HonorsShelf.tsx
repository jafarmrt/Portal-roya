import React from 'react';
import { Trophy } from 'lucide-react';
import { EventMedal } from '../../event/EventMedal';
import type { EventBadge } from '../../event/useEventBadges';
import { ProfileBadges, type ProfileBadge } from '../../thanks/ProfileBadges';

/** «افتخارها»: the medals won at the events, every year's, and the badges of «سپاس». */
export const HonorsShelf: React.FC<{ medals: EventBadge[]; badges: ProfileBadge[]; className?: string }> = ({ medals, badges, className = '' }) => (
  <section aria-label="افتخارها" className={`rounded-3xl border border-gold/50 bg-gold-soft shadow-card p-5 space-y-4 min-w-0 ${className}`}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-sm font-black text-ink flex items-center gap-2">
        <Trophy className="w-4 h-4 text-amber-700" aria-hidden /> افتخارها
      </h2>
      {badges.length > 0 && <ProfileBadges badges={badges} />}
    </div>
    {medals.length > 0 && (
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(6rem,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] gap-x-2 gap-y-5" aria-label="نشان‌های رویداد">
        {medals.map((m, i) => (
          <li key={`${m.event}|${m.label}|${i}`} className="flex flex-col items-center text-center gap-1.5">
            <EventMedal kind={m.kind} place={m.place} theme={m.theme} className="w-[4.5rem] h-[4.5rem] sm:w-[5.5rem] sm:h-[5.5rem]" />
            <span>
              <span className="block text-xs font-black text-ink">{m.label}</span>
              <span className="block text-xs text-muted">{m.event}</span>
            </span>
          </li>
        ))}
      </ul>
    )}
  </section>
);
