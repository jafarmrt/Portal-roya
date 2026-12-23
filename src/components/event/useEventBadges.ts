import { useEffect, useState } from 'react';
import type { MedalKind } from '../../../shared/eventHonors';
import type { EventTheme } from '../../../shared/specialEvents';
import { api } from '../../lib/api';

export interface EventBadge {
  kind: MedalKind;
  place: number;
  label: string;
  /** «شب یلدا ۱۴۰۵» */
  event: string;
  theme: EventTheme;
  /** Won within the past year. */
  recent: boolean;
}
type Badges = Record<string, EventBadge[]>;

// What colleagues won at the special events and the administrator approved, loaded once and kept for a while
// (it changes only when badges are approved).
let cache: { at: number; data: Badges } | null = null;
let pending: Promise<Badges> | null = null;
const KEEP_MS = 10 * 60_000;

/** After the administrator decided on badges: the next profile opened reads them again. */
export function forgetEventBadges() {
  cache = null;
}

function load() {
  if (cache && Date.now() - cache.at < KEEP_MS) return Promise.resolve(cache.data);
  pending ??= api
    .get<Badges>('/api/event_badges')
    .then((data) => {
      cache = { at: Date.now(), data: data ?? {} };
      return cache.data;
    })
    .catch(() => ({}) as Badges)
    .finally(() => {
      pending = null;
    });
  return pending;
}

/** The event badges of every colleague (empty while loading or when the feature is off). */
export function useEventBadges(enabled: boolean) {
  const [badges, setBadges] = useState<Badges>(() => cache?.data ?? {});
  useEffect(() => {
    if (!enabled) return undefined;
    let alive = true;
    void load().then((data) => alive && setBadges(data));
    return () => {
      alive = false;
    };
  }, [enabled]);
  return enabled ? badges : {};
}
