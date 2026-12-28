import React from 'react';
import { ChevronLeft, GraduationCap, Newspaper, Pin, Vote } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { formatDate, toPersianDigits } from '../../lib/jalali';
import type { NewsItem, Poll, TrainingProgram } from '../../types';
import { EmptyState, SkeletonTiles } from '../common/Placeholder';
import type { CardSpan } from './CardGrid';

// The cards of the dashboard that have no part of the portal of their own to live in.

const COLUMNS: Record<CardSpan, string> = { 2: 'lg:grid-cols-1', 3: 'lg:grid-cols-2', 4: 'lg:grid-cols-2', 6: 'lg:grid-cols-4' };

/** `allRead`: there are circulars above it, so nothing here does not mean there is no news. */
export const LatestNews: React.FC<{ news: NewsItem[]; allRead: boolean; span?: CardSpan }> = ({ news, allRead, span = 4 }) => {
  const { setActiveTab, isLoaded } = usePortal();
  return (
    <div className="bg-white rounded-3xl p-5 sm:p-6 border border-line/70 shadow-card flex flex-col gap-4">
      <div className="flex items-center justify-between pb-3 border-b border-line">
        <div className="flex items-center gap-2">
          <div className="p-2 bg-surface text-brand rounded-xl">
            <Newspaper className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-black text-ink">آخرین اخبار و اطلاعیه‌ها</h3>
          </div>
        </div>
        <button
          onClick={() => setActiveTab('news')}
          className="tap-area text-xs font-bold text-brand hover:underline flex items-center gap-1 whitespace-nowrap shrink-0"
        >
          <span>مشاهدهٔ همهٔ اخبار</span>
          <ChevronLeft className="w-4 h-4" />
        </button>
      </div>

      {!isLoaded('news') ? (
        <SkeletonTiles count={4} />
      ) : news.length === 0 ? (
        <EmptyState
          icon={<Newspaper />}
          title={allRead ? 'خبر تازهٔ دیگری نیست' : 'هنوز خبری منتشر نشده است'}
          hint="خبرها و اطلاعیه‌های تازه همین‌جا می‌آیند."
        />
      ) : (
        <div className={`flex-1 grid grid-cols-1 sm:grid-cols-2 gap-4 ${COLUMNS[span]}`}>
          {news.map((item) => (
            <button
              key={item.id}
              onClick={() => setActiveTab('news', item.id)}
              className="p-4 bg-surface/70 hover:bg-surface-strong rounded-2xl cursor-pointer transition-colors space-y-2 group text-right"
            >
              {item.image && (
                <img
                  src={item.image}
                  alt=""
                  loading="lazy"
                  className="w-full h-32 object-cover rounded-xl group-hover:opacity-95 transition-opacity"
                />
              )}
              <div className="flex items-center justify-between text-xs text-muted">
                <span className="font-bold text-brand flex items-center gap-1">
                  {item.isPinned && <Pin className="w-3 h-3" />}
                  {item.category}
                </span>
                <span className="flex items-center gap-1.5">
                  {!item.isRead && <span className="w-2 h-2 rounded-full bg-red-600" aria-label="نخوانده" />}
                  {formatDate(item.publishAt)}
                </span>
              </div>
              <h4 className="text-sm font-bold text-ink leading-relaxed line-clamp-2 group-hover:text-brand transition-colors">
                {item.title}
              </h4>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export const PollSpotlight: React.FC<{ poll: Poll }> = ({ poll }) => {
  const { setActiveTab } = usePortal();
  return (
    <div className="bg-white rounded-3xl p-5 sm:p-6 border border-line/70 shadow-card relative overflow-hidden">
      <div className="flex items-center justify-between pb-3 border-b border-line">
        <div className="flex items-center gap-2">
          <div className="p-2 bg-brand text-white rounded-xl">
            <Vote className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-black text-ink">نظرسنجی باز</h3>
          </div>
        </div>
        <span className="px-3 py-1 bg-warm text-white text-xs font-bold rounded-full">
          در حال رای‌گیری
        </span>
      </div>

      <div className="py-4 space-y-2">
        <h4 className="text-sm font-bold text-ink">{poll.title}</h4>
        <p className="text-xs text-muted leading-relaxed">{poll.description}</p>
      </div>

      <div className="flex items-center justify-between pt-2">
        <span className="text-xs text-muted font-medium">
          {toPersianDigits(poll.questions.length)} سؤال · {poll.responseCount > 0 ? <>تاکنون <strong>{toPersianDigits(poll.responseCount)} نفر</strong> پاسخ داده‌اند</> : 'اولین نفری باشید که نظر می‌دهد'}
        </span>
        <button
          onClick={() => setActiveTab('polls', poll.id)}
          className="px-5 py-2.5 bg-action hover:bg-action-hover text-white text-xs font-bold rounded-xl shadow-md transition-all flex items-center gap-1.5"
        >
          <span>شرکت در نظرسنجی</span>
          <ChevronLeft className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};

export const UpcomingCourse: React.FC<{ training: TrainingProgram }> = ({ training }) => {
  const { setActiveTab } = usePortal();
  return (
    <div className="bg-white rounded-3xl p-6 border border-line/70 shadow-card space-y-3">
      <div className="flex items-center justify-between pb-3 border-b border-line">
        <div className="flex items-center gap-2">
          <div className="p-2 bg-surface-strong text-brand-strong rounded-xl">
            <GraduationCap className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-black text-ink">کارگاه آموزشی پیش‌رو</h3>
          </div>
        </div>
      </div>

      <div className="space-y-2">
        <h4 className="text-sm font-bold text-ink leading-snug">{training.title}</h4>
        <p className="text-xs text-muted leading-relaxed line-clamp-2">{training.description}</p>
        <div className="text-xs text-muted space-y-1 pt-1">
          <div>مدرس: <strong>{training.instructor}</strong></div>
          <div>تاریخ: <strong>{formatDate(training.date)}</strong>{training.time && ` (ساعت ${toPersianDigits(training.time)})`}</div>
        </div>
      </div>

      <button
        onClick={() => setActiveTab('training', training.id)}
        className="w-full py-2 bg-action hover:bg-action-hover text-white text-xs font-bold rounded-xl transition-colors text-center block mt-2"
      >
        مشاهده جزییات و ثبت‌نام
      </button>
    </div>
  );
};
