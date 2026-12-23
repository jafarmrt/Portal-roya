import type React from 'react';
import {
  BarChart2,
  Bell,
  Briefcase,
  Building2,
  Calendar,
  ClipboardList,
  FileSignature,
  FolderOpen,
  GraduationCap,
  HandHeart,
  History,
  LayoutDashboard,
  LayoutGrid,
  LifeBuoy,
  ListChecks,
  type LucideIcon,
  MessageSquareText,
  Network,
  Newspaper,
  NotebookPen,
  ScrollText,
  Search,
  Settings,
  Sparkles,
  Sunrise,
  UserCog,
  Users,
  Vote,
} from 'lucide-react';
import type { ModuleId } from '../shared/modules';

/** The icon of every page (shared/modules.ts), the same wherever it is named. */
export const MODULE_ICONS: Record<ModuleId, LucideIcon> = {
  dashboard: LayoutDashboard,
  work: ListChecks,
  tasks: ClipboardList,
  meetings: ScrollText,
  todos: NotebookPen,
  calendar: Calendar,
  recruitment: Briefcase,
  hr: FileSignature,
  news: Newspaper,
  colleagues: Users,
  orgchart: Network,
  departments: Building2,
  polls: Vote,
  thanks: HandHeart,
  suggestions: MessageSquareText,
  event: Sparkles,
  documents: FolderOpen,
  guides: LifeBuoy,
  training: GraduationCap,
  people: UserCog,
  reports: BarChart2,
  admin: Settings,
  'thanks-admin': HandHeart,
  'day-admin': Sunrise,
  audit: History,
  systems: LayoutGrid,
  notifications: Bell,
  search: Search,
};

export const ModuleIcon: React.FC<{ id: ModuleId; className?: string }> = ({ id, className = 'w-4 h-4' }) => {
  const Icon = MODULE_ICONS[id];
  return <Icon className={className} />;
};
