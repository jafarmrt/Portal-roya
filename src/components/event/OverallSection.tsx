import React, { useId, useState } from 'react';
import { Trophy } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { inputClass, labelClass, primaryButtonClass } from '../common/Modal';
import { PersonAvatar, api, useEventAction } from './eventUi';
import { OVERALL_FIELDS, type EventOverall, type OverallRow } from '../../../shared/specialEvents';
import { toLatinDigits, toPersianDigits } from '../../lib/jalali';
import type { EventView } from './types';

// «برندگان همگانی شب»: the quiz, predicting the winners and «این بچه کیه؟» added up into one table.

/** Where a total came from, in a few words. */
export const overallParts = (row: OverallRow) =>
  [
    row.quiz > 0 && `مسابقهٔ همه ${toPersianDigits(row.quiz)}`,
    row.predictions > 0 && `پیش‌بینی ${toPersianDigits(row.predictions)}`,
    row.kid > 0 && `این بچه کیه ${toPersianDigits(row.kid)}`,
  ]
    .filter(Boolean)
    .join(' · ');

const Table: React.FC<{ view: EventView; rows: OverallRow[]; winners: number }> = ({ view, rows, winners }) => {
  const { currentUser } = usePortal();
  return (
    <ol className="space-y-1">
      {rows.map((r) => (
        <li key={r.employeeId} className={`flex items-center gap-2 text-xs rounded-xl px-2 py-1 ${r.employeeId === currentUser?.id ? 'bg-amber-50' : ''}`}>
          <span className={`w-5 text-center font-black tabular-nums ${r.rank <= winners ? 'text-amber-600' : 'text-muted'}`}>{toPersianDigits(r.rank)}</span>
          <PersonAvatar person={view.people[r.employeeId]} className="w-6 h-6 rounded-full text-[10px]" />
          <span className="flex-1 min-w-0">
            <span className="block truncate font-bold text-ink">{view.people[r.employeeId]?.name ?? 'همکار'}</span>
            <span className="block truncate text-[10px] text-muted">{overallParts(r)}</span>
          </span>
          <span className="text-muted tabular-nums">{toPersianDigits(r.points)}</span>
        </li>
      ))}
    </ol>
  );
};

/** On everyone's page on the night and after it: the winners so far, and one's own total and place. */
export const OverallCard: React.FC<{ view: EventView }> = ({ view }) => {
  const { settings, leaders, me } = view.overall;
  const phase = view.event.phase;
  if ((phase !== 'live' && phase !== 'memories') || leaders.length === 0) return null;
  const winners = leaders.filter((r) => r.rank <= settings.winners);
  return (
    <section className="bg-white border border-amber-200 rounded-3xl p-4 space-y-2" aria-label="برندگان همگانی شب">
      <h2 className="text-sm font-black text-ink flex items-center gap-1.5">
        <Trophy className="w-4 h-4 text-amber-600" aria-hidden /> برندگان همگانی شب
        <span className="ms-auto text-[11px] font-bold text-muted">{phase === 'live' ? 'تا این لحظه' : 'نتیجهٔ نهایی'}</span>
      </h2>
      <p className="text-[11px] text-muted">جمع امتیاز مسابقهٔ همه، پیش‌بینی برنده و «این بچه کیه؟»؛ {toPersianDigits(settings.winners)} نفر اول برنده‌اند.</p>
      <Table view={view} rows={winners} winners={settings.winners} />
      {me && me.rank > settings.winners && (
        <p className="text-xs text-ink bg-surface rounded-xl px-3 py-2">
          شما: {toPersianDigits(me.points)} امتیاز، رتبهٔ {toPersianDigits(me.rank)} <span className="text-muted">({overallParts(me)})</span>
        </p>
      )}
    </section>
  );
};

/**
 * At the organizers' desk: how many win, and what a right prediction or guess is worth beside the quiz's
 * points (remounted when they change, so the boxes show what is saved); with the table as it stands.
 */
export const OverallSettings: React.FC<{ view: EventView }> = ({ view }) => {
  const run = useEventAction();
  const id = useId();
  const { settings, leaders } = view.overall;
  const [values, setValues] = useState(() => Object.fromEntries(OVERALL_FIELDS.map((f) => [f.key, toPersianDigits(settings[f.key])])) as Record<keyof EventOverall, string>);
  const [problem, setProblem] = useState('');
  const numbers = Object.fromEntries(
    OVERALL_FIELDS.map((f) => {
      const text = toLatinDigits(values[f.key]).trim();
      return [f.key, /^\d{1,4}$/.test(text) ? Number(text) : NaN];
    }),
  ) as Record<keyof EventOverall, number>;
  const changed = OVERALL_FIELDS.some((f) => numbers[f.key] !== settings[f.key]);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const wrong = OVERALL_FIELDS.find((f) => !(numbers[f.key] >= f.min && numbers[f.key] <= f.max));
    if (wrong) {
      setProblem(`«${wrong.label}» باید عددی از ${toPersianDigits(wrong.min)} تا ${toPersianDigits(wrong.max)} باشد.`);
      return;
    }
    setProblem('');
    await run(() => api.put(`/api/special_events/${view.event.id}/overall`, numbers), 'برندگان همگانی تنظیم شد.');
  };
  return (
    <section className="bg-white border border-line rounded-3xl p-4 sm:p-5" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="text-sm font-black text-ink flex items-center gap-1.5">
        <Trophy className="w-4 h-4 text-amber-600" aria-hidden /> برندگان همگانی شب
      </h2>
      <p className="text-[11px] text-muted mt-1">
        امتیاز مسابقهٔ همه (هر جواب درست ۵۰۰ تا ۱۰۰۰ بسته به سرعت) با پیش‌بینی‌های درست و حدس‌های درست «این بچه کیه؟» جمع می‌شود. گردونه شمرده نمی‌شود. با امتیاز برابر، کسی که جواب درست بیشتری داده بالاتر است. برگزارکنندگان در این جدول نیستند. برنده‌ها را شب برنامه با صحنهٔ «برندگان همگانی» روی صفحهٔ بزرگ نشان دهید.
      </p>
      <form onSubmit={save} className="mt-3 space-y-2">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {OVERALL_FIELDS.map((f) => (
            <div key={f.key}>
              <label htmlFor={`${id}-${f.key}`} className={labelClass}>
                {f.label}
              </label>
              <div className="flex items-center gap-2">
                <input
                  id={`${id}-${f.key}`}
                  value={values[f.key]}
                  onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
                  inputMode="numeric"
                  maxLength={4}
                  className={`${inputClass.replace('w-full', 'w-24')} text-center tabular-nums`}
                />
                <span className="text-xs text-muted">{f.unit}</span>
              </div>
            </div>
          ))}
        </div>
        {problem && (
          <p role="alert" className="text-xs font-bold text-red-700">
            {problem}
          </p>
        )}
        <button type="submit" disabled={!changed} className={primaryButtonClass}>
          ذخیره
        </button>
      </form>
      <div className="mt-3">
        <p className="text-xs font-black text-ink mb-1">جدول تا این لحظه</p>
        {leaders.length === 0 ? <p className="text-[11px] text-muted">هنوز کسی امتیازی نگرفته است.</p> : <Table view={view} rows={leaders} winners={settings.winners} />}
      </div>
    </section>
  );
};
