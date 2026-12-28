import React, { useState } from 'react';
import { usePortal } from '../../context/PortalContext';
import { BirthdayCard } from './BirthdayCard';
import { MyCelebrationCard } from './MyCelebrationCard';
import { FeatureIntroCard } from './FeatureIntroCard';
import { InstallInvite } from '../common/InstallApp';
import { DayThemeBanner } from './DayThemeBanner';
import { EventStrip } from './EventStrip';
import { QuickSystemsWidget } from './QuickSystemsWidget';
import { MoodTrackerWidget } from './MoodTrackerWidget';
import { MyWeekCard } from '../daystart/MyWeekCard';
import { WelcomeNewColleagueCard } from './WelcomeNewColleagueCard';
import { DashboardCalendar } from './DashboardCalendar';
import { isCardOn } from './dashboardCards';
import { DashboardLayoutModal } from './DashboardLayoutModal';
import { dashboardOrder, DASHBOARD_LAYOUT, type DashboardCardKey, HOME_STEPS, type HomeStep, isHomeStepCard } from '../../../shared/dashboard';
import { MobileFold } from './MobileFold';
import { MyTasksCard } from './MyTasksCard';
import { InboxCard } from '../work/InboxCard';
import { TodayWorkCard } from '../work/TodayWorkCard';
import { PinnedPages } from './PinnedPages';
import { MyPostsCard } from '../recruitment/MyPostsCard';
import { MyOnboardingCard } from '../recruitment/MyOnboardingCard';
import { HrDashboardCard } from '../hr/HrDashboardCard';
import { PersonalTodosCard } from './PersonalTodosCard';
import { OnlineColleaguesCard } from '../online/OnlineColleaguesCard';
import { ThanksCard } from '../thanks/ThanksCard';
import { ProfileNudge } from './ProfileNudge';
import { FirstWeekCard } from './FirstWeekCard';
import { NoticeBoard } from '../notices/NoticeBoard';
import { RoleHome } from './home/RoleHome';
import { TodayCard } from './home/TodayCard';
import { HOME_CARD_VIEWS } from '../../homeCards';
import { WelcomeHero } from './WelcomeHero';
import { CardGrid, type GridCards } from './CardGrid';
import { LatestNews, PollSpotlight, UpcomingCourse } from './spotlightCards';
import { formatDate, toPersianDigits, todayJalali } from '../../lib/jalali';
import {
  Vote,
  GraduationCap,
  FileCheck2,
  AlertTriangle,
  CalendarDays
} from 'lucide-react';

/** The home page: that of the person's role with «خانهٔ تازه بر اساس نقش», otherwise (and for visitors) the one for everyone. */
export const DashboardModule: React.FC = () => {
  const { currentUser, featureOn } = usePortal();
  return currentUser && featureOn('roleHome') ? <RoleHome /> : <CommonHome />;
};

/** A card of the library (shared/homeCards.ts) on the dashboard for everyone; gone while it has nothing for this person. */
const StepCard: React.FC<{ id: HomeStep }> = ({ id }) => {
  const { Card, useStatus } = HOME_CARD_VIEWS[id];
  const status = useStatus();
  if (status === 'none' || status === 'loading') return null;
  // The notices stand on this page in full.
  return id === 'today' ? <TodayCard board={false} /> : <Card />;
};

const CommonHome: React.FC = () => {
  const {
    currentUser,
    isGuest,
    news,
    polls,
    trainings,
    setActiveTab,
    appSettings,
    featureOn,
  } = usePortal();
  const on = (id: Parameters<typeof isCardOn>[1]) => isCardOn(appSettings, id);
  const [arranging, setArranging] = useState(false);
  // The person's own order of the cards: one column on a phone, and the same order inside each part
  // of the page on a computer (see shared/dashboard.ts). Fixed banners come before them (order 1-2).
  // With «کار من» on, what waits on the person comes first on a phone, until someone chose another order.
  const inboxOn = Boolean(currentUser) && featureOn('myWork');
  const defaultOrder = appSettings?.dashboardDefaultOrder ?? [];
  const cardOrder = dashboardOrder(appSettings?.dashboardOrder ?? [], inboxOn && defaultOrder.length === 0 ? ['myTasks'] : defaultOrder);
  const place = (id: DashboardCardKey): React.CSSProperties => ({ order: 10 + cardOrder.indexOf(id) });
  const canArrange = Boolean(currentUser) && featureOn('dashboardLayout');
  // With «شروع روز» on, the day's mood is part of the welcome and has no card to put in order.
  const dayStart = featureOn('dayStart');
  const today = todayJalali();
  // The cards switched on for this person, whether or not they have something to show today.
  const steps = (Object.keys(HOME_STEPS) as HomeStep[]).filter((id) => currentUser && featureOn(HOME_STEPS[id]));
  const arrangeable = DASHBOARD_LAYOUT.map((c) => c.id).filter((id) => {
    if (id === 'news') return true;
    if (isHomeStepCard(id)) return steps.includes(id);
    return on(id) && !(id === 'mood' && dayStart) && !(id === 'myTasks' && featureOn('myDesk'));
  });

  const activePoll = polls.find(p => p.isActive && (isGuest || p.forMe) && !p.hasVoted);
  const publishedNews = news.filter(n => n.status === 'published');
  // Read and acknowledgement state is personal, so guests just see what is published.
  const pendingAcks = isGuest ? [] : publishedNews.filter(n => n.requiresAck && !n.acknowledgedAt);
  const latestNews = publishedNews.filter(n => !pendingAcks.includes(n)).slice(0, 4);
  // «هر برنامه یک جا»: what this person attends stands in the calendar alone, while that card is there.
  const once = Boolean(currentUser) && featureOn('homeOnce') && on('calendar');
  const upcomingTraining = [...trainings].filter(t => t.date >= today && !(once && t.myStatus)).sort((a, b) => a.date.localeCompare(b.date))[0];
  // «کار امروز من» takes the place of the list of what waits, whatever the switch of that card says.
  const deskOn = Boolean(currentUser) && featureOn('myDesk');
  const showWaiting = on('myTasks') && !isGuest && !deskOn;
  const waiting = inboxOn || featureOn('waitingCard') ? <InboxCard answers={featureOn('waitingCard')} programme={!once} /> : <MyTasksCard programme={!once} />;

  // On phones the cards are one column; from lg the cards across the top come first, then the two
  // columns. Either way each card's place comes from the person's order. Wrappers of cards that render nothing are hidden.
  // «اندازه و چینش کارت‌ها»: the same cards by size and row, each in a place of its own.
  const sized = Boolean(appSettings?.dashboardGrid);
  const mine = !isGuest;
  const gridCards: GridCards = {
    ...(on('systems') && { systems: (span) => <QuickSystemsWidget span={span} /> }),
    ...(on('anniversary') && mine && { anniversary: () => <MyCelebrationCard /> }),
    ...(mine && { firstWeek: () => <FirstWeekCard />, onboarding: () => <MyOnboardingCard />, hr: () => <HrDashboardCard />, posts: () => <MyPostsCard />, profile: () => <ProfileNudge /> }),
    ...(showWaiting && { myTasks: () => waiting }),
    news: (span) => <LatestNews news={latestNews} allRead={pendingAcks.length > 0} span={span} />,
    ...(on('todos') && mine && { todos: () => <PersonalTodosCard /> }),
    ...Object.fromEntries(steps.map((id) => [id, () => <StepCard id={id} />])),
    ...(on('calendar') && {
      calendar: () => (
        <MobileFold id="calendar" title="تقویم" icon={<CalendarDays className="w-4 h-4" />} startsOpen={once}>
          <DashboardCalendar />
        </MobileFold>
      ),
    }),
    ...(on('thanks') && mine && { thanks: () => <ThanksCard /> }),
    ...(on('birthdays') && { birthdays: () => <BirthdayCard /> }),
    ...(on('welcome') && { welcome: () => <WelcomeNewColleagueCard /> }),
    ...(on('online') && mine && { online: () => <OnlineColleaguesCard /> }),
    ...(on('poll') &&
      activePoll && {
        poll: () => (
          <MobileFold id="poll" title="نظرسنجی ویژه" icon={<Vote className="w-4 h-4" />}>
            <PollSpotlight poll={activePoll} />
          </MobileFold>
        ),
      }),
    ...(on('training') &&
      upcomingTraining && {
        training: () => (
          <MobileFold id="training" title="کارگاه آموزشی پیش‌رو" icon={<GraduationCap className="w-4 h-4" />}>
            <UpcomingCourse training={upcomingTraining} />
          </MobileFold>
        ),
      }),
    ...(on('mood') && mine && !dayStart && { mood: () => <MoodTrackerWidget /> }),
  };

  return (
    <div className="flex flex-col gap-6 [&>*:empty]:hidden">
      {/* Greeting for the time of day, today's date and one line about the person's day */}
      <WelcomeHero canArrange={canArrange} onArrange={() => setArranging(true)} mood={on('mood') && !isGuest && dayStart} />

      {/* What waits on this person in one line, and the way to «میز من»; nobody can hide it */}
      {deskOn && (
        <div className="order-1">
          <TodayWorkCard />
        </div>
      )}

      {/* The pages this person goes to most, one tap away */}
      {inboxOn && (
        <div className="order-1">
          <PinnedPages />
        </div>
      )}

      {/* «هفتهٔ من»: the colleague's own last week, on the first visit of a new week until they close it */}
      {on('mood') && !isGuest && dayStart && (
        <div className="order-1">
          <MyWeekCard />
        </div>
      )}

      {/* Nowruz, the seasons, Yalda, the feasts and the founding day; quiet on days of mourning */}
      <div className="order-1">
        <DayThemeBanner />
      </div>

      {/* A special event (Yalda night) while it is on: the countdown and one tap to its page */}
      <div className="order-1">
        <EventStrip />
      </div>

      {/* On a phone: an invitation to install the portal on the home screen */}
      <div className="order-1">
        <InstallInvite />
      </div>

      {/* Parts of the portal introduced in the last two weeks */}
      <div className="order-1">
        <FeatureIntroCard />
      </div>

      {/* «تابلوی اعلانات»: short notices that are not news, in full, above the cards */}
      {on('notices') && (
        <div className="order-2">
          <NoticeBoard />
        </div>
      )}

      {/* Organisation apps sit at the very top so they are reachable without scrolling */}
      {!sized && on('systems') && (
        <div style={place('systems')}>
          <QuickSystemsWidget />
        </div>
      )}

      {!sized && on('anniversary') && !isGuest && (
        <div style={place('anniversary')}>
          <MyCelebrationCard />
        </div>
      )}

      {!on('myTasks') && !deskOn && pendingAcks.length > 0 && (
        <section className="order-2 bg-amber-50 border border-amber-300 rounded-3xl p-5 sm:p-6 space-y-3" aria-labelledby="pending-acks-title">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-amber-700" />
            <h2 id="pending-acks-title" className="text-sm font-black text-amber-900">
              {toPersianDigits(pendingAcks.length)} بخشنامه منتظر مطالعه و تأیید شماست
            </h2>
          </div>
          <ul className="space-y-2">
            {pendingAcks.map(item => (
              <li key={item.id}>
                <button
                  onClick={() => setActiveTab('news', item.id)}
                  className="w-full flex items-center justify-between gap-3 p-3 bg-white rounded-2xl border border-amber-200 hover:border-amber-500 text-right transition-colors"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <FileCheck2 className="w-4 h-4 text-amber-700 shrink-0" />
                    <span className="text-xs font-bold text-ink truncate">{item.title}</span>
                  </span>
                  <span className="text-xs text-muted whitespace-nowrap">{formatDate(item.publishAt)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {sized && <CardGrid cards={gridCards} arranging={arranging} onArranged={() => setArranging(false)} />}

      {/* On phones the grid and its columns step aside (display: contents) so their cards can be reordered */}
      {!sized && (
      <div className="contents lg:grid lg:grid-cols-3 lg:gap-6 lg:order-[100]">
        {/* Wide column: news, new colleagues, the featured poll, the calendar and the next course */}
        <div className="contents lg:flex lg:flex-col lg:col-span-2 lg:gap-6 [&>*:empty]:hidden">
          {/* Pinned / Latest News Section */}
          <div style={place('news')}>
            <LatestNews news={latestNews} allRead={pendingAcks.length > 0} />
          </div>

          {/* Welcome New Colleagues Wall */}
          {on('welcome') && (
            <div style={place('welcome')}>
              <WelcomeNewColleagueCard />
            </div>
          )}

          {/* Active Poll Spotlight Card */}
          {on('poll') && activePoll && (
            <MobileFold id="poll" title="نظرسنجی ویژه" icon={<Vote className="w-4 h-4" />} style={place('poll')}>
              <PollSpotlight poll={activePoll} />
            </MobileFold>
          )}
          {/* Dashboard Calendar Widget */}
          {on('calendar') && (
            <MobileFold id="calendar" title="تقویم" icon={<CalendarDays className="w-4 h-4" />} style={place('calendar')} startsOpen={once}>
              <DashboardCalendar />
            </MobileFold>
          )}

          {/* Upcoming Training Highlight */}
          {on('training') && upcomingTraining && (
            <MobileFold id="training" title="کارگاه آموزشی پیش‌رو" icon={<GraduationCap className="w-4 h-4" />} style={place('training')}>
              <UpcomingCourse training={upcomingTraining} />
            </MobileFold>
          )}
        </div>

        {/* Side column (on the left): what the person has to do, the online colleagues, birthdays and mood */}
        <div className="contents lg:flex lg:flex-col lg:gap-6 [&>*:empty]:hidden">
          {/* What this person still has to do; when the card is switched off, circulars are still listed */}
          {/* A new colleague's first-days list, before everything else in this column */}
          {!isGuest && (
            <div style={place('myTasks')}>
              <FirstWeekCard />
            </div>
          )}

          {/* «جامعه‌پذیری من»: a new colleague's onboarding plan, and others' items in it */}
          {!isGuest && (
            <div style={place('myTasks')}>
              <MyOnboardingCard />
            </div>
          )}

          {showWaiting && (
            <div style={place('myTasks')}>
              {waiting}
            </div>
          )}

          {/* «اداری و منابع انسانی»: requests waiting on this person, their own on the way, and the two forms */}
          {!isGuest && (
            <div style={place('myTasks')}>
              <HrDashboardCard />
            </div>
          )}

          {/* «درخواست‌های نیروی من»: a unit head's open staffing requests, only while there are some */}
          {!isGuest && (
            <div style={place('myTasks')}>
              <MyPostsCard />
            </div>
          )}

          {/* The person's own to-do notes, right under what the portal asks of them */}
          {on('todos') && !isGuest && (
            <div style={place('todos')}>
              <PersonalTodosCard />
            </div>
          )}

          {/* The cards added one at a time, each by its own switch */}
          {steps.map((id) => (
            <div key={id} style={place(id)}>
              <StepCard id={id} />
            </div>
          ))}

          {/* A private, gentle reminder of what is missing from one's own card */}
          {!isGuest && (
            <div style={place('todos')}>
              <ProfileNudge />
            </div>
          )}

          {/* «سپاس»: this month's coins, a recognition for a colleague, and what arrived for this person */}
          {on('thanks') && !isGuest && (
            <div style={place('thanks')}>
              <ThanksCard />
            </div>
          )}

          {/* Colleagues who have the portal open, and a ready-made emoji to one of them */}
          {on('online') && !isGuest && (
            <div style={place('online')}>
              <OnlineColleaguesCard />
            </div>
          )}

          {/* Birthday Celebrations Card */}
          {on('birthdays') && (
            <div style={place('birthdays')}>
              <BirthdayCard />
            </div>
          )}

          {/* Until «شروع روز» is switched on for this colleague: the plain mood card */}
          {on('mood') && !isGuest && !dayStart && (
            <div style={place('mood')}>
              <MoodTrackerWidget />
            </div>
          )}

        </div>

      </div>
      )}

      {arranging && !sized && <DashboardLayoutModal shown={arrangeable} onClose={() => setArranging(false)} />}
    </div>
  );
};
