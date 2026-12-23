import React, { useState } from 'react';
import { ArrowRight, BookOpen, Cake, CalendarHeart, Check, Contact, Copy, GraduationCap, HandHeart, Mail, MapPin, Mountain, Pencil, Phone, PhoneCall, Plane, Send, Smile, Sparkles, UserPlus, Utensils } from 'lucide-react';
import { usePortal } from '../../../context/PortalContext';
import { aboutMeAnswers, type AboutMeKey } from '../../../../shared/aboutMe';
import { fullYearsSince, yearsLabel } from '../../../../shared/celebrations';
import { NO_DEPARTMENT, NO_POSITION } from '../../../../shared/profile';
import { featureOn, tabOn } from '../../../lib/features';
import { formatBirthDay, isValidJalaliDate, jalaliMonthLabel, toJalali, toPersianDigits } from '../../../lib/jalali';
import { telHref } from '../../../lib/phone';
import type { UserProfile } from '../../../types';
import { Avatar } from '../../common/Avatar';
import { secondaryButtonClass } from '../../common/Modal';
import { OnlineDot } from '../../common/OnlineDot';
import { useEventBadges } from '../../event/useEventBadges';
import { useCanHandTask } from '../../tasks/canHandTask';
import { TaskFormModal } from '../../tasks/TaskFormModal';
import { useProfileBadges } from '../../thanks/ProfileBadges';
import { openGive } from '../../thanks/thanksStore';
import { PersonTrainingsSection } from '../../training/PersonTrainingsSection';
import { IntroduceColleagueModal } from '../IntroduceColleagueModal';
import { CareerCard } from './CareerCard';
import { HonorsShelf } from './HonorsShelf';
import { addButtonClass, Card, Fact } from './parts';
import { SkillsCard } from './SkillsCard';
import { TeamCard } from './TeamCard';

const ABOUT_ICONS: Record<AboutMeKey, React.ReactNode> = {
  freeTime: <Mountain />,
  food: <Utensils />,
  recommend: <BookOpen />,
  travel: <Plane />,
  teach: <GraduationCap />,
  funFact: <Sparkles />,
};

/** How long after joining someone may still be introduced as a new colleague. */
const NEW_DAYS = 90;

const actionClass = 'min-h-11 px-4 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors';
const quietAction = `${actionClass} bg-white border border-line hover:bg-surface text-ink`;

/** A phone number or address with a button that copies it. */
const Copyable: React.FC<{ value: string; href: string; label: string }> = ({ value, href, label }) => {
  const [copied, copy] = useCopy();
  return (
    <span className="flex items-center gap-1">
      <a href={href} dir="ltr" className="hover:text-brand break-all">{value}</a>
      <button type="button" onClick={() => void copy(value)} aria-label={label} title={label} className="p-1 rounded-lg text-faint hover:text-ink hover:bg-surface">
        {copied ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
      </button>
    </span>
  );
};

function useCopy() {
  const [copied, setCopied] = useState(false);
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard access can be blocked on plain-http intranet hosts; the number stays visible.
    }
  };
  return [copied, copy] as const;
}

interface ProfilePageProps {
  user: UserProfile;
  /** Has the portal open now (green dot on the photo). */
  online: boolean;
  onBack: () => void;
  onEdit: () => void;
}

/**
 * A colleague's own page (#colleagues/<id>): who they are and how to reach them first, then what they won,
 * about them, their skills and career, and beside it their contact details and team. A part with nothing in
 * it is left out; on one's own page it invites to fill it in.
 */
export const ProfilePage: React.FC<ProfilePageProps> = ({ user, online, onBack, onEdit }) => {
  const { currentUser, can, newColleagues, appSettings, setActiveTab } = usePortal();
  const [introducing, setIntroducing] = useState(false);
  const [handing, setHanding] = useState(false);
  const [extensionCopied, copyExtension] = useCopy();
  const canHandTask = useCanHandTask()(user);
  const medals = useEventBadges(featureOn(appSettings, 'specialEvents'))[user.id] ?? [];
  const badges = useProfileBadges(user.id, featureOn(appSettings, 'recognition') && user.hasAccount);

  const own = currentUser?.id === user.id;
  const manages = can('users.manage');
  const canEdit = own || manages;
  const canThank = Boolean(currentUser) && !own && user.hasAccount && user.isActive && featureOn(appSettings, 'recognition');
  const showTrainings = user.hasAccount && (own || can('trainings.manage')) && featureOn(appSettings, 'training');

  const answers = aboutMeAnswers(user.aboutMe);
  const birthday = formatBirthDay(user.birthDay);
  // Someone who asked not to be congratulated on their years here does not see them announced either.
  const joined = isValidJalaliDate(user.hireDate) && (own || !user.hideAnniversary) ? user.hireDate : '';
  const years = joined ? fullYearsSince(joined) : 0;
  const introduction = newColleagues.find((nc) => nc.userId === user.id);
  const isNew = !user.hireDate || user.hireDate >= toJalali(Date.now() - NEW_DAYS * 86_400_000);

  const facts = [
    user.mobile && (
      <Fact key="mobile" icon={<Phone />} label="تلفن همراه">
        <Copyable value={user.mobile} href={telHref(user.mobile)} label="کپی شماره همراه" />
      </Fact>
    ),
    user.email && (
      <Fact key="email" icon={<Mail />} label="ایمیل">
        <Copyable value={user.email} href={`mailto:${user.email}`} label="کپی ایمیل" />
      </Fact>
    ),
    user.location && (
      <Fact key="location" icon={<MapPin />} label="محل کار">{user.location}</Fact>
    ),
    birthday && (
      <Fact key="birthday" icon={<Cake />} label="زادروز">
        {birthday}
        {own && user.hideBirthday && <span className="font-normal text-xs text-muted"> (برای همکاران پنهان)</span>}
      </Fact>
    ),
    years > 0 && (
      <Fact key="years" icon={<CalendarHeart />} label="همراه رویا">
        {yearsLabel(years)}، از {jalaliMonthLabel(joined.slice(0, 7))}
        {own && user.hideAnniversary && <span className="font-normal text-xs text-muted"> (برای همکاران پنهان)</span>}
      </Fact>
    ),
  ].filter(Boolean);

  const hasStory = medals.length > 0 || badges.length > 0 || answers.length > 0 || user.skills.length > 0 || user.workExperiences.length > 0 || canEdit || showTrainings;

  return (
    <article className="space-y-4 max-w-6xl mx-auto" aria-label={`پروفایل ${user.firstName} ${user.lastName}`}>
      <div className="flex items-center justify-between gap-2 min-h-9">
        <button type="button" onClick={onBack} className="flex items-center gap-1.5 py-2 text-xs font-bold text-muted hover:text-red-700">
          <ArrowRight className="w-4 h-4" /> دفتر تلفن
        </button>
        <div className="flex flex-wrap justify-end gap-2">
          {manages && user.isActive && (introduction || isNew) && (
            <button type="button" onClick={() => setIntroducing(true)} className={secondaryButtonClass}>
              <UserPlus className="w-3.5 h-3.5" /> {introduction ? 'ویرایش کارت معرفی' : 'معرفی به عنوان همکار جدید'}
            </button>
          )}
          {canEdit && (
            <button type="button" onClick={onEdit} className={secondaryButtonClass}>
              <Pencil className="w-3.5 h-3.5" /> ویرایش پروفایل
            </button>
          )}
        </div>
      </div>

      <header className="bg-white rounded-3xl border border-line/70 shadow-card p-4 sm:p-6 flex flex-col md:flex-row md:items-center gap-4 sm:gap-5">
        <div className="flex items-center gap-4 sm:gap-5 flex-1 min-w-0">
          <div className="relative shrink-0">
            <Avatar src={user.avatar} firstName={user.firstName} lastName={user.lastName} className="w-20 h-20 sm:w-28 sm:h-28 rounded-3xl text-3xl" />
            {online && <OnlineDot className="-bottom-0.5 -left-0.5 !w-4 !h-4" />}
          </div>
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-black text-ink break-words">{user.firstName} {user.lastName}</h1>
            <p className="text-sm font-bold text-ink-soft">{user.position || NO_POSITION}</p>
            <p className="text-xs text-muted mt-0.5">
              {appSettings?.departments.includes(user.department) && tabOn(appSettings, 'departments') ? (
                <button type="button" onClick={() => setActiveTab('departments', user.department)} title="صفحهٔ واحد" className="font-bold text-brand hover:underline underline-offset-4 text-right">
                  واحد {user.department}
                </button>
              ) : (
                user.department ? `واحد ${user.department}` : NO_DEPARTMENT
              )}
            </p>
            {user.bio && <p className="hidden sm:block mt-2 text-sm text-ink-soft leading-relaxed whitespace-pre-line break-words">{user.bio}</p>}
          </div>
        </div>
        {user.bio && <p className="sm:hidden text-sm text-ink-soft leading-relaxed whitespace-pre-line break-words">{user.bio}</p>}
        {(user.mobile || user.extension || canThank || canHandTask) && (
          <div className="grid grid-cols-2 gap-2 shrink-0 [&>:only-child]:col-span-2">
            {user.mobile && !own && (
              <a href={telHref(user.mobile)} className={`${actionClass} bg-action hover:bg-action-hover text-white`}>
                <Phone className="w-4 h-4" /> تماس
              </a>
            )}
            {user.extension && (
              <button type="button" onClick={() => void copyExtension(user.extension)} title="کپی شماره داخلی" className={quietAction}>
                {extensionCopied ? <Check className="w-4 h-4 text-emerald-700" /> : <PhoneCall className="w-4 h-4 text-brand" />} داخلی {toPersianDigits(user.extension)}
              </button>
            )}
            {/* «سپاس»: a recognition for this colleague, from where one is looking at them. */}
            {canThank && (
              <button type="button" onClick={() => openGive(user.id)} className={quietAction}>
                <HandHeart className="w-4 h-4 text-warm" /> قدردانی کن
              </button>
            )}
            {canHandTask && (
              <button type="button" onClick={() => setHanding(true)} className={quietAction}>
                <Send className="w-4 h-4 text-muted" /> سپردن کار
              </button>
            )}
          </div>
        )}
      </header>

      {/* Two columns from lg up. On a phone the two columns dissolve, so the contact details come before the story. */}
      <div className={`flex flex-col gap-4 ${hasStory ? 'lg:grid lg:grid-cols-[minmax(0,1fr)_19rem] lg:items-start' : 'md:grid md:grid-cols-2 md:items-start'}`}>
        {hasStory && (
          <div className="contents lg:flex lg:flex-col lg:gap-4">
            {(medals.length > 0 || badges.length > 0) && <HonorsShelf medals={medals} badges={badges} className="order-1" />}
            {answers.length > 0 ? (
              <Card title="دربارهٔ من" icon={<Smile />} className="order-3">
                <dl className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-x-4 gap-y-3" aria-label="دربارهٔ من">
                  {answers.map((a) => (
                    <Fact key={a.key} icon={ABOUT_ICONS[a.key]} label={a.short}>{a.answer}</Fact>
                  ))}
                </dl>
              </Card>
            ) : (
              own && (
                <Card title="دربارهٔ من" icon={<Smile />} className="order-3" action={<button type="button" onClick={onEdit} className={addButtonClass}><Pencil className="w-3.5 h-3.5" /> پر کردن</button>}>
                  <p className="text-xs text-muted leading-relaxed">چند سؤال خودمانی (سرگرمی، غذای محبوب، کتاب پیشنهادی…) تا همکاران شما را بهتر بشناسند. همه دلخواه است.</p>
                </Card>
              )
            )}
            {(user.skills.length > 0 || user.workExperiences.length > 0 || canEdit) && (
              <div className="order-4 grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
                <SkillsCard user={user} own={own} canEdit={canEdit} />
                <CareerCard user={user} own={own} canEdit={canEdit} joined={joined} />
              </div>
            )}
            {showTrainings && <PersonTrainingsSection userId={user.id} own={own} onOpen={(id) => setActiveTab('training', id)} className="order-5" />}
          </div>
        )}
        <div className="contents lg:flex lg:flex-col lg:gap-4">
          {facts.length > 0 && (
            <Card title="تماس و مشخصات" icon={<Contact />} className={`order-2 ${hasStory ? '' : 'only:md:col-span-2'}`}>
              <dl className={hasStory ? 'space-y-3' : 'grid sm:grid-cols-2 gap-3'}>{facts}</dl>
            </Card>
          )}
          <TeamCard user={user} className="order-6" />
        </div>
      </div>

      {introducing && <IntroduceColleagueModal colleague={user} card={introduction} onClose={() => setIntroducing(false)} />}
      {handing && <TaskFormModal initialAssigneeIds={[user.id]} onClose={() => setHanding(false)} />}
    </article>
  );
};
