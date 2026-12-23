import { useEffect, useSyncExternalStore } from 'react';
import type { FeatureKey } from '../../shared/features';
import { LIVE_EVENT, usePortal } from '../context/PortalContext';
import { api } from './api';

/** An answer that may have nothing to show, and says why. */
type Hideable = { hidden: true; reason: 'none' | 'stale' } | { hidden: false };

const OLD_MS = 30 * 60_000;

/**
 * One copy of a part's answer for every card and page that shows it, read again when the server says that one of
 * `resources` changed, and when a tab left open is looked at again. Returns the hook to read it with.
 */
export function liveAnswer<T extends Hideable>({ path, feature, resources, none }: { path: string; feature: FeatureKey; resources: string[]; none: T }) {
  type Shown = Extract<T, { hidden: false }>;
  let state: { userId: string | null; answer: T; loaded: boolean } = { userId: null, answer: none, loaded: false };
  const listeners = new Set<() => void>();
  const set = (next: Partial<typeof state>) => {
    state = { ...state, ...next };
    for (const l of listeners) l();
  };
  const subscribe = (l: () => void) => {
    listeners.add(l);
    return () => void listeners.delete(l);
  };

  let asked = 0;
  let readAt = 0;
  async function read() {
    const { userId } = state;
    if (!userId) return;
    const turn = ++asked;
    try {
      const answer = await api.get<T>(path);
      if (turn !== asked || state.userId !== userId) return;
      readAt = Date.now();
      set({ answer, loaded: true });
    } catch {
      // What is on the page stays; without anything the cards stay out of sight.
      if (turn === asked && state.userId === userId) set({ loaded: true });
    }
  }

  let users = 0;
  let timer = 0;
  const readSoon = () => {
    window.clearTimeout(timer);
    // Every open page hears the signal at once; they do not all ask in the same second.
    timer = window.setTimeout(() => void read(), 300 + Math.random() * 2000);
  };
  const onLive = (e: Event) => {
    if (resources.includes(String((e as CustomEvent).detail))) readSoon();
  };
  const onVisible = () => {
    if (document.visibilityState === 'visible' && state.userId && Date.now() - readAt > OLD_MS) readSoon();
  };

  /** `data` is null while there is nothing to show. */
  return function useAnswer(): { loaded: boolean; stale: boolean; data: Shown | null } {
    const { currentUser, featureOn } = usePortal();
    const userId = currentUser && featureOn(feature) ? currentUser.id : null;
    const now = useSyncExternalStore(subscribe, () => state);
    useEffect(() => {
      if (users++ === 0) {
        window.addEventListener(LIVE_EVENT, onLive);
        document.addEventListener('visibilitychange', onVisible);
      }
      return () => {
        if (--users > 0) return;
        window.removeEventListener(LIVE_EVENT, onLive);
        document.removeEventListener('visibilitychange', onVisible);
      };
    }, []);
    useEffect(() => {
      if (state.userId === userId) return;
      set({ userId, answer: none, loaded: false });
      void read();
    }, [userId]);
    if (!userId) return { loaded: true, stale: false, data: null };
    if (now.userId !== userId) return { loaded: false, stale: false, data: null };
    const { answer } = now;
    return { loaded: now.loaded, stale: answer.hidden && answer.reason === 'stale', data: answer.hidden ? null : (answer as Shown) };
  };
}
