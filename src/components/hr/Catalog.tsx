import React, { useId, useState } from 'react';
import { ArrowLeftRight, Banknote, CalendarClock, ClipboardCheck, Clock, ExternalLink, FileText, GraduationCap, HeartPulse, Luggage, LogOut, Search, TrendingUp, Users } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { tabOn } from '../../lib/features';
import { toPersianDigits } from '../../lib/jalali';
import { HR_FORMS, type HrFormId } from '../../../shared/hrServices';
import { type CaseFormDef, type CaseFormId, isCaseForm, startersOf } from '../../../shared/hrCases';
import type { CaseSummary } from './cases/caseStore';
import type { HrSummary } from './hrStore';

/** The soft colour of a card's icon, one per kind of form, so the catalog is read at a glance. */
export const TONES = {
  emerald: 'bg-emerald-50 text-emerald-700',
  sky: 'bg-sky-50 text-sky-700',
  rose: 'bg-rose-50 text-rose-700',
  amber: 'bg-amber-50 text-amber-700',
  violet: 'bg-violet-50 text-violet-700',
  indigo: 'bg-indigo-50 text-indigo-700',
  orange: 'bg-orange-50 text-orange-700',
  lime: 'bg-lime-50 text-lime-700',
  teal: 'bg-teal-50 text-teal-700',
  slate: 'bg-surface text-ink-soft',
} as const;
export type Tone = keyof typeof TONES;

/** Each form's icon and colour, the same in the catalog, in «درخواست‌های من» and in «کارتابل». */
export const FORM_LOOK: Record<HrFormId, { tone: Tone; Icon: React.FC<{ className?: string }> }> = {
  advance: { tone: 'emerald', Icon: Banknote },
  mission: { tone: 'sky', Icon: Luggage },
  insurance: { tone: 'rose', Icon: HeartPulse },
};

/** A form's icon on its colour. */
export const FormTile: React.FC<{ form: HrFormId; size?: 'sm' | 'md' }> = ({ form, size = 'sm' }) => {
  const { tone, Icon } = FORM_LOOK[form];
  return (
    <span className={`${size === 'sm' ? 'w-8 h-8 rounded-lg' : 'w-10 h-10 rounded-xl'} grid place-items-center shrink-0 ${TONES[tone]}`} aria-hidden="true">
      <Icon className={size === 'sm' ? 'w-4 h-4' : 'w-5 h-5'} />
    </span>
  );
};

interface Entry {
  key: string;
  title: string;
  /** One short line on what it is for. */
  text: string;
  icon: React.ReactNode;
  tone: Tone;
  /** The small print at the bottom: the form's code and how long it takes. */
  meta?: React.ReactNode;
  /** Words it is also found by. */
  keywords?: string;
  /** Why it cannot be sent now. */
  blocked?: string | null;
  onOpen?: () => void;
  /** A place outside the portal (opens in a new tab). */
  href?: string;
}

const icon = (Icon: React.FC<{ className?: string }>) => <Icon className="w-5 h-5" />;

const formMeta = (code: string, minutes: number) => (
  <>
    {code && (
      <>
        <span dir="ltr">{code}</span>
        <span aria-hidden="true">·</span>
      </>
    )}
    <span className="flex items-center gap-1">
      <Clock className="w-3 h-3" /> حدود {toPersianDigits(minutes)} دقیقه
    </span>
  </>
);

/** Persian typed several ways (Arabic ي/ك, half-spaces, hamza) is matched as one. */
const normalize = (text: string) =>
  text
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[آأإ]/g, 'ا')
    .replace(/ۀ/g, 'ه')
    .replace(/ء/g, '')
    .replace(/‌|‏/g, '')
    .replace(/[ً-ْ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
const matches = (entry: Entry, query: string) => {
  const haystack = normalize(`${entry.title} ${entry.text} ${entry.keywords ?? ''}`).replace(/ /g, '');
  return normalize(query)
    .split(' ')
    .every((word) => haystack.includes(word));
};

/** A card of the catalog: the whole card opens the form, like a tile of an app launcher. */
const Card: React.FC<{ entry: Entry }> = ({ entry: e }) => {
  const id = useId();
  // On a phone a card is a row (icon beside the words); from a little wider, a tile (icon above).
  const body = (
    <>
      <span className={`w-10 h-10 rounded-xl grid place-items-center shrink-0 ${TONES[e.tone]}`}>{e.icon}</span>
      <span className="flex-1 self-stretch min-w-0 flex flex-col gap-1.5 min-[420px]:gap-2">
        <span className="text-sm font-black text-ink">{e.title}</span>
        <span id={`${id}-text`} className="text-xs text-muted leading-relaxed">
          {e.text}
          {e.blocked && <span className="block mt-1.5 px-2 py-1 rounded-lg bg-amber-50 text-amber-900 font-bold">{e.blocked}</span>}
        </span>
        {e.meta && <span className="mt-auto pt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px] text-faint">{e.meta}</span>}
      </span>
    </>
  );
  const cls = 'group w-full h-full flex items-start gap-3 min-[420px]:flex-col min-[420px]:gap-2 p-3.5 min-[420px]:p-4 rounded-2xl text-right transition';
  if (e.href) {
    return (
      <li>
        <a href={e.href} target="_blank" rel="noopener noreferrer" aria-describedby={`${id}-text`} className={`${cls} border border-dashed border-line-strong hover:border-red-300 hover:bg-white`}>
          {body}
        </a>
      </li>
    );
  }
  if (!e.onOpen) {
    return (
      <li className={`${cls} border border-dashed border-line-strong`} aria-describedby={`${id}-text`}>
        {body}
      </li>
    );
  }
  return (
    <li>
      <button
        type="button"
        onClick={e.onOpen}
        disabled={Boolean(e.blocked)}
        aria-label={e.title}
        aria-describedby={`${id}-text`}
        className={`${cls} border border-line bg-white enabled:hover:border-red-200 enabled:hover:ring-4 enabled:hover:ring-red-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-red-100 disabled:cursor-not-allowed`}
      >
        {body}
      </button>
    </li>
  );
};

const Group: React.FC<{ id: string; title: string; note?: string; entries: Entry[] }> = ({ id, title, note, entries }) =>
  entries.length === 0 ? null : (
    <section aria-labelledby={id} className="space-y-2.5">
      <h3 id={id} className="text-xs font-black text-faint">
        {title}
        {note && <span className="font-medium"> · {note}</span>}
      </h3>
      <ul className="grid grid-cols-1 min-[420px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5 min-[420px]:gap-3">
        {entries.map((e) => (
          <Card key={e.key} entry={e} />
        ))}
      </ul>
    </section>
  );

/** Short lines for the managers' forms (their full hint is in the form itself). */
const CASE_TEXTS: Record<CaseFormId, { text: string; tone: Tone; icon: React.ReactNode; keywords: string }> = {
  training: { text: 'آموزشی که واحد شما نیاز دارد، با علت و مشمولان آن.', tone: 'violet', icon: icon(GraduationCap), keywords: 'آموزش دوره کلاس' },
  transfer: { text: 'انتقال همکار به واحد یا شغل دیگر.', tone: 'orange', icon: icon(ArrowLeftRight), keywords: 'جابجایی انتقال' },
  salary: { text: 'پیشنهاد ارتقا یا تغییر گروه و حقوق همکار.', tone: 'lime', icon: icon(TrendingUp), keywords: 'حقوق ترفیع ارتقا' },
  exit: { text: 'خروج همکار از شرکت؛ امضای واحدها و مبلغ تسویه.', tone: 'rose', icon: icon(LogOut), keywords: 'خروج استعفا تسویه حساب' },
  handover: { text: 'پیش از رفتن یا جابه‌جایی: کارها و پرونده‌ها به چه کسی.', tone: 'slate', icon: icon(ClipboardCheck), keywords: 'تحویل کار' },
};
/** A form made in the portal has no lines of its own here: it is shown with its hint. */
const caseLook = (def: CaseFormDef) => (isCaseForm(def.id) ? CASE_TEXTS[def.id] : { text: def.hint, tone: 'teal' as Tone, icon: icon(FileText), keywords: def.keywords.join(' ') });

/**
 * «درخواست تازه»: one search box and the forms as small cards, those for everyone first and then the
 * managers' own; what is asked for elsewhere (attendance, the employment letter) is shown too, dashed.
 */
export const Catalog: React.FC<{
  summary: HrSummary;
  onStart: (form: HrFormId, options?: { forColleague?: boolean }) => void;
  onStaffRequest: (() => void) | null;
  cases: { summary: CaseSummary | null | undefined; onStart: (def: CaseFormDef) => void };
}> = ({ summary, onStart, onStaffRequest, cases }) => {
  const { appSettings, setActiveTab } = usePortal();
  const [query, setQuery] = useState('');
  const hrForm = (form: HrFormId, text: string, keywords: string): Entry => ({
    key: form,
    title: HR_FORMS[form].label,
    text,
    icon: icon(FORM_LOOK[form].Icon),
    tone: FORM_LOOK[form].tone,
    meta: formMeta(HR_FORMS[form].code, HR_FORMS[form].minutes),
    keywords: `${HR_FORMS[form].code} ${keywords}`,
    blocked: summary.forms[form]?.blocked ?? null,
    onOpen: () => onStart(form),
  });

  const forms = cases.summary?.forms ?? [];
  const caseEntry = (def: CaseFormDef): Entry => {
    const look = caseLook(def);
    return {
      key: `case-${def.id}`,
      title: def.label,
      text: look.text,
      icon: look.icon,
      tone: look.tone,
      meta: formMeta(def.code, def.minutes),
      keywords: `${def.code} ${look.keywords}`,
      onOpen: () => cases.onStart(def),
    };
  };

  const everyone: Entry[] = [
    hrForm('advance', 'بخشی از حقوق همین ماه را زودتر بگیرید؛ تا نصف حقوق ناخالص.', 'مساعده پیش پرداخت حقوق'),
    hrForm('mission', 'مأموریت و مساعدهٔ آن، و تسویه بعد از برگشت؛ همه در یک پرونده.', 'ماموریت سفر شهرستان هزینه تسویه'),
    hrForm('insurance', 'عضویت خودتان و افراد تحت تکفل در بیمهٔ تکمیلی شرکت.', 'بیمه درمان خانواده'),
    ...forms.filter((def) => startersOf(def).who !== 'managers').map(caseEntry),
    ...(tabOn(appSettings, 'training')
      ? [
          {
            key: 'courses',
            title: 'ثبت‌نام دورهٔ آموزشی',
            text: 'دوره‌های آموزشی سازمان؛ به صفحهٔ «آموزش» می‌روید.',
            icon: icon(GraduationCap),
            tone: 'indigo' as Tone,
            meta: <span>صفحهٔ آموزش ←</span>,
            keywords: 'آموزش دوره کلاس ثبت نام',
            onOpen: () => setActiveTab('training'),
          },
        ]
      : []),
    ...(summary.attendanceUrl
      ? [
          {
            key: 'attendance',
            title: 'مرخصی و اضافه‌کار',
            text: 'مرخصی، اضافه‌کار و مأموریت درون‌شهری در سامانهٔ حضور و غیاب ثبت می‌شود.',
            icon: icon(CalendarClock),
            tone: 'slate' as Tone,
            meta: (
              <span className="flex items-center gap-1 font-bold text-ink-soft">
                <ExternalLink className="w-3 h-3" /> باز کردن سامانه
              </span>
            ),
            keywords: 'مرخصی اضافه کار حضور غیاب ماموریت درون شهری',
            href: summary.attendanceUrl,
          },
        ]
      : []),
    {
      key: 'certificate',
      title: 'گواهی اشتغال به کار',
      text: 'از اتوماسیون اداری درخواست کنید؛ واحد اداری و منابع انسانی آن را صادر می‌کند.',
      icon: icon(FileText),
      tone: 'slate',
      keywords: 'گواهی اشتغال نامه بانک سفارت',
    },
  ];

  const managers: Entry[] = [
    ...(summary.fileFor.length > 0
      ? [
          {
            key: 'mission-for',
            title: 'مأموریت برای همکار',
            text: 'برای یکی از همکاران واحدتان مأموریت بفرستید.',
            icon: icon(Luggage),
            tone: 'sky' as Tone,
            meta: formMeta(HR_FORMS.mission.code, HR_FORMS.mission.minutes),
            keywords: 'ماموریت همکار',
            blocked: summary.forms.mission?.blocked ?? null,
            onOpen: () => onStart('mission', { forColleague: true }),
          },
        ]
      : []),
    ...(onStaffRequest
      ? [
          {
            key: 'staff',
            title: 'درخواست نیرو',
            text: 'نیروی تازه برای واحدتان؛ پیشرفتش در «جذب و استخدام» دیده می‌شود.',
            icon: icon(Users),
            tone: 'teal' as Tone,
            meta: <span dir="ltr">F-HR-010</span>,
            keywords: 'نیرو استخدام جذب نیروی جدید',
            onOpen: onStaffRequest,
          },
        ]
      : []),
    ...forms.filter((def) => startersOf(def).who === 'managers').map(caseEntry),
  ];

  const q = query.trim();
  const shownEveryone = q ? everyone.filter((e) => matches(e, q)) : everyone;
  const shownManagers = q ? managers.filter((e) => matches(e, q)) : managers;
  return (
    <div className="space-y-5" role="tabpanel">
      <label className="flex items-center gap-2.5 h-11 w-full sm:max-w-lg px-3.5 rounded-2xl border border-line-strong bg-white focus-within:border-red-300 focus-within:ring-4 focus-within:ring-red-50">
        <Search className="w-4 h-4 text-faint shrink-0" />
        <span className="sr-only">جست‌وجوی فرم‌ها</span>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="دنبال چه هستید؟ مثلاً «مساعده»، «مأموریت»، «بیمه»…"
          className="flex-1 min-w-0 bg-transparent text-sm outline-none placeholder:text-faint"
        />
      </label>
      <Group id="hr-forms-all" title={managers.length ? 'برای همهٔ همکاران' : 'فرم‌ها'} entries={shownEveryone} />
      <Group id="hr-forms-managers" title="ویژهٔ مدیران" note="فقط مسئولان واحد، معاونان و منابع انسانی این بخش را می‌بینند" entries={shownManagers} />
      {q && shownEveryone.length + shownManagers.length === 0 && (
        <p className="text-sm text-muted text-center py-8" role="status">
          فرمی با «{q}» پیدا نشد. مرخصی و اضافه‌کار در سامانهٔ حضور و غیاب، و گواهی اشتغال از اتوماسیون اداری درخواست می‌شود.
        </p>
      )}
    </div>
  );
};
