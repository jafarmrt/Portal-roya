import React from 'react';
import { Building, CirclePlus, House, ListChecks, LogIn, Menu } from 'lucide-react';
import type { ModuleId } from '../../../shared/modules';
import { usePortal } from '../../context/PortalContext';
import { placeOf, useMenu } from '../../lib/useMenu';
import { CountPill } from './parts';

interface Place {
  id: string;
  label: string;
  icon: React.ReactNode;
  open: () => void;
  count?: number;
  dot?: boolean;
}

/** The bottom bar of a phone: خانه، کار من، درخواست تازه، سازمان، منو. A visitor signs in from it. */
export const PhoneBar: React.FC = () => {
  const { activeTab, focusId, setActiveTab, isGuest, requestLogin } = usePortal();
  const { groups, count } = useMenu();
  const has = (id: ModuleId) => groups.some((g) => g.items.some((i) => i.id === id));
  const org = groups.find((g) => g.id === 'org');

  const group = placeOf(groups, activeTab)?.group.id;
  const place = activeTab === 'work' ? 'work' : activeTab === 'hr' ? 'requests' : group;
  const here = activeTab === 'menu' ? (focusId === 'org' ? 'org' : 'menu') : place === 'home' || (place === 'work' && has('work')) || (place === 'requests' && has('hr')) || place === 'org' ? place : 'menu';

  const places: Place[] = [
    { id: 'home', label: 'خانه', icon: <House className="w-5 h-5" />, open: () => setActiveTab('dashboard') },
    ...(has('work') ? [{ id: 'work', label: 'کار من', icon: <ListChecks className="w-5 h-5" />, open: () => setActiveTab('work'), count }] : []),
    ...(has('hr') ? [{ id: 'requests', label: 'درخواست', icon: <CirclePlus className="w-5 h-5" />, open: () => setActiveTab('hr', 'new') }] : []),
    // Not there once the group was taken away or hidden in «منوساز».
    ...(org ? [{ id: 'org', label: org.label, icon: <Building className="w-5 h-5" />, open: () => setActiveTab('menu', 'org'), dot: org.items.some((i) => i.news || i.mark?.tone === 'live') }] : []),
    { id: 'menu', label: 'منو', icon: <Menu className="w-5 h-5" />, open: () => setActiveTab('menu') },
    ...(isGuest ? [{ id: 'login', label: 'ورود', icon: <LogIn className="w-5 h-5" />, open: () => requestLogin() }] : []),
  ];

  return (
    <nav
      id="mobile-bottom-nav"
      aria-label="منوی پایین"
      className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-line shadow-lg px-2 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))]"
      dir="rtl"
    >
      <div className="flex items-stretch justify-around">
        {places.map((p) => {
          const active = p.id === here;
          return (
            <button
              key={p.id}
              type="button"
              onClick={p.open}
              aria-current={active ? 'page' : undefined}
              className={`flex-1 min-w-0 flex flex-col items-center justify-center min-h-12 py-1 px-1 rounded-xl transition-colors ${active || p.id === 'login' ? 'text-brand-strong font-bold' : 'text-muted hover:text-ink-strong'}`}
            >
              <span className={`relative p-1 rounded-lg ${active ? 'bg-brand-strong/10' : ''}`}>
                {p.icon}
                <CountPill count={p.count ?? 0} className="absolute -top-1.5 -left-2 !min-w-4 !h-4 !px-1 !text-[10px]" />
                {p.dot && <span className="absolute top-0 left-0 w-2 h-2 rounded-full bg-red-600" role="img" aria-label="چیز تازه‌ای هست" />}
              </span>
              <span className="text-xs mt-0.5">{p.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
