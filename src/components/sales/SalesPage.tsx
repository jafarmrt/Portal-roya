import React, { useEffect, useState } from 'react';
import { ArrowRight, ChevronLeft, ExternalLink, Settings2, Target } from 'lucide-react';
import { type Currency, type MonthFigures, monthName, type PersonLine, percentText, salesAmount, type SalesPageData, type SalesSummary, type UnitDetail, type UnitLine } from '../../../shared/sales';
import { usePortal } from '../../context/PortalContext';
import { api, errorMessage } from '../../lib/api';
import { featureInPreview } from '../../lib/features';
import { toPersianDigits } from '../../lib/jalali';
import { secondaryButtonClass } from '../common/Modal';
import { PageHeader } from '../common/PageHeader';
import { EmptyState, SkeletonRows } from '../common/Placeholder';
import { LastMonthLine, Moments, MyTargetBody, YearPathBody } from './bodies';
import { Freshness, LeftText, MonthBars, PaceChip, SampleTag, TargetBar } from './parts';
import { useSales } from './salesStore';

const fa = toPersianDigits;

const Panel: React.FC<{ title: string; note?: string; action?: React.ReactNode; className?: string; children: React.ReactNode }> = ({ title, note, action, className = '', children }) => (
  <section aria-label={title} className={`bg-white p-4 sm:p-5 rounded-3xl border border-line/70 shadow-card space-y-3 min-w-0 ${className}`}>
    <div className="flex items-start gap-2">
      <div className="flex-1 min-w-0">
        <h2 className="text-sm font-black text-ink">{title}</h2>
        {note && <p className="text-xs text-muted leading-relaxed mt-0.5">{note}</p>}
      </div>
      {action}
    </div>
    {children}
  </section>
);

const th = 'px-3 py-2 text-start text-xs font-bold text-muted whitespace-nowrap';
const td = 'px-3 py-2.5 text-xs text-ink whitespace-nowrap';

/** The months in numbers, for whoever wants them exactly or does not see the bars. */
const MonthTable: React.FC<{ months: MonthFigures[]; currency: Currency }> = ({ months, currency }) => (
  <details className="text-xs">
    <summary className="tap-area cursor-pointer font-bold text-brand-strong">عدد هر ماه</summary>
    <div className="overflow-x-auto mt-2">
      <table className="w-full">
        <thead><tr className="border-b border-line"><th className={th}>ماه</th><th className={th}>تارگت</th><th className={th}>فروش</th><th className={th}>درصد</th></tr></thead>
        <tbody>
          {months.map((m) => (
            <tr key={m.month} className="border-b border-line/60 last:border-0">
              <td className={`${td} font-bold`}>{monthName(m.month)}</td>
              <td className={td}>{m.target ? salesAmount(m.target, currency) : '-'}</td>
              <td className={td}>{m.achieved ? salesAmount(m.achieved, currency) : '-'}</td>
              <td className={td}>{m.target ? percentText(Math.floor((m.achieved / m.target) * 100)) : '-'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </details>
);

const UnitItem: React.FC<{ unit: UnitLine; sales: SalesSummary; open: () => void }> = ({ unit, sales, open }) => {
  const body = (
    <>
      <span className="flex flex-wrap items-center gap-2">
        <span className="flex-1 min-w-32 text-sm font-bold text-ink text-start">{unit.name}{unit.mine && <span className="ms-2 px-2 py-0.5 rounded-full bg-surface-strong text-xs text-ink-soft">واحد من</span>}</span>
        <span className="text-sm font-black text-ink">{percentText(unit.month.percent)}</span>
        <PaceChip of={unit.month} />
        {unit.open && <ChevronLeft className="w-4 h-4 text-faint" />}
      </span>
      <TargetBar of={unit.month} label={`تارگت ${monthName(sales.month)}، ${unit.name}`} />
      {unit.amounts && (
        <span className="block text-xs text-muted leading-relaxed text-start">
          {salesAmount(unit.amounts.achieved, sales.currency)} از {salesAmount(unit.amounts.target, sales.currency)}؛ <LeftText of={unit.amounts} days={sales.days} currency={sales.currency} />
          {unit.today !== null && unit.today > 0 && <>؛ امروز {salesAmount(unit.today, sales.currency)}</>}
        </span>
      )}
    </>
  );
  const box = 'block w-full p-3 sm:p-4 rounded-2xl bg-surface-soft border border-line space-y-1';
  return <li>{unit.open ? <button type="button" onClick={open} className={`${box} hover:border-brand transition-colors`}>{body}</button> : <div className={box}>{body}</div>}</li>;
};

/** People by name, a card each on a phone and a table on a computer. */
const People: React.FC<{ people: PersonLine[]; sales: SalesSummary }> = ({ people, sales }) => {
  const money = (n: number) => salesAmount(n, sales.currency);
  return (
    <>
      <ul className="sm:hidden space-y-2">
        {people.map((p) => (
          <li key={p.partyId} className="p-3 rounded-2xl bg-surface-soft border border-line space-y-1">
            <p className="flex items-center gap-2 text-xs"><span className="flex-1 min-w-0 truncate font-bold text-ink">{p.name}</span><b className="text-ink">{percentText(p.month.percent)}</b><PaceChip of={p.month} /></p>
            <TargetBar of={p.month} label={`تارگت ${monthName(sales.month)}، ${p.name}`} thin />
            <p className="text-xs text-muted">{money(p.month.achieved)} از {money(p.month.target)}؛ از اول سال {money(p.year.achieved)}</p>
          </li>
        ))}
      </ul>
      <div className="hidden sm:block overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-b border-line">
              <th className={th}>همکار</th><th className={th}>تارگت {monthName(sales.month)}</th><th className={th}>فروش</th><th className={th}>مانده</th><th className={th}>درصد</th><th className={th}>وضعیت</th><th className={th}>از اول سال</th>
            </tr>
          </thead>
          <tbody>
            {people.map((p) => (
              <tr key={p.partyId} className="border-b border-line/60 last:border-0">
                <td className={`${td} font-bold`}>{p.name}</td>
                <td className={td}>{p.month.target ? money(p.month.target) : '-'}</td>
                <td className={td}>{money(p.month.achieved)}</td>
                <td className={td}>{p.month.target ? money(p.month.remaining) : '-'}</td>
                <td className={`${td} font-black`}>{p.month.percent === null ? '-' : percentText(p.month.percent)}</td>
                <td className={td}><PaceChip of={p.month} /></td>
                <td className={td}>{money(p.year.achieved)}{p.year.percent !== null && <span className="text-muted"> ({percentText(p.year.percent)})</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
};

function useAnswer<T>(path: string | null, version: string | null) {
  const [state, setState] = useState<{ path: string | null; data: T | null; error: string | null }>({ path: null, data: null, error: null });
  useEffect(() => {
    if (!path) return;
    let gone = false;
    api
      .get<T>(path)
      .then((data) => !gone && setState({ path, data, error: null }))
      .catch((err) => !gone && setState({ path, data: null, error: errorMessage(err) }));
    return () => {
      gone = true;
    };
  }, [path, version]);
  return state.path === path ? state : { data: null, error: null };
}

/** One sales unit with its people, for those who run it. */
const UnitPage: React.FC<{ code: string; sales: SalesSummary; back: () => void }> = ({ code, sales, back }) => {
  const { data: unit, error } = useAnswer<UnitDetail>(`/api/sales/units/${encodeURIComponent(code)}`, sales.updatedAt);
  return (
    <div className="space-y-4">
      <button type="button" onClick={back} className={secondaryButtonClass}><ArrowRight className="w-4 h-4" /> همهٔ واحدها</button>
      {error && <p role="alert" className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900">{error}</p>}
      {!unit && !error && <SkeletonRows rows={4} tall />}
      {unit && (
        <>
          <Panel title={unit.name} action={<PaceChip of={unit.month} />}>
            <p className="text-xs text-muted leading-relaxed"><b className="text-ink text-base">{percentText(unit.month.percent)}</b> تارگت {monthName(sales.month)}؛ <LeftText of={unit.month} days={sales.days} currency={sales.currency} /></p>
            <TargetBar of={unit.month} label={`تارگت ${monthName(sales.month)}، ${unit.name}`} />
            <p className="text-xs text-muted">از اول سال {salesAmount(unit.year.achieved, sales.currency)}{unit.year.percent !== null && `، ${percentText(unit.year.percent)} تارگت سال`}</p>
            <MonthBars months={unit.months} current={sales.month} currency={sales.currency} tall />
            <MonthTable months={unit.months} currency={sales.currency} />
          </Panel>
          <Panel title="همکاران این واحد" note="به ترتیب نام؛ پرتال کسی را رتبه‌بندی نمی‌کند.">
            {unit.people.length ? <People people={unit.people} sales={sales} /> : <p className="text-xs text-muted">در راهکاران کسی عضو این واحد نیست.</p>}
          </Panel>
        </>
      )}
    </div>
  );
};

/** «تارگت فروش»: the year's way, one's own target, the units and, for those who run them, their people. */
export const SalesPage: React.FC = () => {
  const { focusId, setActiveTab, can, appSettings } = usePortal();
  const { data: sales, loaded, stale } = useSales();
  const { data } = useAnswer<SalesPageData>(sales ? '/api/sales/page' : null, sales ? `${sales.updatedAt}|${sales.units.length}` : null);
  const settings = can('settings.manage');
  return (
    <div className="space-y-5">
      <PageHeader icon={<Target />} title="تارگت فروش" description="کجا هستیم، تا امروز باید کجا می‌بودیم و از امروز روزی چقدر لازم است.">
        {sales && <span className="self-center"><SampleTag sales={sales} /></span>}
        {featureInPreview(appSettings, 'salesTarget') && <span className="self-center px-2 py-0.5 text-xs font-bold bg-violet-100 text-violet-800 rounded-full">پیش‌نمایش</span>}
        {sales?.powerBiUrl && <a href={sales.powerBiUrl} target="_blank" rel="noreferrer" className={secondaryButtonClass}><ExternalLink className="w-4 h-4" /> جزئیات در Power BI</a>}
        {settings && <button type="button" onClick={() => setActiveTab('admin', 'sales')} className={secondaryButtonClass} aria-label="تنظیم «تارگت فروش»" title="تنظیم «تارگت فروش»"><Settings2 className="w-4 h-4" /></button>}
      </PageHeader>

      {!loaded ? (
        <SkeletonRows rows={4} tall />
      ) : !sales ? (
        <EmptyState
          icon={<Target />}
          title={stale ? 'عددهای تارگت کهنه‌اند' : 'هنوز عددی برای نمایش نیست'}
          hint={stale ? 'راهکاران مدتی است جواب نداده و عدد قدیمی نشان داده نمی‌شود. به ادمین پرتال خبر داده شده است.' : 'تارگت و فروش پس از وصل شدن به راهکاران اینجا می‌آید.'}
        />
      ) : focusId ? (
        <UnitPage key={focusId} code={focusId} sales={sales} back={() => setActiveTab('sales')} />
      ) : (
        <>
          <Moments sales={sales} />
          <LastMonthLine sales={sales} />
          <div className={`grid grid-cols-1 ${sales.mine ? 'lg:grid-cols-3' : ''} gap-4 items-start`}>
            <Panel title="مسیر سال" className="lg:col-span-2">
              <YearPathBody sales={sales} tall />
              <MonthTable months={sales.company.months} currency={sales.currency} />
            </Panel>
            {sales.mine && <Panel title="تارگت من"><MyTargetBody sales={sales} /></Panel>}
          </div>
          {sales.units.length > 0 && (
            <Panel title={`واحدهای فروش در ${monthName(sales.month)}`} note={`${fa(sales.days.left)} روز کاری مانده. خط روی هر نوار جایی است که تا امروز باید می‌بودیم.`}>
              <ul className="space-y-2">
                {sales.units.map((u) => <UnitItem key={u.code} unit={u} sales={sales} open={() => setActiveTab('sales', u.code)} />)}
              </ul>
            </Panel>
          )}
          {data && data.reports.length > 0 && (
            <Panel title="همکاران زیر نظر من" note="کسانی که در پرتال مدیر مستقیمشان هستید.">
              <People people={data.reports} sales={sales} />
            </Panel>
          )}
          <Freshness sales={sales} />
        </>
      )}
    </div>
  );
};
