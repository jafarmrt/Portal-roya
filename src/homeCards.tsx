import type React from 'react';
import { Briefcase, Cake, CalendarDays, ChartNoAxesColumn, FileSignature, Flag, Footprints, GraduationCap, HandHeart, IdCard, LayoutGrid, ListChecks, type LucideIcon, Newspaper, NotebookPen, PhoneCall, Smile, Store, Target, UserPlus, UserRoundCheck, Users, UsersRound } from 'lucide-react';
import type { HomeCardId } from '../shared/homeCards';
import { UPCOMING_ANNIVERSARY_DAYS, UPCOMING_BIRTHDAY_DAYS } from '../shared/celebrations';
import { BirthdayCard } from './components/dashboard/BirthdayCard';
import { DashboardCalendar } from './components/dashboard/DashboardCalendar';
import { FirstWeekCard, useFirstWeek } from './components/dashboard/FirstWeekCard';
import { CourseCard, useCourseStatus } from './components/dashboard/home/CourseCard';
import type { HomeStatus } from './components/dashboard/home/HomeCard';
import { NewsStrip, useNewsStatus } from './components/dashboard/home/NewsStrip';
import { TodayCard, useTodayStatus } from './components/dashboard/home/TodayCard';
import { AppsCard, ToolsCard, useAppsStatus, useToolsStatus } from './components/dashboard/home/ToolsCard';
import { UnitCard, useUnitStatus } from './components/dashboard/home/UnitCard';
import { useWaitingStatus, WaitingCard } from './components/dashboard/home/WaitingCard';
import { MoodTrackerWidget } from './components/dashboard/MoodTrackerWidget';
import { PersonalTodosCard } from './components/dashboard/PersonalTodosCard';
import { ProfileNudge, useProfileNudge } from './components/dashboard/ProfileNudge';
import { FollowUpsCard, useFollowUpsStatus } from './components/crm/FollowUpsCard';
import { useRecentColleagues, WelcomeNewColleagueCard } from './components/dashboard/WelcomeNewColleagueCard';
import { HrDashboardCard } from './components/hr/HrDashboardCard';
import { useHrSummary } from './components/hr/hrStore';
import { OnlineColleaguesCard } from './components/online/OnlineColleaguesCard';
import { MyOnboardingCard } from './components/recruitment/MyOnboardingCard';
import { MyPostsCard, useMyPosts } from './components/recruitment/MyPostsCard';
import { useMyOnboarding } from './components/recruitment/onboardingStore';
import { MyTargetCard, UnitTargetCard, useMyTargetStatus, useUnitTargetStatus, useYearPathStatus, YearPathCard } from './components/sales/cards';
import { ThanksCard } from './components/thanks/ThanksCard';
import { useThanks } from './components/thanks/thanksStore';
import { type LoadedResource, usePortal } from './context/PortalContext';
import { tabOn } from './lib/features';
import { daysUntilBirthday } from './lib/jalali';

export interface HomeCardView {
  icon: LucideIcon;
  Card: React.FC;
  /** Read all the time, also while the card is folded away: it decides whether the card takes any room. */
  useStatus: () => HomeStatus;
  /** What it is read from: until these are here, an empty card only means that they are still on their way. */
  needs?: LoadedResource[];
}

/** `undefined` is not known yet. */
const shownIf = (there: boolean | undefined): HomeStatus => (there === undefined ? 'loading' : there ? 'filled' : 'none');
const always = (): HomeStatus => 'filled';

function useTodosStatus(): HomeStatus {
  const { todos, appSettings } = usePortal();
  // Without «کار من» the card also lists the work handed over, and says itself when there is none.
  if (!tabOn(appSettings, 'work')) return 'filled';
  return todos.some((t) => !t.doneAt) ? 'filled' : 'empty';
}

function useOnboardingStatus(): HomeStatus {
  const mine = useMyOnboarding();
  return shownIf(mine === undefined ? undefined : mine !== null);
}

function usePostsStatus(): HomeStatus {
  const posts = useMyPosts();
  return shownIf(posts && posts.length > 0);
}

function useHrStatus(): HomeStatus {
  const summary = useHrSummary();
  return shownIf(summary === undefined ? undefined : summary !== null);
}

function useThanksStatus(): HomeStatus {
  const { loaded, wallet } = useThanks();
  return shownIf(loaded ? Boolean(wallet) : undefined);
}

function useBirthdaysStatus(): HomeStatus {
  const { employees } = usePortal();
  const soon = (date: string | undefined, days: number) => {
    const left = date ? daysUntilBirthday(date) : null;
    return left !== null && left <= days;
  };
  return shownIf(employees.some((e) => e.isActive && (soon(e.birthDay, UPCOMING_BIRTHDAY_DAYS) || (!e.hideAnniversary && soon(e.hireDate, UPCOMING_ANNIVERSARY_DAYS)))));
}

/** A busy week scrolls inside the card, so the page keeps its length. */
const HomeCalendar: React.FC = () => <DashboardCalendar short />;

/** What each card of the home page (shared/homeCards.ts) looks like, and when it has something to show. */
export const HOME_CARD_VIEWS: Record<HomeCardId, HomeCardView> = {
  myTasks: { icon: ListChecks, Card: WaitingCard, useStatus: useWaitingStatus },
  today: { icon: CalendarDays, Card: TodayCard, useStatus: useTodayStatus, needs: ['calendar', 'todos', 'trainings', 'notices'] },
  firstWeek: { icon: Footprints, Card: FirstWeekCard, useStatus: () => shownIf(useFirstWeek()), needs: ['new_colleagues'] },
  onboarding: { icon: UserRoundCheck, Card: MyOnboardingCard, useStatus: useOnboardingStatus },
  tools: { icon: Store, Card: ToolsCard, useStatus: useToolsStatus, needs: ['documents'] },
  salesTarget: { icon: Target, Card: MyTargetCard, useStatus: useMyTargetStatus },
  followUps: { icon: PhoneCall, Card: FollowUpsCard, useStatus: useFollowUpsStatus },
  yearPath: { icon: Flag, Card: YearPathCard, useStatus: useYearPathStatus },
  unitTarget: { icon: ChartNoAxesColumn, Card: UnitTargetCard, useStatus: useUnitTargetStatus },
  unit: { icon: UsersRound, Card: UnitCard, useStatus: useUnitStatus },
  posts: { icon: Briefcase, Card: MyPostsCard, useStatus: usePostsStatus },
  hr: { icon: FileSignature, Card: HrDashboardCard, useStatus: useHrStatus },
  todos: { icon: NotebookPen, Card: PersonalTodosCard, useStatus: useTodosStatus, needs: ['todos'] },
  systems: { icon: LayoutGrid, Card: AppsCard, useStatus: useAppsStatus },
  calendar: { icon: CalendarDays, Card: HomeCalendar, useStatus: always },
  news: { icon: Newspaper, Card: NewsStrip, useStatus: useNewsStatus, needs: ['news'] },
  welcome: { icon: UserPlus, Card: WelcomeNewColleagueCard, useStatus: () => shownIf(useRecentColleagues().length > 0), needs: ['new_colleagues'] },
  birthdays: { icon: Cake, Card: BirthdayCard, useStatus: useBirthdaysStatus, needs: ['employees'] },
  training: { icon: GraduationCap, Card: CourseCard, useStatus: useCourseStatus, needs: ['trainings'] },
  thanks: { icon: HandHeart, Card: ThanksCard, useStatus: useThanksStatus },
  online: { icon: Users, Card: OnlineColleaguesCard, useStatus: always },
  profile: { icon: IdCard, Card: ProfileNudge, useStatus: () => shownIf(useProfileNudge()) },
  mood: { icon: Smile, Card: MoodTrackerWidget, useStatus: always },
};
