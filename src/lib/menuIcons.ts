import { createElement, type ReactNode } from 'react';
import { BookOpen, Building, Contact, FileSignature, Library, type LucideIcon, ListChecks, Menu, ShieldCheck, Store } from 'lucide-react';
import type { ModuleId } from '../../shared/modules';
import { MODULE_ICONS } from '../moduleIcons';

const GROUP_ICONS: Record<string, LucideIcon> = {
  work: ListChecks,
  desk: Store,
  requests: FileSignature,
  org: Building,
  knowledge: BookOpen,
  library: Library,
  colleagues: Contact,
  manage: ShieldCheck,
};

/** The icon of a group of the menu; one made in «منوساز» has the icon of its first page. */
export const groupIcon = (group: string, first?: ModuleId): ReactNode => createElement(GROUP_ICONS[group] ?? (first ? MODULE_ICONS[first] : Menu), { className: 'w-4 h-4' });
