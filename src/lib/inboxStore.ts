import { useEffect, useMemo, useSyncExternalStore } from 'react';
import toast from 'react-hot-toast';
import { INBOX_CARDS } from '../../shared/features';
import { EMPTY_INBOX, type Inbox, type InboxAction, type InboxCall, type InboxItem } from '../../shared/inbox';
import { UNDO_MS, undoToast } from '../components/common/UndoToast';
import { LIVE_EVENT, usePortal } from '../context/PortalContext';
import { api, errorMessage, SAVED_EVENT } from './api';
import { tabOn } from './features';

// The one copy of «کار من» on a page of the portal: the menu's number, the phone's bar, the dashboard's
// card and the page itself read it, so they always say the same number. It is read again after anything this
// page saves and after a live signal from a part that can put something in it.

interface State {
  userId: string | null;
  inbox: Inbox;
  loaded: boolean;
  error: string | null;
  /** Rows answered just now, out of sight until the list is read again. */
  hidden: ReadonlySet<string>;
  /** Rows whose answer is on its way. */
  busy: ReadonlySet<string>;
}

const START: State = { userId: null, inbox: EMPTY_INBOX, loaded: false, error: null, hidden: new Set(), busy: new Set() };
let state = START;
const listeners = new Set<() => void>();
const set = (next: Partial<State>) => {
  state = { ...state, ...next };
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
const toggled = (s: ReadonlySet<string>, key: string, on: boolean) => {
  const next = new Set(s);
  if (on) next.add(key);
  else next.delete(key);
  return next;
};

let asked = 0;
/** Reads the list again; an answer that comes after a newer question is dropped. */
export async function reloadInbox() {
  const { userId } = state;
  if (!userId) return;
  const turn = ++asked;
  try {
    const inbox = await api.get<Inbox>('/api/inbox');
    if (turn === asked && state.userId === userId) set({ inbox, loaded: true, error: null });
  } catch (err) {
    if (turn === asked && state.userId === userId) set({ loaded: true, error: errorMessage(err) });
  }
}

let timer = 0;
/** Soon, and once for several changes: at once after the person's own, spread out after a signal every page gets. */
function reloadSoon(ms: number) {
  if (timer) return;
  timer = window.setTimeout(() => {
    timer = 0;
    void reloadInbox();
  }, ms);
}
const OWN_MS = 400;
const LIVE_MS = 2000;
/** The parts whose live signal can change the list. */
const PARTS = new Set(['tasks', 'meetings', 'hr', 'recruitment', 'news', 'documents', 'guides', 'polls', 'trainings', 'calendar', 'settings', 'roles', 'notifications']);
/** What is saved often and never changes the list. */
const APART = /^\/api\/(inbox|todos|moods|notifications|presence|kudos|push|auth|search|recognitions|settings\/(dashboard|home))/;

let users = 0;
const onSaved = (e: Event) => {
  if (!APART.test(String((e as CustomEvent).detail))) reloadSoon(OWN_MS);
};
const onLive = (e: Event) => {
  if (PARTS.has(String((e as CustomEvent).detail))) reloadSoon(OWN_MS + Math.random() * LIVE_MS);
};
/** A computer woken from sleep, or a tab opened again: it may have missed signals. */
const onVisible = () => {
  if (document.visibilityState === 'visible' && state.userId) reloadSoon(OWN_MS);
};

export interface InboxView extends Inbox {
  /** The one number: how many things wait on this person. */
  count: number;
  /** False until the list came once. */
  loaded: boolean;
  error: string | null;
  busy: ReadonlySet<string>;
}

/** The person's list; null while neither the page «کار من» nor `card`, the home card that asks, is switched on for them. */
export function useInbox(card?: (typeof INBOX_CARDS)[number]): InboxView | null {
  const { currentUser, featureOn, appSettings } = usePortal();
  const seen = tabOn(appSettings, 'work') || (card !== undefined && featureOn(card));
  // Every reader asks for the same person, so one that sees nothing does not empty the list of the others.
  const userId = currentUser && (featureOn('myWork') || INBOX_CARDS.some(featureOn)) ? currentUser.id : null;
  const now = useSyncExternalStore(subscribe, () => state);
  useEffect(() => {
    if (users++ === 0) {
      window.addEventListener(SAVED_EVENT, onSaved);
      window.addEventListener(LIVE_EVENT, onLive);
      document.addEventListener('visibilitychange', onVisible);
    }
    return () => {
      if (--users > 0) return;
      window.removeEventListener(SAVED_EVENT, onSaved);
      window.removeEventListener(LIVE_EVENT, onLive);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
  useEffect(() => {
    if (state.userId === userId) return;
    set({ ...START, userId });
    void reloadInbox();
  }, [userId]);
  return useMemo(() => {
    if (!userId || !seen) return null;
    const own = now.userId === userId ? now : START;
    const waiting = own.inbox.waiting.filter((i) => !own.hidden.has(i.key));
    return { ...own.inbox, waiting, count: waiting.length, loaded: own.loaded, error: own.error, busy: own.busy };
  }, [now, userId, seen]);
}

const send = (call: InboxCall) => api.post(`/api${call.path}`, call.body);

/** Sends a row's answer. What cannot be taken back waits a few seconds, with «برگرداندن» on the message. */
export function answerInbox(item: InboxItem, action: InboxAction) {
  const hide = (on: boolean) => set({ hidden: toggled(state.hidden, item.key, on) });
  const busy = (on: boolean) => set({ busy: toggled(state.busy, item.key, on) });
  const commit = async () => {
    try {
      await send(action.call);
      if (!action.wait) {
        const { undo } = action;
        if (undo)
          undoToast(action.done, () => {
            send(undo)
              .then(reloadInbox)
              .catch((err) => toast.error(errorMessage(err)));
          });
        else toast.success(action.done);
      }
      await reloadInbox();
    } catch (err) {
      toast.error(errorMessage(err));
      void reloadInbox();
    } finally {
      hide(false);
      busy(false);
    }
  };
  if (action.stays) busy(true);
  else hide(true);
  if (!action.wait) return void commit();
  let stopped = false;
  window.setTimeout(() => {
    if (!stopped) void commit();
  }, UNDO_MS);
  undoToast(action.done, () => {
    stopped = true;
    hide(false);
  });
}
