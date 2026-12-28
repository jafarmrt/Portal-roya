import React from 'react';
import { ExternalLink, LayoutGrid, Store } from 'lucide-react';
import { deskLabel } from '../../../../shared/desks';
import { usePortal } from '../../../context/PortalContext';
import { useDeskLinks } from '../../../lib/useDeskLinks';
import { SystemIcon } from '../../systems/SystemIcon';
import { HomeCard, type HomeStatus } from './HomeCard';

/** Tiles on the home page; the rest are in the menu. */
const SHOWN = 8;
const tile = 'w-full h-full flex items-center gap-2 min-h-12 px-3 py-2 bg-white border border-line rounded-2xl text-right text-xs font-bold text-ink hover:border-brand hover:text-brand-strong transition-colors';

/** These have a card of their own on the home page: «درخواست‌های اداری من», and «واحد من» where it is switched on. */
const ELSEWHERE = ['page:hr/new-mission', 'page:hr/new-advance'];
function useTools() {
  const { featureOn } = usePortal();
  const unitCard = featureOn('roleHome') || featureOn('unitCard');
  return useDeskLinks().filter((i) => !ELSEWHERE.includes(i.link) && !(unitCard && i.link === 'page:work/unit'));
}

export const useToolsStatus = (): HomeStatus => (useTools().length > 0 ? 'filled' : 'none');

/** «ابزار فروش», «ابزار مالی»…: the pages, forms and apps of the person's desks, one tap away. */
export const ToolsCard: React.FC = () => {
  const { setActiveTab, featureOn } = usePortal();
  const items = useTools();
  if (items.length === 0) return null;
  const shelf = items.find((i) => i.id === 'desk');
  return (
    <HomeCard icon={<Store />} title={`ابزار ${deskLabel(items[0].desk)}`} action={shelf && { label: featureOn('myDesk') ? 'اسناد' : 'میز من', onClick: () => setActiveTab('desk', shelf.desk) }}>
      <ul className="grid grid-cols-2 gap-2">
        {items.slice(0, SHOWN).map((i) => (
          <li key={i.link}>
            {i.href ? (
              <a href={i.href} target="_blank" rel="noopener noreferrer" title={`${i.label} (در زبانهٔ جدید باز می‌شود)`} className={tile}>
                <span className="shrink-0 text-brand-strong">{i.icon}</span>
                <span className="flex-1 min-w-0 line-clamp-2">{i.label}</span>
                <ExternalLink className="w-3 h-3 shrink-0 text-faint" />
              </a>
            ) : (
              <button type="button" onClick={() => setActiveTab(i.id, i.focus)} title={i.hint} className={`${tile} ${i.empty ? 'border-dashed text-muted' : ''}`}>
                <span className="shrink-0 text-brand-strong">{i.icon}</span>
                <span className="flex-1 min-w-0">
                  <span className="block line-clamp-2">{i.label}</span>
                  {i.id === 'desk' && <span className="block text-xs font-normal text-muted truncate">{i.hint}</span>}
                </span>
              </button>
            )}
          </li>
        ))}
      </ul>
    </HomeCard>
  );
};

const APPS_SHOWN = 6;
const useApps = () => {
  const { appSettings, systemHref } = usePortal();
  return (appSettings?.systems ?? []).flatMap((app) => {
    const href = systemHref(app);
    return href && href !== '#' ? [{ app, href }] : [];
  });
};

export const useAppsStatus = (): HomeStatus => (useApps().length > 0 ? 'filled' : 'none');

/** «سامانه‌ها»: the organisation's apps that open from where the person is. */
export const AppsCard: React.FC = () => {
  const { setActiveTab } = usePortal();
  return (
    <HomeCard icon={<LayoutGrid />} title="سامانه‌ها" action={{ label: 'همه', onClick: () => setActiveTab('systems') }}>
      <ul className="grid grid-cols-2 gap-2">
        {useApps()
          .slice(0, APPS_SHOWN)
          .map(({ app, href }) => (
            <li key={app.id}>
              <a href={href} target="_blank" rel="noopener noreferrer" title={`${app.name} (در زبانهٔ جدید باز می‌شود)`} className={tile}>
                <SystemIcon system={app} size="sm" className="!w-7 !h-7" />
                <span className="flex-1 min-w-0 line-clamp-2">{app.name}</span>
              </a>
            </li>
          ))}
      </ul>
    </HomeCard>
  );
};
