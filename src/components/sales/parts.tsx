import React, { useId, useState } from 'react';
import { CheckCheck, Minus, TrendingDown, TrendingUp } from 'lucide-react';
import { type Currency, type Measure, MEASURE_LABELS, type MonthDays, type MonthFigures, monthName, PACE_LABELS, type Pace, perDay, percentText, type Progress, salesFigure, type SalesSummary, type Share } from '../../../shared/sales';
import { formatDateTime, toPersianDigits } from '../../lib/jalali';

const fa = toPersianDigits;

const PACES: Record<Pace, { tone: string; icon: React.ReactNode }> = {
  ahead: { tone: 'bg-emerald-100 text-emerald-900', icon: <TrendingUp className="w-3.5 h-3.5" /> },
  on: { tone: 'bg-sky-100 text-sky-900', icon: <Minus className="w-3.5 h-3.5" /> },
  // Behind is a nudge, not an alarm: amber, never red.
  behind: { tone: 'bg-amber-100 text-amber-900', icon: <TrendingDown className="w-3.5 h-3.5" /> },
};

/** «طبق برنامه» and its two neighbours; «رسید» once the whole target is in. */
export const PaceChip: React.FC<{ of: Share }> = ({ of }) => {
  if (!of.pace) return null;
  const done = (of.percent ?? 0) >= 100;
  return (
    <span className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold whitespace-nowrap ${PACES[of.pace].tone}`}>
      {done ? <CheckCheck className="w-3.5 h-3.5" /> : PACES[of.pace].icon}
      {done ? 'به تارگت رسید' : PACE_LABELS[of.pace]}
    </span>
  );
};

export const SampleTag: React.FC<{ sales: Pick<SalesSummary, 'source'> }> = ({ sales }) =>
  sales.source === 'sample' ? (
    <span title="این عددها ساختگی‌اند و فقط شما آن‌ها را می‌بینید." className="shrink-0 px-2 py-0.5 rounded-full text-xs font-bold bg-violet-100 text-violet-800">نمونه</span>
  ) : null;

/** How far, with a mark where the plan is today. Said in words too, for whoever does not see the bar. */
export const TargetBar: React.FC<{ of: Share; label: string; thin?: boolean }> = ({ of, label, thin }) => {
  if (of.percent === null) return null;
  const at = Math.min(100, Math.max(0, of.percent));
  const plan = of.expected === null ? null : Math.min(100, of.expected);
  const words = `${label}: ${percentText(of.percent)}${plan === null ? '' : `، برنامه تا امروز ${percentText(of.expected)}`}`;
  return (
    <div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={at} aria-valuetext={words} title={words} className={`relative ${thin ? 'h-1.5' : 'h-2.5'} my-1`}>
      <div className="absolute inset-0 rounded-full bg-surface-strong overflow-hidden">
        <div className="h-full rounded-full bg-teal-600" style={{ width: `${at}%` }} />
      </div>
      {plan !== null && plan > 0 && plan < 100 && <span aria-hidden="true" className="absolute -inset-y-1 w-0.5 rounded-full bg-ink ring-2 ring-white" style={{ insetInlineStart: `calc(${plan}% - 1px)` }} />}
    </div>
  );
};

/** «۴۵۰ میلیون تومان مانده، یعنی روزی ۳۸ میلیون». */
export const LeftText: React.FC<{ of: Progress; days: MonthDays; measure: Measure; currency: Currency }> = ({ of, days, measure, currency }) => {
  if (of.percent === null) return <>برای این ماه تارگتی ثبت نشده است.</>;
  if (of.remaining === 0) return <>تارگت این ماه کامل شده است.</>;
  const day = perDay(of, days);
  return (
    <>
      <b className="text-ink">{salesFigure(of.remaining, measure, currency)}</b> مانده
      {day !== null && (days.left === 1 ? '، تا پایان همین روز کاری' : <>، یعنی روزی <b className="text-ink">{salesFigure(day, measure, currency, false)}</b> در {fa(days.left)} روز کاری</>)}
    </>
  );
};

/** When the figures were read: every number says how old it is. */
export const Freshness: React.FC<{ sales: Pick<SalesSummary, 'source' | 'updatedAt'> }> = ({ sales }) => (
  <p className="text-xs text-faint">{sales.source === 'sample' ? 'عددها ساختگی‌اند، تا وصل شدن ویوهای راهکاران' : `از راهکاران، ${formatDateTime(sales.updatedAt)}`}</p>
);

/** Which of the two targets the bars are about; nothing where there is only one. */
export const MeasureSwitch: React.FC<{ measures: Measure[]; value: Measure; onChange: (measure: Measure) => void }> = ({ measures, value, onChange }) =>
  measures.length < 2 ? null : (
    <div role="group" aria-label="نمودار بر اساس تارگت" className="inline-flex p-1 rounded-xl bg-surface-strong">
      {measures.map((m) => (
        <button key={m} type="button" aria-pressed={value === m} onClick={() => onChange(m)} className={`tap-area px-3 py-1 rounded-lg text-xs font-bold transition-colors ${value === m ? 'bg-white text-ink shadow-card' : 'text-muted hover:text-ink'}`}>
          {MEASURE_LABELS[m]}
        </button>
      ))}
    </div>
  );

/** Each month's sales as a bar, with a mark at its target. The numbers are under the pointer, and in the table on the page.
 * `named`: there is another measure too, so the bars say which one they are. */
export const MonthBars: React.FC<{ months: MonthFigures[]; current: number; measure: Measure; currency: Currency; tall?: boolean; named?: boolean }> = ({ months, current, measure, currency, tall, named }) => {
  const figure = (n: number) => salesFigure(n, measure, currency);
  const [at, setAt] = useState<number | null>(null);
  const id = useId();
  const top = Math.max(1, ...months.flatMap((m) => [m.target, m.achieved]));
  const height = (n: number) => `${Math.max(0, Math.min(100, (n / top) * 100))}%`;
  const m = at === null ? null : months[at];
  return (
    <figure className="space-y-1.5" aria-labelledby={id}>
      <div className={`flex items-stretch gap-1 ${tall ? 'h-40' : 'h-16'}`} onMouseLeave={() => setAt(null)}>
        {months.map((x, i) => (
          <button
            key={x.month}
            type="button"
            aria-label={`${monthName(x.month)}: فروش ${figure(x.achieved)}، تارگت ${figure(x.target)}`}
            onMouseEnter={() => setAt(i)}
            onFocus={() => setAt(i)}
            onBlur={() => setAt(null)}
            onClick={() => setAt(i)}
            className={`relative flex-1 min-w-0 rounded-md ${at === i ? 'bg-surface' : ''} focus-visible:ring-2 focus-visible:ring-red-500`}
          >
            <span className={`absolute bottom-0 left-1/2 -translate-x-1/2 w-[64%] max-w-7 rounded-t ${x.month === current ? 'bg-teal-600' : 'bg-teal-600/55'}`} style={{ height: height(x.achieved) }} />
            {x.target > 0 && <span className="absolute left-1/2 -translate-x-1/2 w-full max-w-11 h-0.5 rounded-full bg-ink-soft" style={{ bottom: height(x.target) }} />}
          </button>
        ))}
      </div>
      {tall && (
        <div className="flex gap-1 text-[11px] text-muted text-center" aria-hidden="true">
          {months.map((x) => (
            <span key={x.month} className={`flex-1 min-w-0 truncate ${x.month === current ? 'font-black text-ink' : ''}`}>
              <span className="hidden sm:inline">{monthName(x.month)}</span>
              <span className="sm:hidden">{fa(x.month)}</span>
            </span>
          ))}
        </div>
      )}
      <figcaption id={id} className="min-h-4 text-xs text-muted flex flex-wrap items-center gap-x-3 gap-y-1">
        {m ? (
          <span role="status">
            <b className="text-ink">{monthName(m.month)}</b>: فروش {figure(m.achieved)}{m.target > 0 && ` از ${figure(m.target)} (${percentText(Math.floor((m.achieved / m.target) * 100))})`}
          </span>
        ) : (
          <>
            <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-teal-600" /> {named ? `فروش ${MEASURE_LABELS[measure]} هر ماه` : 'فروش هر ماه'}</span>
            <span className="inline-flex items-center gap-1.5"><span className="w-3 h-0.5 rounded-full bg-ink-soft" /> تارگت آن ماه</span>
          </>
        )}
      </figcaption>
    </figure>
  );
};
