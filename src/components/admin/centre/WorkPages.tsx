import React, { useEffect, useState } from 'react';
import { ChevronLeft, Plus, RefreshCw, Workflow } from 'lucide-react';
import toast from 'react-hot-toast';
import { FILE_TEXT_STATUS_LABELS, type FileTextStatus, formatMeetingNumber, validFormat } from '../../../../shared/meetings';
import type { TemplateItem } from '../../../../shared/onboarding';
import { usePortal } from '../../../context/PortalContext';
import { api, errorMessage } from '../../../lib/api';
import { currentJalaliYear, toPersianDigits } from '../../../lib/jalali';
import { inputClass, primaryButtonClass, secondaryButtonClass } from '../../common/Modal';
import { SkeletonRows } from '../../common/Placeholder';
import type { MeetingSettingsResponse, OcrStatus } from '../../meetings/meetingsStore';
import { usePersonName } from '../../org/parts';
import { TemplateEditor } from '../../recruitment/SettingsEditors';
import { Card, FieldCards, SettingFrame } from './parts';
import { useSetting } from './store';
import { useSettingsForms } from './useSettingsForms';

const fa = toPersianDigits;

/** Every form with its approval path in one line; the form builder opens from here. */
export const FormsPage: React.FC = () => {
  const { setActiveTab } = usePortal();
  const { forms, loaded } = useSettingsForms();
  return (
    <Card
      title="فرم‌ها و مسیر تأییدشان"
      hint="هر فرم را باز کنید تا فیلدها، مسیر تأیید و یادآوری‌اش را در «فرم‌ساز» تغییر دهید. درخواست‌های در جریان با همان نسخهٔ خودشان تمام می‌شوند."
      action={
        <button type="button" onClick={() => setActiveTab('hr', 'forms')} className={primaryButtonClass}><Plus className="w-4 h-4" /> فرم تازه</button>
      }
    >
      {!loaded && <SkeletonRows rows={5} />}
      <ul className="divide-y divide-line/70">
        {forms.map((f) => (
          <li key={f.id} id={`settings-form.${f.id}`} className="scroll-mt-28">
            <button type="button" onClick={() => setActiveTab('hr', `forms-${f.id}`)} className="w-full flex items-center gap-3 py-3 text-right hover:bg-surface rounded-xl">
              <Workflow className="w-4 h-4 text-muted shrink-0" />
              <span className="flex-1 min-w-0">
                <span className="text-xs font-bold text-ink">{f.label}</span> {f.code && <bdi className="text-xs text-muted">{f.code}</bdi>}
                {!f.on && <span className="ms-2 px-1.5 rounded bg-surface-strong text-xs text-muted">خاموش</span>}
                {!f.published && <span className="ms-2 px-1.5 rounded bg-amber-100 text-xs text-amber-900">پیش‌نویس</span>}
                <span className="mt-1 flex flex-wrap items-center gap-1 text-xs text-muted">
                  {f.steps.map((s, i) => (
                    <React.Fragment key={i}>
                      {i > 0 && <ChevronLeft className="w-3 h-3 text-faint" aria-hidden="true" />}
                      <span title={s.label}>{s.signer}</span>
                    </React.Fragment>
                  ))}
                  {f.remindAfter !== null && <span className="text-faint">· {f.remindAfter ? `یادآوری پس از ${fa(f.remindAfter)} روز کاری` : 'بدون یادآوری'}</span>}
                </span>
              </span>
              <ChevronLeft className="w-4 h-4 text-faint" />
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
};

export const OnboardingPage: React.FC = () => {
  const { org, setActiveTab } = usePortal();
  const nameOf = usePersonName();
  const it = org.assignments.filter((a) => a.current && a.roleId === 'onboarding-it').map((a) => nameOf(a.personId));
  const { value: template, set: setTemplate } = useSetting<TemplateItem[]>('recruitment.onboardingTemplate');
  return (
    <>
      <Card>
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <p className="flex-1 min-w-52 text-muted leading-relaxed">
            کارهای «انفورماتیک» هر برنامه (رایانه، تلفن و حساب‌ها) به دارندهٔ نقش «مسئول انفورماتیک جامعه‌پذیری» می‌رسد: <b className={it.length ? 'text-ink' : 'text-amber-800'}>{it.join('، ') || 'تعیین نشده'}</b>
          </p>
          {org.canManage.assign && <button type="button" onClick={() => setActiveTab('admin', 'roles')} className={secondaryButtonClass}>رفتن به «نقش‌ها»</button>}
        </div>
      </Card>
      <Card
        title="الگوی جامعه‌پذیری (F-HR-033)"
        hint="با ثبت هر استخدام، پیش‌نویس برنامهٔ جامعه‌پذیری از این الگو ساخته می‌شود. منابع انسانی هر برنامه را جدا اصلاح می‌کند و مدیرعامل تأیید می‌کند."
      >
        <SettingFrame settingKey="recruitment.onboardingTemplate" hideLabel>
          <TemplateEditor value={template} disabled={false} onChange={setTemplate} />
        </SettingFrame>
      </Card>
    </>
  );
};

const FormatField: React.FC<{ settingKey: string }> = ({ settingKey }) => {
  const { value, set } = useSetting<string>(settingKey);
  const year = currentJalaliYear();
  return (
    <SettingFrame settingKey={settingKey} controlId={settingKey}>
      <input id={settingKey} dir="ltr" value={value} maxLength={60} aria-invalid={!validFormat(value)} onChange={(e) => set(e.target.value)} className={`${inputClass} !w-48`} />
      {validFormat(value) && <p className="text-xs text-muted">نمونه: {formatMeetingNumber(value, year, 1)}، {formatMeetingNumber(value, year, 2)}</p>}
    </SettingFrame>
  );
};

export const MeetNumbersPage: React.FC = () => (
  <>
    <Card title="قالب شماره" hint={<>{'{yyyy}'} سال کامل، {'{yy}'} دو رقم آخر سال، {'{y1}'} رقم آخر سال؛ {'{n}'} {'{n2}'} {'{n3}'} شمارهٔ پیاپی با صفر پیش از آن.</>}>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <FormatField settingKey="meetings.internalNumberFormat" />
        <FormatField settingKey="meetings.externalNumberFormat" />
      </div>
    </Card>
    <FieldCards page="meet-numbers" />
  </>
);

/** Reading scans: its settings, whether this server can do it, and how many files stand where. */
export const MeetOcrPage: React.FC = () => {
  const [ocr, setOcr] = useState<OcrStatus | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.get<MeetingSettingsResponse>('/api/meetings/settings').then((r) => setOcr(r.ocr)).catch(() => undefined);
  }, []);
  const reread = async () => {
    setBusy(true);
    try {
      const res = await api.post<{ count: number; ocr: OcrStatus }>('/api/meetings/files/reread', {});
      setOcr(res.ocr);
      toast.success(res.count ? `${fa(res.count)} فایل دوباره در صف خواندن قرار گرفت.` : 'فایلی برای خواندن دوباره نبود.');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Card
        title="خواندن متن اسکن‌ها برای جست‌وجو"
        hint="اسکن صورت‌جلسه‌ها و عکس‌های پیوست، روی همین سرور و بدون اینترنت با Tesseract خوانده می‌شوند. PDFهایی که خودشان متن دارند بدون این برنامه هم خوانده می‌شوند. فقط متن چاپی خوانده می‌شود؛ دست‌نویس را با شماره، عنوان و مصوبه‌هایش جست‌وجو کنید."
        action={<button type="button" className={secondaryButtonClass} disabled={busy} onClick={() => void reread()}><RefreshCw className="w-4 h-4" /> خواندن دوبارهٔ ناموفق‌ها</button>}
      >
        {ocr && (
          <div className={`rounded-2xl p-3 text-xs space-y-1 ${ocr.problem ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-900'}`}>
            <p className="font-bold">{ocr.problem || (ocr.engine.tesseract === null ? 'خواندن اسکن خاموش است.' : `آماده است: Tesseract ${ocr.engine.tesseract} با زبان‌های ${ocr.engine.languages.filter((l) => l !== 'osd').join('، ')}`)}</p>
            {ocr.problem && ocr.engine.tesseract === null && <p dir="ltr" className="text-left font-mono">sudo apt install tesseract-ocr tesseract-ocr-fas poppler-utils</p>}
            <p className="text-ink-soft">
              {(Object.keys(FILE_TEXT_STATUS_LABELS) as FileTextStatus[]).filter((k) => ocr.counts[k] > 0).map((k) => `${FILE_TEXT_STATUS_LABELS[k]}: ${fa(ocr.counts[k])}`).join(' · ') || 'هنوز فایلی پیوست نشده است.'}
            </p>
          </div>
        )}
      </Card>
      <FieldCards page="meet-ocr" title="تنظیم خواندن" />
    </>
  );
};
