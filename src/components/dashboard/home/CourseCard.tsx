import React from 'react';
import { GraduationCap } from 'lucide-react';
import { usePortal } from '../../../context/PortalContext';
import { formatDate, toPersianDigits, todayJalali } from '../../../lib/jalali';
import { HomeCard, type HomeStatus } from './HomeCard';

const useNextCourse = () => {
  const { trainings } = usePortal();
  const today = todayJalali();
  return trainings.filter((t) => t.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0];
};

export const useCourseStatus = (): HomeStatus => (useNextCourse() ? 'filled' : 'none');

/** The next course that is open to everyone, for signing up. */
export const CourseCard: React.FC = () => {
  const { setActiveTab } = usePortal();
  const course = useNextCourse();
  if (!course) return null;
  return (
    <HomeCard icon={<GraduationCap />} title="دورهٔ آموزشی پیش‌رو" action={{ label: 'جزییات و ثبت‌نام', onClick: () => setActiveTab('training', course.id) }}>
      <h3 className="text-sm font-bold text-ink leading-snug">{course.title}</h3>
      <p className="text-xs text-muted leading-relaxed line-clamp-2">{course.description}</p>
      <p className="text-xs text-muted">
        {course.instructor && `${course.instructor} · `}
        {formatDate(course.date)}
        {course.time && `، ساعت ${toPersianDigits(course.time)}`}
      </p>
    </HomeCard>
  );
};
