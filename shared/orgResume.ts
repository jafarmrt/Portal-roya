// «جذب و استخدام», phase 2-ب: the organizational resume (F-HR-017, used for both grades) that HR enters
// or the candidate fills in from home with a one-time personal link. It is kept in two parts: what the
// unit and the interviewers may read (education, work, skills, the candidate's own views), and what only
// HR and the CEO read (identity and contacts, family, money, health, criminal record, references, pay).

export const RESUME_FORM = { code: 'F-HR-017', revision: '01', title: 'فرم رزومهٔ سازمانی' } as const;

export type Level = 'weak' | 'medium' | 'good' | 'excellent' | '';
export const LEVELS: { id: Exclude<Level, ''>; label: string }[] = [
  { id: 'weak', label: 'ضعیف' },
  { id: 'medium', label: 'متوسط' },
  { id: 'good', label: 'خوب' },
  { id: 'excellent', label: 'عالی' },
];
export const levelLabel = (l: Level) => LEVELS.find((x) => x.id === l)?.label ?? '';

export const DEGREES = ['دیپلم', 'کاردانی', 'کارشناسی', 'کارشناسی ارشد', 'دکتری'];

export interface EducationRow {
  level: string;
  place: string;
  institution: string;
  field: string;
  gpa: string;
  from: string;
  to: string;
}
export interface JobRow {
  org: string;
  position: string;
  from: string;
  to: string;
  duties: string;
  leaveReason: string;
  notes: string;
  /** Private: pay and the reference's name and phone. */
  lastPay: string;
  managerName: string;
  phone: string;
}
export interface CourseRow {
  title: string;
  institute: string;
  hours: string;
  finishedOn: string;
  score: string;
}
export interface LanguageRow {
  name: string;
  speaking: Level;
  writing: Level;
}
export interface SoftwareRow {
  name: string;
  level: Level;
  notes: string;
}
export interface ReferrerRow {
  name: string;
  job: string;
  relation: string;
  years: string;
  phone: string;
}

/** The ranked choices of the form's last part. */
export const FEARS = ['از دست دادن شغل', 'گرسنگی', 'بیماری', 'رعایت نکردن احکام خدا', 'مرگ', 'تنهایی', 'از دست دادن نزدیکان', 'هرج و مرج اجتماعی'];
export const DISLIKES = ['عصبانی بودن', 'خودپسندی', 'تنبلی', 'خسیس بودن', 'هوسبازی', 'حسود بودن', 'غیبت', 'تملق', 'دروغگویی', 'لغوگویی', 'مداخله در کار دیگران'];
export const EXPECTATIONS = ['پرستیژ کاری', 'درآمد', 'هماهنگی با رشتهٔ تحصیلی', 'نزدیکی محل', 'همکاران مناسب', 'محیط کار آرام', 'یادگیری'];
export const ROLES_SEEN = ['مشاور', 'مدیر', 'کارشناس', 'سرپرست', 'کارمند'];
export const SPECIALTY_LEVELS = ['بسیار متخصص', 'متخصص', 'نیمه‌متخصص'];
export const LEISURE = ['با خانواده', 'با دوستان', 'تنها'];

/** The candidate's views (the form's «آشنایی با نظرات فردی متقاضی»), each a free answer. */
export const QUESTIONS: { id: string; label: string }[] = [
  { id: 'ideal', label: 'شرکت، مکان و شغل ایده‌آلتان را توصیف کنید.' },
  { id: 'pastInterest', label: 'در گذشته به چه شغلی علاقه‌مند بودید؟' },
  { id: 'whyUs', label: 'چرا به کار کردن در شرکت ما علاقه‌مند هستید؟' },
  { id: 'careerPath', label: 'مسیر شغلی خود را در این شرکت چگونه می‌بینید؟' },
  { id: 'strengths', label: 'دو نقطهٔ قوت خود را از نگاه خود و دیگران بفرمایید.' },
  { id: 'weaknesses', label: 'دو نقطهٔ ضعف خود را از نگاه خود و دیگران بفرمایید.' },
  { id: 'admire', label: 'کسی را که بیش از همه تحسین می‌کنید نام ببرید. کدام ویژگی این فرد مورد تحسین است؟' },
  { id: 'habitChanged', label: 'چه عادت نامطلوبی را به‌طور موفقیت‌آمیز در خود تغییر داده‌اید؟' },
  { id: 'lastSuccess', label: 'آخرین تجربهٔ موفقیت‌آمیز' },
  { id: 'lastFailure', label: 'آخرین تجربهٔ ناموفق' },
  { id: 'canNowDo', label: 'کارهایی که الآن می‌توانم انجام دهم و چند سال پیش از من ساخته نبود' },
  { id: 'legacy', label: 'دوست دارید چه اثری از خود در سازمان به جا بگذارید؟' },
];

/** What the unit and the interviewers read. */
export interface ResumeGeneral {
  jobWanted: string;
  education: EducationRow[];
  jobs: Omit<JobRow, 'lastPay' | 'managerName' | 'phone'>[];
  sideJobs: Omit<JobRow, 'lastPay' | 'managerName' | 'phone'>[];
  courses: CourseRow[];
  languages: LanguageRow[];
  software: SoftwareRow[];
  employed: 'employed' | 'unemployed' | '';
  otherExpertise: string;
  answers: Record<string, string>;
  fears: string[];
  dislikes: string[];
  rolesSeen: string[];
  specialtyLevel: string;
  expectations: string[];
  leisure: string;
}

/** What only HR and the CEO read. */
export interface ResumePrivate {
  fatherName: string;
  birthDate: string;
  birthPlace: string;
  nationalId: string;
  idNumber: string;
  marital: 'single' | 'married' | '';
  children: string;
  spouseJob: string;
  spouseEducation: string;
  dependants: string;
  housing: 'own' | 'mortgage' | 'rent' | '';
  phone: string;
  address: string;
  emergency: { name: string; relation: string; phone: string };
  military: { status: 'done' | 'not_done' | 'exempt' | ''; exemptionType: string; exemptionReason: string; degree: string; field: string; from: string; to: string };
  /** Pay and the reference of each job, in the order of ResumeGeneral.jobs / sideJobs. */
  jobRefs: Pick<JobRow, 'lastPay' | 'managerName' | 'phone'>[];
  sideJobRefs: Pick<JobRow, 'lastPay' | 'managerName' | 'phone'>[];
  referrers: ReferrerRow[];
  currentWorkplace: string;
  workPhone: string;
  mayContactEmployers: 'yes' | 'no' | '';
  lastSalary: string;
  expectedSalary: string;
  acquaintances: { has: 'yes' | 'no' | ''; details: string };
  criminal: string;
  debt: { has: 'yes' | 'no' | ''; amount: string; reason: string };
  health: string;
}

export const emptyGeneral = (): ResumeGeneral => ({
  jobWanted: '',
  education: [],
  jobs: [],
  sideJobs: [],
  courses: [],
  languages: [{ name: 'انگلیسی', speaking: '', writing: '' }],
  software: [],
  employed: '',
  otherExpertise: '',
  answers: {},
  fears: [],
  dislikes: [],
  rolesSeen: [],
  specialtyLevel: '',
  expectations: [],
  leisure: '',
});

export const emptyPrivate = (): ResumePrivate => ({
  fatherName: '',
  birthDate: '',
  birthPlace: '',
  nationalId: '',
  idNumber: '',
  marital: '',
  children: '',
  spouseJob: '',
  spouseEducation: '',
  dependants: '',
  housing: '',
  phone: '',
  address: '',
  emergency: { name: '', relation: '', phone: '' },
  military: { status: '', exemptionType: '', exemptionReason: '', degree: '', field: '', from: '', to: '' },
  jobRefs: [],
  sideJobRefs: [],
  referrers: [],
  currentWorkplace: '',
  workPhone: '',
  mayContactEmployers: '',
  lastSalary: '',
  expectedSalary: '',
  acquaintances: { has: '', details: '' },
  criminal: '',
  debt: { has: '', amount: '', reason: '' },
  health: '',
});

export const SHORT_MAX = 120;
export const LONG_MAX = 1500;
export const ROWS_MAX = 10;

// ---- The personal link ----

/** How long a new link stays good, by default and at most. */
export const LINK_DAYS_DEFAULT = 7;
export const LINK_DAYS_MAX = 30;

/** The consent the candidate gives with their resume; the time they gave it is kept. */
export const consentText = (years: number) =>
  `اطلاعاتی که در این فرم می‌نویسم درست است. می‌پذیرم که شرکت این اطلاعات و فایل‌های پیوست را فقط برای جذب و استخدام به کار ببرد و تا ${years.toLocaleString('fa-IR')} سال پس از پایان بررسی پرونده‌ام نگه دارد و سپس پاک کند.`;

export type LinkStatus = 'active' | 'submitted' | 'revoked';
export const LINK_STATUS_LABELS: Record<LinkStatus, string> = { active: 'فعال', submitted: 'رزومه فرستاده شد', revoked: 'باطل شد' };

/** The link's page in the portal: the hash keeps the token out of the server's and proxies' logs. */
export const applyPath = (token: string) => `/#apply/${token}`;
