import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { AlertTriangle, CheckCircle2, Link2, RefreshCw } from 'lucide-react';
import type { RahkaranHold, RahkaranSettings } from '../../../shared/rahkaran';
import { usePortal } from '../../context/PortalContext';
import { api, errorMessage } from '../../lib/api';
import { formatDateTime, toPersianDigits } from '../../lib/jalali';
import { SearchableSelect } from '../common/SearchableSelect';
import { inputClass, Modal, primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { MissingColleagues } from './RahkaranLeavers';

export interface RahkaranStatus {
  enabled: boolean;
  view: string;
  syncHour: number | null;
  lastRun: { at: string; ok: boolean; error: string; manual: boolean; hold: RahkaranHold | null; counts: Partial<Record<'people' | 'linked' | 'updated', number>> } | null;
  lastSuccessAt: string | null;
  settings: RahkaranSettings;
  linkedCount: number;
  unlinkedEmployees: { id: string; name: string; username: string; department: string }[];
  unlinkedPeople: { partyId: number; employeeCode: string; name: string; domainUserName: string }[];
  missing: {
    id: string;
    name: string;
    partyId: number;
    isActive: boolean;
    outlook: 'deactivated' | 'inactive' | 'admin' | 'kept' | 'anew' | 'leaving' | 'waiting';
    daysLeft: number | null;
    deactivatedAt: string | null;
  }[];
}

/** Whether the server is connected to Rahkaran; null while unknown or for those who do not manage staff. */
export function useRahkaranStatus(enabled: boolean) {
  const [status, setStatus] = useState<RahkaranStatus | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    api.get<RahkaranStatus>('/api/rahkaran/status').then((s) => live && setStatus(s)).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [enabled]);
  return [status, setStatus] as const;
}

const fa = (n: number | undefined) => toPersianDigits(n ?? 0);
const sectionClass = 'p-4 rounded-2xl border border-line bg-white space-y-3';

/**
 * The link between the portal's staff and Rahkaran: when it last synced, «همگام‌سازی الان», and the
 * colleagues the sync could not link by Windows username or e-mail, to link by hand.
 */
export const RahkaranModal: React.FC<{ status: RahkaranStatus; onChange: (status: RahkaranStatus) => void; onClose: () => void }> = ({ status, onChange, onClose }) => {
  const { setActiveTab } = usePortal();
  const [syncing, setSyncing] = useState(false);
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const reload = async () => onChange(await api.get<RahkaranStatus>('/api/rahkaran/status'));

  const syncNow = async () => {
    setSyncing(true);
    try {
      const res = await api.post<{ counts: { linked: number; updated: number; people: number; deactivated: number }; status: RahkaranStatus }>('/api/rahkaran/sync');
      onChange(res.status);
      toast.success(`${fa(res.counts.people)} نفر از راهکاران خوانده شد؛ ${fa(res.counts.linked)} نفر وصل و ${fa(res.counts.updated)} نفر به‌روز شد.${res.counts.deactivated ? ` ${fa(res.counts.deactivated)} نفر غیرفعال شد.` : ''}`);
    } catch (err) {
      toast.error(errorMessage(err));
      await reload().catch(() => undefined);
    } finally {
      setSyncing(false);
    }
  };

  const link = async (employeeId: string, partyId: number | null) => {
    setBusyId(employeeId);
    try {
      const res = await api.put<{ status: RahkaranStatus }>(`/api/rahkaran/links/${employeeId}`, { partyId });
      onChange(res.status);
      toast.success(partyId === null ? 'ارتباط با راهکاران برداشته شد.' : 'به راهکاران وصل شد.');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const last = status.lastRun;
  return (
    <Modal
      title="اتصال به راهکاران"
      subtitle={status.view}
      icon={<Link2 className="w-5 h-5" />}
      onClose={onClose}
      footer={
        <button onClick={onClose} className={secondaryButtonClass}>
          بستن
        </button>
      }
    >
      <div className="space-y-4">
        <div className={sectionClass}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1 text-sm">
              {!last ? (
                <p className="text-muted">هنوز همگام‌سازی نشده است.</p>
              ) : last.ok ? (
                <p className="flex items-center gap-1.5 text-emerald-800 font-bold">
                  <CheckCircle2 className="w-4 h-4" /> آخرین همگام‌سازی: {formatDateTime(last.at)}
                </p>
              ) : (
                <p className="flex items-center gap-1.5 text-danger-700 font-bold">
                  <AlertTriangle className="w-4 h-4" /> آخرین همگام‌سازی ناموفق بود: {formatDateTime(last.at)}
                </p>
              )}
              {last && !last.ok && (
                <p className="text-xs text-muted leading-relaxed" dir="ltr">{last.error}</p>
              )}
              {last && !last.ok && status.lastSuccessAt && (
                <p className="text-xs text-muted">آخرین همگام‌سازی موفق: {formatDateTime(status.lastSuccessAt)}</p>
              )}
              <p className="text-xs text-muted">
                {fa(status.linkedCount)} همکار به راهکاران وصل است.
                {status.syncHour !== null && ` همگام‌سازی خودکار هر روز از ساعت ${fa(status.syncHour)} انجام می‌شود.`}
              </p>
            </div>
            <button onClick={syncNow} disabled={syncing} className={`${primaryButtonClass} disabled:opacity-60`}>
              <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} /> {syncing ? 'در حال همگام‌سازی…' : 'همگام‌سازی الان'}
            </button>
          </div>
          <p className="text-xs leading-relaxed text-ink-soft">
            نام، نام خانوادگی، تاریخ استخدام و کد پرسنلی همکارانِ وصل‌شده از راهکاران می‌آید و در پرتال قفل است. تاریخ تولد،
            موبایل و ایمیل فقط وقتی در پرتال خالی باشد از راهکاران پر می‌شود و بعد از آن را خود همکار به‌روز نگه می‌دارد.
          </p>
        </div>

        <MissingColleagues status={status} onChange={onChange} onUnlink={(id) => link(id, null)} onLeave={onClose} busyId={busyId} />
        <p className="p-4 rounded-2xl border border-line bg-white text-xs text-ink-soft leading-relaxed">
          غیرفعال کردن خودکار کسانی که از راهکاران حذف می‌شوند <b>{status.settings.autoDeactivate ? 'روشن' : 'خاموش'}</b> است.{' '}
          <button
            type="button"
            onClick={() => {
              onClose();
              setActiveTab('admin', 'rahkaran');
            }}
            className="font-bold text-brand-strong hover:underline"
          >
            تنظیم آن در «مرکز تنظیمات»
          </button>
        </p>

        <div className={sectionClass}>
          <p className="text-sm font-bold text-ink">همکارانِ وصل‌نشده ({fa(status.unlinkedEmployees.length)})</p>
          {status.unlinkedEmployees.length === 0 ? (
            <p className="text-xs text-muted">همهٔ همکاران فعال به راهکاران وصل‌اند.</p>
          ) : (
            <>
              <p className="text-xs text-muted leading-relaxed">
                همگام‌سازی این همکاران را با نام کاربری ویندوز یا ایمیل پیدا نکرد. شخص مربوط را از فهرست راهکاران انتخاب و «وصل کن» را بزنید.
                {status.unlinkedPeople.length === 0 && ' (فهرست راهکاران خالی است؛ اول «همگام‌سازی الان» را بزنید.)'}
              </p>
              <ul className="divide-y divide-line">
                {status.unlinkedEmployees.map((e) => (
                  <li key={e.id} className="py-2.5 grid grid-cols-1 sm:grid-cols-[1fr_16rem_auto] items-center gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-ink truncate">{e.name}</p>
                      <p className="text-xs text-muted truncate">
                        {[e.department, e.username && `نام کاربری ${e.username}`].filter(Boolean).join(' · ') || '—'}
                      </p>
                    </div>
                    <SearchableSelect
                      value={choice[e.id] ?? ''}
                      onChange={(ev) => setChoice((c) => ({ ...c, [e.id]: ev.target.value }))}
                      aria-label={`شخص راهکاران برای ${e.name}`}
                      disabled={status.unlinkedPeople.length === 0}
                      className={inputClass}
                    >
                      <option value="">انتخاب از راهکاران…</option>
                      {status.unlinkedPeople.map((p) => (
                        <option key={p.partyId} value={String(p.partyId)}>
                          {p.name || '(بی‌نام)'}{p.employeeCode ? ` — کد ${p.employeeCode}` : ''}{p.domainUserName ? ` — ${p.domainUserName}` : ''}
                        </option>
                      ))}
                    </SearchableSelect>
                    <button
                      onClick={() => link(e.id, Number(choice[e.id]))}
                      disabled={!choice[e.id] || busyId === e.id}
                      className={`${secondaryButtonClass} disabled:opacity-50`}
                    >
                      <Link2 className="w-4 h-4" /> وصل کن
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>

        {status.unlinkedPeople.length > 0 && (
          <details className={sectionClass}>
            <summary className="text-sm font-bold text-ink cursor-pointer">افرادِ راهکاران که به کسی وصل نیستند ({fa(status.unlinkedPeople.length)})</summary>
            <p className="text-xs text-muted">ممکن است هنوز در پرتال ثبت نشده باشند یا با نام دیگری ثبت شده باشند.</p>
            <ul className="text-sm divide-y divide-line">
              {status.unlinkedPeople.map((p) => (
                <li key={p.partyId} className="py-1.5 flex justify-between gap-2">
                  <span>{p.name || '(بی‌نام)'}</span>
                  <span className="text-xs text-muted" dir="ltr">{[p.domainUserName, p.employeeCode && `#${p.employeeCode}`].filter(Boolean).join(' · ')}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </Modal>
  );
};
