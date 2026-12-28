import React, { useEffect, useState } from 'react';
import { Eye, Megaphone } from 'lucide-react';
import { featureInfo, type FeatureKey, FEATURE_STATES, type FeatureState, introCardsAllowed, isFeatureKey } from '../../../../shared/features';
import { type MenuLayout, hiddenInMenu } from '../../../../shared/menuLayout';
import { modulesOf } from '../../../../shared/modules';
import { usePortal } from '../../../context/PortalContext';
import { api } from '../../../lib/api';
import { formatDate } from '../../../lib/jalali';
import { viewPortalAs } from '../../../lib/viewAs';
import { Modal, primaryButtonClass, secondaryButtonClass } from '../../common/Modal';
import { DayThemePreview } from '../DayThemePreview';
import { chipClass, SettingNote } from './parts';
import { type LaunchChoices, useCentre } from './store';

// The switch of one part of the portal, as «بخش‌های پرتال», «صفحهٔ اول» and «صندوق‌های پیشنهاد» show it.

export const STATE_HINTS: Record<FeatureState, string> = {
  off: 'برای هیچ‌کس، حتی ادمین، دیده نمی‌شود.',
  preview: 'فقط ادمین و گروه آزمایشی با برچسب «پیش‌نمایش» می‌بینند.',
  on: 'همه می‌بینند.',
};

/** How to introduce a part that is switched on for everyone. */
const LaunchModal: React.FC<{ label: string; onClose: () => void; onLaunch: (choices: LaunchChoices) => void }> = ({
  label,
  onClose,
  onLaunch,
}) => {
  const { can } = usePortal();
  const [badge, setBadge] = useState(true);
  // No introduction cards before the portal's full launch on 10 Aban 1405.
  const cardsAllowed = introCardsAllowed();
  const [card, setCard] = useState(cardsAllowed);
  const [draft, setDraft] = useState(can('news.manage'));
  const options: { id: string; checked: boolean; set: (v: boolean) => void; label: string; hint: string; hidden?: boolean; disabled?: boolean }[] = [
    { id: 'badge', checked: badge, set: setBadge, label: 'برچسب «جدید» در منو', hint: 'تا دو هفته، یا تا وقتی هر نفر یک بار آن را باز کند.' },
    {
      id: 'card',
      checked: card,
      set: setCard,
      label: 'کارت معرفی روی داشبورد',
      hint: cardsAllowed ? 'یک بار برای هر نفر، با دکمهٔ «ببینم»؛ تا دو هفته.' : 'تا ۱۰ آبان ۱۴۰۵ (راه‌اندازی کامل پرتال) کارت معرفی روی داشبورد نمی‌آید.',
      disabled: !cardsAllowed,
    },
    { id: 'draft', checked: draft, set: setDraft, label: 'پیش‌نویس خبر معرفی', hint: 'در «پیش‌نویس‌ها»ی اخبار ساخته می‌شود؛ خودکار منتشر نمی‌شود.', hidden: !can('news.manage') },
  ];

  return (
    <Modal
      title={`روشن کردن «${label}» برای همه`}
      subtitle="همهٔ گزینه‌ها اختیاری‌اند"
      icon={<Megaphone className="w-5 h-5" />}
      onClose={onClose}
      size="md"
      footer={
        <>
          <button type="button" onClick={onClose} className={secondaryButtonClass}>انصراف</button>
          <button
            type="button"
            onClick={() => onLaunch({ badge, card, draft })}
            className={primaryButtonClass}
          >
            تأیید
          </button>
        </>
      }
    >
      <div className="space-y-2">
        {options.filter((o) => !o.hidden).map((o) => (
          <label key={o.id} className={`flex items-start gap-3 p-3 rounded-xl bg-surface ${o.disabled ? 'opacity-60' : 'cursor-pointer'}`}>
            <input type="checkbox" checked={o.checked} disabled={o.disabled} onChange={(e) => o.set(e.target.checked)} className="mt-0.5 w-4 h-4 accent-red-700" />
            <span>
              <span className="block text-xs font-bold text-ink">{o.label}</span>
              <span className="block text-xs text-muted mt-0.5 leading-relaxed">{o.hint}</span>
            </span>
          </label>
        ))}
      </div>
    </Modal>
  );
};

/** When each part was switched on for everyone. */
export function useLaunchDates() {
  const [dates, setDates] = useState<Partial<Record<string, string>>>({});
  const { appSettings } = usePortal();
  useEffect(() => {
    let live = true;
    api
      .get<{ features: { key: string; launchedAt: string | null }[] }>('/api/settings/features')
      .then((res) => live && setDates(Object.fromEntries(res.features.flatMap((f) => (f.launchedAt ? [[f.key, f.launchedAt]] : [])))))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [appSettings]);
  return dates;
}

/** The three states of one part; «روشن برای همه» asks how to introduce it first. */
export const FeatureSwitch: React.FC<{ feature: FeatureKey; label: string; launchedAt?: string }> = ({ feature, label, launchedAt }) => {
  const centre = useCentre();
  const key = `feature.${feature}`;
  const state = centre.value<FeatureState>(key);
  const [asking, setAsking] = useState(false);
  return (
    <>
      <div role="radiogroup" aria-label={`وضعیت ${label}`} className="flex flex-wrap gap-1.5">
        {FEATURE_STATES.map((s) => (
          <button
            key={s.id}
            type="button"
            role="radio"
            aria-checked={state === s.id}
            onClick={() => {
              if (state === s.id) return;
              if (s.id === 'on' && centre.saved(key) !== 'on') setAsking(true);
              else centre.set(key, s.id);
            }}
            className={chipClass(state === s.id)}
          >
            {s.label}
          </button>
        ))}
      </div>
      {state === 'on' && launchedAt && !centre.changed(key) && <p className="text-xs text-faint">روشن‌شده در {formatDate(launchedAt)}</p>}
      {asking && (
        <LaunchModal
          label={label}
          onClose={() => setAsking(false)}
          onLaunch={(choices) => {
            centre.set(key, 'on', choices);
            setAsking(false);
          }}
        />
      )}
    </>
  );
};

/** An administrator is always in the pilot group; this shows them the portal everyone else has. */
export const SeeAsColleague: React.FC = () => {
  const { isAdmin } = usePortal();
  if (!isAdmin) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-surface text-xs text-ink-soft">
      <span className="leading-relaxed">شما همیشه بخش‌های «پیش‌نمایش» را می‌بینید، پس پرتال شما با پرتال همکاران فرق دارد.</span>
      <button type="button" onClick={() => void viewPortalAs('colleague')} className={`${secondaryButtonClass} inline-flex items-center gap-1.5`}>
        <Eye className="w-4 h-4" /> مثل همکار عادی ببین
      </button>
    </div>
  );
};

/** Said under a switch that is not off while the part it shows is. */
export const WaitsFor: React.FC<{ feature: FeatureKey }> = ({ feature }) => {
  const centre = useCentre();
  const { needs } = featureInfo(feature);
  const stateOf = (key: FeatureKey) => centre.value<FeatureState>(`feature.${key}`);
  if (!needs || !isFeatureKey(needs) || stateOf(feature) === 'off' || stateOf(needs) !== 'off') return null;
  return <p className="text-xs text-amber-800">تا «{featureInfo(needs).label}» خاموش است، دیده نمی‌شود.</p>;
};

/** A name that opens to its whole explanation. */
export const NameAndHint: React.FC<{ label: string; hint: string; children?: React.ReactNode }> = ({ label, hint, children }) => (
  <details className="group text-xs">
    <summary className="cursor-pointer list-none">
      <span className="block font-bold text-ink">{label}</span>
      <span className="text-muted mt-0.5 leading-relaxed line-clamp-1 group-open:line-clamp-none">{hint}</span>
    </summary>
    {children}
  </details>
);

/** Parts of the portal under each other: the name, what it does and its switch. */
export const FeatureRows: React.FC<{ features: readonly FeatureKey[]; dates: Partial<Record<string, string>> }> = ({ features, dates }) => {
  const centre = useCentre();
  const { setActiveTab } = usePortal();
  const menu = centre.value<MenuLayout | null>('portal.menu');
  return (
    <ul className="divide-y divide-line/70">
      {features.map((feature) => {
        const key = `feature.${feature}`;
        const { label, hint } = featureInfo(feature);
        return (
          <li key={key} id={`settings-${key}`} className="py-2.5 grid sm:grid-cols-[minmax(0,1fr)_auto] gap-x-6 gap-y-2 scroll-mt-28">
            <div className="min-w-0 space-y-1.5">
              <NameAndHint label={label} hint={hint}>{feature === 'occasionThemes' && <div className="mt-2"><DayThemePreview /></div>}</NameAndHint>
              <SettingNote settingKey={key} />
            </div>
            <div className="space-y-1">
              <FeatureSwitch feature={feature} label={label} launchedAt={dates[feature]} />
              <WaitsFor feature={feature} />
              {menu && centre.value<FeatureState>(key) !== 'off' && modulesOf(feature).some((id) => id !== 'menu' && hiddenInMenu(menu, id)) && (
                <button type="button" onClick={() => setActiveTab('admin', 'menu-builder')} className="block text-xs font-bold text-amber-800 hover:underline">
                  در منو نیست؛ در «منوساز» جایش را بدهید
                </button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
};
