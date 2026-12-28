import React, { useState } from 'react';
import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react';
import { GRID_SIZES, type GridCard, gridCard, type GridCardId, gridPlaces, type GridSize, moveTo } from '../../../shared/dashboardGrid';
import { toPersianDigits } from '../../lib/jalali';
import { useCardDrag } from './useCardDrag';

/** Three thirds with the card's share of them filled. */
const SizeIcon: React.FC<{ size: GridSize }> = ({ size }) => (
  <span className="flex gap-0.5 w-7 h-3.5" aria-hidden="true">
    {[1, 2, 3].map((third) => (
      <span key={third} className={`flex-1 rounded-[3px] ${third <= size ? 'bg-current' : 'border border-current opacity-40'}`} />
    ))}
  </span>
);

const smallButton = 'p-1.5 rounded-lg text-muted hover:bg-surface hover:text-ink disabled:opacity-30';

/**
 * The first page in small, where its cards are arranged: dragged to the place of another one, or moved with the
 * arrows, and each as wide as is chosen on it. What is drawn is what a computer shows; on a phone it is a list.
 */
export const CardBoard: React.FC<{
  cards: GridCard[];
  /** The cards to arrange; the others keep their place in between. */
  shown: readonly GridCardId[];
  onChange: (cards: GridCard[]) => void;
}> = ({ cards, shown, onChange }) => {
  const [said, setSaid] = useState('');
  const visible = cards.filter((c) => shown.includes(c.id));
  const move = (id: GridCardId, target: GridCardId | undefined) => {
    if (!target) return;
    const byId = new Map(cards.map((c) => [c.id, c]));
    onChange(moveTo(cards.map((c) => c.id), id, target).map((x) => byId.get(x)!));
    const place = moveTo(visible.map((c) => c.id), id, target).indexOf(id) + 1;
    setSaid(`«${gridCard(id).label}» جای ${toPersianDigits(place)} از ${toPersianDigits(visible.length)}`);
  };
  const { cardProps, cardClass, dragging } = useCardDrag<GridCardId>(move);
  const places = new Map(gridPlaces(visible).map((p) => [p.id, p]));

  return (
    <div className="p-2.5 sm:p-3 bg-surface rounded-2xl space-y-2">
      <div className="hidden sm:block h-6 rounded-lg bg-gradient-to-l from-brand-deep to-red-500 opacity-80" aria-hidden="true" />
      <ol className={`grid grid-cols-1 sm:grid-cols-6 gap-2 ${dragging ? 'cursor-grabbing' : ''}`} aria-label="چینش کارت‌ها">
        {visible.map(({ id, size }, i) => {
          const { label, tall } = gridCard(id);
          const place = places.get(id)!;
          const drag = cardProps(id);
          return (
            <li
              key={id}
              {...drag}
              style={
                {
                  '--column': `${place.column} / span ${place.span}`,
                  '--row': `${place.row} / span ${place.rows}`,
                  '--tall': `${tall * 1.4}rem`,
                  ...drag.style,
                } as React.CSSProperties
              }
              className={`flex flex-col justify-between gap-1 p-2 bg-white border border-line rounded-xl sm:cursor-grab sm:min-h-(--tall) sm:[grid-column:var(--column)] sm:[grid-row:var(--row)] ${cardClass(id)}`}
            >
              <div className="flex items-start gap-1 min-w-0">
                <button
                  type="button"
                  data-drag-handle
                  aria-label={`جابه‌جایی ${label}`}
                  title="بکشید، یا با کلیدهای جهت‌دار جابه‌جا کنید"
                  onKeyDown={(e) => {
                    const by = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? -1 : e.key === 'ArrowDown' || e.key === 'ArrowLeft' ? 1 : 0;
                    if (!by) return;
                    e.preventDefault();
                    move(id, visible[i + by]?.id);
                  }}
                  className="touch-none cursor-grab p-1.5 -m-0.5 rounded-lg text-faint hover:text-ink hover:bg-surface"
                >
                  <GripVertical className="w-4 h-4" />
                </button>
                <span className="flex-1 min-w-0 pt-1 text-xs font-bold text-ink leading-relaxed">{label}</span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-1">
                <span role="radiogroup" aria-label={`اندازهٔ ${label}`} className="flex gap-0.5 p-0.5 bg-surface rounded-lg">
                  {GRID_SIZES.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      role="radio"
                      aria-checked={size === s.id}
                      aria-label={s.label}
                      title={s.label}
                      onClick={() => size !== s.id && onChange(cards.map((c) => (c.id === id ? { id, size: s.id } : c)))}
                      className={`px-1.5 py-1.5 rounded-md ${size === s.id ? 'bg-white text-brand shadow-xs' : 'text-faint hover:text-ink'}`}
                    >
                      <SizeIcon size={s.id} />
                    </button>
                  ))}
                </span>
                <span className="flex">
                  <button type="button" onClick={() => move(id, visible[i - 1]?.id)} disabled={i === 0} aria-label={`جلوتر بردن ${label}`} className={smallButton}>
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button type="button" onClick={() => move(id, visible[i + 1]?.id)} disabled={i === visible.length - 1} aria-label={`عقب‌تر بردن ${label}`} className={smallButton}>
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                </span>
              </div>
            </li>
          );
        })}
      </ol>
      <p role="status" className="sr-only">{said}</p>
    </div>
  );
};
