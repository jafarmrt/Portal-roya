import React, { useEffect, useState } from 'react';
import moment from 'moment-jalaali';
import { LayoutDashboard, Newspaper, Vote } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { JALALI_MONTHS, JALALI_WEEKDAYS } from '../../data/holidays';
import { daysUntilBirthday, toPersianDigits, todayJalali } from '../../lib/jalali';
import { dayOccasions, formatHijri } from '../../lib/occasions';
import { todayTheme } from '../../lib/dayTheme';
import { HeroMood } from '../daystart/HeroMood';
import { useInbox } from '../../lib/inboxStore';
import { greetingFor, todaySummary } from './todaySummary';

const pillClass = 'px-3 py-2 sm:px-4 sm:py-2.5 bg-white/10 hover:bg-white/20 rounded-2xl border border-white/10 text-right transition-colors';

/**
 * The red welcome at the top of the dashboard: a greeting for the time of day, today's date and
 * occasion, and one line about the person's day (circulars, work handed to them, today's events, notes due, polls,
 * colleagues' birthdays, unread news). Counts that are zero are not shown at all; on a quiet day the
 * card simply wishes a good day. With «شروع روز» on, the day's mood is asked here too.
 */
export const WelcomeHero: React.FC<{
  canArrange: boolean;
  onArrange: () => void;
  mood: boolean;
  /** On the home page of a role: lower, and without the button for the news, which has its own line there. */
  compact?: boolean;
  /** One more line under the summary. */
  children?: React.ReactNode;
}> = ({ canArrange, onArrange, mood, compact, children }) => {
  const { currentUser, isGuest, news, polls, todos, tasks, calendarEvents, employees, customHolidays, featureOn, setActiveTab, isLoaded, appSettings } = usePortal();
  // The greeting follows the clock if the page stays open.
  const [hour, setHour] = useState(() => new Date().getHours());
  useEffect(() => {
    const timer = window.setInterval(() => setHour(new Date().getHours()), 5 * 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const now = moment();
  const today = todayJalali();
  const weekday = JALALI_WEEKDAYS[(now.day() + 1) % 7];
  const dateText = toPersianDigits(`${weekday}، ${now.jDate()} ${JALALI_MONTHS[now.jMonth()]} ${now.jYear()}`);
  const hijri = formatHijri(now.jYear(), now.jMonth() + 1, now.jDate());
  const occasion = dayOccasions(customHolidays, now.jYear(), now.jMonth() + 1, now.jDate());

  // On the home page of a role the day's occasion has its own line under this one.
  const told = compact && featureOn('occasionThemes') && todayTheme(customHolidays, appSettings?.foundingDate ?? '') !== null;

  const published = news.filter((n) => n.status === 'published');
  const unreadNews = published.filter((n) => !n.isRead).length;
  const openPolls = polls.filter((p) => p.isActive && (isGuest || p.forMe) && !p.hasVoted).length;
  // Until the main lists have arrived the card says nothing about them (never "all read" by mistake).
  const inbox = useInbox();
  // «کار امروز من», right under this, says what waits and what the day holds.
  const workCard = featureOn('myDesk');
  const ready = isLoaded('news') && isLoaded('polls') && (!inbox || inbox.loaded);

  const parts = currentUser && ready
    ? todaySummary({
        ...(inbox ? { waiting: workCard ? 0 : inbox.count } : {}),
        pendingAcks: published.filter((n) => n.requiresAck && !n.acknowledgedAt).length,
        tasksWaiting: featureOn('tasks') ? tasks.mine.filter((t) => t.status === 'new').length : 0,
        tasksDue: featureOn('tasks')
          ? tasks.mine.filter((t) => (t.status === 'accepted' || t.status === 'in_progress') && t.dueDate <= today).length
          : 0,
        eventsToday: (workCard ? [] : calendarEvents)
          .filter((e) => e.forMe && e.date === today && !e.trainingId)
          .map((e) => ({ title: e.title, time: e.time ?? '' })),
        dueNotes: featureOn('todos') && !workCard ? todos.filter((t) => !t.doneAt && t.dueDate !== null && t.dueDate <= today).length : 0,
        birthdaysToday: employees
          .filter((e) => e.isActive && e.id !== currentUser.id && daysUntilBirthday(e.birthDay) === 0)
          .map((e) => `${e.firstName} ${e.lastName}`),
      })
    : [];

  const title = currentUser ? `${greetingFor(hour)}، ${currentUser.firstName} عزیز 👋` : 'خوش آمدید 👋';
  // An open poll is one of the things that wait in «کار من», so it is not said twice.
  const showPolls = !inbox && featureOn('polls') && ready && openPolls > 0;
  const showNews = !compact && ready && (isGuest ? published.length > 0 : unreadNews > 0);

  return (
    <div className={`bg-gradient-to-r from-brand-deep via-brand-strong to-red-500 rounded-3xl ${compact ? 'p-4 sm:px-6' : 'p-4 sm:p-6'} text-white shadow-card relative z-20`}>
      {/* The glow is cut at the edges here, not on the card: the mood's panel hangs below it */}
      <div className="absolute inset-0 rounded-3xl overflow-hidden pointer-events-none">
        <div className="absolute top-0 left-0 -ml-12 -mt-12 w-64 h-64 rounded-full bg-brand/20 blur-3xl" />
      </div>

      <div className="relative z-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-3 sm:gap-4">
        <div className="space-y-1.5 min-w-0">
          <h1 className={`text-xl font-black text-white ${compact ? 'sm:text-2xl' : 'sm:text-3xl'}`}>{title}</h1>
          <p className="text-on-brand-muted text-xs sm:text-sm leading-relaxed">
            امروز {dateText}<span className="hidden sm:inline"> ({hijri})</span>
            {occasion && !told && <span className="font-bold text-white">؛ {occasion.title}{occasion.isHoliday ? ' (تعطیل رسمی)' : ''}</span>}
          </p>
          {currentUser && ready && (parts.length > 0 || !(showPolls || showNews || workCard)) && (
            <p className="text-white text-sm leading-relaxed max-w-2xl">
              {parts.length > 0 ? parts.join('، ') : 'کاری منتظر شما نیست؛ روز خوبی داشته باشید ☕'}
            </p>
          )}
          {children}
          {isGuest && (
            <p className="text-on-brand-muted text-xs sm:text-sm leading-relaxed">برای شرکت در نظرسنجی‌ها و ثبت تبریک و نظر، وارد حساب کاربری خود شوید.</p>
          )}
        </div>

        {(mood || showPolls || showNews || canArrange) && (
          <div className="w-full md:w-auto flex flex-wrap items-center md:justify-end gap-2 sm:gap-3">
            {mood && <HeroMood />}
            {showPolls && (
              <button onClick={() => setActiveTab('polls')} className={pillClass}>
                <div className="text-xs text-on-brand-muted">نظرسنجی‌ها</div>
                <div className="text-sm sm:text-base font-black text-white flex items-center gap-1.5">
                  <Vote className="w-4 h-4 text-sage" />
                  <span>{toPersianDigits(openPolls)} {isGuest ? 'در حال رأی‌گیری' : 'منتظر رأی شما'}</span>
                </div>
              </button>
            )}
            {showNews && (
              <button onClick={() => setActiveTab('news')} className={pillClass}>
                <div className="text-xs text-on-brand-muted">{isGuest ? 'اخبار و اطلاعیه‌ها' : 'اخبار نخوانده'}</div>
                <div className="text-sm sm:text-base font-black text-white flex items-center gap-1.5">
                  <Newspaper className="w-4 h-4" />
                  <span>{toPersianDigits(isGuest ? published.length : unreadNews)} مورد</span>
                </div>
              </button>
            )}
            {canArrange && (
              <button
                onClick={onArrange}
                aria-label="چیدمان داشبورد"
                title="چیدمان داشبورد"
                className={`px-3 py-2 sm:py-2.5 bg-white/10 hover:bg-white/20 rounded-2xl border border-white/10 text-xs font-bold text-on-brand-muted flex items-center gap-1.5 transition-colors ${compact ? 'max-md:absolute max-md:top-0 max-md:left-0' : 'self-stretch'}`}
              >
                <LayoutDashboard className="w-4 h-4" />
                {!compact && <span className="hidden sm:inline">چیدمان داشبورد</span>}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
