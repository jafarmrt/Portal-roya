import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { AlertTriangle, DoorOpen, Link2Off, UserCheck, UserX } from 'lucide-react';
import type { RahkaranHold } from '../../../shared/rahkaran';
import { api, errorMessage } from '../../lib/api';
import { formatDateTime, toPersianDigits } from '../../lib/jalali';
import { secondaryButtonClass } from '../common/Modal';
import { featureOn } from '../../lib/features';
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
  onLeave: () => void;
  busyId: string | null;
}> = ({ status, onChange, onUnlink, onLeave, busyId }) => {
  const { employees, appSettings, setActiveTab } = usePortal();
  const hasFile = (m: Missing) => featureOn(appSettings, 'leavingFile') && !['admin', 'kept', 'anew'].includes(m.outlook);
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
                {hasFile(m) && (
                  <button
                    onClick={() => {
                      onLeave();
                      setActiveTab('hr', `leaving-${m.id}`);
                    }}
                    className={smallButton}
                  >
                    <DoorOpen className="w-3.5 h-3.5" /> پروندهٔ خروج
                  </button>
                )}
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
