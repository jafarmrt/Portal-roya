import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { RefreshCw, RotateCcw, Save, ScanText } from 'lucide-react';
import { api, errorMessage } from '../../lib/api';
import { toLatinDigits, toPersianDigits, currentJalaliYear } from '../../lib/jalali';
import { FILE_TEXT_STATUS_LABELS, type FileTextStatus, formatMeetingNumber, type MeetingSettings, SCREEN_FOLLOW_UPS, type ScreenFollowUp, validFormat, validOcrLanguages, WEEKDAYS } from '../../../shared/meetings';
import { SkeletonRows } from '../common/Placeholder';
import { inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { card } from './parts';
import { refreshMeetings, useMeetingsLive, type MeetingSettingsResponse, type OcrStatus } from './meetingsStore';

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
  const [ocr, setOcr] = useState<OcrStatus | null>(null);
  useEffect(() => {
    if (data) setOcr(data.ocr);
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
      setOcr(res.ocr);
      setBefore(res.settings.remindBeforeDays.join('، '));
      toast.success('تنظیمات ذخیره شد.');
      refreshMeetings();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const reread = async () => {
    setBusy(true);
    try {
      const res = await api.post<{ count: number; ocr: OcrStatus }>('/api/meetings/files/reread', {});
      setOcr(res.ocr);
      toast.success(res.count ? `${toPersianDigits(res.count)} فایل دوباره در صف خواندن قرار گرفت.` : 'فایلی برای خواندن دوباره نبود.');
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
          <NumberField id="late-window" label="تا چند روز پس از موعد یادآوری ادامه یابد" hint="پس از آن یادآوری خودکار نمی‌رود؛ اقدام در «پیگیری» عقب‌افتاده می‌ماند." value={s.lateWindowDays} min={1} max={365} onChange={(n) => set({ lateWindowDays: n })} />
          <label className="flex items-center gap-2 text-xs font-bold text-ink-soft cursor-pointer">
            <input type="checkbox" className="accent-red-700" checked={s.skipHolidays} onChange={(e) => set({ skipHolidays: e.target.checked })} />
            جمعه و روز تعطیل یادآوری نرود؛ روز کاری بعد فرستاده شود
          </label>
          <NumberField id="late-finalize" label="موعدِ گذشته هنگام نهایی شدن: امروز + چند روز" hint="اقدامی که موعدش پیش از نهایی شدن صورت‌جلسه گذشته، این مهلت را می‌گیرد؛ موعد اول در سابقه می‌ماند." value={s.lateFinalizeDays} min={1} max={60} onChange={(n) => set({ lateFinalizeDays: n })} />
        </div>
      </div>
      <div className={`${card} p-4 space-y-4`}>
        <h3 className="text-sm font-black text-ink">تمدید، تأیید و دسترسی</h3>
        <div className="grid sm:grid-cols-2 gap-4">
          <NumberField id="free-ext" label="چند تمدید بدون تأیید دبیر" hint="از تمدید بعدی، دبیر باید تاریخ تازه را تأیید کند." value={s.freeExtensions} min={0} max={10} onChange={(n) => set({ freeExtensions: n })} />
          <NumberField id="ext-escalate" label="تمدید منتظر تأیید: پس از چند روز رئیس جلسه هم باخبر شود" hint="صفر: فقط دبیر یادآوری می‌گیرد." value={s.extensionEscalateDays} min={0} max={30} onChange={(n) => set({ extensionEscalateDays: n })} />
          <label className="flex items-center gap-2 text-xs font-bold text-ink-soft cursor-pointer">
            <input type="checkbox" className="accent-red-700" checked={s.extensionReminders} onChange={(e) => set({ extensionReminders: e.target.checked })} />
            هر روز تمدیدهای منتظر تأیید به دبیر یادآوری شود
          </label>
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
          <label className="flex items-center gap-2 text-xs font-bold text-ink-soft cursor-pointer">
            <input type="checkbox" className="accent-red-700" checked={s.numberPerBranch} onChange={(e) => set({ numberPerBranch: e.target.checked })} />
            هر شعبه (محل برگزاری) شمارهٔ جدای خودش را داشته باشد
          </label>
        </div>
        <p className="text-xs text-muted">شمارهٔ جلسه وقتی داده می‌شود که صورت‌جلسه برای تأیید فرستاده، نهایی یا دعوتش فرستاده شود؛ پیش‌نویس شماره ندارد، پس شماره‌ها بی‌جای خالی پشت‌سرهم می‌آیند.</p>
      </div>
      <div className={`${card} p-4 space-y-4`}>
        <h3 className="text-sm font-black text-ink flex items-center gap-1.5">
          <ScanText className="w-4 h-4" /> خواندن متن اسکن‌ها برای جستجو
        </h3>
        <p className="text-xs text-muted">
          اسکن صورت‌جلسه‌ها و عکس‌های پیوست، روی همین سرور و بدون اینترنت با Tesseract خوانده می‌شوند تا جستجو کلمه‌های آن‌ها را هم پیدا کند. PDFهایی که خودشان متن دارند بدون این برنامه هم خوانده می‌شوند. فقط متن چاپی خوانده می‌شود؛ صورت‌جلسهٔ دست‌نویس را با شماره، عنوان و مصوبه‌هایش جستجو کنید.
        </p>
        {ocr && (
          <div className={`rounded-2xl p-3 text-xs space-y-1 ${ocr.problem ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-900'}`}>
            <p className="font-bold">
              {ocr.problem || `آماده است: Tesseract ${ocr.engine.tesseract ?? ''} با زبان‌های ${ocr.engine.languages.filter((l) => l !== 'osd').join('، ')}`}
            </p>
            {ocr.problem && ocr.engine.tesseract === null && (
              <p dir="ltr" className="text-left font-mono">sudo apt install tesseract-ocr tesseract-ocr-fas poppler-utils</p>
            )}
            <p className="text-ink-soft">
              {(Object.keys(FILE_TEXT_STATUS_LABELS) as FileTextStatus[])
                .filter((k) => ocr.counts[k] > 0)
                .map((k) => `${FILE_TEXT_STATUS_LABELS[k]}: ${toPersianDigits(ocr.counts[k])}`)
                .join(' · ') || 'هنوز فایلی پیوست نشده است.'}
            </p>
          </div>
        )}
        <div className="grid sm:grid-cols-2 gap-4">
          <label className="flex items-center gap-2 text-xs font-bold text-ink-soft cursor-pointer">
            <input type="checkbox" className="accent-red-700" checked={s.ocr} onChange={(e) => set({ ocr: e.target.checked })} />
            متن اسکن‌ها و عکس‌ها خوانده شود
          </label>
          <div>
            <label className={labelClass} htmlFor="ocr-langs">زبان‌ها</label>
            <input id="ocr-langs" className={`${inputClass} w-48`} dir="ltr" value={s.ocrLanguages} onChange={(e) => set({ ocrLanguages: e.target.value.trim() })} />
            <p className={`text-xs mt-1 ${validOcrLanguages(s.ocrLanguages) ? 'text-muted' : 'text-red-700'}`}>fas فارسی، eng انگلیسی؛ با + کنار هم (مثل fas+eng). فقط fas فارسی را بهتر می‌خواند. بستهٔ هر زبان باید روی سرور نصب باشد.</p>
          </div>
          <NumberField id="ocr-pages" label="حداکثر صفحه‌های خوانده‌شدهٔ هر PDF" value={s.ocrMaxPages} min={1} max={200} onChange={(n) => set({ ocrMaxPages: n })} />
          <NumberField id="ocr-dpi" label="وضوح تبدیل صفحه به تصویر (DPI)" hint="بیشتر: حروف ریز بهتر خوانده می‌شوند ولی کندتر. ۳۰۰ مناسب است." value={s.ocrDpi} min={100} max={600} onChange={(n) => set({ ocrDpi: n })} />
          <NumberField id="ocr-timeout" label="حداکثر زمان خواندن هر صفحه (ثانیه)" value={s.ocrPageTimeout} min={10} max={900} onChange={(n) => set({ ocrPageTimeout: n })} />
          <NumberField id="ocr-confidence" label="کمترین اطمینان برای نگه داشتن یک کلمه (درصد)" hint="کلمه‌هایی که با اطمینان کمتر خوانده شوند کنار می‌روند." value={s.ocrMinConfidence} min={0} max={95} onChange={(n) => set({ ocrMinConfidence: n })} />
          <NumberField id="ocr-sure" label="کمترین سهم کلمه‌های مطمئن در یک صفحه (درصد)" hint="صفحه‌ای که کمتر از این باشد دست‌نویس یا کم‌رنگ به حساب می‌آید و خوانده نمی‌شود." value={s.ocrMinSure} min={0} max={95} onChange={(n) => set({ ocrMinSure: n })} />
        </div>
        <button type="button" className={secondaryButtonClass} disabled={busy} onClick={reread}>
          <RefreshCw className="w-4 h-4" /> خواندن دوبارهٔ فایل‌های ناموفق یا خوانده‌نشده
        </button>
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
        <button type="button" className={primaryButtonClass} disabled={busy || !validFormat(s.internalNumberFormat) || !validFormat(s.externalNumberFormat) || !validOcrLanguages(s.ocrLanguages)} onClick={save}>
          <Save className="w-4 h-4" /> ذخیره
        </button>
      </div>
    </div>
  );
};
