import React from 'react';
import { ArrowDown, ArrowUp, EyeOff, Lock, Plus } from 'lucide-react';
import { cleanCards, homeCard, type HomeCardId, homeRows } from '../../../../shared/homeCards';
import { HOME_CARD_VIEWS } from '../../../homeCards';
import { toPersianDigits } from '../../../lib/jalali';

const SPAN = { 2: 'col-span-2', 3: 'col-span-3', 4: 'col-span-4', 6: 'col-span-6' } as const;
const BANDS = [
  { id: 'work', label: 'کار' },
  { id: 'news', label: 'خبر و همکاران' },
] as const;
const iconButton = 'p-2 rounded-lg hover:bg-white disabled:opacity-30';

/**
 * The cards of a home page in their order, for the person's own arrangement and a role's alike: moved up and
 * down inside their half (work stays above news), taken off, and added from the rest.
 */
export const HomeCardList: React.FC<{
  shown: HomeCardId[];
  /** The other cards that can be added. */
  others: HomeCardId[];
  fixed: readonly string[];
  /** Rows before «کارت‌های بیشتر», drawn as a line in the picture. */
  rows: number;
  removeLabel: string;
  onChange: (shown: HomeCardId[]) => void;
}> = ({ shown, others, fixed, rows, removeLabel, onChange }) => (
  <div className="space-y-4">
    {BANDS.map((band) => {
      const cards = shown.filter((id) => homeCard(id).band === band.id);
      const swap = (i: number, by: -1 | 1) => {
        const [a, b] = [cards[i], cards[i + by]];
        onChange(shown.map((id) => (id === a ? b : id === b ? a : id)));
      };
      return (
        cards.length > 0 && (
          <section key={band.id} aria-label={band.label} className="space-y-1.5">
            <h3 className="text-xs font-bold text-muted">{band.label}</h3>
            <ol className="space-y-1.5">
              {cards.map((id, i) => {
                const { label, hint } = homeCard(id);
                const { icon: Icon } = HOME_CARD_VIEWS[id];
                return (
                  <li key={id} className="flex items-center gap-2.5 px-3 py-1 bg-surface rounded-xl">
                    <Icon className="w-4 h-4 shrink-0 text-brand-strong" aria-hidden="true" />
                    <span className="flex-1 min-w-0 py-1">
                      <span className="block text-xs font-bold text-ink">{label}</span>
                      <span className="hidden sm:block text-xs text-muted leading-relaxed">{hint}</span>
                    </span>
                    <button type="button" onClick={() => swap(i, -1)} disabled={i === 0} aria-label={`بالا بردن ${label}`} className={iconButton}>
                      <ArrowUp className="w-4 h-4" />
                    </button>
                    <button type="button" onClick={() => swap(i, 1)} disabled={i === cards.length - 1} aria-label={`پایین بردن ${label}`} className={iconButton}>
                      <ArrowDown className="w-4 h-4" />
                    </button>
                    {fixed.includes(id) ? (
                      <span className="p-2 text-faint" title="این کارت را سازمان ثابت گذاشته است." role="img" aria-label="کارت ثابت">
                        <Lock className="w-4 h-4" />
                      </span>
                    ) : (
                      <button type="button" onClick={() => onChange(shown.filter((x) => x !== id))} aria-label={`${removeLabel} ${label}`} title={removeLabel} className={iconButton}>
                        <EyeOff className="w-4 h-4" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ol>
          </section>
        )
      );
    })}

    {others.length > 0 && (
      <section aria-label="کارت‌های دیگر" className="space-y-1.5">
        <h3 className="text-xs font-bold text-muted">کارت‌های دیگر</h3>
        <div className="flex flex-wrap gap-2">
          {others.map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => onChange(cleanCards([...shown, id]))}
              aria-label={`افزودن ${homeCard(id).label}`}
              title={homeCard(id).hint}
              className="inline-flex items-center gap-1.5 px-3 min-h-10 bg-white border border-line rounded-xl text-xs font-bold text-ink-soft hover:border-brand"
            >
              <Plus className="w-3.5 h-3.5" /> {homeCard(id).label}
            </button>
          ))}
        </div>
      </section>
    )}

    <figure className="hidden sm:block space-y-1.5">
      <figcaption className="text-xs font-bold text-muted">روی رایانه (اگر همهٔ کارت‌ها چیزی برای نشان دادن داشته باشند)</figcaption>
      <div className="p-2.5 bg-surface rounded-2xl space-y-1.5" aria-hidden="true">
        <div className="h-4 rounded-md bg-gradient-to-l from-brand-deep to-red-500 opacity-80" />
        {homeRows(shown.filter((id) => homeCard(id).size < 3)).map((row, i) => (
          <React.Fragment key={row[0].id}>
            {i === rows && <p className="py-0.5 text-center text-[11px] text-faint border-t border-dashed border-line-strong">بعد از «کارت‌های بیشتر» (بالاتر از این {toPersianDigits(rows)} ردیف است)</p>}
            <div className={`grid grid-cols-6 gap-1.5 ${i >= rows ? 'opacity-60' : ''}`}>
              {row.map(({ id, span }) => (
                <span key={id} className={`${SPAN[span]} px-2 py-1.5 bg-white border border-line rounded-md text-[11px] font-bold text-ink-soft truncate`}>
                  {homeCard(id).label}
                </span>
              ))}
            </div>
          </React.Fragment>
        ))}
        {shown.includes('news') && <span className="block px-2 py-1 bg-white border border-line rounded-md text-[11px] font-bold text-ink-soft">{homeCard('news').label}</span>}
      </div>
    </figure>
  </div>
);
