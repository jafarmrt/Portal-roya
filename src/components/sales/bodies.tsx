import React from 'react';
import { PartyPopper } from 'lucide-react';
import { monthName, perMonth, percentText, salesAmount, type SalesSummary, type UnitLine } from '../../../shared/sales';
import { toPersianDigits } from '../../lib/jalali';
import { LeftText, MonthBars, PaceChip, TargetBar } from './parts';

// What each card says, without its frame: the home page's cards and «تارگت فروش» show the same.

const fa = toPersianDigits;

const Big: React.FC<{ percent: number | null; children: React.ReactNode; chip?: React.ReactNode }> = ({ percent, children, chip }) => (
  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
    <span className="text-2xl font-black text-ink leading-none">{percentText(percent)}</span>
    <span className="flex-1 min-w-24 text-xs text-muted">{children}</span>
    {chip}
  </div>
);

/** «مسیر سال»: where the company is on the year's way, this month, and each month so far. */
export const YearPathBody: React.FC<{ sales: SalesSummary; tall?: boolean }> = ({ sales, tall }) => {
  const { company, currency, days, month, year } = sales;
  const each = perMonth(company.year, month, days);
  return (
    <div className="space-y-3">
      <div>
        <Big percent={company.year.percent} chip={<PaceChip of={company.year} />}>از تارگت {fa(year)} شرکت</Big>
        <TargetBar of={company.year} label={`تارگت ${fa(year)}`} />
        {company.year.percent !== null && (
          <p className="text-xs text-muted leading-relaxed">
            {company.year.remaining > 0 ? (
              <>
                <b className="text-ink">{salesAmount(company.year.remaining, currency)}</b> تا پایان سال مانده{each !== null && <>، میانگین هر ماه <b className="text-ink">{salesAmount(each, currency, false)}</b></>}
              </>
            ) : (
              'تارگت امسال کامل شده است.'
            )}
          </p>
        )}
      </div>
      <p className="text-xs text-muted">
        {company.month.percent === null ? `برای ${monthName(month)} تارگتی ثبت نشده است.` : <><b className="text-ink">{percentText(company.month.percent)}</b> از تارگت {monthName(month)}، {fa(days.left)} روز کاری مانده</>}
      </p>
      <MonthBars months={company.months} current={month} currency={currency} tall={tall} />
    </div>
  );
};

/** «تارگت من»: this month, the year so far and the best month. */
export const MyTargetBody: React.FC<{ sales: SalesSummary }> = ({ sales }) => {
  const { mine, currency, days, month } = sales;
  if (!mine) return null;
  return (
    <div className="space-y-2">
      <Big percent={mine.month.percent} chip={<PaceChip of={mine.month} />}>از تارگت {monthName(month)} شما</Big>
      <TargetBar of={mine.month} label={`تارگت ${monthName(month)} شما`} />
      <p className="text-xs text-muted leading-relaxed"><LeftText of={mine.month} days={days} currency={currency} /></p>
      <p className="text-xs text-muted leading-relaxed border-t border-line/70 pt-2">
        از اول سال: <b className="text-ink">{salesAmount(mine.year.achieved, currency)}</b>{mine.year.percent !== null && ` (${percentText(mine.year.percent)} تارگت سال)`}
        {mine.best && <>، بهترین ماه: <b className="text-ink">{monthName(mine.best.month)}</b></>}
      </p>
      <p className="text-xs text-faint">فقط شما و مدیرانتان این را می‌بینید.</p>
    </div>
  );
};

const UnitRow: React.FC<{ unit: UnitLine; sales: SalesSummary; single: boolean }> = ({ unit, sales, single }) => (
  <li className="space-y-1">
    {single ? (
      <Big percent={unit.month.percent} chip={<PaceChip of={unit.month} />}>از تارگت {monthName(sales.month)}، {unit.name}</Big>
    ) : (
      <div className="flex items-center gap-2 text-xs">
        <span className="flex-1 min-w-0 truncate font-bold text-ink">{unit.name}</span>
        <span className="font-black text-ink">{percentText(unit.month.percent)}</span>
        <PaceChip of={unit.month} />
      </div>
    )}
    <TargetBar of={unit.month} label={`تارگت ${monthName(sales.month)}، ${unit.name}`} thin={!single} />
    {unit.amounts && (
      <p className="text-xs text-muted leading-relaxed">
        <LeftText of={unit.amounts} days={sales.days} currency={sales.currency} />
        {unit.today !== null && unit.today > 0 && <>؛ امروز تا الان <b className="text-ink">{salesAmount(unit.today, sales.currency)}</b></>}
      </p>
    )}
  </li>
);

/** The units on someone's card: their own, or every unit for whoever sees them all and has none. */
export const cardUnits = (sales: SalesSummary) => {
  const own = sales.units.filter((u) => u.mine);
  return own.length ? own : sales.units.filter((u) => u.open);
};

/** «تارگت واحد»: what is left of the month for the unit, and for each working day. */
export const UnitTargetBody: React.FC<{ sales: SalesSummary }> = ({ sales }) => {
  const units = cardUnits(sales);
  return (
    <ul className="space-y-3">
      {units.slice(0, 4).map((u) => <UnitRow key={u.code} unit={u} sales={sales} single={units.length === 1} />)}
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
  const { last } = sales.company;
  if (!last || sales.days.passed >= 3) return null;
  return <p className="px-3 py-2 rounded-xl bg-surface text-xs text-ink-soft"><b>{monthName(last.month)}</b> با {percentText(last.percent)} بسته شد. ممنون از همه.</p>;
};
