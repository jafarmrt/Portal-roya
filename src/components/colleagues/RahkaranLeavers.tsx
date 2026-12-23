import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { AlertTriangle, Link2Off, UserCheck, UserX } from 'lucide-react';
import { type RahkaranHold, type RahkaranSettings, RAHKARAN_LIMITS } from '../../../shared/rahkaran';
import { api, errorMessage } from '../../lib/api';
import { formatDateTime, toPersianDigits } from '../../lib/jalali';
import { inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { usePortal } from '../../context/PortalContext';
import { DeactivateModal } from './OpenWorkPanel';
import type { RahkaranStatus } from './RahkaranModal';

type Missing = RahkaranStatus['missing'][number];

const fa = (n: number) => toPersianDigits(n);
const smallButton = `${secondaryButtonClass} !py-1 text-xs disabled:opacity-50`;

const HOLD_TEXT: Record<RahkaranHold, string> = {
  shorter: 'فهرستی که خوانده شد خیلی کوتاه‌تر از روزهای قبل بود. برای احتیاط کسی خودکار غیرفعال نشد.',
  many: 'تعداد کسانی که یک‌باره در فهرست نبودند از سقف تعیین‌شده بیشتر است. برای احتیاط کسی خودکار غیرفعال نشد.',
};

function outlookText(m: Missing) {
  switch (m.outlook) {
    case 'deactivated':
      return `خودکار غیرفعال شد${m.deactivatedAt ? `: ${formatDateTime(m.deactivatedAt)}` : ''}`;
    case 'inactive':
      return 'غیرفعال است';
    case 'admin':
      return 'ادمین پرتال است و خودکار غیرفعال نمی‌شود';
    case 'kept':
      return 'به انتخاب شما فعال می‌ماند';
    case 'anew':
      return 'با شناسهٔ دیگری در راهکاران هست؛ ارتباط را بردارید تا دوباره وصل شود';
    case 'leaving':
      return m.daysLeft ? `${fa(m.daysLeft)} روز دیگر غیرفعال می‌شود` : 'در همگام‌سازی بعدی غیرفعال می‌شود';
    default:
      return 'فعال است';
  }
}

/** Linked colleagues Rahkaran no longer lists: what becomes of each, and what a manager may do about it. */
export const MissingColleagues: React.FC<{
  status: RahkaranStatus;
  onChange: (status: RahkaranStatus) => void;
  onUnlink: (employeeId: string) => void;
  busyId: string | null;
}> = ({ status, onChange, onUnlink, busyId }) => {
  const { employees } = usePortal();
  const [savingId, setSavingId] = useState<string | null>(null);
  const [leavingId, setLeavingId] = useState<string | null>(null);
  const leaving = employees.find((e) => e.id === leavingId);
  const hold = status.lastRun?.ok ? status.lastRun.hold : null;

  const run = async (id: string, message: string, job: () => Promise<RahkaranStatus>) => {
    setSavingId(id);
    try {
      onChange(await job());
      toast.success(message);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSavingId(null);
    }
  };
  const keep = (id: string, value: boolean) =>
    run(id, value ? 'فعال می‌ماند.' : 'دوباره مثل بقیه بررسی می‌شود.', async () => (await api.put<{ status: RahkaranStatus }>(`/api/rahkaran/keep-active/${id}`, { keep: value })).status);
  const setActive = (id: string, isActive: boolean, handoverTo?: string | null) =>
    run(id, isActive ? 'دوباره فعال شد و فعال می‌ماند.' : 'غیرفعال شد.', async () => {
      await api.patch(`/api/employees/${id}`, { isActive, handoverTo });
      return api.get<RahkaranStatus>('/api/rahkaran/status');
    });

  if (status.missing.length === 0 && !hold) return null;
  return (
    <div className="p-4 rounded-2xl border border-amber-200 bg-amber-50 space-y-3">
      <p className="text-sm font-bold text-amber-900">در فهرست راهکاران نیستند ({fa(status.missing.length)})</p>
      {hold && (
        <p className="flex items-start gap-1.5 text-xs font-bold text-red-700 leading-relaxed">
          <AlertTriangle className="w-4 h-4 shrink-0" /> {HOLD_TEXT[hold]}
        </p>
      )}
      <p className="text-xs text-amber-900">این همکاران وصل بودند ولی در آخرین همگام‌سازی در ویو راهکاران نبودند؛ شاید همکاری‌شان تمام شده است.</p>
      <ul className="divide-y divide-amber-200">
        {status.missing.map((m) => {
          const busy = busyId === m.id || savingId === m.id;
          return (
            <li key={m.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-sm">
              <div className="min-w-0">
                <p className="font-bold text-ink">{m.name}</p>
                <p className="text-xs text-ink-soft">{outlookText(m)}</p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(m.outlook === 'leaving' || m.outlook === 'waiting') && (
                  <button onClick={() => keep(m.id, true)} disabled={busy} className={smallButton}>
                    <UserCheck className="w-3.5 h-3.5" /> فعال بماند
                  </button>
                )}
                {m.outlook === 'kept' && (
                  <button onClick={() => keep(m.id, false)} disabled={busy} className={smallButton}>
                    مثل بقیه بررسی شود
                  </button>
                )}
                {m.isActive && m.outlook !== 'anew' && m.outlook !== 'admin' && (
                  <button onClick={() => setLeavingId(m.id)} disabled={busy} className={smallButton}>
                    <UserX className="w-3.5 h-3.5" /> غیرفعال کن
                  </button>
                )}
                {!m.isActive && (
                  <button onClick={() => setActive(m.id, true)} disabled={busy} className={smallButton}>
                    <UserCheck className="w-3.5 h-3.5" /> دوباره فعال کن
                  </button>
                )}
                <button onClick={() => onUnlink(m.id)} disabled={busy} className={smallButton}>
                  <Link2Off className="w-3.5 h-3.5" /> برداشتن ارتباط
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {leaving && <DeactivateModal user={leaving} onConfirm={(to) => setActive(leaving.id, false, to)} onClose={() => setLeavingId(null)} />}
    </div>
  );
};

const FIELDS: { key: 'graceDays' | 'maxPeople' | 'maxDropPercent'; label: string; hint: string }[] = [
  { key: 'graceDays', label: 'مهلت (روز)', hint: 'از اولین روزی که در فهرست نبود تا غیرفعال شدن. همان روز اول به مدیران کارکنان اعلان می‌رود.' },
  { key: 'maxPeople', label: 'سقف نفرات غایب', hint: 'اگر بیشتر از این تعداد با هم در فهرست نباشند، کسی غیرفعال نمی‌شود.' },
  { key: 'maxDropPercent', label: 'افت مجاز فهرست (٪)', hint: 'اگر فهرست بیشتر از این کوتاه‌تر از دو هفتهٔ اخیر باشد، ناقص حساب می‌شود.' },
];

/** Whether, when and within which limits colleagues who left Rahkaran are deactivated. */
export const LeaversSettings: React.FC<{ settings: RahkaranSettings; onChange: (status: RahkaranStatus) => void }> = ({ settings, onChange }) => {
  const [draft, setDraft] = useState(settings);
  const [busy, setBusy] = useState(false);
  const invalid = FIELDS.filter(({ key }) => !(draft[key] >= RAHKARAN_LIMITS[key].min && draft[key] <= RAHKARAN_LIMITS[key].max));
  const changed = JSON.stringify(draft) !== JSON.stringify(settings);

  const save = async () => {
    setBusy(true);
    try {
      const res = await api.put<{ status: RahkaranStatus }>('/api/rahkaran/settings', draft);
      onChange(res.status);
      toast.success('ذخیره شد.');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="p-4 rounded-2xl border border-line bg-white space-y-3">
      <label className="flex items-start gap-2 text-sm font-bold text-ink cursor-pointer">
        <input type="checkbox" checked={draft.autoDeactivate} onChange={(e) => setDraft((d) => ({ ...d, autoDeactivate: e.target.checked }))} className="mt-1 accent-brand" />
        غیرفعال کردن خودکار کسانی که از راهکاران حذف می‌شوند
      </label>
      {draft.autoDeactivate && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {FIELDS.map(({ key, label, hint }) => {
            const wrong = invalid.some((f) => f.key === key);
            return (
              <div key={key}>
                <label htmlFor={`rahkaran-${key}`} className={labelClass}>{label}</label>
                <input
                  id={`rahkaran-${key}`}
                  type="number"
                  inputMode="numeric"
                  min={RAHKARAN_LIMITS[key].min}
                  max={RAHKARAN_LIMITS[key].max}
                  value={Number.isFinite(draft[key]) ? draft[key] : ''}
                  onChange={(e) => {
                    const value = e.target.value === '' ? NaN : Math.trunc(Number(e.target.value));
                    setDraft((d) => ({ ...d, [key]: value }));
                  }}
                  aria-invalid={wrong}
                  aria-describedby={`rahkaran-${key}-hint`}
                  className={inputClass}
                  dir="ltr"
                />
                <p id={`rahkaran-${key}-hint`} className={`mt-1 text-xs leading-relaxed ${wrong ? 'text-red-700' : 'text-muted'}`}>
                  {wrong ? `عددی بین ${fa(RAHKARAN_LIMITS[key].min)} و ${fa(RAHKARAN_LIMITS[key].max)} بنویسید.` : hint}
                </p>
              </div>
            );
          })}
        </div>
      )}
      <p className="text-xs leading-relaxed text-ink-soft">
        کسی که غیرفعال می‌شود نمی‌تواند وارد پرتال شود و از دفتر تلفن پنهان می‌شود، ولی سوابقش می‌ماند و هر وقت بخواهید دوباره فعالش می‌کنید. ادمین‌های پرتال خودکار غیرفعال نمی‌شوند.
      </p>
      {changed && (
        <button onClick={save} disabled={busy || (draft.autoDeactivate && invalid.length > 0)} className={`${primaryButtonClass} disabled:opacity-60`}>
          ذخیرهٔ تنظیم
        </button>
      )}
    </div>
  );
};
