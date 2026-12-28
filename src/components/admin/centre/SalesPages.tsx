import React, { useEffect, useState } from 'react';
import { CheckCircle2, RefreshCw, TriangleAlert } from 'lucide-react';
import toast from 'react-hot-toast';
import type { SalesStatus } from '../../../../shared/sales';
import { usePortal } from '../../../context/PortalContext';
import { api, errorMessage } from '../../../lib/api';
import { formatDateTime, toPersianDigits } from '../../../lib/jalali';
import { secondaryButtonClass } from '../../common/Modal';
import { SkeletonRows } from '../../common/Placeholder';
import { PeoplePicker } from '../../recruitment/parts';
import { Card, FieldCards, SettingNote } from './parts';
import { useSetting } from './store';

const fa = toPersianDigits;

/** Who runs each sales unit; the units themselves come from the views. */
const UnitManagers: React.FC<{ units: SalesStatus['units'] }> = ({ units }) => {
  const { value, set } = useSetting<Record<string, string[]>>('sales.managers');
  // A unit the views no longer name keeps its managers until someone takes them off.
  const gone = Object.keys(value).filter((code) => !units.some((u) => u.code === code)).map((code) => ({ code, name: code, people: 0 }));
  return (
    <Card id="settings-sales.managers" title="مدیر هر واحد فروش" hint="مدیر واحد تارگت و فروش هر نفر همان واحد را می‌بیند. مدیر هر همکار (مدیر مستقیم، و اگر تعیین نشده باشد مسئول واحدش) بدون این فهرست هم عدد او را می‌بیند.">
      {units.length + gone.length === 0 ? (
        <p className="text-xs text-muted">واحدهای فروش پس از اولین خواندن از راهکاران اینجا می‌آیند.</p>
      ) : (
        <ul className="space-y-4">
          {[...units, ...gone].map((u) => (
            <li key={u.code} className="space-y-1.5">
              <label htmlFor={`sales-unit-${u.code}`} className="block text-xs font-bold text-ink">
                {u.name} <span className="font-normal text-muted">{gone.some((g) => g.code === u.code) ? 'دیگر در راهکاران نیست' : `${fa(u.people)} نفر`}</span>
              </label>
              <PeoplePicker
                id={`sales-unit-${u.code}`}
                value={value[u.code] ?? []}
                onChange={(ids) => {
                  const { [u.code]: _, ...rest } = value;
                  set(ids.length ? { ...rest, [u.code]: ids } : rest);
                }}
                max={20}
                label={`مدیر ${u.name}`}
              />
            </li>
          ))}
        </ul>
      )}
      <SettingNote settingKey="sales.managers" />
    </Card>
  );
};

const COUNTS: Record<string, string> = { units: 'واحد', targets: 'تارگت', days: 'ردیف فروش', members: 'عضویت', skipped: 'ردیف خوانده‌نشده' };

/** «تارگت فروش»: whether the views answer, who runs each unit, and what everyone sees. */
export const SalesSettingsPage: React.FC = () => {
  const { setActiveTab } = usePortal();
  const [status, setStatus] = useState<SalesStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () =>
    api
      .get<SalesStatus>('/api/sales/status')
      .then((s) => {
        setStatus(s);
        setError(null);
      })
      .catch((err) => setError(errorMessage(err)));
  useEffect(() => void load(), []);

  const sync = async () => {
    setBusy(true);
    try {
      setStatus(await api.post<SalesStatus>('/api/sales/sync', {}));
      toast.success('تارگت و فروش دوباره خوانده شد');
    } catch (err) {
      toast.error(errorMessage(err));
      await load();
    } finally {
      setBusy(false);
    }
  };

  const ready = Boolean(status?.views.length);
  return (
    <>
      <Card
        title="ویوهای راهکاران"
        hint={
          !status
            ? undefined
            : ready
              ? `ویوها: ${status.views.join('، ')}. ${status.lastOkAt ? `آخرین خواندن درست: ${formatDateTime(status.lastOkAt)}` : 'هنوز هیچ خواندن درستی ثبت نشده است.'}`
              : 'ویوهای تارگت و فروش هنوز روی این سرور تنظیم نشده‌اند. وقتی در راهکاران ساخته شدند، نامشان در RAHKARAN_SALES_VIEWS فایل ‎.env می‌آید (راهنما: deploy/RAHKARAN.md).'
        }
        action={
          ready ? (
            <button type="button" onClick={() => void sync()} disabled={busy} className={secondaryButtonClass}>
              <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} /> خواندن دوباره
            </button>
          ) : status?.sampleShown ? (
            <button type="button" onClick={() => setActiveTab('sales')} className={secondaryButtonClass}>دیدن با عددهای نمونه</button>
          ) : undefined
        }
      >
        {error && <p role="alert" className="text-xs font-bold text-danger-700">{error}</p>}
        {!status && !error && <SkeletonRows rows={2} />}
        {status && status.runs.length > 0 && (
          <ul className="divide-y divide-line/70" aria-label="آخرین خواندن‌ها">
            {status.runs.map((r) => (
              <li key={r.at} className="py-2 flex items-start gap-2 text-xs">
                {r.ok ? <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" aria-label="درست" /> : <TriangleAlert className="w-4 h-4 shrink-0 text-danger-700" aria-label="خطا" />}
                <span className="min-w-0 flex-1">
                  <span className="block text-ink font-bold">{formatDateTime(r.at)}<span className="font-normal text-muted">{r.full ? '، کامل' : '، دو ماه اخیر'}{r.by ? `، ${r.by}` : '، خودکار'}</span></span>
                  <span className="block text-muted break-words" dir="auto">
                    {r.ok ? Object.entries(r.counts).filter(([k, n]) => COUNTS[k] && (n > 0 || k !== 'skipped')).map(([k, n]) => `${fa(n)} ${COUNTS[k]}`).join('، ') : r.error}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {status && <UnitManagers units={status.units} />}
      {status && status.unknownPeople.length > 0 && (
        <Card title="فروشندگانی که در پرتال پیدا نشدند" hint="عددشان در واحد و شرکت حساب می‌شود، ولی خودشان کارت «تارگت من» ندارند. از «همکاران و راهکاران» وصلشان کنید.">
          <p className="text-xs text-ink-soft leading-relaxed">{status.unknownPeople.map((p) => p.name).join('، ')}</p>
        </Card>
      )}
      <FieldCards page="sales" />
    </>
  );
};
