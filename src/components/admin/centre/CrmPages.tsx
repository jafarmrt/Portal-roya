import React, { useEffect, useState } from 'react';
import { CheckCircle2, ListChecks, RefreshCw, TriangleAlert, Wand2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { CRM_FIELDS, CRM_MODULE_LABELS, CRM_MODULES, type CrmField, type CrmFieldUse, type CrmModule, type CrmSettings, type CrmStatus, NEEDED_FIELDS, proposeSource, sourceReady } from '../../../../shared/crm';
import { LIVE_EVENT, usePortal } from '../../../context/PortalContext';
import { api, errorMessage } from '../../../lib/api';
import { formatDateTime, toPersianDigits } from '../../../lib/jalali';
import { inputClass, secondaryButtonClass } from '../../common/Modal';
import { SkeletonRows } from '../../common/Placeholder';
import { PeoplePicker, useNameOf } from '../../recruitment/parts';
import { Card, FieldCards, SettingNote } from './parts';
import { useCentre, useSetting } from './store';

const fa = toPersianDigits;

const USES: Record<CrmFieldUse, string> = { subject: 'موضوع', date: 'تاریخ مهلت', owner: 'شناسهٔ مسئول', ownerName: 'نام مسئول', customer: 'مشتری', status: 'وضعیت' };

/** Which of the CRM's fields say what, for one kind of record; the choices come from the CRM itself. */
const SourceEditor: React.FC<{ module: CrmModule; connected: boolean }> = ({ module, connected }) => {
  const { value: sources, set } = useSetting<CrmSettings['sources']>('crm.sources');
  const [fields, setFields] = useState<CrmField[] | null>(null);
  const [busy, setBusy] = useState(false);
  const source = sources[module];
  const label = CRM_MODULE_LABELS[module].many;
  const change = (next: Partial<typeof source>) => set({ ...sources, [module]: { ...source, ...next } });

  const load = async (propose: boolean) => {
    setBusy(true);
    try {
      const found = fields ?? (await api.get<CrmField[]>(`/api/crm/fields/${module}`));
      setFields(found);
      if (propose) change(proposeSource(module, found));
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const options = fields?.find((f) => f.name === source.status)?.options ?? [];
  const statuses = [...options, ...source.closed.filter((v) => !options.some((o) => o.value === v)).map((value) => ({ value, label: value }))];

  return (
    <fieldset className="p-4 rounded-2xl border border-line space-y-3 min-w-0">
      <legend className="sr-only">{label}</legend>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex-1 min-w-32 flex items-center gap-2.5 text-xs font-bold text-ink cursor-pointer">
          <input type="checkbox" checked={source.on} onChange={(e) => change({ on: e.target.checked })} className="w-4 h-4 accent-red-700" /> {label}
        </label>
        {source.on && !fields && (
          <button type="button" disabled={!connected || busy} onClick={() => void load(false)} className={secondaryButtonClass}><ListChecks className="w-4 h-4" /> خواندن فیلدها</button>
        )}
        {source.on && (
          <button type="button" disabled={!connected || busy} onClick={() => void load(true)} className={secondaryButtonClass}><Wand2 className="w-4 h-4" /> پیشنهاد پرتال</button>
        )}
      </div>
      {source.on && (
        <>
          {!connected && <p className="text-xs text-muted">فهرست فیلدها پس از تنظیم اتصال CRM در فایل ‎.env‎ خوانده می‌شود.</p>}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {CRM_FIELDS.map((use) => {
              const id = `crm-${module}-${use}`;
              const chosen = source[use];
              const missing = NEEDED_FIELDS.includes(use) && !chosen;
              return (
                <div key={use} className="space-y-1 min-w-0">
                  <label htmlFor={id} className="block text-xs font-bold text-ink">{use === 'date' && module === 'Leads' ? 'تاریخ ثبت' : USES[use]}{NEEDED_FIELDS.includes(use) ? '' : ' (اختیاری)'}</label>
                  <select id={id} value={chosen} disabled={!fields && !chosen} aria-invalid={missing} onChange={(e) => change({ [use]: e.target.value, ...(use === 'status' && { closed: [] }) })} className={inputClass}>
                    <option value="">{missing ? 'انتخاب کنید' : 'هیچ'}</option>
                    {chosen && !fields?.some((f) => f.name === chosen) && <option value={chosen}>{chosen}</option>}
                    {fields?.map((f) => <option key={f.name} value={f.name}>{f.label ? `${f.label} (${f.name})` : f.name}</option>)}
                  </select>
                </div>
              );
            })}
          </div>
          {source.status && (
            <div className="space-y-1.5" role="group" aria-label={`وضعیت‌های بستهٔ ${label}`}>
              <p className="text-xs font-bold text-ink">کدام وضعیت یعنی «دیگر کاری نمانده»؟</p>
              {statuses.length === 0 ? (
                <p className="text-xs text-muted">{fields ? 'این فیلد در CRM فهرست وضعیت ندارد؛ همهٔ موردها باز حساب می‌شوند.' : 'برای دیدن وضعیت‌ها «خواندن فیلدها» را بزنید.'}</p>
              ) : (
                <div className="flex flex-wrap gap-x-4 gap-y-2">
                  {statuses.map((o) => (
                    <label key={o.value} className="flex items-center gap-1.5 text-xs text-ink cursor-pointer">
                      <input type="checkbox" checked={source.closed.includes(o.value)} onChange={(e) => change({ closed: e.target.checked ? [...source.closed, o.value] : source.closed.filter((v) => v !== o.value) })} className="w-4 h-4 accent-red-700" /> {o.label}
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </fieldset>
  );
};

/** Why no user of the CRM is listed yet, and what comes next. They are known only as the owners of what was read. */
const NoOwners: React.FC<{ status: CrmStatus; read: React.ReactNode }> = ({ status, read }) => {
  const { saved, changed } = useCentre();
  const last = status.runs[0];
  const [text, canRead] = !status.target
    ? ['کاربرهای CRM پس از تنظیم اتصال و اولین خواندن اینجا می‌آیند.', false]
    : !CRM_MODULES.some((m) => sourceReady(saved<CrmSettings['sources']>('crm.sources')[m]))
      ? [changed('crm.sources') ? 'فیلدهایی که بالا انتخاب کرده‌اید هنوز ذخیره نشده است. اول ذخیره کنید، بعد از CRM بخوانید.' : 'اول در «چه چیزی از CRM خوانده شود» دست‌کم یک بخش را روشن کنید، «پیشنهاد پرتال» را بزنید و ذخیره کنید.', false]
      : !last
        ? ['فیلدها ذخیره شده، ولی هنوز چیزی از CRM خوانده نشده است.', true]
        : !last.ok
          ? ['آخرین خواندن از CRM خطا داد. دلیلش بالای همین صفحه در «اتصال CRM» آمده است.', true]
          : ['آخرین خواندن درست بود، ولی در این بازهٔ روزها هیچ مورد بازی پیدا نشد. فیلد تاریخ، وضعیت‌های بسته و تعداد روزها را نگاه کنید.', true];
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted">{text}</p>
      {canRead && read}
    </div>
  );
};

/** Which colleague each user of the CRM is. A name that matches is only proposed; nothing is linked by itself. */
const Owners: React.FC<{ status: CrmStatus; read: React.ReactNode }> = ({ status, read }) => {
  const { owners } = status;
  const { value, set } = useSetting<Record<string, string>>('crm.links');
  const nameOf = useNameOf();
  const link = (owner: string, id: string | undefined) => {
    const { [owner]: _, ...rest } = value;
    set(id ? { ...rest, [owner]: id } : rest);
  };
  const proposals = owners.filter((o) => o.proposal && !value[o.id]);
  return (
    <Card
      id="settings-crm.links"
      title="هر کاربر CRM کدام همکار است"
      hint="هر کس فقط پیگیری‌های کاربر خودش را می‌بیند. کسی خودکار وصل نمی‌شود؛ پیشنهادها از روی نام‌اند. کاربری که پیگیری بازی ندارد اینجا نمی‌آید."
      action={
        proposals.length > 1 ? (
          <button type="button" onClick={() => set({ ...value, ...Object.fromEntries(proposals.map((o) => [o.id, o.proposal!])) })} className={secondaryButtonClass}>پذیرفتن هر {fa(proposals.length)} پیشنهاد</button>
        ) : undefined
      }
    >
      {owners.length === 0 ? (
        <NoOwners status={status} read={read} />
      ) : (
        <ul className="divide-y divide-line/70">
          {owners.map((o) => (
            <li key={o.id} className="py-3 grid grid-cols-1 sm:grid-cols-2 gap-2 items-start">
              <span className="min-w-0 text-xs"><span className="block font-bold text-ink break-words">{o.name || o.id}</span><span className="text-muted">{fa(o.items)} پیگیری باز</span></span>
              <span className="space-y-1.5">
                {o.proposal && !value[o.id] && (
                  <button type="button" onClick={() => link(o.id, o.proposal!)} className="tap-area text-xs font-bold text-brand-strong hover:underline">پیشنهاد: {nameOf(o.proposal)}، بپذیر</button>
                )}
                <PeoplePicker value={value[o.id] ? [value[o.id]] : []} onChange={(ids) => link(o.id, ids.at(-1))} max={1} label={`همکارِ ${o.name || o.id}`} />
              </span>
            </li>
          ))}
        </ul>
      )}
      <SettingNote settingKey="crm.links" />
    </Card>
  );
};

/** «پیگیری مشتریان»: whether the CRM answers, what is read from it, and who is who there. */
export const CrmSettingsPage: React.FC = () => {
  const { setActiveTab } = usePortal();
  const [status, setStatus] = useState<CrmStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () =>
    api
      .get<CrmStatus>('/api/crm/status')
      .then((s) => {
        setStatus(s);
        setError(null);
      })
      .catch((err) => setError(errorMessage(err)));
  useEffect(() => {
    void load();
    // The first reading can also come by itself, a minute after the fields are saved.
    const onLive = (e: Event) => {
      if ((e as CustomEvent).detail === 'crm') void load();
    };
    window.addEventListener(LIVE_EVENT, onLive);
    return () => window.removeEventListener(LIVE_EVENT, onLive);
  }, []);

  const sync = async () => {
    setBusy(true);
    try {
      setStatus(await api.post<CrmStatus>('/api/crm/sync', {}));
      toast.success('پیگیری‌ها دوباره از CRM خوانده شد');
    } catch (err) {
      toast.error(errorMessage(err));
      await load();
    } finally {
      setBusy(false);
    }
  };

  const ready = Boolean(status?.target);
  const read = (
    <button type="button" onClick={() => void sync()} disabled={busy} className={secondaryButtonClass}><RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} /> {status?.lastOkAt ? 'خواندن دوباره' : 'خواندن از CRM'}</button>
  );
  return (
    <>
      <Card
        title="اتصال CRM"
        hint={
          !status
            ? undefined
            : ready
              ? `${status.target}. ${status.lastOkAt ? `آخرین خواندن درست: ${formatDateTime(status.lastOkAt)}` : 'هنوز هیچ خواندن درستی ثبت نشده است.'}`
              : 'CRM هنوز روی این سرور تنظیم نشده است. آدرس وب‌سرویس و نام کاربری در فایل ‎.env‎ می‌آید (راهنما: deploy/CRM.md). رمز هیچ‌وقت اینجا نوشته نمی‌شود.'
        }
        action={
          ready ? (
            read
          ) : status?.sampleShown ? (
            <button type="button" onClick={() => setActiveTab('followups')} className={secondaryButtonClass}>دیدن با ردیف‌های نمونه</button>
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
                  <span className="block text-ink font-bold">{formatDateTime(r.at)}<span className="font-normal text-muted">{r.by ? `، ${r.by}` : '، خودکار'}</span></span>
                  <span className="block text-muted break-words" dir="auto">{r.ok ? CRM_MODULES.filter((m) => r.counts[m] !== undefined).map((m) => `${CRM_MODULE_LABELS[m].many} ${fa(r.counts[m]!)}`).join('، ') : r.error}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card id="settings-crm.sources" title="چه چیزی از CRM خوانده شود" hint="نام فیلدها در هر CRM فرق دارد؛ برای همین از فهرست خود CRM انتخاب می‌شوند. فقط موردهای باز با همین فیلدها به پرتال کپی می‌شوند.">
        <div className="space-y-3">{CRM_MODULES.map((m) => <SourceEditor key={m} module={m} connected={ready} />)}</div>
        <SettingNote settingKey="crm.sources" />
      </Card>
      {status && <Owners status={status} read={read} />}
      <FieldCards page="crm" />
    </>
  );
};
