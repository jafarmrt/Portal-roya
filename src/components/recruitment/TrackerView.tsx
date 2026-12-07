import React from 'react';
import { BarChart3, Download } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { EmptyState } from '../common/Placeholder';
import { secondaryButtonClass } from '../common/Modal';
import { downloadCsv } from '../../lib/download';
import { toJalali, toPersianDigits } from '../../lib/jalali';
import { type TrackerRow, type TrackerTotals, useTracker } from './hiringStore';

// «وضعیت جذب»: the F-HR-024 workbook, built from the data instead of typed in. A unit head sees their
// own units; HR and the approvers see every post. The Excel copy has the workbook's columns.

const COLUMNS: { key: keyof TrackerTotals; label: string }[] = [
  { key: 'received', label: 'تعداد رزومهٔ دریافتی' },
  { key: 'sentToManager', label: 'ارسال برای مدیر' },
  { key: 'contacted', label: 'تماس اولیه' },
  { key: 'firstInterview', label: 'مصاحبهٔ اولیه' },
  { key: 'secondInterview', label: 'مصاحبهٔ ثانویه' },
];

const hireStatus = (r: TrackerRow) => (r.status === 'closed' ? `بسته شد (${toPersianDigits(r.hired)} نفر)` : `${toPersianDigits(r.hired)} از ${toPersianDigits(r.headcount)} نفر`);
const sources = (r: TrackerRow) => r.sources.map((s) => `${s.name} (${toPersianDigits(s.count)})`).join('، ');

function exportCsv(rows: TrackerRow[]) {
  downloadCsv(`F-HR-024-${toJalali(new Date()).replace(/\//g, '-')}.csv`, [
    ['تیم', 'شمارهٔ درخواست', 'پست', 'منبع', ...COLUMNS.map((c) => c.label), 'وضعیت استخدام', 'تاریخ باز شدن پست', 'مصاحبه‌کننده', 'تاریخ استخدام جدید'],
    ...rows.map((r) => [
      r.department,
      r.number,
      r.jobTitle,
      r.sources.map((s) => `${s.name} (${s.count})`).join('، '),
      ...COLUMNS.map((c) => String(r[c.key])),
      r.status === 'closed' ? `بسته شد (${r.hired})` : `${r.hired} از ${r.headcount}`,
      r.openedOn,
      r.interviewers.join('، '),
      r.hireDates.join('، '),
    ]),
  ]);
}

export const TrackerView: React.FC = () => {
  const { setActiveTab } = usePortal();
  const { data, error } = useTracker(true);
  if (!data) return <p className="text-sm text-muted text-center py-10" role="status">{error ? 'وضعیت جذب دریافت نشد.' : 'در حال دریافت…'}</p>;
  if (data.rows.length === 0) return <EmptyState icon={<BarChart3 />} title="هنوز پست بازی نیست." hint="هر درخواست نیرو که همهٔ تأییدها را بگیرد، اینجا با آمار متقاضیانش می‌آید." />;
  const departments = [...new Set(data.rows.map((r) => r.department))];
  return (
    <div className="space-y-4" role="tabpanel">
      <div className="flex flex-wrap items-center gap-2">
        <dl className="flex flex-wrap gap-2 text-xs">
          {[...COLUMNS, { key: 'hired' as const, label: 'استخدام' }].map((c) => (
            <div key={c.key} className="px-3 py-2 rounded-xl bg-white border border-line">
              <dt className="text-muted">{c.label}</dt>
              <dd className="text-base font-black text-ink">{toPersianDigits(data.totals[c.key])}</dd>
            </div>
          ))}
        </dl>
        <span className="flex-1" />
        <button type="button" onClick={() => exportCsv(data.rows)} className={secondaryButtonClass}>
          <Download className="w-4 h-4" /> خروجی Excel
        </button>
      </div>
      {departments.map((d) => (
        <section key={d} className="bg-white rounded-2xl border border-line overflow-x-auto">
          <h3 className="px-4 pt-3 text-sm font-black text-ink">تیم {d}</h3>
          <table className="w-full text-xs mt-2">
            <thead>
              <tr className="text-right text-muted border-b border-line">
                <th className="px-3 py-2 font-bold">پست</th>
                <th className="px-3 py-2 font-bold">منبع</th>
                {COLUMNS.map((c) => (
                  <th key={c.key} className="px-3 py-2 font-bold whitespace-nowrap">{c.label}</th>
                ))}
                <th className="px-3 py-2 font-bold">وضعیت استخدام</th>
                <th className="px-3 py-2 font-bold whitespace-nowrap">باز شدن پست</th>
                <th className="px-3 py-2 font-bold">مصاحبه‌کننده</th>
                <th className="px-3 py-2 font-bold whitespace-nowrap">تاریخ استخدام</th>
              </tr>
            </thead>
            <tbody>
              {data.rows
                .filter((r) => r.department === d)
                .map((r) => (
                  <tr key={r.id} className="border-b border-line last:border-0 align-top">
                    <td className="px-3 py-2">
                      <button type="button" onClick={() => setActiveTab('recruitment', r.id)} className="font-bold text-ink hover:underline text-right">
                        {r.jobTitle}
                      </button>
                      <span className="block text-faint">{toPersianDigits(r.number)}</span>
                    </td>
                    <td className="px-3 py-2 text-ink-soft">{sources(r) || '—'}</td>
                    {COLUMNS.map((c) => (
                      <td key={c.key} className="px-3 py-2 font-bold text-ink">{toPersianDigits(r[c.key])}</td>
                    ))}
                    <td className="px-3 py-2 whitespace-nowrap">{hireStatus(r)}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{toPersianDigits(r.openedOn)}</td>
                    <td className="px-3 py-2 text-ink-soft">{r.interviewers.join('، ') || '—'}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{r.hireDates.map((x) => toPersianDigits(x)).join('، ') || '—'}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  );
};
