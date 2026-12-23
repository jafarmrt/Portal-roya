import React from 'react';
import { PartyPopper } from 'lucide-react';
import { type Measure, MEASURE_LABELS, measuresOf, monthName, perMonth, percentText, salesFigure, type SalesSummary, type Share, type UnitLine } from '../../../shared/sales';
import { toPersianDigits } from '../../lib/jalali';
import { LeftText, MonthBars, PaceChip, TargetBar } from './parts';

// What each card says, without its frame: the home page's cards and «تارگت فروش» show the same. Of the two
// targets the main one comes first and larger; where there is only one, nothing says which it is.

const fa = toPersianDigits;

export const Big: React.FC<{ of: Share; small?: boolean; children: React.ReactNode }> = ({ of, small, children }) => (
  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
    <span className={`${small ? 'text-lg' : 'text-2xl'} font-black text-ink leading-none`}>{percentText(of.percent)}</span>
    <span className="flex-1 min-w-24 text-xs text-muted">{children}</span>
    <PaceChip of={of} />
  </div>
);

/** «تارگت», or «تارگت ریالی» where there is another one beside it. */
export const targetWord = (measure: Measure, measures: Measure[]) => (measures.length > 1 ? `تارگت ${MEASURE_LABELS[measure]}` : 'تارگت');

/** «مسیر سال»: where the company is on the year's way, this month, and each month so far. `measure`: the bars' own. */
export const YearPathBody: React.FC<{ sales: SalesSummary; tall?: boolean; measure?: Measure }> = ({ sales, tall, measure }) => {
  const { company, currency, days, month, year } = sales;
  const measures = measuresOf(company, sales.main);
  const bars = measure && company[measure] ? measure : measures[0];
  if (!bars) return <p className="text-xs text-muted">برای امسال تارگت و فروشی ثبت نشده است.</p>;
  const thisMonth = measures.filter((m) => company[m]!.month.percent !== null);
  return (
    <div className="space-y-3">
      {measures.map((m, i) => {
        const of = company[m]!.year;
        const each = perMonth(of, month, days);
        return (
          <div key={m}>
            <Big of={of} small={i > 0}>از {targetWord(m, measures)} {fa(year)} شرکت</Big>
            <TargetBar of={of} label={`${targetWord(m, measures)} ${fa(year)}`} thin={i > 0} />
            {of.percent !== null && (
              <p className="text-xs text-muted leading-relaxed">
                {of.remaining > 0 ? (
                  <>
                    <b className="text-ink">{salesFigure(of.remaining, m, currency)}</b> تا پایان سال مانده{each !== null && <>، میانگین هر ماه <b className="text-ink">{salesFigure(each, m, currency, false)}</b></>}
                  </>
                ) : (
                  'تارگت امسال کامل شده است.'
                )}
              </p>
            )}
          </div>
        );
      })}
      <p className="text-xs text-muted">
        {thisMonth.length === 0 ? `برای ${monthName(month)} تارگتی ثبت نشده است.` : (
          <>
            {monthName(month)}: {thisMonth.map((m, i) => <React.Fragment key={m}>{i > 0 && ' و '}<b className="text-ink">{percentText(company[m]!.month.percent)}</b> {targetWord(m, measures)}</React.Fragment>)}، {fa(days.left)} روز کاری مانده
          </>
        )}
      </p>
      <MonthBars months={company[bars]!.months} current={month} measure={bars} currency={currency} tall={tall} named={measures.length > 1} />
    </div>
  );
};

/** «تارگت من»: this month, the year so far and the best month. */
export const MyTargetBody: React.FC<{ sales: SalesSummary }> = ({ sales }) => {
  const { mine, currency, days, month } = sales;
  if (!mine) return null;
  const measures = measuresOf(mine, sales.main);
  const best = mine[measures[0]]?.best;
  return (
    <div className="space-y-2.5">
      {measures.map((m, i) => (
        <div key={m}>
          <Big of={mine[m]!.month} small={i > 0}>از {targetWord(m, measures)} {monthName(month)} شما</Big>
          <TargetBar of={mine[m]!.month} label={`${targetWord(m, measures)} ${monthName(month)} شما`} thin={i > 0} />
          <p className="text-xs text-muted leading-relaxed"><LeftText of={mine[m]!.month} days={days} measure={m} currency={currency} /></p>
        </div>
      ))}
      <p className="text-xs text-muted leading-relaxed border-t border-line/70 pt-2">
        از اول سال: {measures.map((m, i) => {
          const { achieved, percent } = mine[m]!.year;
          return <React.Fragment key={m}>{i > 0 && ' و '}<b className="text-ink">{salesFigure(achieved, m, currency)}</b>{percent !== null && ` (${percentText(percent)} تارگت سال)`}</React.Fragment>;
        })}
        {best && <>، بهترین ماه: <b className="text-ink">{monthName(best.month)}</b></>}
      </p>
      <p className="text-xs text-faint">فقط شما و مدیرانتان این را می‌بینید.</p>
    </div>
  );
};

/** One unit's month by each measure: how far, and for those who may see them the figures too. */
export const UnitMonth: React.FC<{ unit: UnitLine; sales: SalesSummary; big?: boolean }> = ({ unit, sales, big }) => {
  const { currency } = sales;
  const measures = measuresOf(unit.month, sales.main);
  if (measures.length === 0) return <p className="text-xs text-muted">{percentText(null)}</p>;
  return (
    <div className="space-y-2">
      {measures.map((m, i) => {
        const of = unit.month[m]!;
        const whole = unit.figures?.[m];
        const today = unit.today?.[m] ?? 0;
        return (
          <div key={m}>
            <Big of={of} small={!big || i > 0}>از {targetWord(m, measures)} {monthName(sales.month)}</Big>
            <TargetBar of={of} label={`${targetWord(m, measures)} ${monthName(sales.month)}، ${unit.name}`} thin={!big || i > 0} />
            {whole && (
              <p className="text-xs text-muted leading-relaxed text-start">
                {salesFigure(whole.achieved, m, currency)}{whole.target > 0 && <> از {salesFigure(whole.target, m, currency)}</>}؛ <LeftText of={whole} days={sales.days} measure={m} currency={currency} />
                {today > 0 && <>؛ امروز <b className="text-ink">{salesFigure(today, m, currency)}</b></>}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
};

/** The units on someone's card: their own, or every unit for whoever sees them all and has none. */
export const cardUnits = (sales: SalesSummary) => {
  const own = sales.units.filter((u) => u.mine);
  return own.length ? own : sales.units.filter((u) => u.open);
};

/** «تارگت واحد»: what is left of the month for the unit, and for each working day. */
export const UnitTargetBody: React.FC<{ sales: SalesSummary }> = ({ sales }) => {
  const units = cardUnits(sales);
  return (
    <ul className="space-y-4">
      {units.slice(0, 4).map((u) => (
        <li key={u.code} className="space-y-1.5">
          <p className="text-xs font-bold text-ink">{u.name}</p>
          <UnitMonth unit={u} sales={sales} big={units.length === 1} />
        </li>
      ))}
    </ul>
  );
};

/** The company, a unit or the person reached a share of the month's target in the last days. */
export const Moments: React.FC<{ sales: SalesSummary; max?: number }> = ({ sales, max = 3 }) =>
  sales.moments.length === 0 ? null : (
    <ul className="space-y-1.5" aria-label="لحظه‌های جشن">
      {sales.moments.slice(0, max).map((m) => (
        <li key={m.id} className="flex items-center gap-2 px-3 py-2 rounded-xl bg-gold-soft text-xs font-bold text-ink">
          <PartyPopper className="w-4 h-4 shrink-0 text-warm" /> {m.text}
        </li>
      ))}
    </ul>
  );

/** «آذر با ۱۰۴٪ بسته شد», in the first days of a month. */
export const LastMonthLine: React.FC<{ sales: SalesSummary }> = ({ sales }) => {
  const measures = measuresOf(sales.company, sales.main).filter((m) => sales.company[m]!.last);
  if (measures.length === 0 || sales.days.passed >= 3) return null;
  const last = (m: Measure) => sales.company[m]!.last!;
  return (
    <p className="px-3 py-2 rounded-xl bg-surface text-xs text-ink-soft">
      <b>{monthName(last(measures[0]).month)}</b> با {measures.map((m) => `${percentText(last(m).percent)}${measures.length > 1 ? ` ${targetWord(m, measures)}` : ''}`).join(' و ')} بسته شد. ممنون از همه.
    </p>
  );
};
