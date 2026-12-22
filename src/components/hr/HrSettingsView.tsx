import React, { useEffect, useId, useState } from 'react';
import toast from 'react-hot-toast';
import { AlertTriangle, ArrowRight, Plus, Save, Settings2 } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { PageHeader } from '../common/PageHeader';
import { inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { api, errorMessage } from '../../lib/api';
import { toPersianDigits } from '../../lib/jalali';
import { DEPUTIES_MAX } from '../../../shared/recruitment';
import {
  type HrSettings,
  LIST_DAY_MAX,
  LIST_DAYS_MAX,
  MAX_PER_MONTH_LIMIT,
  ORG_ROLE_MAX,
  ORG_ROLES,
  type OrgStructure,
  PROBATION_MONTHS_MAX,
} from '../../../shared/hrServices';
import { PeoplePicker } from '../recruitment/parts';
import { DeputyEditor, newDeputyship, UnitTable } from '../recruitment/RecruitmentSettingsView';
import { hrChanged, type HrSettingsView as SettingsData, useHrSettings } from './hrStore';
import { InsurancePlansEditor } from './InsurancePlansEditor';
import { CaseRolesCard } from './cases/CaseRolesCard';
import { DelegationsAdmin } from './Delegations';

const Card: React.FC<{ title: string; hint?: string; children: React.ReactNode }> = ({ title, hint, children }) => (
  <section className="bg-white rounded-3xl border border-line p-5 space-y-3">
    <div>
      <h2 className="text-base font-black text-ink">{title}</h2>
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
    {children}
  </section>
);

/**
 * «تنظیمات اداری و منابع انسانی»: the organisation's structure (shared with recruitment), the days the
 * advance list is closed, the advance rules and the attendance system's address.
 */
export const HrSettingsView: React.FC = () => {
  const { setActiveTab } = usePortal();
  const id = useId();
  const { data, error } = useHrSettings(true);
  const [org, setOrg] = useState<OrgStructure | null>(null);
  const [hr, setHr] = useState<HrSettings | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (data) {
      setOrg(data.org);
      setHr(data.hr);
    }
  }, [data]);

  const back = (
    <button type="button" onClick={() => setActiveTab('hr')} className={secondaryButtonClass}>
      <ArrowRight className="w-4 h-4" /> اداری و منابع انسانی
    </button>
  );
  if (!data || !org || !hr) {
    return (
      <div className="space-y-6">
        <PageHeader icon={<Settings2 />} title="تنظیمات اداری و منابع انسانی">
          {back}
        </PageHeader>
        <p className="text-sm text-muted text-center py-10" role="status">
          {error ? 'این تنظیمات برای شما در دسترس نیست.' : 'در حال دریافت…'}
        </p>
      </div>
    );
  }
  const readOnly = !data.canManage;
  const taken = (index: number) => {
    const map = new Map<string, string>();
    org.deputies.forEach((d, i) => i !== index && d.departments.forEach((dep) => map.set(dep, d.title || 'معاونت دیگر')));
    return map;
  };
  const save = async () => {
    setSaving(true);
    try {
      const saved = await api.put<SettingsData>('/api/hr/settings', { org, hr: { ...hr, attendanceUrl: hr.attendanceUrl.trim() } });
      setOrg(saved.org);
      setHr(saved.hr);
      toast.success('تنظیمات ذخیره شد.');
      hrChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };
  const missing = [
    org.hrManagerIds.length === 0 && 'مدیر اداری و منابع انسانی',
    org.financeManagerIds.length === 0 && 'مدیر مالی',
    org.paymentIds.length === 0 && 'ثبت پرداخت در مالی',
  ].filter(Boolean);
  const days = [...hr.listDays].sort((a, b) => a - b);

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<Settings2 />}
        title="تنظیمات اداری و منابع انسانی"
        description="چه کسی هر درخواست را تأیید یا پرداخت می‌کند و قاعده‌های مساعده. ساختار سازمانی با «جذب و استخدام» مشترک است."
      >
        {back}
        {!readOnly && (
          <button type="button" onClick={save} disabled={saving} className={primaryButtonClass}>
            <Save className="w-4 h-4" /> ذخیره
          </button>
        )}
      </PageHeader>

      {missing.length > 0 && (
        <p role="alert" className="flex items-center gap-2 p-3 rounded-xl bg-amber-50 text-amber-900 text-sm font-bold">
          <AlertTriangle className="w-4 h-4 shrink-0" /> تا {missing.join(' و ')} تعیین نشود، مساعده و مأموریت با مساعده فرستاده نمی‌شود.
        </p>
      )}

      <Card title="نقش‌ها" hint="اگر برای یک نقش چند نفر بگذارید، اقدام یکی کافی است. هیچ‌کس درخواستی را که خودش فرستاده یا برای خودش است تأیید نمی‌کند.">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {ORG_ROLES.map((role) => (
            <div key={role.key} className="space-y-1.5">
              <span className={labelClass}>{role.label}</span>
              <p className="text-xs text-muted">{role.hint}</p>
              <PeoplePicker value={org[role.key]} onChange={(ids) => setOrg({ ...org, [role.key]: ids })} max={ORG_ROLE_MAX} label={role.label} disabled={readOnly} />
            </div>
          ))}
        </div>
      </Card>

      <CaseRolesCard />

      <Card title="معاونت‌ها" hint="مأموریت همکاران واحدهای زیر نظر یک معاونت، بعد از مدیر واحد، نزد معاون می‌رود. واحدهای دیگر این مرحله را ندارند. مساعدهٔ حقوق به معاونت نمی‌رود.">
        {org.deputies.map((d, i) => (
          <DeputyEditor
            key={d.id}
            deputy={d}
            departments={data.departments}
            takenElsewhere={taken(i)}
            disabled={readOnly}
            onChange={(next) => setOrg({ ...org, deputies: org.deputies.map((x, j) => (j === i ? next : x)) })}
            onRemove={() => setOrg({ ...org, deputies: org.deputies.filter((_, j) => j !== i) })}
          />
        ))}
        {!readOnly && org.deputies.length < DEPUTIES_MAX && (
          <button type="button" onClick={() => setOrg({ ...org, deputies: [...org.deputies, newDeputyship()] })} className={secondaryButtonClass}>
            <Plus className="w-4 h-4" /> معاونت دیگر
          </button>
        )}
      </Card>

      <Card title="مسئول هر واحد">
        <UnitTable
          settings={org}
          departments={data.departments}
          note="مسئول هر واحد در صفحهٔ همان واحد یا در «مدیریت کارکنان» تعیین می‌شود. مأموریت همکاران واحدی که مسئول ندارد مستقیم به معاونت یا منابع انسانی می‌رود."
        />
      </Card>

      <Card title="مساعدهٔ حقوق (F-FI-006)">
        <fieldset>
          <legend className={labelClass}>روزهای بستن فهرست مساعده و ارسال برای مالی</legend>
          <div className="flex flex-wrap items-center gap-2">
            {days.map((d) => (
              <span key={d} className="flex items-center gap-1 pl-1 pr-2.5 py-1 rounded-full bg-brand-soft text-brand-strong text-xs font-bold">
                {toPersianDigits(d)} هر ماه
                {!readOnly && days.length > 1 && (
                  <button type="button" onClick={() => setHr({ ...hr, listDays: days.filter((x) => x !== d) })} aria-label={`برداشتن روز ${toPersianDigits(d)}`} className="p-0.5 rounded-full hover:bg-white/60">
                    ×
                  </button>
                )}
              </span>
            ))}
            {!readOnly && days.length < LIST_DAYS_MAX && (
              <select
                aria-label="افزودن روز"
                value=""
                onChange={(e) => e.target.value && setHr({ ...hr, listDays: [...days, Number(e.target.value)].sort((a, b) => a - b) })}
                className={`${inputClass} !w-36`}
              >
                <option value="">افزودن روز…</option>
                {Array.from({ length: LIST_DAY_MAX }, (_, i) => i + 1)
                  .filter((d) => !days.includes(d))
                  .map((d) => (
                    <option key={d} value={d}>
                      {toPersianDigits(d)}
                    </option>
                  ))}
              </select>
            )}
          </div>
          <p className="text-xs text-muted mt-1">در این روزها به مدیر منابع انسانی یادآوری می‌شود که فهرست را ببندد.</p>
        </fieldset>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor={`${id}-max`} className={labelClass}>
              از حقوق هر ماه، حداکثر چند بار
            </label>
            <select id={`${id}-max`} value={hr.maxPerMonth} onChange={(e) => setHr({ ...hr, maxPerMonth: Number(e.target.value) })} disabled={readOnly} className={inputClass}>
              {Array.from({ length: MAX_PER_MONTH_LIMIT }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {toPersianDigits(n)} بار
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={`${id}-probation`} className={labelClass}>
              بدون مساعده در ماه‌های اول همکاری (دورهٔ آزمایشی)
            </label>
            <select id={`${id}-probation`} value={hr.probationMonths} onChange={(e) => setHr({ ...hr, probationMonths: Number(e.target.value) })} disabled={readOnly} className={inputClass}>
              {Array.from({ length: PROBATION_MONTHS_MAX + 1 }, (_, i) => i).map((n) => (
                <option key={n} value={n}>
                  {n === 0 ? 'بدون محدودیت' : `${toPersianDigits(n)} ماه اول`}
                </option>
              ))}
            </select>
          </div>
        </div>
        <p className="text-xs text-muted">سقف مساعده نصف حقوق ناخالص ماه است. پرتال آن را فقط به همکار و به منابع انسانی یادآوری می‌کند و منابع انسانی هنگام تأیید خودش بررسی می‌کند.</p>
      </Card>

      <Card title="بیمهٔ تکمیلی (F-HR-032)" hint="طرح‌هایی که همکاران برای خودشان و افراد تحت تکفل انتخاب می‌کنند. فرم را مدیر اداری و منابع انسانی بررسی و ثبت می‌کند.">
        <InsurancePlansEditor plans={hr.insurancePlans ?? []} onChange={(insurancePlans) => setHr({ ...hr, insurancePlans })} readOnly={readOnly} />
      </Card>

      <Card title="جانشین‌ها" hint="کسی که در مرخصی است جانشین می‌گذارد تا کارهای منتظر او، در کارتابل و در همهٔ مرحله‌های جذب، به جانشین هم برسد. هر کس جانشین خودش را در کارتابل می‌گذارد؛ این‌جا منابع انسانی برای هر همکار هم می‌گذارد. این بخش بی‌نیاز از «ذخیره» همان لحظه ثبت می‌شود.">
        <DelegationsAdmin />
      </Card>

      <Card title="سامانهٔ حضور و غیاب" hint="مرخصی، اضافه‌کار و مأموریت درون‌شهری در این سامانه ثبت می‌شود. با گذاشتن آدرس، کارت آن در صفحهٔ «درخواست تازه» دیده می‌شود.">
        <label htmlFor={`${id}-url`} className="sr-only">
          آدرس سامانهٔ حضور و غیاب
        </label>
        <input
          id={`${id}-url`}
          dir="ltr"
          value={hr.attendanceUrl}
          maxLength={300}
          placeholder="https://"
          onChange={(e) => setHr({ ...hr, attendanceUrl: e.target.value })}
          disabled={readOnly}
          className={`${inputClass} text-left`}
        />
      </Card>
    </div>
  );
};
