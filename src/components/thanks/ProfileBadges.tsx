import React, { useEffect, useState } from 'react';
import type { BadgeTier } from '../../../shared/recognitionTutorial';
import { api } from '../../lib/api';
import { BadgeMedal, TIER_NAMES } from './Badge';
import './thanks.css';

export interface ProfileBadge {
  key: string;
  name: string;
  about: string;
  tier: BadgeTier;
}

/**
 * A colleague's «سپاس» badges for their profile (2.5): only the ones earned, and only if they chose to
 * show them in «گنجینهٔ من». Empty otherwise, and while loading.
 */
export function useProfileBadges(userId: string, enabled: boolean): ProfileBadge[] {
  const [loaded, setLoaded] = useState<{ userId: string; badges: ProfileBadge[] } | null>(null);
  useEffect(() => {
    if (!enabled) return undefined;
    let alive = true;
    api
      .get<{ badges: ProfileBadge[] }>(`/api/recognitions/badges/${encodeURIComponent(userId)}`)
      .then((r) => alive && setLoaded({ userId, badges: r.badges }))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [userId, enabled]);
  return enabled && loaded?.userId === userId ? loaded.badges : [];
}

export const ProfileBadges: React.FC<{ badges: ProfileBadge[] }> = ({ badges }) => (
  <ul className="flex flex-wrap gap-1.5" aria-label="نشان‌های سپاس">
    {badges.map((b) => (
      <li key={b.key} title={b.about} className="inline-flex items-center gap-1.5 ps-1 pe-2.5 py-1 rounded-full bg-white border border-gold/50 text-xs font-bold text-ink">
        <BadgeMedal tier={b.tier} size={20} />
        {b.name}
        {b.key !== 'values' && <span className="font-normal text-muted">{TIER_NAMES[b.tier]}</span>}
      </li>
    ))}
  </ul>
);
