import React, { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Plus } from 'lucide-react';
import { homeCard, type HomeCardId, homeRows } from '../../../../shared/homeCards';
import { usePortal } from '../../../context/PortalContext';
import { HOME_CARD_VIEWS } from '../../../homeCards';
import type { HomeStatus } from './HomeCard';

const SPAN = { 2: 'lg:col-span-2', 3: 'lg:col-span-3', 4: 'lg:col-span-4', 6: 'lg:col-span-6' } as const;
const MORE_KEY = 'roya-portal:home-more';
const moreWasOpen = () => {
  try {
    return localStorage.getItem(MORE_KEY) === '1';
  } catch {
    return false;
  }
};

/** How long the page holds the lower rows back for a card that has not answered. */
const PATIENCE_MS = 2500;

/** How a card stands today; `loading` until what it is read from is here. */
export function useStanding(id: HomeCardId): HomeStatus {
  const { isLoaded } = usePortal();
  const { useStatus, needs } = HOME_CARD_VIEWS[id];
  const now = useStatus();
  return now === 'filled' || !needs || needs.every(isLoaded) ? now : 'loading';
}

/** Asks a card how it stands, whether or not it is on the page now, so the page knows its rows before it draws them. */
const Probe: React.FC<{ id: HomeCardId; onStatus: (id: HomeCardId, status: HomeStatus) => void }> = ({ id, onStatus }) => {
  const status = useStanding(id);
  useLayoutEffect(() => onStatus(id, status), [id, status, onStatus]);
  return null;
};

/**
 * Cards of the library in rows without holes. A card with nothing in it folds into one line, one that is not for
 * this person takes no room, and the rows past `visible` wait behind «کارت‌های بیشتر».
 */
export const CardRows: React.FC<{
  cards: readonly HomeCardId[];
  /** These keep their place while they are on their way. */
  fixed?: readonly string[];
  /** These are never folded into a line. */
  stay?: readonly string[];
  visible?: number;
  /** Cards drawn in another way than in the library. */
  views?: Partial<Record<HomeCardId, React.FC>>;
}> = ({ cards, fixed = [], stay = [], visible = Infinity, views }) => {
  const [statuses, setStatuses] = useState<Partial<Record<HomeCardId, HomeStatus>>>({});
  const [opened, setOpened] = useState<HomeCardId[]>([]);
  const [more, setMoreState] = useState(moreWasOpen);
  const setMore = (open: boolean) => {
    setMoreState(open);
    try {
      localStorage.setItem(MORE_KEY, open ? '1' : '0');
    } catch {
      // Without storage it is closed again on the next visit.
    }
  };
  const onStatus = useCallback((id: HomeCardId, status: HomeStatus) => setStatuses((s) => (s[id] === status ? s : { ...s, [id]: status })), []);

  const standing = (id: HomeCardId): HomeStatus => {
    const status = statuses[id] ?? 'loading';
    return status === 'empty' && stay.includes(id) ? 'filled' : status;
  };
  // The rows are laid out once every card has said how it stands, so nothing moves under the person's hand.
  const waiting = cards.some((id) => standing(id) === 'loading');
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (settled) return;
    const timer = window.setTimeout(() => setSettled(true), waiting ? PATIENCE_MS : 0);
    return () => window.clearTimeout(timer);
  }, [settled, waiting]);
  const rows = homeRows(cards.filter((id) => standing(id) === 'filled' || (standing(id) === 'loading' && fixed.includes(id))));
  const folded = cards.filter((id) => standing(id) === 'empty');
  const unfolded = folded.filter((id) => opened.includes(id));
  const later = rows.slice(visible);

  // One grid, not one per row: a card that moves to another row keeps what is being typed in it.
  const draw = (list: typeof rows) => (
    <div className="grid grid-cols-1 lg:grid-cols-6 gap-4">
      {list.flat().map(({ id, span }) => {
        const Card = views?.[id] ?? HOME_CARD_VIEWS[id].Card;
        return (
          <div key={id} data-card={id} className={`min-w-0 empty:hidden ${SPAN[span]} [&>*]:h-full`}>
            <Card />
          </div>
        );
      })}
    </div>
  );

  return (
    <>
      {cards.map((id) => (
        <Probe key={id} id={id} onStatus={onStatus} />
      ))}
      {settled ? (
        draw(rows.slice(0, visible))
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4" aria-busy="true" aria-label="در حال بارگذاری">
          <div className="skeleton rounded-3xl h-64 lg:col-span-2" />
          <div className="skeleton rounded-3xl h-64" />
        </div>
      )}

      {settled && (folded.length > 0 || later.length > 0) && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          {folded.map((id) => {
            const isOpen = opened.includes(id);
            const { empty, label } = homeCard(id);
            return (
              <button
                key={id}
                type="button"
                aria-expanded={isOpen}
                title={`باز کردن ${label}`}
                onClick={() => setOpened((o) => (isOpen ? o.filter((x) => x !== id) : [...o, id]))}
                className="inline-flex items-center gap-1.5 px-3 min-h-9 rounded-full bg-white border border-line text-xs text-muted hover:text-ink hover:border-line-strong transition-colors"
              >
                {empty} {isOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
              </button>
            );
          })}
          {later.length > 0 && (
            <button
              type="button"
              aria-expanded={more}
              onClick={() => setMore(!more)}
              className="ms-auto min-w-0 inline-flex items-center gap-1.5 px-3 min-h-9 rounded-full text-xs font-bold text-brand-strong hover:bg-brand-soft transition-colors"
            >
              <span className="truncate">{more ? 'بستن کارت‌های بیشتر' : `کارت‌های بیشتر: ${later.flat().map((c) => homeCard(c.id).label).join('، ')}`}</span>
              <ChevronDown className={`w-4 h-4 shrink-0 transition-transform ${more ? 'rotate-180' : ''}`} />
            </button>
          )}
        </div>
      )}
      {settled && unfolded.length > 0 && draw(homeRows(unfolded))}
      {settled && more && draw(later)}
    </>
  );
};
