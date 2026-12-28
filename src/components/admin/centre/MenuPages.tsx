import React, { useState } from 'react';
import { FEATURE_STATES, type FeatureKey, type FeatureState, isChange } from '../../../../shared/features';
import { ADMIN_ROLE_ID } from '../../../../shared/permissions';
import { fieldsOf } from '../../../../shared/settingsCentre';
import { usePortal } from '../../../context/PortalContext';
import { featureOn, tabOn } from '../../../lib/features';
import { FileUpload, IMAGE_ACCEPT } from '../../common/FileUpload';
import { secondaryButtonClass } from '../../common/Modal';
import { DesksModal } from '../../work/DesksModal';
import { WorkSettingsModal } from '../../work/WorkSettingsModal';
import { Card, chipClass, PageLinks, Setting, SettingFrame, SettingNote } from './parts';
import { useCentre, useSetting } from './store';
import { FeatureRows, SeeAsColleague, STATE_HINTS, useLaunchDates } from './switches';

/** «بخش‌های پرتال»: each part off, in preview for the pilot group, or on for everyone. */
export const FeaturesPage: React.FC = () => {
  const dates = useLaunchDates();
  const centre = useCentre();
  const [only, setOnly] = useState<FeatureState | null>(null);
  const { setActiveTab } = usePortal();
  const wanted = fieldsOf('features')
    .filter((f) => only === null || centre.value<FeatureState>(f.key) === only || centre.changed(f.key))
    .map((f) => f.key.slice('feature.'.length) as FeatureKey);
  const changes = wanted.filter(isChange);
  return (
    <>
      <Card
        title="بخش‌های پرتال"
        hint="هر بخش را تا روز معرفی پنهان نگه دارید یا اول با گروه آزمایشی امتحان کنید. بخش پنهان از منو، داشبورد، جست‌وجو و اعلان‌ها برداشته می‌شود؛ داده‌هایش پاک نمی‌شود و با روشن کردن دوباره برمی‌گردد."
      >
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="نمایش">
          <button type="button" aria-pressed={only === null} onClick={() => setOnly(null)} className={chipClass(only === null)}>همه</button>
          {FEATURE_STATES.map((s) => (
            <button key={s.id} type="button" aria-pressed={only === s.id} onClick={() => setOnly(s.id)} className={chipClass(only === s.id)}>{s.label}</button>
          ))}
        </div>
        <p className="text-xs text-muted">{FEATURE_STATES.map((s) => `${s.label}: ${STATE_HINTS[s.id]}`).join(' ')}</p>
        <SeeAsColleague />
        <FeatureRows features={wanted.filter((f) => !isChange(f))} dates={dates} />
      </Card>
      {changes.length > 0 && (
        <Card
          title="اصلاحات تازه، یکی‌یکی"
          hint="هر کلید یک چیز را در بخشی که از قبل هست عوض می‌کند: چیزی که در چند جا بود یک جا می‌آید، یا کاری که رها می‌شد دنبال می‌شود. همه خاموش شروع می‌شوند."
        >
          <FeatureRows features={changes} dates={dates} />
        </Card>
      )}
      <Card
        title="صفحهٔ اول"
        hint="کارت‌های صفحهٔ اول، ترتیبشان و هر کلیدی که این صفحه را عوض می‌کند یک‌جا در صفحهٔ خودش است."
        action={<button type="button" onClick={() => setActiveTab('admin', 'dashboard')} className={secondaryButtonClass}>تنظیم صفحهٔ اول</button>}
      />
    </>
  );
};

/** Who tries the parts in preview besides the administrator: whole access levels and colleagues by name. */
export const PilotPage: React.FC = () => {
  const { roles } = usePortal();
  const { value: chosen, set } = useSetting<string[]>('pilot.roles');
  return (
    <Card title="گروه آزمایشی" hint="بخش‌های «پیش‌نمایش» را ادمین و این افراد می‌بینند. ادمین همیشه در این گروه است.">
      <SeeAsColleague />
      <SettingFrame settingKey="pilot.roles" label="همهٔ همکارانِ این سطح‌های دسترسی">
        <div className="flex flex-wrap gap-1.5">
          {roles.filter((r) => r.id !== ADMIN_ROLE_ID).map((r) => (
            <button key={r.id} type="button" aria-pressed={chosen.includes(r.id)} onClick={() => set(chosen.includes(r.id) ? chosen.filter((x) => x !== r.id) : [...chosen, r.id])} className={chipClass(chosen.includes(r.id))}>
              {r.name}
            </button>
          ))}
        </div>
      </SettingFrame>
      <Setting settingKey="pilot.people" />
    </Card>
  );
};

export const LookPage: React.FC = () => {
  const { value: logo, set } = useSetting<string>('portal.logoUrl');
  return (
    <Card
      title="لوگوی شرکت"
      hint="بالای همهٔ صفحه‌ها و صفحهٔ ورود می‌آید. سربرگ فرم‌ها، صورت‌جلسه‌ها و برگه‌های چاپی همیشه لوگوی رسمی رویا را دارد. بهتر است تصویر PNG با پس‌زمینهٔ شفاف و افقی باشد (مثلاً ۴۰۰ در ۱۲۰ پیکسل)؛ در هدر حداکثر ۴۰ پیکسل ارتفاع دارد."
    >
      <SettingFrame settingKey="portal.logoUrl" hideLabel>
        <div className="flex flex-wrap items-center gap-4">
          <div className="px-4 py-3 rounded-2xl border border-line bg-white shadow-2xs min-h-16 flex items-center" role="img" aria-label="پیش‌نمایش لوگو">
            {logo ? <img src={logo} alt="" className="h-10 w-auto max-w-[200px] object-contain" /> : <span dir="ltr" className="font-serif font-bold text-2xl tracking-widest text-roya">ROYA</span>}
          </div>
          <FileUpload accept={IMAGE_ACCEPT} label={logo ? 'تغییر لوگو' : 'بارگذاری لوگو'} onUploaded={(file) => set(file.url)} />
        </div>
      </SettingFrame>
    </Card>
  );
};

/** «کار من» and the desks are arranged in windows of «کار من» itself, over what they change; here where that page is switched off. */
export const WorkLinksPage: React.FC = () => {
  const { appSettings, setActiveTab } = usePortal();
  const [open, setOpen] = useState<'settings' | 'desks' | null>(null);
  const page = tabOn(appSettings, 'work');
  const show = (window: 'settings' | 'desks') => (page ? setActiveTab('work', window) : setOpen(window));
  const on = (...keys: FeatureKey[]) => page || keys.some((key) => featureOn(appSettings, key));
  const pages = [
    ...(on('unitCard', 'oneMorning') ? [{ title: 'تنظیم «کار من»', hint: 'پیام صبح و ساعت آن، و اینکه مدیر هر واحد چه می‌بیند', open: () => show('settings') }] : []),
    ...(on('toolsCard', 'deskPage', 'roleHome') ? [{ title: 'میزهای نقش در منو', hint: 'قفسه‌های لیست قیمت و کاتالوگ، فرم‌ها، صفحه‌ها و سامانه‌های هر میز، و آنچه فقط یک نقش دارد', open: () => show('desks') }] : []),
  ];
  return (
    <Card title="«کار من» و میزها">
      {pages.length > 0 ? (
        <SettingFrame settingKey="portal.desks" hideLabel>
          <PageLinks pages={pages} />
          <div id="settings-portal.deskExtras" className="mt-3 scroll-mt-28">
            <SettingNote settingKey="portal.deskExtras" />
          </div>
        </SettingFrame>
      ) : (
        <div id="settings-portal.desks" className="flex flex-wrap items-center gap-3 text-sm text-muted">
          «کار من»، «ابزار میز» و «میز فروش» خاموش‌اند.
          <button type="button" onClick={() => setActiveTab('admin', 'features')} className={secondaryButtonClass}>
            رفتن به «بخش‌های پرتال»
          </button>
        </div>
      )}
      {open === 'settings' && <WorkSettingsModal onClose={() => setOpen(null)} />}
      {open === 'desks' && <DesksModal onClose={() => setOpen(null)} />}
    </Card>
  );
};
