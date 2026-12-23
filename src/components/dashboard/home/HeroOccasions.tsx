import React, { useState } from 'react';
import { ChevronLeft, Gift, PartyPopper } from 'lucide-react';
import { daysSinceYearly, yearsLabel, yearsSince } from '../../../../shared/celebrations';
import { usePortal } from '../../../context/PortalContext';
import { toPersianDigits } from '../../../lib/jalali';
import { Modal } from '../../common/Modal';
import { useDayTheme } from '../DayThemeBanner';
import { celebrationsOf, MyCelebrationCard } from '../MyCelebrationCard';

const line = 'tap-area inline-flex items-center gap-1.5 max-w-full px-2.5 py-1 rounded-full bg-white/15 hover:bg-white/25 text-xs font-bold text-white transition-colors';

/**
 * What is celebrated today, as one line inside the welcome instead of a banner of its own: the person's
 * birthday or work anniversary with the cards sent to them, and the day's occasion. A tap opens the whole of it.
 */
export const HeroOccasions: React.FC<{ celebrations: boolean }> = ({ celebrations }) => {
  const { currentUser, birthdayWishes, appSettings } = usePortal();
  const { theme, banner, effect } = useDayTheme();
  const [open, setOpen] = useState<'mine' | 'day' | null>(null);
  const mine = celebrations && currentUser ? celebrationsOf(currentUser) : [];
  const cards = currentUser ? (birthdayWishes[currentUser.id] ?? []).filter((w) => w.senderId !== currentUser.id && mine.some((m) => m.occasion === w.occasion)).length : 0;
  // The founding day is told even while the other occasions are switched off.
  const founding = appSettings?.foundingDate ?? '';
  const day = theme?.title ?? (yearsSince(founding) >= 1 && daysSinceYearly(founding) === 0 ? 'سالگرد تأسیس رویا مبارک' : '');
  return (
    <>
      {(mine.length > 0 || day) && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {mine.length > 0 && (
            <button type="button" onClick={() => setOpen('mine')} className={line}>
              <Gift className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                {mine.map((m) => (m.occasion === 'birthday' ? 'تولدتان مبارک' : `${yearsLabel(m.years)} همراهی‌تان با رویا مبارک`)).join('؛ ')}
                {cards > 0 && ` · ${toPersianDigits(cards)} کارت تبریک`}
              </span>
              <ChevronLeft className="w-3.5 h-3.5 shrink-0" />
            </button>
          )}
          {day && (
            <button type="button" onClick={() => setOpen('day')} className={line}>
              {theme?.tone !== 'mourning' && <PartyPopper className="w-3.5 h-3.5 shrink-0" />}
              <span className="truncate">{day}</span>
              <ChevronLeft className="w-3.5 h-3.5 shrink-0" />
            </button>
          )}
        </div>
      )}
      {effect}
      {open && (
        <Modal title={open === 'mine' ? 'تبریک' : 'مناسبت امروز'} icon={<PartyPopper className="w-5 h-5" />} onClose={() => setOpen(null)} size="lg">
          {open === 'mine' ? <MyCelebrationCard /> : banner}
        </Modal>
      )}
    </>
  );
};
