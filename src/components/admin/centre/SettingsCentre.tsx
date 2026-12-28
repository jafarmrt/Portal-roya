import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Building2, HeartHandshake, History, LayoutDashboard, PlugZap, Search, Server, ShieldCheck, UserPlus, Users, Workflow, X } from 'lucide-react';
import { HISTORY_PAGE, pageInfo, SETTINGS_GROUPS, settingField, type SettingsGroupId, type SettingsPageId, type SettingsPageInfo, visiblePages } from '../../../../shared/settingsCentre';
import { usePortal } from '../../../context/PortalContext';
import { api } from '../../../lib/api';
import { toPersianDigits } from '../../../lib/jalali';
import { inputClass } from '../../common/Modal';
import { SkeletonRows } from '../../common/Placeholder';
import { useNameOf } from '../../recruitment/parts';
import { AccessTable } from './AccessTable';
import { ConnectionsPage, RahkaranPage, SystemsPage } from './ConnectionPages';
import { CrmSettingsPage } from './CrmPages';
import { BoxesPage, CategoriesPage, EmojisPage, EventsPage, OccasionsPage, ThanksSettingsPage } from './CulturePages';
import { HistoryPage } from './HistoryPage';
import { MenuBuilderPage } from './MenuBuilder';
import { DashboardPage, FeaturesPage, LookPage, PilotPage, WorkLinksPage } from './MenuPages';
import { ManagedListPage, RolesPage, SubstitutesPage, UnitsPage } from './OrgPages';
import { FieldCards } from './parts';
import { SalesSettingsPage } from './SalesPages';
import { SaveBar } from './SaveBar';
import { searchSettings, settingsIndex } from './search';
import { ErrorsPage, JobsPage, ServerStatusCard } from './ServerPage';
import { CentreProvider, useCentre } from './store';
import { useSettingsForms } from './useSettingsForms';
import { FormsPage, MeetNumbersPage, MeetOcrPage, OnboardingPage } from './WorkPages';

const GROUP_ICONS: Record<SettingsGroupId, React.ReactNode> = {
  org: <Building2 />,
  access: <ShieldCheck />,
  menu: <LayoutDashboard />,
  forms: <Workflow />,
  recruitment: <UserPlus />,
  meetings: <Users />,
  culture: <HeartHandshake />,
  connections: <PlugZap />,
  server: <Server />,
};

const LAST_PAGE = 'portal:settings-tab';
function lastPage() {
  try {
    return localStorage.getItem(LAST_PAGE);
  } catch {
    return null;
  }
}

/** Where the search, the history or the save bar asked to go; `at` lets the same place be asked for twice. */
interface Target {
  key: string;
  at: number;
}

/** A role of the organisation is opened, not scrolled to. */
const ROLE_TARGET = 'org-role.';
/** «org-role.unit-head@12»: the role, and the unit it is asked for when it is held for one. */
const askedIn = (key: string) => {
  const [roleId, unitId] = key.slice(ROLE_TARGET.length).split('@');
  return { roleId, unitId };
};
const nameIn = (key: string) => key.slice(key.indexOf('.') + 1);

interface Health {
  connectionErrors: number;
  server: 'ok' | 'warning' | null;
}

function pageBody(id: SettingsPageId, target: Target | null, onChecked: () => void): React.ReactNode {
  switch (id) {
    case 'units':
      return <UnitsPage />;
    case 'unit-list':
      return <ManagedListPage key="units" list="departments" />;
    case 'locations':
      return <ManagedListPage key="locations" list="locations" />;
    case 'roles':
      return <RolesPage asked={target?.key.startsWith(ROLE_TARGET) ? { ...askedIn(target.key), at: target.at } : undefined} />;
    case 'substitutes':
      return <SubstitutesPage />;
    case 'access':
      return <AccessTable />;
    case 'menu-builder':
      return <MenuBuilderPage />;
    case 'features':
      return <FeaturesPage />;
    case 'pilot':
      return <PilotPage />;
    case 'dashboard':
      return <DashboardPage key={target?.at} first={target?.key === 'portal.dashboardDefaultOrder' ? 'order' : target?.key === 'portal.dashboardCards' ? 'cards' : 'roles'} />;
    case 'work':
      return <WorkLinksPage />;
    case 'look':
      return <LookPage />;
    case 'forms':
      return <FormsPage />;
    case 'onboarding':
      return <OnboardingPage />;
    case 'meet-numbers':
      return <MeetNumbersPage />;
    case 'meet-ocr':
      return <MeetOcrPage />;
    case 'categories':
      return <CategoriesPage />;
    case 'boxes':
      return <BoxesPage />;
    case 'occasions':
      return <OccasionsPage />;
    case 'emojis':
      return <EmojisPage />;
    case 'events':
      return <EventsPage />;
    case 'thanks':
      return <ThanksSettingsPage />;
    case 'connections':
      return <ConnectionsPage onChecked={onChecked} />;
    case 'rahkaran':
      return <RahkaranPage />;
    case 'sales':
      return <SalesSettingsPage />;
    case 'crm':
      return <CrmSettingsPage />;
    case 'systems':
      return <SystemsPage />;
    case 'server':
      return <ServerStatusCard />;
    case 'jobs':
      return <JobsPage />;
    case 'errors':
      return <ErrorsPage />;
    default:
      return <FieldCards page={id} title={pageInfo(id)?.label} />;
  }
}

const Centre: React.FC = () => {
  const { can, isAdmin, focusId, setActiveTab, org } = usePortal();
  const centre = useCentre();
  const nameOf = useNameOf();
  const { forms } = useSettingsForms();
  const [query, setQuery] = useState('');
  const [target, setTarget] = useState<Target | null>(null);
  const [health, setHealth] = useState<Health | null>(null);

  const pages = useMemo(() => visiblePages({ isAdmin, can }), [isAdmin, can]);
  const groups = SETTINGS_GROUPS.filter((g) => pages.some((p) => p.group === g.id));
  const allowed = (id: string | null | undefined) => (id === HISTORY_PAGE ? HISTORY_PAGE : pages.find((p) => p.id === pageInfo(id)?.id)?.id);
  const current = allowed(focusId) ?? allowed(lastPage()) ?? pages[0]?.id;
  const page: SettingsPageInfo | undefined = pages.find((p) => p.id === current);

  const loadHealth = useCallback(() => void api.get<Health>('/api/settings/health').then(setHealth).catch(() => undefined), []);
  useEffect(loadHealth, [loadHealth]);

  useEffect(() => {
    try {
      if (current) localStorage.setItem(LAST_PAGE, current);
    } catch {
      // Without storage the settings open at their first page.
    }
  }, [current]);

  const go = (id: string, key?: string) => {
    if (id !== focusId) setActiveTab('admin', id);
    setTarget(key ? { key, at: Date.now() } : null);
  };
  const openKey = (key: string) => {
    const field = settingField(key);
    if (field) go(field.page, key);
    else if (key.startsWith('role.') || key.startsWith('orgRole.')) go('access');
    else if (key.startsWith('holder.')) {
      go('roles', `${ROLE_TARGET}${nameIn(key)}`);
    } else if (key.startsWith('unit.')) go('units', `org-unit.${nameIn(key)}`);
  };

  // The setting asked for is scrolled to and marked for a moment. Some come only once their data has
  // loaded, so it looks again for a couple of seconds.
  useEffect(() => {
    if (!target) return;
    let tries = 0;
    let timer = 0;
    const find = () => {
      const el = document.getElementById(`settings-${target.key}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.classList.add('ring-2', 'ring-red-300', 'ring-offset-4');
        window.setTimeout(() => el.classList.remove('ring-2', 'ring-red-300', 'ring-offset-4'), 2500);
      } else if (++tries < 20) timer = window.setTimeout(find, 100);
    };
    timer = window.setTimeout(find, 0);
    return () => window.clearTimeout(timer);
  }, [target]);

  const index = useMemo(() => settingsIndex({ pages, has: centre.has, value: centre.value, nameOf, forms, isAdmin, org }), [pages, centre, nameOf, forms, isAdmin, org]);
  const results = useMemo(() => searchSettings(index, forms, query), [index, forms, query]);
  const asked = query.trim();
  const [all, setAll] = useState(false);
  useEffect(() => setAll(false), [query]);
  const shownResults = all ? results : results.slice(0, 12);

  if (!current) return null;

  const changedOn = (p: SettingsPageInfo) => centre.changes.some((key) => (settingField(key)?.page ?? (/^(role|orgRole)\./.test(key) ? 'access' : '')) === p.id);
  const badge = (id: SettingsGroupId) => {
    if (pages.some((p) => p.group === id && changedOn(p))) return <span className="w-2 h-2 rounded-full bg-amber-500" role="img" aria-label="ذخیره نشده" title="ذخیره نشده" />;
    if (id === 'connections' && health && health.connectionErrors > 0) return <span className="px-2 py-0.5 rounded-lg bg-danger-100 text-danger-800 text-xs font-bold">{toPersianDigits(health.connectionErrors)} خطا</span>;
    if (id === 'server' && health?.server === 'ok') return <span className="px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 text-xs font-bold">سالم</span>;
    if (id === 'server' && health?.server === 'warning') return <span className="px-2 py-0.5 rounded-lg bg-danger-100 text-danger-800 text-xs font-bold">هشدار</span>;
    return null;
  };
  const navClass = (active: boolean) =>
    `w-full flex items-center gap-2.5 text-right px-3 py-2.5 rounded-xl text-sm font-bold transition-colors [&>svg]:w-4.5 [&>svg]:h-4.5 [&>svg]:shrink-0 ${active ? 'bg-brand-soft text-brand-strong' : 'text-ink hover:bg-surface'}`;
  const siblings = page ? pages.filter((p) => p.group === page.group) : [];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-black text-ink">مرکز تنظیمات</h1>
        <p className="text-sm text-muted">همهٔ تنظیمات پرتال در یک جا. هر نفر فقط بخش‌هایی را می‌بیند که اجازهٔ ویرایششان را دارد.</p>
      </div>

      <div className="lg:grid lg:grid-cols-[17rem_minmax(0,1fr)] lg:gap-5 space-y-4 lg:space-y-0 lg:items-start">
        <div className="bg-white p-3 rounded-3xl border border-line/70 shadow-card space-y-2 lg:sticky lg:top-24">
          <form
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              if (results[0]) go(results[0].page, results[0].target);
            }}
            className="relative"
          >
            <Search className="w-4 h-4 text-muted absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label="جستجو در تنظیمات"
              placeholder="جست‌وجو در تنظیمات"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className={`${inputClass} !pr-9 !pl-9 [&::-webkit-search-cancel-button]:hidden`}
            />
            {query && (
              <button type="button" onClick={() => setQuery('')} aria-label="پاک کردن جست‌وجو" className="absolute left-2 top-1/2 -translate-y-1/2 p-1 text-muted hover:text-ink">
                <X className="w-4 h-4" />
              </button>
            )}
          </form>
          {/* A phone has no room for the groups, so it gets a drop-down. */}
          <label className="lg:hidden block">
            <span className="sr-only">بخش تنظیمات</span>
            <select className={inputClass} value={current} onChange={(e) => go(e.target.value)}>
              {groups.map((g) => (
                <optgroup key={g.id} label={g.label}>
                  {pages.filter((p) => p.group === g.id).map((p) => (
                    <option key={p.id} value={p.id}>{p.label}</option>
                  ))}
                </optgroup>
              ))}
              <option value={HISTORY_PAGE}>سابقهٔ تغییرها</option>
            </select>
          </label>
          <nav aria-label="بخش‌های تنظیمات" className="hidden lg:block">
            <ul className="space-y-0.5">
              {groups.map((g) => (
                <li key={g.id}>
                  <button type="button" aria-current={page?.group === g.id ? 'page' : undefined} onClick={() => go(pages.find((p) => p.group === g.id)!.id)} className={navClass(page?.group === g.id)}>
                    {GROUP_ICONS[g.id]}
                    <span className="flex-1">{g.label}</span>
                    {badge(g.id)}
                  </button>
                </li>
              ))}
              <li className="pt-2 mt-2 border-t border-line">
                <button type="button" aria-current={current === HISTORY_PAGE ? 'page' : undefined} onClick={() => go(HISTORY_PAGE)} className={navClass(current === HISTORY_PAGE)}>
                  <History />
                  <span className="flex-1">سابقهٔ تغییرها</span>
                </button>
              </li>
            </ul>
          </nav>
        </div>

        <div className="space-y-4 min-w-0">
          {asked && (
            <section aria-label="نتیجهٔ جست‌وجو" className="bg-white p-4 sm:p-5 rounded-3xl border border-line/70 shadow-card space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-sm font-black text-ink">نتیجهٔ جست‌وجوی «{asked}»</h2>
                <span role="status" className="text-xs text-muted">{results.length ? `${toPersianDigits(results.length)} جا` : 'چیزی پیدا نشد'}</span>
              </div>
              {results.length > 0 && (
                <ul className="flex flex-wrap gap-2">
                  {shownResults.map((r) => (
                    <li key={r.id}>
                      <button type="button" onClick={() => go(r.page, r.target)} className="px-3 py-1.5 rounded-xl border border-line-strong text-xs font-bold text-ink text-right hover:bg-surface">
                        <span className="text-muted">{r.where}:</span> {r.title}
                      </button>
                    </li>
                  ))}
                  {results.length > shownResults.length && (
                    <li>
                      <button type="button" onClick={() => setAll(true)} className="px-3 py-1.5 text-xs font-bold text-brand-strong hover:underline">
                        {toPersianDigits(results.length - shownResults.length)} جای دیگر
                      </button>
                    </li>
                  )}
                </ul>
              )}
            </section>
          )}

          {siblings.length > 1 && (
            <div role="group" aria-label={`صفحه‌های ${SETTINGS_GROUPS.find((g) => g.id === page?.group)?.label ?? ''}`} className="hidden lg:flex flex-wrap gap-2">
              {siblings.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-current={p.id === current ? 'page' : undefined}
                  title={p.hint}
                  onClick={() => go(p.id)}
                  className={`px-4 py-2 rounded-xl text-xs font-bold border transition-colors ${p.id === current ? 'bg-action text-white border-action' : 'bg-white text-ink border-line-strong hover:bg-surface'}`}
                >
                  {p.label}
                  {changedOn(p) && <span className="inline-block w-1.5 h-1.5 ms-1.5 rounded-full bg-amber-500 align-middle" aria-label="ذخیره نشده" />}
                </button>
              ))}
            </div>
          )}

          {current === HISTORY_PAGE ? <HistoryPage onOpen={openKey} /> : pageBody(current as SettingsPageId, target, loadHealth)}
          <SaveBar onOpen={openKey} />
        </div>
      </div>
    </div>
  );
};

/** «مرکز تنظیمات»: every setting of the portal in nine groups, with one search box, one save bar and one history. */
export const SettingsCentre: React.FC = () => (
  <CentreProvider loading={<div className="bg-white p-5 rounded-3xl border border-line/70 shadow-card"><SkeletonRows rows={6} tall /></div>}>
    <Centre />
  </CentreProvider>
);
