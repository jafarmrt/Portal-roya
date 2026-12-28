import React, { useDeferredValue, useState } from 'react';
import { Banknote, ClipboardList, Plane } from 'lucide-react';
import { EmptyState } from '../common/Placeholder';
import { toPersianDigits } from '../../lib/jalali';
import { formatRial } from '../../../shared/hrServices';
import { type OpenPayment, type PaidPayment, usePayments } from './hrStore';

type OpenOne = (kind: 'list' | 'mission', id: string) => void;

const PAGE = 50;
const TASKS: Record<OpenPayment['task'], string> = { approve: 'منتظر تأیید', pay: 'منتظر پرداخت', settle: 'منتظر تسویه' };

/** «۵٬۰۰۰٬۰۰۰ ریال», or what the colleague gives back. */
const Amount: React.FC<{ value: number }> = ({ value }) => (
  <span className="text-sm font-black text-ink tabular-nums whitespace-nowrap">
    {formatRial(Math.abs(value))} <span className="text-xs font-normal text-muted">ریال{value < 0 ? ' برگشت از همکار' : ''}</span>
  </span>
);

const Row: React.FC<{ kind: 'list' | 'mission'; title: string; detail: string; amount: number; mine?: boolean; note: React.ReactNode; onOpen: () => void }> = ({ kind, title, detail, amount, mine, note, onOpen }) => (
  <li>
    <button type="button" onClick={onOpen} className={`w-full text-right px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-1 hover:bg-surface ${mine ? 'bg-amber-50/60' : ''}`}>
      <span className="text-muted">{kind === 'list' ? <ClipboardList className="w-4 h-4" /> : <Plane className="w-4 h-4" />}</span>
      <span className="text-sm font-black text-ink">{title}</span>
      <span className="text-xs text-muted">{detail}</span>
      <span className="flex-1" />
      <span className="text-xs text-ink-soft">{note}</span>
      <Amount value={amount} />
    </button>
  </li>
);

const Section: React.FC<{ title: string; count: number; children: React.ReactNode }> = ({ title, count, children }) => (
  <section className="space-y-2" aria-label={title}>
    <h3 className="text-base font-black text-ink">
      {title} <span className="text-sm text-muted font-bold">({toPersianDigits(count)})</span>
    </h3>
    {children}
  </section>
);
const listClass = 'divide-y divide-line border border-line rounded-2xl overflow-hidden bg-white';

const waited = (days: number) => (days > 0 ? `${toPersianDigits(days)} روز` : 'امروز');

const OpenRows: React.FC<{ rows: OpenPayment[]; open: OpenOne }> = ({ rows, open }) => (
  <ul className={listClass}>
    {rows.map((p) => (
      <Row
        key={p.id}
        {...p}
        mine={p.waitingOnMe}
        note={
          <>
            <b className={p.waitingOnMe ? 'text-amber-800' : ''}>{TASKS[p.task]}</b> · {!p.waitingOnMe && p.waitingOn.length > 0 && `نزد ${p.waitingOn.map((w) => w.name).join('، ')} · `}
            {waited(p.daysWaiting)}
          </>
        }
        onOpen={() => open(p.kind, p.id)}
      />
    ))}
  </ul>
);

const PaidRows: React.FC<{ rows: PaidPayment[]; open: OpenOne }> = ({ rows, open }) => (
  <ul className={listClass}>
    {rows.map((p) => (
      <Row
        key={p.key}
        kind={p.kind}
        title={p.title}
        detail={p.detail}
        amount={p.amount}
        note={
          <>
            {toPersianDigits(p.date)}
            {p.reference ? ` · سند ${toPersianDigits(p.reference)}` : ' · بدون شمارهٔ سند'}
          </>
        }
        onOpen={() => open(p.kind, p.id)}
      />
    ))}
  </ul>
);

/** «پرداخت‌ها»: the advance lists and the missions' money, in one list for finance. */
export const PaymentsView: React.FC<{ pool: React.ReactNode; open: OpenOne }> = ({ pool, open }) => {
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const { data, error } = usePayments(useDeferredValue(query.trim()), limit);
  if (!data) return <p className="text-sm text-muted text-center py-10" role="status">{error ? 'پرداخت‌ها دریافت نشد.' : 'در حال دریافت…'}</p>;
  const mine = data.open.filter((p) => p.waitingOnMe);
  const others = data.open.filter((p) => !p.waitingOnMe);
  return (
    <div className="space-y-6" role="tabpanel">
      <Section title="منتظر شما" count={mine.length}>
        {mine.length > 0 ? <OpenRows rows={mine} open={open} /> : <EmptyState icon={<Banknote />} title="پرداختی منتظر شما نیست." compact />}
      </Section>
      {pool}
      {others.length > 0 && (
        <Section title="در راه، نزد دیگران" count={others.length}>
          <OpenRows rows={others} open={open} />
        </Section>
      )}
      <Section title="پرداخت‌شده" count={data.paidCount}>
        <input
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setLimit(PAGE);
          }}
          placeholder="نام، تاریخ یا شمارهٔ سند…"
          aria-label="جست‌وجو در پرداخت‌شده‌ها"
          className="w-full sm:max-w-72 px-3 py-1.5 rounded-xl border border-line-strong text-sm bg-white"
        />
        {data.paid.length > 0 ? <PaidRows rows={data.paid} open={open} /> : <EmptyState icon={<Banknote />} title={query.trim() ? 'پرداختی با این مشخصات نیست.' : 'هنوز پرداختی ثبت نشده است.'} compact />}
        {data.paidCount > data.paid.length && (
          <button type="button" onClick={() => setLimit(limit + PAGE)} className="text-xs font-bold text-red-800 hover:underline">
            پرداخت‌های قدیمی‌تر ({toPersianDigits(data.paidCount - data.paid.length)})
          </button>
        )}
      </Section>
    </div>
  );
};
