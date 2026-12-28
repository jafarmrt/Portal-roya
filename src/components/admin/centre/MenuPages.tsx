import React, { useEffect, useState } from 'react';
import { Eye, Megaphone, RotateCcw } from 'lucide-react';
import { DASHBOARD_LAYOUT, dashboardOrder, HOME_STEPS, isHomeStepCard } from '../../../../shared/dashboard';
import { featureInfo, type FeatureKey, FEATURE_STATES, type FeatureState, introCardsAllowed, isChange, isFeatureKey, isHomeStep } from '../../../../shared/features';
import { hiddenInMenu, type MenuLayout } from '../../../../shared/menuLayout';
import { modulesOf } from '../../../../shared/modules';
import { ADMIN_ROLE_ID } from '../../../../shared/permissions';
import { cleanCards, DEFAULT_LAYOUTS, EVERYONE, HOME_CARDS, HOME_ROWS, type HomeCardId, LAYOUT_OWNERS, roleLayout } from '../../../../shared/homeCards';
import { fieldsOf, sameSetting } from '../../../../shared/settingsCentre';
import { usePortal } from '../../../context/PortalContext';
import { api } from '../../../lib/api';
import { featureOn, tabOn } from '../../../lib/features';
import { formatDate } from '../../../lib/jalali';
import { viewPortalAs } from '../../../lib/viewAs';
import { FileUpload, IMAGE_ACCEPT } from '../../common/FileUpload';
import { inputClass, Modal, primaryButtonClass, secondaryButtonClass } from '../../common/Modal';
import { DASHBOARD_CARDS } from '../../dashboard/dashboardCards';
import { DashboardOrderList } from '../../dashboard/DashboardLayoutModal';
import { HomeCardList } from '../../dashboard/home/HomeCardList';
import { DesksModal } from '../../work/DesksModal';
import { WorkSettingsModal } from '../../work/WorkSettingsModal';
import { DayThemePreview } from '../DayThemePreview';
import { Card, chipClass, PageLinks, Setting, SettingFrame, SettingNote } from './parts';
import { type LaunchChoices, useCentre, useSetting } from './store';

const STATE_HINTS: Record<FeatureState, string> = {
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
function useLaunchDates() {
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
const SeeAsColleague: React.FC = () => {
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

/** «بخش‌های پرتال»: each part off, in preview for the pilot group, or on for everyone. */
export const FeaturesPage: React.FC = () => {
  const dates = useLaunchDates();
  const centre = useCentre();
  const [only, setOnly] = useState<FeatureState | null>(null);
  const fields = fieldsOf('features');
  const { setActiveTab } = usePortal();
  const menu = centre.value<MenuLayout | null>('portal.menu');
  const stateOf = (key: string) => centre.value<FeatureState>(key);
  const wanted = fields
    .map((f) => ({ ...f, feature: f.key.slice('feature.'.length) as FeatureKey }))
    .filter((f) => only === null || stateOf(f.key) === only || centre.changed(f.key));
  /** What a home card waits for besides its own switch. */
  const waitsFor = (feature: FeatureKey) => {
    const { needs } = featureInfo(feature);
    return needs && isFeatureKey(needs) && stateOf(`feature.${needs}`) === 'off' ? featureInfo(needs).label : null;
  };
  const rows = (list: typeof wanted) => (
    <ul className="divide-y divide-line/70">
      {list.map((f) => (
        <li key={f.key} id={`settings-${f.key}`} className="py-2.5 grid sm:grid-cols-[minmax(0,1fr)_auto] gap-x-6 gap-y-2 scroll-mt-28">
          <div className="min-w-0 space-y-1.5">
            <details className="group text-xs">
              <summary className="cursor-pointer list-none">
                <span className="block font-bold text-ink">{f.label}</span>
                <span className="text-muted mt-0.5 leading-relaxed line-clamp-1 group-open:line-clamp-none">{f.hint}</span>
              </summary>
              {f.feature === 'occasionThemes' && <div className="mt-2"><DayThemePreview /></div>}
            </details>
            <SettingNote settingKey={f.key} />
          </div>
          <div className="space-y-1">
            <FeatureSwitch feature={f.feature} label={f.label} launchedAt={dates[f.feature]} />
            {waitsFor(f.feature) && stateOf(f.key) !== 'off' && <p className="text-xs text-amber-800">تا «{waitsFor(f.feature)}» خاموش است، دیده نمی‌شود.</p>}
            {menu && stateOf(f.key) !== 'off' && modulesOf(f.feature).some((id) => id !== 'menu' && hiddenInMenu(menu, id)) && (
              <button type="button" onClick={() => setActiveTab('admin', 'menu-builder')} className="block text-xs font-bold text-amber-800 hover:underline">
                در منو نیست؛ در «منوساز» جایش را بدهید
              </button>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
  const parts = wanted.filter((f) => !isHomeStep(f.feature) && !isChange(f.feature));
  const changes = wanted.filter((f) => isChange(f.feature));
  const steps = wanted.filter((f) => isHomeStep(f.feature));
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
        {rows(parts)}
      </Card>
      {changes.length > 0 && (
        <Card
          title="اصلاحات تازه، یکی‌یکی"
          hint="هر کلید یک چیز را در بخشی که از قبل هست عوض می‌کند: چیزی که در چند جا بود یک جا می‌آید، یا کاری که رها می‌شد دنبال می‌شود. همه خاموش شروع می‌شوند."
        >
          {rows(changes)}
        </Card>
      )}
      {steps.length > 0 && (
        <Card
          title="صفحهٔ اول، قدم به قدم"
          hint="هر کلید فقط همان یک چیز را عوض می‌کند و به بقیهٔ داشبورد دست نمی‌زند. می‌شود یکی را روشن کرد، دید و بعد سراغ بعدی رفت. فقط کلید آخر کل صفحهٔ اول را عوض می‌کند."
        >
          {rows(steps)}
        </Card>
      )}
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

type DashboardTab = 'roles' | 'cards' | 'order';

/** The home page of each desk (and of a role that differs from its desk), the cards nobody can hide, and the length of the page. */
const RoleHomes: React.FC = () => {
  const { org, appSettings } = usePortal();
  const { value: layouts, set } = useSetting<Record<string, HomeCardId[]>>('portal.homeLayouts');
  const { value: fixed, set: setFixed } = useSetting<HomeCardId[]>('portal.homeFixed');
  const { value: rows } = useSetting<number | null>('portal.homeRows');
  const [key, setKey] = useState('sales');
  const deskOf = (id: string) => org.roles.find((r) => roleLayout(r.id) === id)?.desk || EVERYONE;
  const own = org.roles.filter((r) => layouts[roleLayout(r.id)]);
  const free = org.roles.filter((r) => r.kind === 'job' && !layouts[roleLayout(r.id)]);
  const cards = layouts[key] ?? layouts[deskOf(key)] ?? DEFAULT_LAYOUTS[EVERYONE];
  const shown = cleanCards([...fixed.filter((id) => !cards.includes(id)), ...cards]);
  const isRole = key.startsWith('role:');
  const start = isRole ? layouts[deskOf(key)] : DEFAULT_LAYOUTS[key];
  return (
    <>
      {!featureOn(appSettings, 'roleHome') && (
        <p className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">«خانهٔ تازه بر اساس نقش» در «بخش‌های پرتال» خاموش است؛ تا روشن نشود، همه همان داشبورد فعلی را می‌بینند و چیدمان این صفحه اثری ندارد.</p>
      )}
      <Card id="settings-portal.homeLayouts" title="خانهٔ هر نقش" hint="هر همکار خانهٔ میز نقش خودش را می‌بیند و می‌تواند برای خودش کارت‌ها را جابه‌جا، پنهان یا اضافه کند. کارتی که برای کسی چیزی ندارد، برایش دیده نمی‌شود.">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="چیدمان کدام نقش">
          {[...LAYOUT_OWNERS, ...own.map((r) => ({ id: roleLayout(r.id), label: r.name }))].map((o) => (
            <button key={o.id} type="button" aria-pressed={key === o.id} onClick={() => setKey(o.id)} className={chipClass(key === o.id)}>
              {o.label}
            </button>
          ))}
          <select
            aria-label="چیدمان جدا برای یک نقش"
            value=""
            onChange={(e) => {
              const id = roleLayout(e.target.value);
              set({ ...layouts, [id]: layouts[deskOf(id)] ?? DEFAULT_LAYOUTS[EVERYONE] });
              setKey(id);
            }}
            className={`${inputClass} !w-auto !py-1.5 text-xs`}
          >
            <option value="">چیدمان جدا برای یک نقش…</option>
            {free.map((r) => (
              <option key={r.id} value={r.id}>{r.name}</option>
            ))}
          </select>
        </div>
        <HomeCardList
          key={key}
          shown={shown}
          others={HOME_CARDS.map((c) => c.id).filter((id) => !shown.includes(id))}
          fixed={fixed}
          rows={rows ?? HOME_ROWS.default}
          removeLabel="برداشتن"
          onChange={(next) => set({ ...layouts, [key]: next })}
        />
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {start && !sameSetting(cards, start) && (
            <button type="button" onClick={() => set({ ...layouts, [key]: start })} className="inline-flex items-center gap-1.5 min-h-9 text-xs font-bold text-muted hover:text-ink">
              <RotateCcw className="w-3.5 h-3.5" /> {isRole ? 'مثل میزِ همین نقش' : 'بازگشت این میز به پیش‌فرض'}
            </button>
          )}
          {isRole && (
            <button
              type="button"
              onClick={() => {
                const { [key]: _gone, ...rest } = layouts;
                set(rest);
                setKey(deskOf(key));
              }}
              className="inline-flex items-center gap-1.5 min-h-9 text-xs font-bold text-danger-700 hover:underline"
            >
              برداشتن چیدمان جدای این نقش
            </button>
          )}
        </div>
        <SettingNote settingKey="portal.homeLayouts" />
      </Card>
      <Card title="برای همهٔ نقش‌ها">
        <SettingFrame settingKey="portal.homeFixed">
          <div className="flex flex-wrap gap-1.5">
            {HOME_CARDS.map(({ id, label }) => (
              <button key={id} type="button" aria-pressed={fixed.includes(id)} onClick={() => setFixed(cleanCards(fixed.includes(id) ? fixed.filter((x) => x !== id) : [...fixed, id]))} className={chipClass(fixed.includes(id))}>
                {label}
              </button>
            ))}
          </div>
        </SettingFrame>
        <Setting settingKey="portal.homeRows" />
      </Card>
    </>
  );
};

/** The home page of every role, which cards are switched on at all, and the order of the older dashboard. */
export const DashboardPage: React.FC<{ first?: DashboardTab }> = ({ first = 'roles' }) => {
  const { value: cards, set: setCards } = useSetting<Record<string, boolean>>('portal.dashboardCards');
  const { value: order, set: setOrder } = useSetting<string[]>('portal.dashboardDefaultOrder');
  const centre = useCentre();
  const [tab, setTab] = useState<DashboardTab>(first);
  const builtIn = dashboardOrder([]).join('|');
  const tabs: { id: DashboardTab; label: string }[] = [
    { id: 'roles', label: 'خانهٔ هر نقش' },
    { id: 'cards', label: 'کدام کارت‌ها' },
    { id: 'order', label: 'ترتیب داشبورد قبلی' },
  ];
  return (
    <>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="کارت‌های داشبورد">
        {tabs.map((t) => (
          <button key={t.id} type="button" aria-pressed={tab === t.id} onClick={() => setTab(t.id)} className={chipClass(tab === t.id)}>{t.label}</button>
        ))}
      </div>
      {tab === 'roles' && <RoleHomes />}
      {tab === 'cards' && (
        <Card id="settings-portal.dashboardCards" title="کارت‌های داشبورد" hint="کارت‌های خاموش برای هیچ‌کس نمایش داده نمی‌شوند. «آخرین اخبار» همیشه روشن است.">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {DASHBOARD_CARDS.map((card) => (
              <label key={card.id} className="flex items-start gap-3 p-3 rounded-xl bg-surface cursor-pointer">
                <input
                  type="checkbox"
                  checked={cards[card.id] !== false}
                  onChange={(e) => {
                    const { [card.id]: _was, ...rest } = cards;
                    setCards(e.target.checked ? rest : { ...rest, [card.id]: false });
                  }}
                  className="mt-0.5 w-4 h-4 accent-red-700"
                />
                <span>
                  <span className="block text-xs font-bold text-ink">{card.label}</span>
                  <span className="block text-xs text-muted mt-0.5 leading-relaxed">{card.hint}</span>
                </span>
              </label>
            ))}
          </div>
          <SettingNote settingKey="portal.dashboardCards" />
        </Card>
      )}
      {tab === 'order' && (
        <Card
          id="settings-portal.dashboardDefaultOrder"
          title="ترتیب پیش‌فرض برای همه"
          hint="برای همکارانی که ترتیب خودشان را نچیده‌اند. روی گوشی کارت‌ها به همین ترتیب زیر هم می‌آیند؛ روی کامپیوتر هر کارت در بخش خودش از صفحه می‌ماند."
        >
          <DashboardOrderList order={dashboardOrder(order)} shown={DASHBOARD_LAYOUT.map((c) => c.id).filter((id) => !isHomeStepCard(id) || centre.value<FeatureState>(`feature.${HOME_STEPS[id]}`) !== 'off')} onChange={(next) => setOrder(next.join('|') === builtIn ? [] : next)} />
          <SettingNote settingKey="portal.dashboardDefaultOrder" />
        </Card>
      )}
    </>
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
