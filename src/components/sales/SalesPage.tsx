import React, { useEffect, useState } from 'react';
import { ArrowRight, ChevronLeft, ExternalLink, Settings2, Target } from 'lucide-react';
import { type By, type Currency, type Measure, MEASURE_LABELS, measuresOf, type MonthFigures, monthName, type PersonLine, percentText, salesFigure, type SalesPageData, type SalesSummary, type UnitDetail, type UnitLine } from '../../../shared/sales';
import { usePortal } from '../../context/PortalContext';
import { api, errorMessage } from '../../lib/api';
import { featureInPreview } from '../../lib/features';
import { toPersianDigits } from '../../lib/jalali';
import { secondaryButtonClass } from '../common/Modal';
import { PageHeader } from '../common/PageHeader';
import { EmptyState, SkeletonRows } from '../common/Placeholder';
import { Big, LastMonthLine, Moments, MyTargetBody, targetWord, UnitMonth, YearPathBody } from './bodies';
import { Freshness, LeftText, MeasureSwitch, MonthBars, PaceChip, SampleTag, TargetBar } from './parts';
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

/** The months in numbers, by both targets, for whoever wants them exactly or does not see the bars. */
const MonthTable: React.FC<{ months: By<MonthFigures[]>; main: Measure; currency: Currency }> = ({ months, main, currency }) => {
  const measures = measuresOf(months, main);
  if (measures.length === 0) return null;
  const named = (text: string, m: Measure) => (measures.length > 1 ? `${text} ${MEASURE_LABELS[m]}` : text);
  return (
    <details className="text-xs">
      <summary className="tap-area cursor-pointer font-bold text-brand-strong">عدد هر ماه</summary>
      <div className="overflow-x-auto mt-2">
        <table className="w-full">
          <thead>
            <tr className="border-b border-line">
              <th className={th}>ماه</th>
              {measures.map((m) => <React.Fragment key={m}><th className={th}>{named('تارگت', m)}</th><th className={th}>{named('فروش', m)}</th><th className={th}>درصد</th></React.Fragment>)}
            </tr>
          </thead>
          <tbody>
            {months[measures[0]]!.map(({ month }, i) => (
              <tr key={month} className="border-b border-line/60 last:border-0">
                <td className={`${td} font-bold`}>{monthName(month)}</td>
                {measures.map((m) => {
                  const { target, achieved } = months[m]![i];
                  return (
                    <React.Fragment key={m}>
                      <td className={td}>{target ? salesFigure(target, m, currency) : '-'}</td>
                      <td className={td}>{achieved ? salesFigure(achieved, m, currency) : '-'}</td>
                      <td className={td}>{target ? percentText(Math.floor((achieved / target) * 100)) : '-'}</td>
                    </React.Fragment>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
};

const UnitItem: React.FC<{ unit: UnitLine; sales: SalesSummary; open: () => void }> = ({ unit, sales, open }) => {
  const body = (
    <>
      <span className="flex items-center gap-2">
        <span className="flex-1 min-w-0 text-sm font-bold text-ink text-start">{unit.name}{unit.mine && <span className="ms-2 px-2 py-0.5 rounded-full bg-surface-strong text-xs text-ink-soft">واحد من</span>}</span>
        {unit.open && <ChevronLeft className="w-4 h-4 text-faint" />}
      </span>
      <UnitMonth unit={unit} sales={sales} />
    </>
  );
  const box = 'block w-full p-3 sm:p-4 rounded-2xl bg-surface-soft border border-line space-y-2 text-start';
  return <li>{unit.open ? <button type="button" onClick={open} className={`${box} hover:border-brand transition-colors`}>{body}</button> : <div className={box}>{body}</div>}</li>;
};

/** People by name, a card each on a phone and a table on a computer; each target is a line of its own. */
const People: React.FC<{ people: PersonLine[]; sales: SalesSummary }> = ({ people, sales }) => {
  const { currency, main, month } = sales;
  // The same lines for everyone, so the table stays readable where someone has only one of the two.
  const measures = measuresOf(Object.fromEntries(people.flatMap((p) => measuresOf(p.year, main).map((m) => [m, true]))), main);
  return (
    <>
      <ul className="sm:hidden space-y-2">
        {people.map((p) => (
          <li key={p.partyId} className="p-3 rounded-2xl bg-surface-soft border border-line space-y-2">
            <p className="text-xs font-bold text-ink truncate">{p.name}</p>
            {measuresOf(p.year, main).map((m) => {
              const [of, year] = [p.month[m]!, p.year[m]!];
              return (
                <div key={m} className="space-y-1">
                  <p className="flex items-center gap-2 text-xs"><span className="flex-1 min-w-0 text-muted">{targetWord(m, measures)}</span><b className="text-ink">{percentText(of.percent)}</b><PaceChip of={of} /></p>
                  <TargetBar of={of} label={`${targetWord(m, measures)} ${monthName(month)}، ${p.name}`} thin />
                  <p className="text-xs text-muted">{salesFigure(of.achieved, m, currency)}{of.target > 0 && ` از ${salesFigure(of.target, m, currency)}`}؛ از اول سال {salesFigure(year.achieved, m, currency)}</p>
                </div>
              );
            })}
          </li>
        ))}
      </ul>
      <div className="hidden sm:block overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-b border-line">
              <th className={th}>همکار</th>
              {measures.length > 1 && <th className={th}>نوع</th>}
              <th className={th}>تارگت {monthName(month)}</th><th className={th}>فروش</th><th className={th}>مانده</th><th className={th}>درصد</th><th className={th}>وضعیت</th><th className={th}>از اول سال</th>
            </tr>
          </thead>
          <tbody>
            {people.map((p) =>
              measures.map((m, i) => {
                const [of, year] = [p.month[m], p.year[m]];
                return (
                  <tr key={`${p.partyId}-${m}`} className={i === measures.length - 1 ? 'border-b border-line/60 last:border-0' : ''}>
                    {i === 0 && <th scope="rowgroup" rowSpan={measures.length} className={`${td} font-bold text-start align-top`}>{p.name}</th>}
                    {measures.length > 1 && <td className={`${td} text-muted`}>{MEASURE_LABELS[m]}</td>}
                    <td className={td}>{of?.target ? salesFigure(of.target, m, currency) : '-'}</td>
                    <td className={td}>{of ? salesFigure(of.achieved, m, currency) : '-'}</td>
                    <td className={td}>{of?.target ? salesFigure(of.remaining, m, currency) : '-'}</td>
                    <td className={`${td} font-black`}>{of && of.percent !== null ? percentText(of.percent) : '-'}</td>
                    <td className={td}>{of && <PaceChip of={of} />}</td>
                    <td className={td}>{year ? salesFigure(year.achieved, m, currency) : '-'}{year && year.percent !== null && <span className="text-muted"> ({percentText(year.percent)})</span>}</td>
                  </tr>
                );
              }),
            )}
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
  const [picked, setPicked] = useState<Measure>(sales.main);
  const measures = unit ? measuresOf(unit.months, sales.main) : [];
  const bars = measures.includes(picked) ? picked : measures[0];
  return (
    <div className="space-y-4">
      <button type="button" onClick={back} className={secondaryButtonClass}><ArrowRight className="w-4 h-4" /> همهٔ واحدها</button>
      {error && <p role="alert" className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900">{error}</p>}
      {!unit && !error && <SkeletonRows rows={4} tall />}
      {unit && (
        <>
          <Panel title={unit.name} action={<MeasureSwitch measures={measures} value={bars} onChange={setPicked} />}>
            {measures.map((m) => {
              const [of, year] = [unit.month[m]!, unit.year[m]!];
              return (
                <div key={m}>
                  <Big of={of}>از {targetWord(m, measures)} {monthName(sales.month)}</Big>
                  <TargetBar of={of} label={`${targetWord(m, measures)} ${monthName(sales.month)}، ${unit.name}`} />
                  <p className="text-xs text-muted leading-relaxed">
                    <LeftText of={of} days={sales.days} measure={m} currency={sales.currency} />؛ از اول سال {salesFigure(year.achieved, m, sales.currency)}{year.percent !== null && `، ${percentText(year.percent)} تارگت سال`}
                  </p>
                </div>
              );
            })}
            {bars && <MonthBars months={unit.months[bars]!} current={sales.month} measure={bars} currency={sales.currency} tall named={measures.length > 1} />}
            <MonthTable months={unit.months} main={sales.main} currency={sales.currency} />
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
  const [picked, setPicked] = useState<Measure | null>(null);
  const settings = can('settings.manage');
  const measures = sales ? measuresOf(sales.company, sales.main) : [];
  const bars = picked && measures.includes(picked) ? picked : measures[0];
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
            <Panel title="مسیر سال" className="lg:col-span-2" action={<MeasureSwitch measures={measures} value={bars} onChange={setPicked} />}>
              <YearPathBody sales={sales} tall measure={bars} />
              <MonthTable months={Object.fromEntries(measures.map((m) => [m, sales.company[m]!.months]))} main={sales.main} currency={sales.currency} />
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
            <Panel title="همکاران زیر نظر من" note="کسانی که مدیرشان شمایید: مدیر مستقیم، و اگر تعیین نشده باشد مسئول واحد.">
              <People people={data.reports} sales={sales} />
            </Panel>
          )}
          <Freshness sales={sales} />
        </>
      )}
    </div>
  );
};
