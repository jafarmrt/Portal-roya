import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { type GridCardId, gridOf, gridPlaces } from '../../../shared/dashboardGrid';
import { usePortal } from '../../context/PortalContext';
import { ArrangeGridModal } from './ArrangeGridModal';

/** The page is shown once no card came or went for this long, and at the latest after `PATIENCE_MS`. */
const QUIET_MS = 250;
const PATIENCE_MS = 2500;

/** What a card is told about its room: how many of six columns it has on a computer. */
export type CardSpan = 2 | 3 | 4 | 6;
export type GridCards = Partial<Record<GridCardId, (span: CardSpan) => React.ReactNode>>;

/** One card in its place. It says whether there is anything in it, whatever the card decides that by. */
const Cell: React.FC<{ id: GridCardId; style: React.CSSProperties; onEmpty: (id: GridCardId, empty: boolean) => void; children: React.ReactNode }> = ({ id, style, onEmpty, children }) => {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    const tell = () => onEmpty(id, el.childElementCount === 0);
    tell();
    const observer = new MutationObserver(tell);
    observer.observe(el, { childList: true });
    return () => observer.disconnect();
  }, [id, onEmpty]);
  return (
    <div
      ref={ref}
      data-card={id}
      style={style}
      className="min-w-0 empty:hidden lg:[grid-column:var(--column)] lg:[grid-row:var(--row)] lg:[&>*:first-child]:h-full"
    >
      {children}
    </div>
  );
};

/**
 * The cards of the dashboard by size and row (shared/dashboardGrid.ts), with «اندازه و چینش کارت‌ها» on. A card
 * with nothing in it takes no room. They all stand in one grid, so a card that moves keeps what is typed in it.
 */
export const CardGrid: React.FC<{ cards: GridCards; arranging: boolean; onArranged: () => void }> = ({ cards, arranging, onArranged }) => {
  const { appSettings } = usePortal();
  const grid = appSettings?.dashboardGrid;
  const [empty, setEmpty] = useState<Partial<Record<GridCardId, boolean>>>({});
  const onEmpty = useCallback((id: GridCardId, now: boolean) => setEmpty((was) => (was[id] === now ? was : { ...was, [id]: now })), []);

  const ordered = useMemo(() => gridOf(grid?.everyone, grid?.mine), [grid]);
  const there = ordered.filter((c) => cards[c.id]);
  const filled = there.filter((c) => !empty[c.id]);
  const places = new Map(gridPlaces(filled).map((p) => [p.id, p]));

  // Cards that are still on their way would push the others about, so the first look waits a moment for them.
  const [settled, setSettled] = useState(false);
  const count = filled.length;
  useEffect(() => {
    if (settled) return;
    const timer = window.setTimeout(() => setSettled(true), QUIET_MS);
    return () => window.clearTimeout(timer);
  }, [settled, count]);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(true), PATIENCE_MS);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <>
      {!settled && (
        <div className="order-[100] grid grid-cols-1 lg:grid-cols-3 gap-6" aria-busy="true" aria-label="در حال بارگذاری">
          <div className="skeleton rounded-3xl h-64" />
          <div className="skeleton rounded-3xl h-64 lg:col-span-2" />
        </div>
      )}
      <div className={`order-[100] grid grid-cols-1 lg:grid-cols-6 gap-6 ${settled ? '' : 'h-0 overflow-hidden invisible'}`}>
        {there.map(({ id }) => {
          const place = places.get(id);
          const style = place ? ({ '--column': `${place.column} / span ${place.span}`, '--row': `${place.row} / span ${place.rows}` } as React.CSSProperties) : {};
          return (
            <Cell key={id} id={id} style={style} onEmpty={onEmpty}>
              {cards[id]!(place?.span ?? 2)}
            </Cell>
          );
        })}
      </div>
      {arranging && <ArrangeGridModal filled={filled.map((c) => c.id)} empty={there.filter((c) => empty[c.id]).map((c) => c.id)} onClose={onArranged} />}
    </>
  );
};
