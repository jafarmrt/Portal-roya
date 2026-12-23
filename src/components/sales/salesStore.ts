import { useEffect, useSyncExternalStore } from 'react';
import { NO_SALES, type SalesAnswer, type SalesSummary } from '../../../shared/sales';
import { LIVE_EVENT, usePortal } from '../../context/PortalContext';
import { api } from '../../lib/api';

// The one copy of the sales figures on a page of the portal: every card and the page read it. It is read again
// when the server has read Rahkaran again, and when a tab left open is looked at another day.

interface State {
  userId: string | null;
  answer: SalesAnswer;
  loaded: boolean;
}
let state: State = { userId: null, answer: NO_SALES, loaded: false };
const listeners = new Set<() => void>();
const set = (next: Partial<State>) => {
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
    const answer = await api.get<SalesAnswer>('/api/sales/summary');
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
  if (['sales', 'settings', 'employees'].includes(String((e as CustomEvent).detail))) readSoon();
};
const OLD_MS = 30 * 60_000;
const onVisible = () => {
  if (document.visibilityState === 'visible' && state.userId && Date.now() - readAt > OLD_MS) readSoon();
};

/** The figures for this person; `sales` is null while there is nothing to show. */
export function useSales(): { loaded: boolean; stale: boolean; sales: SalesSummary | null } {
  const { currentUser, featureOn } = usePortal();
  const userId = currentUser && featureOn('salesTarget') ? currentUser.id : null;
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
    set({ userId, answer: NO_SALES, loaded: false });
    void read();
  }, [userId]);
  if (!userId) return { loaded: true, stale: false, sales: null };
  const mine = now.userId === userId;
  return { loaded: mine && now.loaded, stale: mine && now.answer.hidden && now.answer.reason === 'stale', sales: mine && !now.answer.hidden ? now.answer : null };
}
