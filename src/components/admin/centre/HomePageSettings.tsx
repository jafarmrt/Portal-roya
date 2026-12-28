import React, { useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, GripVertical, RotateCcw } from 'lucide-react';
import { DASHBOARD_LAYOUT, DASHBOARD_ZONE_LABELS, type DashboardCardKey, dashboardOrder, HOME_STEPS, isHomeStepCard } from '../../../../shared/dashboard';
import { type GridCard, type GridCardId, gridOf, GRID_CARDS, moveTo } from '../../../../shared/dashboardGrid';
import { featureInfo, type FeatureKey, type FeatureState, featureOfCard } from '../../../../shared/features';
import { cleanCards, DEFAULT_LAYOUTS, EVERYONE, HOME_CARDS, HOME_ROWS, type HomeCardId, LAYOUT_OWNERS, roleLayout } from '../../../../shared/homeCards';
import { ADMIN_ROLE_ID } from '../../../../shared/permissions';
import { fieldsOf, isOffered, sameSetting } from '../../../../shared/settingsCentre';
import { usePortal } from '../../../context/PortalContext';
import { toPersianDigits } from '../../../lib/jalali';
import { inputClass, secondaryButtonClass } from '../../common/Modal';
import { DASHBOARD_CARDS, type DashboardCardId } from '../../dashboard/dashboardCards';
import { CardBoard } from '../../dashboard/CardBoard';
import { LayoutPreview } from '../../dashboard/DashboardLayoutModal';
import { HomeCardList } from '../../dashboard/home/HomeCardList';
import { useCardDrag } from '../../dashboard/useCardDrag';
import { Card, chipClass, Setting, SettingFrame, SettingNote } from './parts';
import { useCentre, useSetting } from './store';
import { FeatureRows, FeatureSwitch, NameAndHint, SeeAsColleague, useLaunchDates, WaitsFor } from './switches';

// «صفحهٔ اول»: everything that changes the first page of the portal, on one page. The cards and their order, how
// they work, and who tries what is in preview. The home page of each role, which took their place, comes last and only
// where it was left on or in preview (see `isOffered`).

const fa = toPersianDigits;
const ROLE_HOME: FeatureKey = 'roleHome';
const CARD_SIZES: FeatureKey = 'cardSizes';
const MY_DESK: FeatureKey = 'myDesk';

/** «خاموش» or «روشن» for a card that has no pilot stage. */
const CardSwitch: React.FC<{ label: string; on: boolean; onChange: (on: boolean) => void }> = ({ label, on, onChange }) => (
  <div role="radiogroup" aria-label={`وضعیت ${label}`} className="flex flex-wrap gap-1.5">
    {[false, true].map((value) => (
      <button key={String(value)} type="button" role="radio" aria-checked={on === value} onClick={() => on !== value && onChange(value)} className={chipClass(on === value)}>
        {value ? 'روشن' : 'خاموش'}
      </button>
    ))}
  </div>
);

/** What is said about a setting that covers the whole list, by name: two of them share the end of it. */
const ListNote: React.FC<{ settingKey: string; name: string }> = ({ settingKey, name }) => {
  const centre = useCentre();
  if (!centre.changed(settingKey) && !centre.problem(settingKey) && sameSetting(centre.value(settingKey), centre.defaultOf(settingKey))) return null;
  return (
    <div className="flex flex-wrap items-baseline gap-x-2 text-xs">
      <span className="font-bold text-ink">{name}:</span>
      <SettingNote settingKey={settingKey} />
    </div>
  );
};

/** Which cards are on for anyone, from what is chosen on this page. */
function useCardsOn() {
  const centre = useCentre();
  const { value: switched } = useSetting<Record<string, boolean>>('portal.dashboardCards');
  const stateOf = (feature: FeatureKey) => centre.value<FeatureState>(`feature.${feature}`);
  /** The part of the portal a card shows, when it is off for everyone. */
  const partOff = (id: string) => {
    const part = featureOfCard(id);
    return part && stateOf(part) === 'off' ? part : null;
  };
  /** With «میز من» on for everyone, «کار امروز من» stands in the place of the list of what waits. */
  const replaced = (id: string) => id === 'myTasks' && stateOf(MY_DESK) === 'on';
  const on = (id: DashboardCardKey) => !replaced(id) && (isHomeStepCard(id) ? stateOf(HOME_STEPS[id]) !== 'off' : switched[id] !== false && !partOff(id));
  return { stateOf, partOff, replaced, on };
}

/** The part a card needs that stands on the page by itself, without a switch in the list of cards. */
const OWN_PART: Partial<Record<GridCardId, FeatureKey>> = { firstWeek: 'firstWeek', onboarding: 'recruitment', posts: 'recruitment', hr: 'hrServices' };

/** «اندازه و چینش کارت‌ها»: its switch, and the places and widths everyone starts with. */
const Sizes: React.FC<{ dates: Partial<Record<string, string>> }> = ({ dates }) => {
  const { stateOf, on } = useCardsOn();
  const { value: cards, set } = useSetting<GridCard[]>('portal.dashboardDefaultGrid');
  const shown = GRID_CARDS.map((c) => c.id).filter((id) => {
    const part = OWN_PART[id];
    if (part) return stateOf(part) !== 'off';
    // With «شروع روز» on for everyone, the day's mood is part of the welcome.
    if (id === 'mood' && stateOf('dayStart') === 'on') return false;
    return id === 'profile' || on(id as DashboardCardKey);
  });
  return (
    <Card
      id="settings-portal.dashboardDefaultGrid"
      title="چیدمان اولیه با اندازهٔ کارت‌ها"
      hint="هر کارت یک سوم، دو سوم یا تمام یک ردیف را می‌گیرد. کارت را بگیرید و روی جای تازه‌اش رها کنید. همکاران با این چیدمان شروع می‌کنند و هر کس بعد آن را به سلیقهٔ خودش عوض می‌کند. کارتی که برای کسی چیزی ندارد، برایش جایی نمی‌گیرد."
    >
      <FeatureRows features={[CARD_SIZES]} dates={dates} />
      <CardBoard cards={gridOf(cards)} shown={shown} onChange={set} />
      <SettingNote settingKey="portal.dashboardDefaultGrid" />
    </Card>
  );
};

/** Every card of the first page in its order: on or off, for the pilot group alone, up or down. */
const Cards: React.FC<{ dates: Partial<Record<string, string>> }> = ({ dates }) => {
  const { setActiveTab } = usePortal();
  const { stateOf, partOff, replaced, on } = useCardsOn();
  const { value: switched, set: setSwitched } = useSetting<Record<string, boolean>>('portal.dashboardCards');
  const { value: saved, set: setOrder } = useSetting<string[]>('portal.dashboardDefaultOrder');
  const order = dashboardOrder(saved);
  // With the cards by size on for everyone, their places are chosen on the board and nobody sees this order.
  const sized = stateOf(CARD_SIZES) === 'on';
  const shown = order.filter(on);
  const place = (next: DashboardCardKey[]) => setOrder(next.join('|') === dashboardOrder([]).join('|') ? [] : next);
  const move = (id: DashboardCardKey, delta: -1 | 1) => {
    // Swaps with its neighbour on the page; the cards that are off keep their place in between.
    const neighbour = shown[shown.indexOf(id) + delta];
    if (!neighbour) return;
    place(order.map((c) => (c === id ? neighbour : c === neighbour ? id : c)));
  };
  const { cardProps, cardClass } = useCardDrag<DashboardCardKey>((id, target) => place(moveTo(order, id, target)));
  const setCard = (id: DashboardCardId, value: boolean) => {
    const { [id]: _was, ...rest } = switched;
    setSwitched(value ? rest : { ...rest, [id]: false });
  };

  const row = (id: DashboardCardKey | 'notices') => {
    // The notice board stands above them all, so it has no number and does not move.
    const at = id === 'notices' ? -1 : shown.indexOf(id);
    const step = id !== 'notices' && isHomeStepCard(id) ? HOME_STEPS[id] : null;
    const card = DASHBOARD_CARDS.find((c) => c.id === id);
    const spot = DASHBOARD_LAYOUT.find((c) => c.id === id);
    const label = spot?.label ?? card?.label ?? id;
    const hint = step ? featureInfo(step).hint : (card?.hint ?? 'خبرها، اطلاعیه‌ها و بخشنامه‌های منتشرشده.');
    const off = partOff(id);
    const movable = at >= 0 && !sized;
    return (
      <li key={id} id={step ? `settings-feature.${step}` : undefined} {...(movable && cardProps(id as DashboardCardKey))} className={`py-2.5 flex flex-wrap sm:flex-nowrap items-start gap-x-3 gap-y-2 scroll-mt-28 bg-white rounded-xl ${movable ? cardClass(id as DashboardCardKey) : ''}`}>
        <span data-drag-handle={movable || undefined} className={`w-5 pt-0.5 flex flex-col items-center gap-1 text-xs font-bold text-faint tabular-nums shrink-0 ${movable ? 'touch-none cursor-grab' : ''}`}>
          {movable && <>{fa(at + 1)}<GripVertical className="w-4 h-4" aria-hidden="true" /></>}
        </span>
        <div className="flex-1 min-w-0 basis-48 space-y-1">
          <NameAndHint label={label} hint={hint} />
          <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-faint">
            {!(sized && spot) && <span>{spot ? DASHBOARD_ZONE_LABELS[spot.zone] : 'بالاتر از همهٔ کارت‌ها'}</span>}
            {(id === 'tools' || id === 'unit') && (
              <button type="button" onClick={() => setActiveTab('admin', 'work')} className="font-bold text-brand hover:underline">{id === 'tools' ? 'لینک‌های هر میز' : 'مدیر واحد چه می‌بیند'}</button>
            )}
          </p>
          {step && <SettingNote settingKey={`feature.${step}`} />}
        </div>
        <div className="space-y-1 ms-8 sm:ms-0">
          {step ? (
            <>
              <FeatureSwitch feature={step} label={label} launchedAt={dates[step]} />
              <WaitsFor feature={step} />
            </>
          ) : replaced(id) ? (
            <p className="text-xs text-muted">کارت «کار امروز من» جای آن را گرفته است.</p>
          ) : card && !off ? (
            <CardSwitch label={label} on={switched[card.id] !== false} onChange={(value) => setCard(card.id, value)} />
          ) : off ? (
            <p className="text-xs text-muted">
              بخش «{featureInfo(off).label}» خاموش است.{' '}
              <button type="button" onClick={() => setActiveTab('admin', 'features')} className="font-bold text-brand hover:underline">بخش‌های پرتال</button>
            </p>
          ) : (
            <p className="text-xs text-muted">همیشه روشن</p>
          )}
        </div>
        <span className="flex shrink-0 w-[3.5rem]">
          {movable && id !== 'notices' && (
            <>
              <button type="button" onClick={() => move(id, -1)} disabled={at === 0} aria-label={`بالا بردن ${label}`} className="p-1.5 rounded-lg hover:bg-surface disabled:opacity-30"><ArrowUp className="w-4 h-4" /></button>
              <button type="button" onClick={() => move(id, 1)} disabled={at === shown.length - 1} aria-label={`پایین بردن ${label}`} className="p-1.5 rounded-lg hover:bg-surface disabled:opacity-30"><ArrowDown className="w-4 h-4" /></button>
            </>
          )}
        </span>
      </li>
    );
  };
  const roleHome = stateOf(ROLE_HOME);

  return (
    <Card
      id="settings-portal.dashboardCards"
      title="کارت‌های صفحهٔ اول"
      hint={sized ? 'هر کارت را همین‌جا روشن یا خاموش کنید؛ جا و اندازه‌اش در «چیدمان اولیه با اندازهٔ کارت‌ها» است.' : 'هر کارت را همین‌جا روشن یا خاموش و جابه‌جا کنید؛ کارت بدون شماره خاموش است. این ترتیب برای همکارانی است که چیدمان خودشان را ندارند. روی گوشی کارت‌ها به همین ترتیب زیر هم می‌آیند و روی رایانه هر کارت در ستون خودش می‌ماند.'}
    >
      {roleHome !== 'off' && (
        <p className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
          {roleHome === 'on' ? '«خانهٔ تازه بر اساس نقش» برای همه روشن است؛ تا خاموش نشود کسی این کارت‌ها را نمی‌بیند.' : '«خانهٔ تازه بر اساس نقش» در پیش‌نمایش است؛ شما و گروه آزمایشی به‌جای این کارت‌ها آن را می‌بینید.'}
        </p>
      )}
      {/* A card that is off stays in its place, without a number: nothing jumps when it is switched. */}
      <ol id="settings-portal.dashboardDefaultOrder" className="divide-y divide-line/70 scroll-mt-28" aria-label="ترتیب کارت‌ها">
        {row('notices')}
        {order.map(row)}
      </ol>
      <ListNote settingKey="portal.dashboardDefaultOrder" name="ترتیب کارت‌ها" />
      <ListNote settingKey="portal.dashboardCards" name="کارت‌های خاموش" />
      {!sized && <LayoutPreview order={shown} />}
    </Card>
  );
};

/** Who sees what is in preview; the group itself is for every part of the portal, so it is chosen on its own page. */
const WhoTries: React.FC = () => {
  const { roles, setActiveTab } = usePortal();
  const { value: levels } = useSetting<string[]>('pilot.roles');
  const { value: people } = useSetting<string[]>('pilot.people');
  const names = roles.filter((r) => r.id !== ADMIN_ROLE_ID && levels.includes(r.id)).map((r) => `همهٔ «${r.name}»ها`);
  return (
    <Card
      title="چه کسی «پیش‌نمایش» را می‌بیند"
      action={<button type="button" onClick={() => setActiveTab('admin', 'pilot')} className={secondaryButtonClass}>تغییر گروه آزمایشی</button>}
    >
      <p className="text-xs text-ink-soft leading-relaxed">{['ادمین', ...names, ...(people.length > 0 ? [`${fa(people.length)} همکار`] : [])].join('، ')}. این گروه برای همهٔ بخش‌های پرتال یکی است.</p>
      <SeeAsColleague />
    </Card>
  );
};

/** The home page of each desk (and of a role that differs from its desk), the cards nobody can hide, and the length of the page. */
const RoleHomes: React.FC = () => {
  const { org } = usePortal();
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

/** `openRoles`: whether the search asked for something of the home page by role. */
export const HomePageSettings: React.FC<{ openRoles?: boolean }> = ({ openRoles = false }) => {
  const dates = useLaunchDates();
  const [open, setOpen] = useState(openRoles);
  // What is saved decides: the switch stays in sight until «خاموش» is saved.
  const roleHomeOffered = isOffered(`feature.${ROLE_HOME}`, useCentre().saved<FeatureState>(`feature.${ROLE_HOME}`));
  const ofCards = new Set<FeatureKey>([...Object.values(HOME_STEPS), ROLE_HOME, CARD_SIZES, MY_DESK]);
  const switches = fieldsOf('dashboard').flatMap((f) => (f.key.startsWith('feature.') ? [f.key.slice('feature.'.length) as FeatureKey] : []));
  return (
    <>
      <Card title="کارها در «میز من»" hint="صفحهٔ اول می‌گوید در رویا چه خبر است و «میز من» می‌گوید هر همکار امروز چه کار دارد. این کلید هر دو را با هم می‌آورد: برگهٔ «میز من» و کارتی که از صفحهٔ اول به آن می‌رود.">
        <FeatureRows features={[MY_DESK]} dates={dates} />
      </Card>
      <Cards dates={dates} />
      <Sizes dates={dates} />
      <Card title="کارت‌ها چطور کار کنند" hint="هر کلید یک چیز را در کارت‌هایی که از قبل هست عوض می‌کند و کارت تازه‌ای نمی‌آورد.">
        <FeatureRows features={switches.filter((f) => !ofCards.has(f))} dates={dates} />
      </Card>
      <WhoTries />
      {roleHomeOffered && (
        <>
          <Card title="خانهٔ نقش‌ها به‌جای این صفحه" hint="تنها کلیدی که کل صفحهٔ اول را عوض می‌کند: کارت‌های بالا کنار می‌روند و خانه‌ای می‌آید که نقش هر همکار تعیین می‌کند. با کلید تک‌تک کارت‌ها دیگر نیازی به آن نیست؛ خاموش و ذخیره که شود، از این صفحه هم برداشته می‌شود.">
            <FeatureRows features={[ROLE_HOME]} dates={dates} />
            <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex items-center gap-1.5 text-xs font-bold text-brand hover:underline">
              <ChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} /> چیدمان خانهٔ هر نقش
            </button>
          </Card>
          {open && <RoleHomes />}
        </>
      )}
    </>
  );
};
