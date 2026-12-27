import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, Ellipsis } from 'lucide-react';
import { MANAGE_GROUP } from '../../../shared/menuLayout';
import { usePortal } from '../../context/PortalContext';
import { useEscapeKey } from '../../lib/useEscapeKey';
import { useFittingCount } from '../../lib/useFittingCount';
import { isDirect, isSingle, type MenuGroup, type MenuItem, partsOf, placeOf, useMenu } from '../../lib/useMenu';
import { CountPill, ItemEnd } from './parts';

const buttonClass = (active: boolean) =>
  `flex items-center gap-2 px-3 xl:px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors ${
    active ? 'bg-brand text-white shadow-md shadow-brand/30' : 'text-on-brand-muted hover:text-white hover:bg-white/10'
  }`;

/** A group's face on the bar: its own name, always; the number of «کار من», or a dot for something new. */
const Face: React.FC<{ group: MenuGroup }> = ({ group }) => {
  const count = group.items.find((i) => i.count)?.count ?? 0;
  const fresh = group.items.some((i) => i.news || i.mark?.tone === 'live');
  return (
    <>
      {group.icon}
      <span>{group.label}</span>
      {count > 0 ? <CountPill count={count} /> : fresh && <span className="w-2 h-2 rounded-full bg-amber-400" role="img" aria-label="چیز تازه‌ای هست" />}
    </>
  );
};

/** One group and the list it opens. Arrow keys move in the list, Escape closes it and returns to the button. */
const GroupMenu: React.FC<{ group: MenuGroup; current: MenuItem | null; alignEnd: boolean; onSelect: (item: MenuItem) => void }> = ({
  group,
  current,
  alignEnd,
  onSelect,
}) => {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    button.current?.focus();
  }, []);
  useEscapeKey(close, open);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const move = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    if (!open) return setOpen(true);
    const rows = [...(box.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const at = rows.indexOf(document.activeElement as HTMLElement);
    rows[(at + (e.key === 'ArrowDown' ? 1 : at < 0 ? 0 : -1) + rows.length) % rows.length]?.focus();
  };

  const active = current !== null;
  const menuId = `menu-group-${group.id}`;
  return (
    <div ref={box} className="relative shrink-0" onKeyDown={move}>
      <button
        ref={button}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-current={active ? 'page' : undefined}
        className={buttonClass(active)}
      >
        <Face group={group} />
        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label={group.label}
          className={`absolute top-full ${alignEnd ? 'left-0' : 'right-0'} mt-1.5 min-w-60 w-max max-h-[70vh] overflow-y-auto bg-white rounded-2xl shadow-xl border border-line p-1.5 z-50 text-right`}
        >
          {partsOf(group).map((part) => (
            <div key={part.label ?? ''} role="group" aria-label={part.label ?? undefined}>
              {part.label && <p className="px-3 pt-2.5 pb-1 text-xs font-bold text-muted">{part.label}</p>}
              {part.items.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    onSelect(item);
                  }}
                  aria-current={item.key === current?.key ? 'page' : undefined}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold transition-colors ${
                    item.key === current?.key ? 'bg-brand-soft text-brand-strong' : 'text-ink hover:bg-surface'
                  }`}
                >
                  {item.icon}
                  <span className="flex-1 text-right whitespace-nowrap">{item.label}</span>
                  <ItemEnd item={item} />
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

/**
 * The menu of a computer: six fixed groups, and «مدیریت» at the end for those who manage something. The
 * groups never change place or name, so the bar never overflows and colleagues can direct each other; the
 * open page is named at the other end of the bar. A menu published in «منوساز» may be longer than the bar:
 * what does not fit goes into «بیشتر», before «مدیریت».
 */
export const GroupBar: React.FC = () => {
  const { activeTab, appSettings } = usePortal();
  const { groups: all, open } = useMenu();
  const here = placeOf(all, activeTab);
  const arranged = Boolean(appSettings?.menu);
  const pinned = arranged && all.at(-1)?.id === MANAGE_GROUP ? all.slice(-1) : [];
  const lead = all.slice(0, all.length - pinned.length);
  const { rowRef, measureRef, fitting } = useFittingCount(lead.length, `${arranged}|` + all.map((g) => `${g.id}:${g.label}:${g.items.map((i) => `${i.count ?? ''}${i.news ? 1 : ''}${i.mark?.tone ?? ''}`).join()}`).join('|'));
  const rest = arranged ? lead.slice(fitting) : [];
  const more: MenuGroup = { id: 'more', label: 'بیشتر', icon: <Ellipsis className="w-4 h-4" />, items: rest.flatMap((g) => (isSingle(g) || g.id === 'home' ? g.items : g.items.map((i) => ({ ...i, desk: g.label })))) };
  const groups = [...(rest.length > 0 ? [...lead.slice(0, fitting), more] : lead), ...pinned];
  const holds = (group: MenuGroup) => (here && (group === here.group || (group.id === 'more' && rest.includes(here.group))) ? here.item : null);
  return (
    <nav className="hidden lg:block bg-brand-deep text-on-brand-muted border-b border-brand-deep shadow-inner relative z-30" aria-label="منوی اصلی">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div ref={rowRef} className={`relative flex items-center gap-1 py-1.5 ${arranged ? '' : 'xl:gap-2'}`}>
          {groups.map((group) =>
            isDirect(group) && group.id !== 'more' ? (
              <button
                key={group.id}
                type="button"
                onClick={() => open(group.items[0])}
                aria-current={group.items[0] === here?.item ? 'page' : undefined}
                className={`${buttonClass(group.items[0] === here?.item)} shrink-0`}
              >
                <Face group={group} />
              </button>
            ) : (
              <GroupMenu key={group.id} group={group} current={holds(group)} alignEnd={group.id === MANAGE_GROUP || group.id === 'more'} onSelect={open} />
            ),
          )}
          {here && here.group.items.length > 1 && (
            <p className="hidden xl:block mr-auto min-w-0 truncate text-xs text-on-brand-muted/80">
              {here.group.label} · <span className="font-bold text-white">{here.item.label}</span>
            </p>
          )}
          {/* Unseen copies of every button, «بیشتر» and «مدیریت», measured to decide what fits. */}
          {arranged && (
            <div aria-hidden="true" inert className="absolute inset-0 overflow-hidden invisible pointer-events-none">
              <div ref={measureRef} className="flex gap-1 w-max">
                {[...lead, { ...more, items: [] }, ...pinned].map((g) => (
                  <span key={g.id} className={buttonClass(false)}>
                    <Face group={g} />
                    {!(isDirect(g) && g.id !== 'more') && <ChevronDown className="w-3.5 h-3.5" />}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </nav>
  );
};
