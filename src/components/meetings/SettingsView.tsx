import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { RotateCcw, Save } from 'lucide-react';
import { api, errorMessage } from '../../lib/api';
import { toLatinDigits, toPersianDigits, currentJalaliYear } from '../../lib/jalali';
import { formatMeetingNumber, SCREEN_FOLLOW_UPS, validFormat, WEEKDAYS, type MeetingSettings, type ScreenFollowUp } from '../../../shared/meetings';
import { SkeletonRows } from '../common/Placeholder';
import { inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { card } from './parts';
import { refreshMeetings, useMeetingsLive, type MeetingSettingsResponse } from './meetingsStore';

const NumberField: React.FC<{ id: string; label: string; hint?: string; value: number; min: number; max: number; onChange: (n: number) => void }> = ({ id, label, hint, value, min, max, onChange }) => (
  <div>
    <label className={labelClass} htmlFor={id}>{label}</label>
    <input
      id={id}
      className={`${inputClass} w-28`}
      inputMode="numeric"
      value={toPersianDigits(value)}
      onChange={(e) => {
        const n = Number(toLatinDigits(e.target.value).replace(/\D/g, '') || 0);
        onChange(Math.min(max, Math.max(min, n)));
      }}
    />
    {hint && <p className="text-xs text-muted mt-1">{hint}</p>}
  </div>
);

/** Everything about «صورت‌جلسات» the person in charge may want different. */
export const SettingsView: React.FC = () => {
  const { data } = useMeetingsLive(true, () => api.get<MeetingSettingsResponse>('/api/meetings/settings'));
  const [s, setS] = useState<MeetingSettings | null>(null);
  const [before, setBefore] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (data && !s) {
      setS(data.settings);
      setBefore(data.settings.remindBeforeDays.join('، '));
    }
  }, [data, s]);
  if (!data || !s) return <SkeletonRows rows={6} />;
  const set = (p: Partial<MeetingSettings>) => setS({ ...s, ...p });
  const year = currentJalaliYear();
  const save = async () => {
    setBusy(true);
    try {
      const days = toLatinDigits(before).split(/[،,\s]+/).map(Number).filter((n) => Number.isInteger(n) && n > 0 && n <= 60);
      const res = await api.put<MeetingSettingsResponse>('/api/meetings/settings', { ...s, remindBeforeDays: [...new Set(days)].slice(0, 5) });
      setS(res.settings);
      setBefore(res.settings.remindBeforeDays.join('، '));
      toast.success('تنظیمات ذخیره شد.');
      refreshMeetings();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const format = (key: 'internalNumberFormat' | 'externalNumberFormat', label: string) => (
    <div>
      <label className={labelClass} htmlFor={key}>{label}</label>
      <input id={key} className={`${inputClass} w-48`} dir="ltr" value={s[key]} onChange={(e) => set({ [key]: e.target.value })} />
      <p className={`text-xs mt-1 ${validFormat(s[key]) ? 'text-muted' : 'text-red-700'}`}>
        {validFormat(s[key]) ? `نمونه: ${formatMeetingNumber(s[key], year, 1)}، ${formatMeetingNumber(s[key], year, 2)}` : 'باید {n} یا {n2} یا {n3} داشته باشد.'}
      </p>
    </div>
  );
  return (
    <div className="space-y-4">
      <div className={`${card} p-4 space-y-4`}>
        <h3 className="text-sm font-black text-ink">یادآوری اقدام‌ها</h3>
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className={labelClass} htmlFor="remind-before">چند روز پیش از موعد یادآوری شود</label>
            <input id="remind-before" className={`${inputClass} w-48`} value={toPersianDigits(before)} onChange={(e) => setBefore(e.target.value)} placeholder="۳، ۱" />
            <p className="text-xs text-muted mt-1">چند عدد با ویرگول؛ روز موعد هم همیشه یادآوری می‌شود.</p>
          </div>
          <NumberField id="remind-hour" label="ساعت فرستادن یادآوری‌ها" value={s.remindHour} min={0} max={23} onChange={(n) => set({ remindHour: n })} />
          <NumberField id="sec-days" label="چند روز پس از موعد، دبیر باخبر شود" value={s.secretaryAfterDays} min={0} max={60} onChange={(n) => set({ secretaryAfterDays: n })} />
          <NumberField id="mgr-days" label="چند روز پس از موعد، مدیرِ مسئول باخبر شود" hint="صفر: مدیر باخبر نمی‌شود." value={s.managerAfterDays} min={0} max={90} onChange={(n) => set({ managerAfterDays: n })} />
        </div>
      </div>
      <div className={`${card} p-4 space-y-4`}>
        <h3 className="text-sm font-black text-ink">تمدید، تأیید و دسترسی</h3>
        <div className="grid sm:grid-cols-2 gap-4">
          <NumberField id="free-ext" label="چند تمدید بدون تأیید دبیر" hint="از تمدید بعدی، دبیر باید تاریخ تازه را تأیید کند." value={s.freeExtensions} min={0} max={10} onChange={(n) => set({ freeExtensions: n })} />
          <NumberField id="approval-days" label="مهلت تأیید حاضران (روز)" hint="پس از آن، سکوت یعنی تأیید. صفر: همان روز." value={s.approvalDays} min={0} max={30} onChange={(n) => set({ approvalDays: n })} />
          <label className="flex items-center gap-2 text-xs font-bold text-ink-soft cursor-pointer">
            <input type="checkbox" className="accent-red-700" checked={s.requireEvidence} onChange={(e) => set({ requireEvidence: e.target.checked })} />
            برای «انجام شد» پیوست مدرک لازم باشد
          </label>
          <label className="flex items-center gap-2 text-xs font-bold text-ink-soft cursor-pointer">
            <input type="checkbox" className="accent-red-700" checked={s.ownersSeeMinutes} onChange={(e) => set({ ownersSeeMinutes: e.target.checked })} />
            مسئولِ اقدامی که در جلسه نبوده، کل صورت‌جلسه را ببیند
          </label>
          <label className="flex items-center gap-2 text-xs font-bold text-ink-soft cursor-pointer">
            <input type="checkbox" className="accent-red-700" checked={s.email} onChange={(e) => set({ email: e.target.checked })} />
            اعلان‌ها ایمیل هم بشوند
          </label>
        </div>
      </div>
      <div className={`${card} p-4 space-y-4`}>
        <h3 className="text-sm font-black text-ink">خلاصهٔ هفتگی و گزارش‌ها</h3>
        <label className="flex items-center gap-2 text-xs font-bold text-ink-soft cursor-pointer">
          <input type="checkbox" className="accent-red-700" checked={s.digestEnabled} onChange={(e) => set({ digestEnabled: e.target.checked })} />
          هر هفته خلاصهٔ اقدام‌های باز و عقب‌افتاده فرستاده شود
        </label>
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className={labelClass} htmlFor="digest-day">روز فرستادن</label>
            <select id="digest-day" className={`${inputClass} w-40`} value={s.digestWeekday} disabled={!s.digestEnabled} onChange={(e) => set({ digestWeekday: Number(e.target.value) })}>
              {WEEKDAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
            </select>
          </div>
          <NumberField id="digest-hour" label="از ساعت" value={s.digestHour} min={0} max={23} onChange={(n) => set({ digestHour: n })} />
          <NumberField id="due-soon" label="«موعد نزدیک» یعنی تا چند روز آینده" hint="در خلاصهٔ هفتگی و گزارش‌ها." value={s.dueSoonDays} min={1} max={60} onChange={(n) => set({ dueSoonDays: n })} />
          <div className="space-y-2">
            <p className={labelClass}>چه کسانی خلاصه را بگیرند</p>
            <label className="flex items-center gap-2 text-xs font-bold text-ink-soft cursor-pointer">
              <input type="checkbox" className="accent-red-700" checked={s.digestSecretaries} disabled={!s.digestEnabled} onChange={(e) => set({ digestSecretaries: e.target.checked })} />
              دبیران (اقدام‌های جلسه‌های خودشان)
            </label>
            <label className="flex items-center gap-2 text-xs font-bold text-ink-soft cursor-pointer">
              <input type="checkbox" className="accent-red-700" checked={s.digestManagers} disabled={!s.digestEnabled} onChange={(e) => set({ digestManagers: e.target.checked })} />
              مدیران (اقدام‌های همکارانشان)
            </label>
            <label className="flex items-center gap-2 text-xs font-bold text-ink-soft cursor-pointer">
              <input type="checkbox" className="accent-red-700" checked={s.digestAdmins} disabled={!s.digestEnabled} onChange={(e) => set({ digestAdmins: e.target.checked })} />
              مسئول صورت‌جلسات (همهٔ جلسه‌ها)
            </label>
          </div>
          </div>
        </div>
      <div className={`${card} p-4 space-y-4`}>
        <h3 className="text-sm font-black text-ink">دعوت و سری جلسات</h3>
        <div className="grid sm:grid-cols-2 gap-4">
          <NumberField id="meeting-remind" label="چند روز پیش از جلسه، دعوت‌شدگان یادآوری شوند" hint="صفر: یادآوری نمی‌شود. ساعتش همان ساعت یادآوری‌هاست." value={s.meetingReminderDays} min={0} max={14} onChange={(n) => set({ meetingReminderDays: n })} />
          <NumberField id="carry-over" label="اقدام‌های باز چند جلسهٔ قبلی سری به جلسهٔ تازه بیاید" hint="صفر: همهٔ جلسه‌های قبلی سری." value={s.carryOverMeetings} min={0} max={50} onChange={(n) => set({ carryOverMeetings: n })} />
        </div>
      </div>
      <div className={`${card} p-4 space-y-4`}>
        <h3 className="text-sm font-black text-ink">صفحهٔ بزرگ اتاق جلسه</h3>
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className={labelClass} htmlFor="screen-follow">زیر «پیگیری جلسه‌های قبل» چه بیاید</label>
            <select id="screen-follow" className={`${inputClass} w-64`} value={s.screenFollowUp} onChange={(e) => set({ screenFollowUp: e.target.value as ScreenFollowUp })}>
              {SCREEN_FOLLOW_UPS.map((f) => (
                <option key={f.id} value={f.id}>{f.label}</option>
              ))}
            </select>
            <p className="text-xs text-muted mt-1">جلسه‌های محرمانهٔ دیگر هیچ‌وقت روی صفحه نمی‌آیند.</p>
          </div>
          <NumberField id="screen-rotate" label="هر صفحه چند ثانیه بماند" hint="برای فهرست‌های بلند و حالت «خودکار»." value={s.screenRotateSeconds} min={5} max={600} onChange={(n) => set({ screenRotateSeconds: n })} />
          <NumberField id="screen-rows" label="چند ردیف اقدام در هر صفحه" value={s.screenRowsPerPage} min={3} max={20} onChange={(n) => set({ screenRowsPerPage: n })} />
          <NumberField id="screen-hours" label="تلویزیون تا چند ساعت وصل بماند" hint="پس از آن کد تازه نشان می‌دهد." value={s.screenHours} min={1} max={72} onChange={(n) => set({ screenHours: n })} />
          <label className="flex items-center gap-2 text-xs font-bold text-ink-soft cursor-pointer">
            <input type="checkbox" className="accent-red-700" checked={s.screenShowOwners} onChange={(e) => set({ screenShowOwners: e.target.checked })} />
            نام مسئول هر اقدام روی صفحه نشان داده شود
          </label>
        </div>
      </div>
      <div className={`${card} p-4 space-y-4`}>
        <h3 className="text-sm font-black text-ink">شماره‌گذاری و ورود سوابق</h3>
        <p className="text-xs text-muted">{'{yyyy}'} سال کامل، {'{yy}'} دو رقم آخر سال، {'{y1}'} رقم آخر سال؛ {'{n}'} {'{n2}'} {'{n3}'} شمارهٔ پیاپی با صفر پیش از آن.</p>
        <div className="grid sm:grid-cols-2 gap-4">
          {format('internalNumberFormat', 'شمارهٔ جلسه‌های داخلی')}
          {format('externalNumberFormat', 'شمارهٔ جلسه‌های خارجی')}
          <NumberField id="undo-days" label="تا چند روز بتوان ورود سوابق را برگرداند" value={s.importUndoDays} min={1} max={90} onChange={(n) => set({ importUndoDays: n })} />
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <button
          type="button"
          className={secondaryButtonClass}
          onClick={() => {
            setS(data.defaults);
            setBefore(data.defaults.remindBeforeDays.join('، '));
          }}
        >
          <RotateCcw className="w-4 h-4" /> پیش‌فرض‌ها
        </button>
        <button type="button" className={primaryButtonClass} disabled={busy || !validFormat(s.internalNumberFormat) || !validFormat(s.externalNumberFormat)} onClick={save}>
          <Save className="w-4 h-4" /> ذخیره
        </button>
      </div>
    </div>
  );
};
