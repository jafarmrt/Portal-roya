import React, { useEffect, useState } from 'react';
import { CheckCircle2, CircleDashed, Link2, PlugZap, PowerOff, TriangleAlert } from 'lucide-react';
import toast from 'react-hot-toast';
import { usePortal } from '../../../context/PortalContext';
import { api, errorMessage } from '../../../lib/api';
import { formatDateTime } from '../../../lib/jalali';
import type { ExternalSystem } from '../../../types';
import { RahkaranModal, useRahkaranStatus } from '../../colleagues/RahkaranModal';
import { secondaryButtonClass } from '../../common/Modal';
import { SkeletonRows } from '../../common/Placeholder';
import { SystemsEditor } from '../../systems/SystemsEditor';
import { Card, FieldCards, SettingNote } from './parts';
import { useSetting } from './store';

type State = 'ok' | 'error' | 'unknown' | 'off';
interface Connection {
  id: string;
  label: string;
  use: string;
  state: State;
  target: string;
  setup: string;
  lastOkAt: string | null;
  lastErrorAt: string | null;
  lastError: string;
}

const STATES: Record<State, { label: string; tone: string; icon: React.ReactNode }> = {
  ok: { label: 'وصل است', tone: 'bg-emerald-100 text-emerald-900', icon: <CheckCircle2 className="w-3.5 h-3.5" /> },
  error: { label: 'خطا', tone: 'bg-danger-100 text-danger-800', icon: <TriangleAlert className="w-3.5 h-3.5" /> },
  unknown: { label: 'هنوز آزمایش نشده', tone: 'bg-amber-100 text-amber-900', icon: <CircleDashed className="w-3.5 h-3.5" /> },
  off: { label: 'تنظیم نشده', tone: 'bg-surface-strong text-muted', icon: <PowerOff className="w-3.5 h-3.5" /> },
};

/** «وضعیت اتصال‌ها»: every service the portal talks to, when it last answered, and a button that tries it now. */
export const ConnectionsPage: React.FC<{ onChecked: () => void }> = ({ onChecked }) => {
  const [list, setList] = useState<Connection[] | null>(null);
  const [error, setError] = useState('');
  const [testing, setTesting] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, { ok: boolean; message: string }>>({});
  useEffect(() => {
    api.get<Connection[]>('/api/settings/connections').then(setList).catch((err) => setError(errorMessage(err)));
  }, []);
  const test = async (id: string) => {
    setTesting(id);
    try {
      const { connections, ok, message } = await api.post<{ ok: boolean; message: string; connections: Connection[] }>(`/api/settings/connections/${id}/test`);
      setList(connections);
      setResults((r) => ({ ...r, [id]: { ok, message } }));
      onChecked();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setTesting(null);
    }
  };
  return (
    <Card title="وضعیت اتصال‌ها" hint="نشانی و رمز هر اتصال فقط در فایل .env روی سرور است و هیچ‌جای پرتال نشان داده نمی‌شود. «آزمایش» چیزی را در آن سرویس تغییر نمی‌دهد.">
      {error && <p role="alert" className="text-xs font-bold text-danger-700">{error}</p>}
      {!list && !error && <SkeletonRows rows={5} tall />}
      <ul className="space-y-2">
        {list?.map((c) => {
          const state = STATES[c.state];
          const result = results[c.id];
          return (
            <li key={c.id} id={`settings-connection.${c.id}`} className="p-3 sm:p-4 rounded-2xl bg-surface flex flex-wrap items-start gap-3 text-xs scroll-mt-28">
              <div className="flex-1 min-w-56 space-y-1">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-black text-ink">{c.label}</span>
                  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-bold ${state.tone}`}>{state.icon} {state.label}</span>
                </p>
                <p className="text-muted leading-relaxed">{c.use}</p>
                {c.target && <p className="text-ink-soft"><bdi dir="ltr">{c.target}</bdi></p>}
                {c.setup && <p className="text-muted">برای استفاده، <code dir="ltr">{c.setup}</code> را در فایل .env روی سرور بگذارید.</p>}
                {c.state !== 'off' && <p className="text-ink-soft">آخرین موفقیت: {c.lastOkAt ? formatDateTime(c.lastOkAt) : 'هنوز نه'}</p>}
                {c.state === 'error' && c.lastErrorAt && !result && (
                  <p className="text-danger-800 break-words">خطا در {formatDateTime(c.lastErrorAt)}: <bdi>{c.lastError}</bdi></p>
                )}
                {result && (
                  <p role="status" className={`font-bold ${result.ok ? 'text-emerald-800' : 'text-danger-700'}`}>
                    {result.message}
                    {!result.ok && c.lastError && c.lastError !== result.message && <bdi className="block font-normal text-muted break-words">{c.lastError}</bdi>}
                  </p>
                )}
              </div>
              {c.state !== 'off' && (
                <button type="button" disabled={testing !== null} onClick={() => void test(c.id)} aria-label={`آزمایش ${c.label}`} className={`${secondaryButtonClass} disabled:opacity-60`}>
                  <PlugZap className={`w-4 h-4 ${testing === c.id ? 'animate-pulse' : ''}`} /> {testing === c.id ? 'در حال آزمایش…' : 'آزمایش'}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
};

export const RahkaranPage: React.FC = () => {
  const { can } = usePortal();
  const [status, setStatus] = useRahkaranStatus(can('users.manage'));
  const [open, setOpen] = useState(false);
  return (
    <>
      <FieldCards
        page="rahkaran"
        title="همکارانی که در راهکاران نیستند"
        hints={{ 'همکارانی که در راهکاران نیستند': 'کسی که غیرفعال می‌شود نمی‌تواند وارد پرتال شود و از دفتر تلفن پنهان می‌شود، ولی سوابقش می‌ماند و هر وقت بخواهید دوباره فعالش می‌کنید. ادمین‌ها خودکار غیرفعال نمی‌شوند.' }}
      />
      <Card title="همگام‌سازی و وصل کردن همکاران" hint={status?.enabled ? 'وضعیت آخرین همگام‌سازی، «همگام‌سازی الان» و وصل کردن دستی همکاران.' : 'اتصال راهکاران روی این سرور تنظیم نشده است.'}>
        {status?.enabled && (
          <button type="button" onClick={() => setOpen(true)} className={secondaryButtonClass}><Link2 className="w-4 h-4" /> باز کردن</button>
        )}
      </Card>
      {open && status && <RahkaranModal status={status} onChange={setStatus} onClose={() => setOpen(false)} />}
    </>
  );
};

export const SystemsPage: React.FC = () => {
  const { value, set } = useSetting<ExternalSystem[]>('systems.systems');
  return (
    <Card id="settings-systems.systems" title="سامانه‌ها" hint="میان‌برهایی که همه در داشبورد و صفحهٔ «سامانه‌ها» می‌بینند. ترتیب همین فهرست، ترتیب نمایش است.">
      <SystemsEditor value={value} onChange={set} />
      <SettingNote settingKey="systems.systems" />
    </Card>
  );
};
