import React, { useState } from 'react';
import { usePortal } from '../../context/PortalContext';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight } from 'lucide-react';
import type { CalendarNote, PersonalTodo } from '../../types';
import moment from 'moment-jalaali';
import { JALALI_MONTHS } from '../../data/holidays';
import { dayOccasions } from '../../lib/occasions';
import { Modal, secondaryButtonClass } from '../common/Modal';
import { formatDate, toPersianDigits } from '../../lib/jalali';
import { byTime, isOn, TypeIcon } from '../calendar/eventText';
import { WeekAgenda } from '../calendar/WeekAgenda';
import { TodoFormModal } from '../todos/TodoFormModal';

type View = 'week' | 'month';
const VIEW_KEY = 'roya.dashboardCalendar';

const readView = (): View => {
  try {
    return localStorage.getItem(VIEW_KEY) === 'month' ? 'month' : 'week';
  } catch {
    return 'week';
  }
};

const toggleClass = (active: boolean) =>
  `px-2.5 py-1 text-xs font-bold rounded-lg transition-colors ${active ? 'bg-white text-ink shadow-xs' : 'text-muted hover:text-ink'}`;

export const DashboardCalendar: React.FC<{ short?: boolean }> = ({ short }) => {
  const { calendarEvents, setActiveTab, customHolidays } = usePortal();
  // Occasions open here; events open on the calendar page, where colleagues can also say whether they attend.
  const [selectedNote, setSelectedNote] = useState<CalendarNote | null>(null);
  const [openTodo, setOpenTodo] = useState<PersonalTodo | null>(null);
  // The coming days as a list by default; the month grid is one click away (remembered on this device).
  const [view, setViewState] = useState<View>(readView);
  const setView = (next: View) => {
    setViewState(next);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      // Private mode: the choice lasts until the page is closed.
    }
  };

  const [currentDate, setCurrentDate] = useState(() => moment());
  const currentYear = currentDate.jYear();
  const currentMonth = currentDate.jMonth();
  const today = moment();

  const daysInMonth = moment.jDaysInMonth(currentYear, currentMonth);
  const firstDayOfMonth = moment(`${currentYear}/${currentMonth + 1}/1`, 'jYYYY/jM/jD');
  const startDayOfWeek = (firstDayOfMonth.day() + 1) % 7;

  const days = Array.from({ length: daysInMonth }, (_, i) => i + 1);
  const blanks = Array.from({ length: startDayOfWeek }, (_, i) => i);
  
  const weekDays = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'];

  const getEventForDay = (day: number) => {
    const date = `${currentYear}/${String(currentMonth + 1).padStart(2, '0')}/${String(day).padStart(2, '0')}`;
    return calendarEvents.filter((e) => isOn(e, date)).sort(byTime)[0];
  };

  const getDayHoliday = (year: number, month: number, day: number) => dayOccasions(customHolidays, year, month + 1, day);

  const prevMonth = () => setCurrentDate(currentDate.clone().subtract(1, 'jMonth'));
  const nextMonth = () => setCurrentDate(currentDate.clone().add(1, 'jMonth'));

  return (
    <>
      <div className="@container bg-white rounded-3xl p-4 sm:p-6 border border-line/70 shadow-card space-y-4">
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-line">
          <div className="flex items-center gap-2 min-w-0">
            <div className="p-2 bg-brand-deep text-white rounded-xl shrink-0">
              <CalendarIcon className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-black text-ink">تقویم سازمانی</h3>
              <p className="text-xs text-muted">{view === 'week' ? 'هفت روز پیش رو' : `${JALALI_MONTHS[currentMonth]} ${toPersianDigits(currentYear)}`}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <div className="flex p-0.5 rounded-xl bg-surface" role="group" aria-label="نمای تقویم">
              <button type="button" onClick={() => setView('week')} aria-pressed={view === 'week'} className={toggleClass(view === 'week')}>
                پیش رو
              </button>
              <button type="button" onClick={() => setView('month')} aria-pressed={view === 'month'} className={toggleClass(view === 'month')}>
                ماه
              </button>
            </div>
            <button
              onClick={() => setActiveTab('calendar')}
              className="text-xs font-bold text-brand hover:underline flex items-center gap-1 whitespace-nowrap"
              aria-label="رفتن به تقویم"
            >
              <span className="hidden @md:inline">جزئیات رویدادها</span>
              <ChevronLeft className="w-4 h-4" />
            </button>
          </div>
        </div>
        {view === 'week' ? (
          <WeekAgenda
            start={moment().startOf('day')}
            compact
            className={short ? 'lg:max-h-64 lg:overflow-y-auto' : ''}
            label="برنامهٔ روزهای پیش رو"
            onOpenEvent={(id) => setActiveTab('calendar', id)}
            onOpenNote={setSelectedNote}
            onOpenTodo={setOpenTodo}
          />
        ) : (
        <div className="pt-2">
          <div className="flex items-center justify-between mb-4 px-2">
            <button onClick={prevMonth} className="p-1 text-faint hover:text-ink" aria-label="ماه قبل"><ChevronRight className="w-4 h-4" /></button>
            <span className="text-sm font-bold text-ink">{JALALI_MONTHS[currentMonth]} {toPersianDigits(currentYear)}</span>
            <button onClick={nextMonth} className="p-1 text-faint hover:text-ink" aria-label="ماه بعد"><ChevronLeft className="w-4 h-4" /></button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center mb-2">
            {weekDays.map(day => (
              <div key={day} className="text-xs font-bold text-faint">{day}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1 text-center">
            {blanks.map(b => (
              <div key={`blank-${b}`} className="aspect-square lg:aspect-auto lg:h-11 p-1"></div>
            ))}
            {days.map(day => {
              const evt = getEventForDay(day);
              const holidayObj = getDayHoliday(currentYear, currentMonth, day);
              const holiday = holidayObj?.title;
              const isToday = today.jYear() === currentYear && today.jMonth() === currentMonth && today.jDate() === day;
              const isFriday = (startDayOfWeek + day - 1) % 7 === 6;
              const isHoliday = holidayObj?.isHoliday || isFriday;
              
              const date = `${currentYear}/${String(currentMonth + 1).padStart(2, '0')}/${String(day).padStart(2, '0')}`;
              const open = evt
                ? () => setActiveTab('calendar', evt.id)
                : holiday
                  ? () => setSelectedNote({ id: `hol-${date}`, title: holiday, date, type: 'holiday', description: holidayObj?.isHoliday ? 'تعطیل رسمی' : 'مناسبت تقویم' })
                  : undefined;

              return (
                <div 
                  key={day} 
                  onClick={open}
                  className={`aspect-square lg:aspect-auto lg:h-11 flex flex-col items-center justify-center rounded-lg text-xs font-medium relative transition-all ${
                    open ? 'cursor-pointer' : 'cursor-default'
                  } ${
                    isToday ? 'bg-brand text-white shadow-sm' : 
                    isHoliday ? 'text-red-400 bg-surface/50' :
                    'text-ink hover:bg-surface'
                  }`}
                  title={holiday || (evt ? evt.title : '')}
                >
                  <span>{toPersianDigits(day)}</span>
                  {!evt && holidayObj && !holidayObj.isHoliday && !isToday && (
                    <span className="absolute bottom-1 w-1 h-1 rounded-full bg-orange-300"></span>
                  )}
                  {evt && !isToday && (
                    <span className={`absolute bottom-1 w-1 h-1 rounded-full ${evt.type === 'holiday' ? 'bg-red-400' : evt.type === 'birthday' ? 'bg-brand' : 'bg-brand-deep'}`}></span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
        )}
      </div>

      {openTodo && <TodoFormModal todo={openTodo} onClose={() => setOpenTodo(null)} />}

      {selectedNote && (
        <Modal
          title={selectedNote.title}
          subtitle={formatDate(selectedNote.date)}
          icon={<TypeIcon type={selectedNote.type} />}
          onClose={() => setSelectedNote(null)}
          size="sm"
          footer={
            <button
              onClick={() => {
                setSelectedNote(null);
                setActiveTab('calendar');
              }}
              className={secondaryButtonClass}
            >
              رفتن به تقویم
            </button>
          }
        >
          <p className="text-sm text-muted leading-relaxed">{selectedNote.description}</p>
        </Modal>
      )}
    </>
  );
};
