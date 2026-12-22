import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Bell, CalendarDays, ChevronDown } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { haptic } from '../../lib/feedback';
import { tabOn } from '../../lib/features';
import { todayJalali } from '../../lib/jalali';
import { wrapDue } from '../../../shared/dayWeek';
import { MOOD_PRIVACY_LINE, MOOD_SCORE, moodReply, type Mood } from '../../../shared/mood';
import { DayQuestionAsk, DayQuestionResults } from './DayQuestion';
import { DayWrap, WRAP_SEEN } from './DayWrap';
import { MoodReasons } from './MoodReasons';
import { MOOD_LOOK, MOOD_ORDER } from './moodLook';
import { MyMonth } from './MyMonth';
import { loadDayQuestion, skipDayQuestion, useDayQuestion } from './questionStore';
import { useSeen } from './seenStore';
import { TeamMood } from './TeamMood';

const PANEL_ID = 'day-start-panel';

/**
 * «شروع روز» inside the red welcome: five faces, one tap, and then only a small button with the day's
 * mood. It takes no card of its own and nothing opens by itself; what else there is (the reasons, the
 * day's question, «حال‌وهوای ما», «ماه من», the reminder) waits in a panel the colleague opens.
 * Answers are kept with the colleague's name but managers only ever see totals.
 */
export const HeroMood: React.FC = () => {
  const { userMoods, submitMood, isLoaded } = usePortal();
  const [busy, setBusy] = useState<Mood | null>(null);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const justAnswered = useRef(false);
  const mine = userMoods.find((m) => m.date === todayJalali())?.mood ?? null;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  // The faces are gone once one is chosen: the keyboard's focus goes on to the button in their place.
  useEffect(() => {
    if (!mine || !justAnswered.current) return;
    justAnswered.current = false;
    button.current?.focus({ preventScroll: true });
  }, [mine]);

  // Until the colleague's own answers have arrived the faces would ask again by mistake.
  if (!isLoaded('moods')) return null;

  if (!mine) {
    const choose = async (mood: Mood) => {
      if (busy) return;
      haptic();
      setBusy(mood);
      justAnswered.current = true;
      await submitMood(mood);
      setBusy(null);
    };
    return (
      <section
        aria-labelledby="day-start-title"
        data-testid="day-start"
        className="w-full md:w-auto px-2 py-1.5 sm:px-3 bg-white/10 rounded-2xl border border-white/10 flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-3"
      >
        <div className="px-1 flex flex-wrap items-baseline justify-between gap-x-2 sm:block">
          <h2 id="day-start-title" className="text-xs sm:text-sm font-black text-white whitespace-nowrap">حال امروزتان؟</h2>
          <p className="text-[11px] text-on-brand-muted whitespace-nowrap" title={MOOD_PRIVACY_LINE}>
            محرمانه<span className="sr-only">؛ مدیران فقط آمار کلی را می‌بینند.</span>
          </p>
        </div>
        <Faces onChoose={(mood) => void choose(mood)} busy={busy} onBrand />
      </section>
    );
  }

  const Icon = MOOD_LOOK[mine].icon;
  return (
    // On a phone the panel is as wide as the welcome; from sm up it hangs under its own button.
    <div ref={root} className="flex sm:relative" data-testid="day-start">
      <button
        ref={button}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={PANEL_ID}
        className="px-3 py-2 sm:py-2.5 min-h-11 bg-white/10 hover:bg-white/20 rounded-2xl border border-white/10 text-xs sm:text-sm font-black text-white flex items-center gap-2 transition-colors"
      >
        <Icon className="w-5 h-5 shrink-0" />
        <span className="whitespace-nowrap">حال امروز: {mine}</span>
        <ChevronDown className={`w-4 h-4 shrink-0 text-on-brand-muted transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && <MoodPanel mood={mine} />}
    </div>
  );
};

/** The five answers side by side: white on the welcome's red, in their own colours in the panel. */
const Faces: React.FC<{ onChoose: (mood: Mood) => void; busy: Mood | null; chosen?: Mood; onBrand?: boolean }> = ({ onChoose, busy, chosen, onBrand }) => (
  <div className="grid grid-cols-5 gap-0.5" role="group" aria-label="حال امروز">
    {MOOD_ORDER.map((mood) => {
      const look = MOOD_LOOK[mood];
      const Icon = look.icon;
      return (
        <button
          key={mood}
          type="button"
          onClick={() => onChoose(mood)}
          disabled={busy !== null}
          aria-pressed={chosen === mood}
          className={`min-w-0 sm:min-w-12 min-h-11 flex flex-col items-center justify-center gap-0.5 px-1 py-1 rounded-xl text-[11px] font-bold transition-colors cursor-pointer disabled:cursor-wait ${
            onBrand ? 'text-white hover:bg-white/20' : `text-muted border ${look.hover} ${chosen === mood ? 'border-line bg-surface' : 'border-transparent'}`
          } ${busy === mood ? 'opacity-60' : ''}`}
        >
          <Icon className={`w-6 h-6 ${onBrand ? '' : look.text}`} />
          <span className="whitespace-nowrap">{mood}</span>
        </button>
      );
    })}
  </div>
);

/** What waits behind the button; everything in it is fetched only when the colleague opens it. */
const MoodPanel: React.FC<{ mood: Mood }> = ({ mood }) => {
  const { currentUser, userMoods, submitMood, isLoaded, todos, featureOn, appSettings, setDayStartReminder, setActiveTab } = usePortal();
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState<Mood | null>(null);
  const [monthOpen, setMonthOpen] = useState(false);
  const [reanswering, setReanswering] = useState(false);
  // The reminder's box answers the tap at once; the saved setting follows.
  const [reminderTapped, setReminderTapped] = useState<boolean | null>(null);
  const today = todayJalali();
  const userId = currentUser?.id ?? '';
  const asked = useDayQuestion();
  const wrapSeen = useSeen(userId, WRAP_SEEN);
  useEffect(() => {
    if (userId) void loadDayQuestion(userId, today);
  }, [userId, today]);

  const look = MOOD_LOOK[mood];
  const Icon = look.icon;
  const reasons = userMoods.find((m) => m.date === today)?.reasons ?? [];
  const question = asked.key === `${userId}:${today}` && asked.today?.question ? asked.today : null;
  const answered = question !== null && question.mine !== null;
  const asking = question !== null && (reanswering || (!answered && !asked.skipped));
  // In the afternoon: what became of the notes that were for today, once.
  const dueToday = featureOn('todos') && isLoaded('todos') ? todos.filter((t) => t.dueDate === today) : [];
  const wrapping = wrapDue({
    hour: new Date().getHours(),
    mood,
    done: dueToday.filter((t) => t.doneAt).length,
    open: dueToday.filter((t) => !t.doneAt).length,
    settled: wrapSeen === today,
  });

  const change = async (next: Mood) => {
    if (busy) return;
    haptic();
    setBusy(next);
    await submitMood(next);
    setBusy(null);
    setChanging(false);
  };

  return (
    <section
      id={PANEL_ID}
      aria-labelledby="day-panel-title"
      data-testid="day-start-panel"
      className="absolute top-full inset-x-0 sm:left-auto sm:right-0 mt-2 sm:w-96 max-h-[60vh] overflow-y-auto overscroll-contain bg-white text-ink rounded-3xl border border-line shadow-2xl p-4 sm:p-5 space-y-4 z-50 text-right"
    >
      <div className="flex items-start gap-3">
        <div className={`p-2 rounded-2xl shrink-0 ${look.chip}`}>
          <Icon className="w-6 h-6" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <h3 id="day-panel-title" className="text-sm font-black text-ink-strong">حال امروز شما: {mood}</h3>
            <button type="button" onClick={() => setChanging((c) => !c)} className="tap-area text-xs font-bold text-muted hover:text-brand-strong shrink-0">
              {changing ? 'انصراف' : 'تغییر'}
            </button>
          </div>
          <p className="text-xs font-medium text-ink-soft mt-1 leading-relaxed" data-testid="mood-reply">{moodReply(mood, today)}</p>
        </div>
      </div>

      {changing ? <Faces onChoose={(next) => void change(next)} busy={busy} chosen={mood} /> : <MoodReasons mood={mood} chosen={reasons} />}

      {/* On a hard day: a quiet way to be heard */}
      {MOOD_SCORE[mood] <= 2 && tabOn(appSettings, 'suggestions') && (
        <div className="pt-4 border-t border-line space-y-1.5" data-testid="mood-care">
          <p className="text-xs text-ink-soft leading-relaxed">اگر چیزی هست که باید شنیده شود، می‌توانید آن را ناشناس بنویسید.</p>
          <button type="button" onClick={() => setActiveTab('suggestions')} className="text-xs font-bold text-brand-strong hover:underline flex items-center gap-1 w-fit">
            نوشتن پیام ناشناس
            <ArrowLeft className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {wrapping && (
        <div className="pt-4 border-t border-line">
          <DayWrap userId={userId} today={today} notes={dueToday} />
        </div>
      )}

      {question && (
        <div className="pt-4 border-t border-line">
          {asking ? (
            <DayQuestionAsk
              today={question}
              onSkip={answered ? () => setReanswering(false) : () => skipDayQuestion(userId, today)}
              skipLabel={answered ? 'انصراف' : undefined}
              onAnswered={() => setReanswering(false)}
            />
          ) : answered ? (
            <DayQuestionResults today={question} onChange={() => setReanswering(true)} />
          ) : (
            <p className="text-xs text-muted leading-relaxed" data-testid="day-question-skipped">
              پرسش امروز: «{question.question!.text}»{' '}
              <button type="button" onClick={() => skipDayQuestion(userId, today, false)} className="font-bold text-brand-strong hover:underline">
                پاسخ می‌دهم
              </button>
            </p>
          )}
        </div>
      )}

      <div className="pt-4 border-t border-line">
        <TeamMood refreshKey={`${today}:${mood}`} />
      </div>

      <div className="pt-4 border-t border-line space-y-3">
        <button
          type="button"
          onClick={() => setMonthOpen((o) => !o)}
          aria-expanded={monthOpen}
          className="w-full flex items-center justify-between text-xs font-bold text-ink-soft hover:text-brand-strong"
        >
          <span className="flex items-center gap-2">
            <CalendarDays className="w-4 h-4" />
            ماه من
          </span>
          <ChevronDown className={`w-4 h-4 transition-transform ${monthOpen ? 'rotate-180' : ''}`} />
        </button>
        {monthOpen && <MyMonth moods={userMoods} />}
        <label className="flex items-center gap-2 text-[11px] text-muted cursor-pointer w-fit" data-testid="day-reminder">
          <input
            type="checkbox"
            checked={reminderTapped ?? Boolean(appSettings?.dayStartReminder)}
            onChange={(e) => {
              setReminderTapped(e.target.checked);
              void setDayStartReminder(e.target.checked).finally(() => setReminderTapped(null));
            }}
            className="w-3.5 h-3.5 accent-red-700"
          />
          <Bell className="w-3.5 h-3.5" />
          صبح‌های کاری «شروع روز» را یادآوری کن
        </label>
        <p className="text-[11px] text-faint">{MOOD_PRIVACY_LINE}</p>
      </div>
    </section>
  );
};
