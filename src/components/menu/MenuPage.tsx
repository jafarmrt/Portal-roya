import React from 'react';
import { ChevronLeft, ClipboardPlus, LogIn } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { isSingle, type MenuGroup, type MenuItem, partsOf, useMenu } from '../../lib/useMenu';
import { moduleInfo } from '../../../shared/modules';
import { ModuleIcon } from '../../moduleIcons';
import { Avatar } from '../common/Avatar';
import { PageHeader } from '../common/PageHeader';
import { ItemEnd } from './parts';

const rowClass = 'w-full flex items-center gap-3 px-4 min-h-13 text-right text-sm font-bold text-ink hover:bg-surface-soft transition-colors';

const Row: React.FC<{ icon: React.ReactNode; label: string; onOpen: () => void; children?: React.ReactNode }> = ({ icon, label, onOpen, children }) => (
  <li>
    <button type="button" onClick={onOpen} className={rowClass}>
      <span className="shrink-0 text-brand-strong" aria-hidden="true">
        {icon}
      </span>
      <span className="flex-1 min-w-0 truncate">{label}</span>
      {children}
      <ChevronLeft className="w-4 h-4 text-faint shrink-0" aria-hidden="true" />
    </button>
  </li>
);

/** Pages that stand by themselves in a published menu and follow one another make one list. */
function joined(groups: MenuGroup[]): MenuGroup[] {
  const lists: MenuGroup[] = [];
  for (const group of groups) {
    const last = lists[lists.length - 1];
    if (isSingle(group) && last && isSingle(last)) last.items = [...last.items, ...group.items];
    else lists.push({ ...group, ...(isSingle(group) ? { label: 'صفحه‌ها' } : {}) });
  }
  return lists;
}

/**
 * «منو» of a phone: the same groups as the bar of a computer, each under its title, with the person's own
 * card on top. #menu/org is one group alone, behind «سازمان» in the bottom bar.
 */
export const MenuPage: React.FC = () => {
  const { currentUser, isGuest, focusId, setActiveTab, requestLogin } = usePortal();
  const { groups, open } = useMenu();
  const one = groups.find((g) => g.id === focusId);
  const apart: MenuItem[] = (['systems', 'notifications'] as const)
    .filter((id) => !isGuest && (id !== 'notifications' || Boolean(currentUser)))
    .map((id) => ({ key: id, id, label: moduleInfo(id).label, hint: moduleInfo(id).hint, icon: <ModuleIcon id={id} /> }));
  // «خانه» is on the bottom bar and above every page, so it takes no row here.
  const shown: { id: string; label: string; items: MenuItem[] }[] = one ? [one] : [...joined(groups.filter((g) => g.id !== 'home' && g.id !== 'page-systems'))
          .flatMap((g) => partsOf(g).map((part, i) => ({ id: i === 0 ? g.id : `${g.id}-${i}`, label: part.label ?? g.label, items: part.items }))), ...(apart.length ? [{ id: 'apart', label: 'سامانه‌ها و اعلان‌ها', items: apart }] : [])];

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      {one ? (
        <PageHeader icon={<GroupIcon group={one} />} title={one.label} />
      ) : currentUser ? (
        <button
          type="button"
          onClick={() => setActiveTab('colleagues', currentUser.id)}
          className="w-full flex items-center gap-3 p-4 bg-white border border-line rounded-3xl shadow-xs text-right hover:border-line-strong transition-colors"
        >
          <Avatar src={currentUser.avatar} firstName={currentUser.firstName} lastName={currentUser.lastName} className="w-12 h-12 rounded-full border-2 border-brand-strong text-sm" />
          <span className="flex-1 min-w-0">
            <span className="block text-sm font-black text-ink truncate">
              {currentUser.firstName} {currentUser.lastName}
            </span>
            <span className="block text-xs text-muted truncate">{[currentUser.position, currentUser.department].filter(Boolean).join(' · ')}</span>
          </span>
          <ChevronLeft className="w-4 h-4 text-faint shrink-0" aria-hidden="true" />
        </button>
      ) : (
        <button type="button" onClick={() => requestLogin()} className="w-full flex items-center justify-center gap-2 p-4 rounded-3xl bg-action hover:bg-action-hover text-white text-sm font-bold">
          <LogIn className="w-4 h-4" /> ورود به پرتال
        </button>
      )}

      {shown.map((g) => (
        <section key={g.id} aria-labelledby={one ? undefined : `menu-${g.id}`} aria-label={one ? g.label : undefined} className="space-y-1.5">
          {!one && (
            <h2 id={`menu-${g.id}`} className="px-2 text-xs font-bold text-muted">
              {g.label}
            </h2>
          )}
          <ul className="bg-white border border-line rounded-3xl shadow-xs overflow-hidden divide-y divide-line">
            {g.id === 'requests' && g.items.some((i) => i.id === 'hr') && <Row icon={<ClipboardPlus className="w-4 h-4" />} label="درخواست تازه" onOpen={() => setActiveTab('hr', 'new')} />}
            {g.items.map((item) => (
              <Row key={item.key} icon={item.icon} label={g.id === 'requests' && item.id === 'hr' && !item.renamed ? 'درخواست‌های من و پیگیری' : item.label} onOpen={() => open(item)}>
                <ItemEnd item={item} />
              </Row>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
};

const GroupIcon: React.FC<{ group: MenuGroup }> = ({ group }) => <>{group.icon}</>;
