import React, { lazy } from 'react';
import type { ModuleId } from '../shared/modules';
import { loadModule } from './components/common/ErrorBoundary';
import { DashboardModule } from './components/dashboard/DashboardModule';
import { MenuPage } from './components/menu/MenuPage';

// Secondary modules load on demand to keep the first download small.
const named = <T,>(loader: () => Promise<T>, key: keyof T) =>
  lazy(() => loadModule(loader)().then((m) => ({ default: m[key] as unknown as React.ComponentType })));

const PollsModule = named(() => import('./components/polls/PollsModule'), 'PollsModule');
const ColleaguesDirectory = named(() => import('./components/colleagues/ColleaguesDirectory'), 'ColleaguesDirectory');
const OrgChartModule = named(() => import('./components/colleagues/OrgChartModule'), 'OrgChartModule');
const GlobalSearchModule = named(() => import('./components/search/GlobalSearchModule'), 'GlobalSearchModule');
const NewsModule = named(() => import('./components/news/NewsModule'), 'NewsModule');
const DocumentsModule = named(() => import('./components/documents/DocumentsModule'), 'DocumentsModule');
const GuidesModule = named(() => import('./components/guides/GuidesModule'), 'GuidesModule');
const DepartmentsModule = named(() => import('./components/departments/DepartmentsModule'), 'DepartmentsModule');
const TrainingModule = named(() => import('./components/training/TrainingModule'), 'TrainingModule');
const CalendarModule = named(() => import('./components/calendar/CalendarModule'), 'CalendarModule');
const NotificationsInbox = named(() => import('./components/notifications/NotificationsInbox'), 'NotificationsInbox');
const SystemsModule = named(() => import('./components/systems/SystemsModule'), 'SystemsModule');
const ReportsModule = named(() => import('./components/reports/ReportsModule'), 'ReportsModule');
const PeopleManagement = named(() => import('./components/colleagues/PeopleManagement'), 'PeopleManagement');
const SettingsCentre = named(() => import('./components/admin/centre/SettingsCentre'), 'SettingsCentre');
const AuditLogModule = named(() => import('./components/admin/AuditLogModule'), 'AuditLogModule');
const SuggestionsModule = named(() => import('./components/suggestions/SuggestionsModule'), 'SuggestionsModule');
const WorkPage = named(() => import('./components/work/WorkPage'), 'WorkPage');
const TodosPage = named(() => import('./components/todos/TodosPage'), 'TodosPage');
const TasksPage = named(() => import('./components/tasks/TasksPage'), 'TasksPage');
const RecruitmentPage = named(() => import('./components/recruitment/RecruitmentPage'), 'RecruitmentPage');
const FollowUpsPage = named(() => import('./components/crm/FollowUpsPage'), 'FollowUpsPage');
const SalesPage = named(() => import('./components/sales/SalesPage'), 'SalesPage');
const HrPage = named(() => import('./components/hr/HrPage'), 'HrPage');
const MeetingsPage = named(() => import('./components/meetings/MeetingsPage'), 'MeetingsPage');
const DeskPage = named(() => import('./components/desk/DeskPage'), 'DeskPage');
const EventPage = named(() => import('./components/event/EventPage'), 'EventPage');
const ThanksPage = named(() => import('./components/thanks/ThanksPage'), 'ThanksPage');
const ProgrammePage = named(() => import('./components/thanks/ProgrammePage'), 'ProgrammePage');
const DayProgrammePage = named(() => import('./components/daystart/DayProgrammePage'), 'DayProgrammePage');

/** The component of every page (shared/modules.ts). */
export const MODULE_PAGES: Record<ModuleId, React.ComponentType> = {
  dashboard: DashboardModule,
  work: WorkPage,
  tasks: TasksPage,
  meetings: MeetingsPage,
  todos: TodosPage,
  calendar: CalendarModule,
  desk: DeskPage,
  recruitment: RecruitmentPage,
  sales: SalesPage,
  followups: FollowUpsPage,
  hr: HrPage,
  news: NewsModule,
  colleagues: ColleaguesDirectory,
  orgchart: OrgChartModule,
  departments: DepartmentsModule,
  polls: PollsModule,
  thanks: ThanksPage,
  suggestions: SuggestionsModule,
  event: EventPage,
  documents: DocumentsModule,
  guides: GuidesModule,
  training: TrainingModule,
  people: PeopleManagement,
  reports: ReportsModule,
  admin: SettingsCentre,
  'thanks-admin': ProgrammePage,
  'day-admin': DayProgrammePage,
  audit: AuditLogModule,
  systems: SystemsModule,
  notifications: NotificationsInbox,
  menu: MenuPage,
  search: GlobalSearchModule,
};
