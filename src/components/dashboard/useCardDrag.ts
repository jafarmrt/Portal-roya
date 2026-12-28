import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';

/** How far the pointer goes before a press becomes a drag, in pixels. */
const START_PX = 5;
/** Nearer than this to the edge of what scrolls, it scrolls by itself. */
const EDGE_PX = 56;

interface Drag<T> {
  id: T;
  /** The card under the pointer, whose place it takes when it is let go. */
  over: T | null;
  x: number;
  y: number;
}

const scrollerOf = (from: Element): Element => {
  for (let el = from.parentElement; el; el = el.parentElement) {
    if (el.scrollHeight > el.clientHeight && /auto|scroll/.test(getComputedStyle(el).overflowY)) return el;
  }
  return document.scrollingElement ?? document.documentElement;
};

/**
 * Cards moved by dragging, with a mouse, a pen or a finger. A mouse takes the card anywhere on it; a finger takes
 * it by its handle (`data-drag-handle`), so the page still scrolls under it. Nothing else moves until the card is
 * let go: `onDrop` then says whose place it takes. Those who do not drag need buttons beside it.
 */
export function useCardDrag<T extends string>(onDrop: (id: T, target: T) => void) {
  const [drag, setDrag] = useState<Drag<T> | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const drop = useRef(onDrop);
  useEffect(() => {
    drop.current = onDrop;
  });
  useEffect(() => () => stop.current?.(), []);

  const start = useCallback((id: T, e: React.PointerEvent<HTMLElement>) => {
    const from = e.target as Element;
    const handle = from.closest('[data-drag-handle]');
    if (e.button !== 0 || stop.current || (!handle && (e.pointerType !== 'mouse' || from.closest('button, a, input, select')))) return;
    const card = e.currentTarget;
    const list = card.parentElement!;
    const scroller = scrollerOf(card);
    const { pointerId, clientX: x0, clientY: y0 } = e;
    const scroll0 = scroller.scrollTop;
    let at = { x: x0, y: y0 };
    let over: T | null = null;
    let moving = false;
    let frame = 0;

    const draw = () => {
      // The card itself lets the pointer through while it is dragged, so this is what lies under it.
      const under = document.elementFromPoint(at.x, at.y)?.closest<HTMLElement>('[data-drag-id]');
      over = under && under.parentElement === list && under.dataset.dragId !== id ? (under.dataset.dragId as T) : null;
      setDrag({ id, over, x: at.x - x0, y: at.y - y0 + scroller.scrollTop - scroll0 });
    };
    const scroll = () => {
      const box = scroller === document.scrollingElement ? { top: 0, bottom: window.innerHeight } : scroller.getBoundingClientRect();
      const by = at.y < box.top + EDGE_PX ? -10 : at.y > box.bottom - EDGE_PX ? 10 : 0;
      const before = scroller.scrollTop;
      if (by) scroller.scrollTop += by;
      if (scroller.scrollTop !== before) draw();
      frame = requestAnimationFrame(scroll);
    };
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      at = { x: ev.clientX, y: ev.clientY };
      if (!moving) {
        if (Math.hypot(at.x - x0, at.y - y0) < START_PX) return;
        moving = true;
        document.body.style.userSelect = 'none';
        frame = requestAnimationFrame(scroll);
      }
      draw();
    };
    const end = (ev?: Event) => {
      if (ev instanceof PointerEvent && ev.pointerId !== pointerId) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      cancelAnimationFrame(frame);
      document.body.style.userSelect = '';
      stop.current = null;
      setDrag(null);
      if (ev?.type === 'pointerup' && moving && over) drop.current(id, over);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    stop.current = () => end();
  }, []);

  /** For the card itself; its handle also needs `data-drag-handle` and `touch-none`. */
  const cardProps = (id: T) => ({
    'data-drag-id': id,
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => start(id, e),
    style: drag?.id === id ? ({ transform: `translate(${drag.x}px, ${drag.y}px)`, zIndex: 20, position: 'relative', pointerEvents: 'none' } as React.CSSProperties) : undefined,
  });
  /** How the card looks now: in the hand, or the one whose place it would take. */
  const cardClass = (id: T) => (drag?.id === id ? 'shadow-xl ring-2 ring-brand/40 opacity-95' : drag?.over === id ? 'ring-2 ring-brand ring-offset-2' : '');
  return { cardProps, cardClass, dragging: drag !== null };
}
