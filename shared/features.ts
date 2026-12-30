import { moduleFeature, modulesOf } from './modules.js';
import { ADMIN_ROLE_ID } from './permissions.js';

// Parts of the portal an administrator can keep hidden until they are introduced, then switch on.
// "preview" shows a part only to the administrator and the pilot group, so it can be tried on the
// real server first. Hidden parts keep their data; switching them on again brings it all back.
// The pages of a part name it themselves (shared/modules.ts).

export type FeatureState = 'off' | 'preview' | 'on';

export const FEATURE_STATES: { id: FeatureState; label: string }[] = [
  { id: 'off', label: 'خاموش' },
  { id: 'preview', label: 'پیش‌نمایش' },
  { id: 'on', label: 'روشن برای همه' },
];

export interface FeatureInfo {
  key: string;
  label: string;
  hint: string;
  /** Dashboard cards that belong to it. */
  cards: string[];
  /** Notification types that belong to it; they are not shown while it is hidden. */
  notificationTypes: string[];
  /** The state before an administrator changes it. New parts ship switched on; the administrator switches them off if needed. */
  defaultState: FeatureState;
  /** The opening lines of the news draft that introduces it. */
  intro: string;
  /** The section this part is one switch of (each suggestion box has its own); the section has no switch itself. */
  group?: string;
  /**
   * Its switch stands apart from the parts of the portal in the settings, with others that each change one thing:
   * those of the home page, or the changes that keep one thing in one place («اصلاحات تازه، یکی‌یکی»).
   */
  set?: 'home' | 'steps';
  /** The part whose data it shows: while that is hidden, this shows nothing. */
  needs?: string;
}

export const FEATURES = [
  {
    // The section itself has no switch of its own: it is shown while either box below is.
    key: 'suggestions',
    label: 'صندوق انتقادات و پیشنهادات',
    hint: 'فرستادن انتقاد و پیشنهاد به مدیریت و منابع انسانی، با امکان ناشناس.',
    cards: [],
    notificationTypes: ['suggestion'],
    defaultState: 'on',
    intro:
      'از امروز در منوی پرتال بخش «انتقادات و پیشنهادات» را می‌بینید. در آن می‌توانید انتقاد یا پیشنهاد خود را برای مدیریت یا منابع انسانی بفرستید؛ اگر بخواهید، به‌صورت کاملاً ناشناس و با یک کد پیگیری برای دیدن پاسخ.',
  },
  {
    key: 'suggestionsManagement',
    label: 'صندوق مدیریت',
    hint: 'پیام به مدیریت شرکت در بخش «انتقادات و پیشنهادات».',
    cards: [],
    notificationTypes: [],
    defaultState: 'on',
    group: 'suggestions',
    intro:
      'از امروز در بخش «انتقادات و پیشنهادات» می‌توانید انتقاد یا پیشنهاد خود را مستقیم برای مدیریت شرکت بفرستید؛ اگر بخواهید، به‌صورت کاملاً ناشناس و با یک کد پیگیری برای دیدن پاسخ.',
  },
  {
    key: 'suggestionsHr',
    label: 'صندوق منابع انسانی',
    hint: 'پیام به واحد منابع انسانی در بخش «انتقادات و پیشنهادات».',
    cards: [],
    notificationTypes: [],
    defaultState: 'on',
    group: 'suggestions',
    intro:
      'از امروز در بخش «انتقادات و پیشنهادات» می‌توانید انتقاد یا پیشنهاد خود را برای واحد منابع انسانی بفرستید؛ اگر بخواهید، به‌صورت کاملاً ناشناس و با یک کد پیگیری برای دیدن پاسخ.',
  },
  {
    key: 'polls',
    label: 'نظرسنجی‌ها',
    hint: 'نظرسنجی‌های چندسؤالی، کارت نظرسنجی ویژهٔ داشبورد و اعلان‌های آن.',
    cards: ['poll'],
    notificationTypes: ['poll'],
    defaultState: 'on',
    intro: 'از امروز در بخش «نظرسنجی‌ها» می‌توانید در نظرسنجی‌های سازمان شرکت کنید و نتیجه را ببینید.',
  },
  {
    key: 'training',
    label: 'آموزش',
    hint: 'دوره‌های آموزشی، ثبت‌نام، یادآوری‌ها، دوره‌های من و جلسه‌های دوره در تقویم.',
    cards: ['training'],
    notificationTypes: ['training'],
    defaultState: 'on',
    intro: 'از امروز در بخش «آموزش» دوره‌های آموزشی سازمان را می‌بینید و می‌توانید در آن‌ها ثبت‌نام کنید.',
  },
  {
    key: 'guides',
    label: 'راهنماها و پرسش‌های رایج',
    hint: 'راهنماهای گام‌به‌گام و پاسخ پرسش‌های پرتکرار.',
    cards: [],
    notificationTypes: [],
    defaultState: 'on',
    intro: 'از امروز در بخش «راهنماها و پرسش‌های رایج» پاسخ پرسش‌های پرتکرار و راهنمای کارهای روزمره را پیدا می‌کنید.',
  },
  {
    key: 'departmentPages',
    label: 'صفحهٔ واحدها',
    hint: 'معرفی هر واحد، همکاران آن، اسناد و سامانه‌هایش.',
    cards: [],
    notificationTypes: [],
    defaultState: 'on',
    intro: 'از امروز در بخش «واحدها» صفحهٔ معرفی هر واحد سازمان را با همکاران، اسناد و سامانه‌هایش می‌بینید.',
  },
  {
    key: 'mood',
    label: 'حال‌وهوای روزانه',
    hint: 'کارت ثبت حال‌وهوای روز و گزارش کلی آن؛ پاسخ هر نفر محرمانه است.',
    cards: ['mood'],
    notificationTypes: [],
    defaultState: 'on',
    intro: 'از امروز روی داشبورد می‌توانید حال‌وهوای روزتان را ثبت کنید. پاسخ شما محرمانه است و مدیران فقط آمار کلی را می‌بینند.',
  },
  {
    // Starts in preview: it changes the first thing a colleague sees every morning, so it is tried
    // with the pilot group first. Until it is on, colleagues keep the plain mood card.
    key: 'dayStart',
    label: 'شروع روز',
    hint: 'حال امروز با یک لمس در کادر خوش‌آمد پرسیده می‌شود و کارت جدا ندارد. دلیل‌ها، پرسش روز، حال‌وهوای امروز سازمان، «ماه من» و یادآوری صبح در پنجره‌ای است که همکار خودش باز می‌کند؛ اول هر هفته هم «هفتهٔ گذشتهٔ شما» می‌آید. تا روشن نشود همکاران همان کارت سادهٔ قبلی را می‌بینند. فقط وقتی کار می‌کند که «حال‌وهوای روزانه» هم روشن باشد.',
    cards: [],
    notificationTypes: ['dayStart'],
    defaultState: 'preview',
    intro:
      'از امروز در کادر خوش‌آمد بالای داشبورد می‌توانید حال امروزتان را با یک لمس بگویید. بعد اگر خواستید، با زدن «حال امروز» پرسش روز و حال‌وهوای سازمان را ببینید. «ماه من» هم حال روزهای خودتان را نشان می‌دهد و فقط خودتان آن را می‌بینید. پاسخ‌های شما محرمانه است و مدیران فقط آمار کلی را می‌بینند.',
  },
  {
    // Starts in preview: it changes the menu and where people look for their work, so the pilot group uses it first.
    key: 'myWork',
    label: 'منوی تازه و «کار من»',
    hint: 'صفحهٔ «کار من» هر چیزی را که منتظر پاسخ همکار است از همهٔ بخش‌ها یک‌جا نشان می‌دهد، با خلاصهٔ صبح؛ همراه منوی شش‌گروهی و نوار پایین تازهٔ گوشی. تا روشن نشود همکاران همان منوی قبلی را می‌بینند.',
    cards: [],
    notificationTypes: ['work'],
    defaultState: 'preview',
    intro:
      'از امروز همهٔ چیزهایی که منتظر پاسخ شماست، از بخشنامه و کار ارجاعی تا تأیید درخواست و مصوبهٔ جلسه، در صفحهٔ «کار من» یک‌جاست. خیلی از آن‌ها را همان‌جا با یک دکمه پاسخ می‌دهید. منوی پرتال هم کوتاه‌تر شده است: خانه، کار من، درخواست‌ها، سازمان و دانش. نشانی‌ها و لینک‌های قبلی مثل همیشه کار می‌کنند.',
  },
  {
    key: 'todos',
    label: 'یادداشت‌های من',
    hint: 'یادداشت‌های شخصی هر نفر روی داشبورد و در صفحهٔ «یادداشت‌های من»، با تاریخ سررسید و یادآوری؛ افزودن از خبر، رویداد، دوره و سند. فقط خود فرد آن را می‌بیند.',
    cards: ['todos'],
    notificationTypes: ['todo'],
    defaultState: 'on',
    intro:
      'از امروز روی داشبورد کارت «یادداشت‌های من» را می‌بینید. کارهای خودتان را با تاریخ سررسید در آن بنویسید تا صبح همان روز یادآوری شود؛ از هر خبر، رویداد، دوره یا سند هم با دکمهٔ «افزودن به یادداشت‌های من» می‌توانید یادداشتی بسازید. این یادداشت‌ها فقط برای خودتان است و کسی دیگر آن‌ها را نمی‌بیند.',
  },
  {
    key: 'tasks',
    label: 'کارهای ارجاعی',
    hint: 'سپردن کار به یک یا چند همکار با موعد و توضیح؛ گیرنده می‌پذیرد یا رد می‌کند و وضعیت را می‌زند. سپارنده و گیرنده کار را می‌بینند؛ مدیر واحد گیرنده هم اگر در تنظیم «کار من» روشن باشد، عنوان و وضعیت آن را در «واحد من» می‌بیند. اول در حالت «پیش‌نمایش» است تا با گروه آزمایشی امتحان شود.',
    cards: [],
    notificationTypes: ['task'],
    // The one part that starts in preview: it changes how people work together, so it is tried with
    // one unit (the pilot group) before everyone sees it.
    defaultState: 'preview',
    intro:
      'از امروز در بخش «کارهای ارجاعی» می‌توانید کاری را با موعد و توضیح به یک یا چند همکار بسپارید. همکار شما کار را می‌پذیرد یا رد می‌کند و وضعیتش را («در حال انجام» یا «انجام شد») می‌زند، و شما در همان بخش می‌بینید کار به کجا رسیده. کارهایی که به شما سپرده‌اند با برچسب «ارجاعی» در داشبورد هم می‌آیند. توضیح و گفت‌وگوی هر کار را فقط سپارنده و گیرنده‌اش می‌بینند.',
  },
  {
    key: 'meetings',
    label: 'صورت‌جلسات',
    hint: 'ثبت جلسه‌های داخلی و خارجی با دبیر، حاضران، مصوبات و مسئول هر اقدام؛ تأیید صورت‌جلسه توسط حاضران؛ یادآوری موعد، پاسخ «انجام شد / نشد» با دلیل و تاریخ تازه، و جستجو در همهٔ صورت‌جلسات. اول در حالت «پیش‌نمایش» است تا با گروه آزمایشی امتحان شود.',
    cards: [],
    notificationTypes: ['meeting'],
    // It changes how follow-up is done, so like «کارهای ارجاعی» it is tried with the pilot group first.
    defaultState: 'preview',
    intro:
      'از امروز صورت‌جلسات در پرتال ثبت می‌شوند. دبیر هر جلسه صورت‌جلسه را می‌نویسد و حاضران آن را تأیید می‌کنند. برای هر مصوبه‌ای که پیگیری دارد مسئول و موعد مشخص است و پرتال پیش از موعد و در روز موعد یادآوری می‌کند. در روز موعد کافی است بزنید «انجام شد» یا «انجام نشد»؛ اگر انجام نشده، دلیل و تاریخ تازه را بنویسید. همهٔ صورت‌جلسات هم از همان بخش قابل جستجو هستند.',
  },
  {
    // Nothing shows until an administrator creates an event and switches it on, so the part itself starts on.
    key: 'specialEvents',
    label: 'رویدادهای ویژه',
    hint: 'صفحهٔ ویژهٔ یک مناسبت (مثل شب یلدا) با مسابقات فردی و تیمی، جدول حذفی، هیئت داوران، صفحهٔ بزرگ سالن و ریموت گوشی برگزارکننده. صفحه تا وقتی مدیر رویداد را «فعال» نکند فقط برای برگزارکنندگان دیده می‌شود.',
    cards: [],
    notificationTypes: ['event'],
    defaultState: 'on',
    intro:
      'از امروز برای مناسبت‌هایی مثل شب یلدا یک صفحهٔ ویژه در منوی پرتال می‌آید: ثبت‌نام در مسابقات به‌صورت فردی یا تیمی، دیدن جدول و ساعت بازی‌ها، نتیجه‌ها و قهرمان‌ها.',
  },
  {
    key: 'occasionThemes',
    label: 'افکت مناسبت‌ها و فصل‌ها',
    hint: 'بنر ویژهٔ داشبورد در نوروز، آغاز هر فصل، یلدا، اعیاد رسمی و سالگرد تأسیس، با افکتی یک‌دقیقه‌ای فقط روی رایانه؛ روزهای سوگواری فقط بنر ساده.',
    cards: [],
    notificationTypes: [],
    defaultState: 'on',
    intro:
      'از امروز در نوروز، آغاز هر فصل، شب یلدا، اعیاد رسمی و سالگرد تأسیس، داشبورد پرتال حال‌وهوای همان روز را دارد و روی رایانه، اولین بار در روز، افکتی کوتاه پخش می‌شود. هر کس بخواهد می‌تواند افکت را از روی همان بنر برای خودش خاموش کند.',
  },
  {
    key: 'dashboardLayout',
    label: 'چیدمان داشبورد من',
    hint: 'هر نفر ترتیب کارت‌های داشبورد خودش را با دکمه‌های بالا و پایین عوض می‌کند؛ کارتی پنهان نمی‌شود.',
    cards: [],
    notificationTypes: [],
    defaultState: 'on',
    intro:
      'از امروز می‌توانید ترتیب کارت‌های داشبورد خودتان را عوض کنید: روی دکمهٔ «چیدمان داشبورد» بالای داشبورد بزنید و کارت‌ها را با دکمه‌های بالا و پایین جابه‌جا کنید. این ترتیب فقط برای خودتان است و هر وقت بخواهید با «بازگشت به چیدمان پیش‌فرض» به حالت اول برمی‌گردد.',
  },
  {
    key: 'onlineColleagues',
    label: 'همکاران آنلاین',
    hint: 'کارت کوچک همکارانی که الان پرتال را باز دارند، با فرستادن یک ایموجی آماده (گل، تشکر و…) بدون هیچ متنی؛ هر کس می‌تواند خودش را پنهان کند.',
    cards: ['online'],
    notificationTypes: [],
    defaultState: 'on',
    intro:
      'از امروز روی داشبورد کارت «همکاران آنلاین» را می‌بینید: همکارانی که همین حالا پرتال را باز دارند. با زدن روی هر نفر می‌توانید برایش یک ایموجی آماده مثل گل یا تشکر بفرستید. اگر نخواهید آنلاین دیده شوید یا ایموجی بگیرید، از ویرایش پروفایل خودتان خاموشش کنید.',
  },
  {
    key: 'noticeBoard',
    label: 'تابلوی اعلانات',
    hint: 'اطلاعیه‌های کوتاهی که خبر نیستند (مثل یادآوری ماسک در فصل سرماخوردگی) با متن کامل روی داشبورد، از روز شروع تا روز پایان؛ هر نفر با «دیدم» جمعش می‌کند.',
    cards: ['notices'],
    notificationTypes: ['notice'],
    defaultState: 'on',
    intro:
      'از امروز بالای داشبورد «تابلوی اعلانات» را می‌بینید: پیام‌های کوتاه واحدها که خبر نیستند، با متن کامل و فقط برای چند روز. هر اطلاعیه را که خواندید با «دیدم» جمع کنید؛ هر وقت خواستید دوباره بازش کنید.',
  },
  {
    key: 'firstWeek',
    label: 'هفتهٔ اول من',
    hint: 'فهرست کوتاه کارهای روزهای اول برای همکارانی که در ۳۰ روز اخیر به‌عنوان همکار جدید معرفی شده‌اند؛ مدیر می‌تواند مرحله‌های خودش را هم اضافه کند.',
    cards: [],
    notificationTypes: [],
    defaultState: 'on',
    intro:
      'از امروز همکارانی که تازه به رویا می‌پیوندند، روی داشبوردشان فهرست «هفتهٔ اول من» را می‌بینند: کامل کردن کارت همکاری، خواندن بخشنامه‌ها، آشنایی با سامانه‌ها و همکاران واحد و چند کار دیگر که روزهای اول را راحت‌تر می‌کند.',
  },
  {
    // Starts in preview so the administrator can try it on their own phone and computer first.
    key: 'pushNotifications',
    label: 'اعلان روی گوشی و کامپیوتر',
    hint: 'اعلان‌های پرتال، علاوه بر زنگوله، مثل پیام‌رسان‌ها روی گوشی و ویندوز همکاران هم می‌آید؛ هر کس یک بار اجازه می‌دهد و هر نوع را خواست خاموش می‌کند. سرور باید به اینترنت راه داشته باشد.',
    cards: [],
    notificationTypes: [],
    defaultState: 'preview',
    intro:
      'از امروز اعلان‌های پرتال، علاوه بر زنگولهٔ بالای صفحه، روی گوشی و کامپیوتر شما هم می‌آید؛ حتی وقتی پرتال باز نیست. کافی است یک بار روی «روشن کردن» بزنید و به مرورگر اجازه بدهید. هر نوع اعلان را هم که نخواستید، در صفحهٔ «اعلان‌های من» خاموش کنید. روی آیفون، اول پرتال را روی صفحهٔ اصلی نصب کنید.',
  },
  {
    // Built in steps and switched off until the administrator tries it: giving and receiving (the dashboard
    // card and the «سپاس» page) and the wall are here; its settings page, the reminders and the report follow.
    key: 'recognition',
    label: 'سپاس',
    hint: 'قدردانی همکاران از هم با «سکهٔ سپاس»: هر نفر اول هر ماه شمسی سهمیه‌ای سکه می‌گیرد که فقط همراه یک پیام تشکر می‌تواند ببخشد. ماندهٔ سهمیه آخر ماه می‌سوزد و سکه‌های دریافتی می‌ماند. دیوار سپاس عدد سکه را نشان نمی‌دهد و رتبه‌بندی ندارد.',
    cards: ['thanks'],
    notificationTypes: ['recognition'],
    defaultState: 'off',
    intro:
      'از امروز در پرتال بخش «سپاس» را می‌بینید. اول هر ماه سهمیه‌ای «سکهٔ سپاس» می‌گیرید که فقط می‌توانید همراه یک پیام تشکر به همکارانتان ببخشید: بنویسید چه کاری کرد و چه اثری داشت. سکه‌هایی که نبخشید آخر ماه می‌سوزد و سکه‌هایی که می‌گیرید برای همیشه مال خودتان است.',
  },
  {
    // Starts in preview: the administrator and the pilot group try it first. Even when on, only managers
    // and the people of a request see it (server/routes/recruitment.ts).
    key: 'recruitment',
    label: 'جذب و استخدام',
    hint: 'درخواست نیرو (F-HR-010) با گردش تأیید الکترونیکی: مسئول واحد، معاونت (برای واحدهای زیر نظر یک معاونت)، مدیر منابع انسانی و مدیرعامل یا قائم‌مقام. فقط مدیران و کسانی که در یک درخواست نقش دارند این بخش را می‌بینند. معاونت‌ها و تأییدکننده‌ها در «مرکز تنظیمات» تعیین می‌شوند.',
    cards: [],
    notificationTypes: ['recruitment'],
    defaultState: 'preview',
    intro:
      'از امروز درخواست نیروی هر واحد در پرتال ثبت می‌شود. مسئول واحد فرم درخواست نیرو را در بخش «جذب و استخدام» پر می‌کند و درخواست با تأیید الکترونیکی به معاونت، مدیر منابع انسانی و مدیرعامل می‌رسد. هر کس هر وقت نوبتش شد اعلان می‌گیرد و وضعیت درخواست همیشه معلوم است.',
  },
  {
    // Starts in preview: the administrator and the pilot group try it first. Everyone who sees it can send
    // its forms; what waits on approvers comes from the organisation's structure (server/routes/hr.ts).
    key: 'hrServices',
    label: 'اداری و منابع انسانی',
    hint: 'فرم‌های اداری با تأیید الکترونیکی: مساعدهٔ حقوق (F-FI-006) با فهرست مساعده برای مالی (F-FI-007)، و مأموریت برون‌شهری با مساعدهٔ مأموریت (F-HR-009). هر کس درخواست‌های خودش را دنبال می‌کند و تأییدکننده‌ها کارتابل دارند. تأییدکننده‌ها در «نقش‌ها»ی «مرکز تنظیمات» تعیین می‌شوند.',
    cards: [],
    notificationTypes: ['hr'],
    defaultState: 'preview',
    intro:
      'از امروز فرم‌های اداری مثل مساعدهٔ حقوق و مأموریت برون‌شهری را در بخش «اداری و منابع انسانی» پر می‌کنید. پیش از ارسال می‌بینید درخواستتان از دست چه کسانی می‌گذرد و بعد از آن همیشه معلوم است الان نزد کیست. تأییدکننده‌ها هم با اعلان خبردار می‌شوند و از کارتابل یا گوشی تأیید می‌کنند.',
  },
  {
    // Off until Rahkaran's sales views are there (deploy/RAHKARAN.md). In preview without them, only an
    // administrator sees it, with made-up figures.
    key: 'salesTarget',
    label: 'تارگت فروش',
    hint: 'مسیر سال شرکت، تارگت واحد فروش و تارگت هر فروشنده، از ویوهای راهکاران (فقط خواندن). هر دو تارگت ریالی و عددی را نشان می‌دهد. عددهای هر واحد را اعضا و مدیرانش می‌بینند و تارگت هر نفر را فقط خودش و مدیرانش؛ رتبه‌بندی ندارد. تا ویوها وصل نشده‌اند، «پیش‌نمایش» فقط به ادمین و فقط عددهای نمونه نشان می‌دهد.',
    cards: [],
    notificationTypes: ['sales'],
    defaultState: 'off',
    intro:
      'از امروز در پرتال می‌بینید شرکت کجای مسیر تارگت امسال است و این ماه چقدر مانده. اگر عضو یک واحد فروش باشید، تارگت واحدتان و تارگت خودتان را هم می‌بینید: چقدر رسانده‌اید، تا امروز باید کجا می‌بودید و تا آخر ماه روزی چقدر لازم است. تارگت شما را فقط خودتان و مدیرانتان می‌بینند و هیچ‌جا رتبه‌بندی نیست.',
  },
  {
    // Off until the CRM's web service is connected (deploy/CRM.md). In preview without it, only an administrator
    // sees it, with made-up records.
    key: 'crmFollowUps',
    label: 'پیگیری مشتریان',
    hint: 'کارها، تماس‌ها، جلسه‌ها و سرنخ‌های هر فروشنده که باید امروز پیگیری شود، از CRM سرو (فقط خواندن). هر کس فقط پیگیری‌های خودش را می‌بیند و مدیرش فقط تعدادشان را. تا CRM وصل نشده است، «پیش‌نمایش» فقط به ادمین و فقط ردیف‌های نمونه نشان می‌دهد.',
    cards: [],
    notificationTypes: [],
    defaultState: 'off',
    intro:
      'از امروز پیگیری‌هایی که در CRM برای خودتان ثبت کرده‌اید در پرتال هم دیده می‌شود: عقب‌افتاده‌ها، کارهای امروز و سرنخ‌های تازه. برای تغییر یا بستن هر کدام مثل قبل از خود CRM استفاده کنید. مدیرتان فقط تعداد پیگیری‌ها را می‌بیند.',
  },
  // The changes that keep one thing in one place, each on its own («اصلاحات تازه، یکی‌یکی»). They start switched off.
  {
    key: 'homeOnce',
    label: 'هر برنامه یک جا در صفحهٔ اول',
    hint: 'جلسه، رویداد و دورهٔ هفتهٔ همکار فقط در کارت «تقویم» می‌آید. کارت کارهای منتظر فقط چیزی را نشان می‌دهد که پاسخ می‌خواهد و بخش «این هفته» را ندارد. کارت دورهٔ پیش‌رو هم دوره‌ای را که همکار در آن ثبت‌نام کرده است تکرار نمی‌کند. روی گوشی، کارت تقویم از اول باز است. اگر کارت تقویم خاموش باشد، «این هفته» سر جایش می‌ماند.',
    set: 'steps',
    cards: [],
    notificationTypes: [],
    defaultState: 'off',
    intro: 'از امروز جلسه‌ها، رویدادها و دوره‌های هفتهٔ شما در صفحهٔ اول فقط در کارت «تقویم» است و کارت کارهای منتظر فقط چیزهایی را نشان می‌دهد که پاسخ شما را می‌خواهد.',
  },
  {
    key: 'oneMorning',
    label: 'یک پیام صبح به‌جای چند اعلان',
    hint: 'یادآوری‌های روز (موعد کار و یادداشت، جلسه و دورهٔ فردا، بخشنامه، درخواست‌های منتظر تأیید و مانند آن) و خلاصهٔ «کار من» در یک اعلان می‌آیند و هر سطر آن لینک خودش را دارد. یادآوری‌ای که وسط روز پیش بیاید، اگر پیام صبح هنوز خوانده نشده باشد به همان اضافه می‌شود و یادآوری عصر و شب تا صبح می‌ماند. کار تازه، پاسخ دیگران و درخواست تأیید مثل قبل همان لحظه خبر داده می‌شود. ساعتش در تنظیم «کار من» است.',
    set: 'steps',
    cards: [],
    // Never hidden with the switch: what was already gathered in a message stays readable after it is switched off.
    notificationTypes: [],
    defaultState: 'off',
    intro: 'از امروز به‌جای چند اعلان پشت سر هم، هر صبح یک پیام از پرتال می‌گیرید که همهٔ یادآوری‌های آن روز در آن است. روی هر سطر بزنید تا همان چیز باز شود. کار تازه و درخواست تأیید مثل قبل همان لحظه خبر داده می‌شود.',
  },
  {
    key: 'missionCalendar',
    label: 'مأموریت در تقویم',
    hint: 'مأموریتی که همهٔ تأییدها را گرفته، در تقویم خود همکار و مدیرش می‌آید: فقط مقصد و روزها، بدون مبلغ. مدیر یعنی مدیر مستقیم، و اگر تعیین نشده باشد مدیر واحد. بقیهٔ همکاران چیزی نمی‌بینند.',
    set: 'steps',
    needs: 'hrServices',
    cards: [],
    notificationTypes: [],
    defaultState: 'off',
    intro: 'از امروز مأموریت تأییدشدهٔ شما در تقویم پرتال می‌آید. مدیرتان هم مقصد و روزهای آن را در تقویم خودش می‌بیند.',
  },
  {
    key: 'clashWarnings',
    label: 'هشدار تداخل هنگام دعوت',
    hint: 'هنگام دعوت به جلسه در «صورت‌جلسات» یا ساختن رویداد در تقویم گفته می‌شود چه کسی آن روز در مأموریت است یا آن ساعت جلسهٔ دیگری دارد. نام و موضوع جلسهٔ دیگر گفته نمی‌شود. فقط هشدار است و جلوی دعوت را نمی‌گیرد.',
    set: 'steps',
    cards: [],
    notificationTypes: [],
    defaultState: 'off',
    intro: 'از امروز هنگام دعوت همکاران به جلسه می‌بینید چه کسی در آن زمان در مأموریت یا جلسهٔ دیگری است.',
  },
  {
    key: 'meetingsOnePlace',
    label: 'ساختن جلسه فقط در «صورت‌جلسات»',
    hint: 'در تقویم نوع «جلسه» از فرم رویداد برداشته می‌شود و دکمهٔ «جلسهٔ تازه» می‌آید که همان جلسه را در «صورت‌جلسات» می‌سازد؛ پس دعوت و اعلام حضور یک جا می‌ماند. جلسه‌های قبلی تقویم همان‌طور می‌مانند. کسی که «صورت‌جلسات» را نمی‌بیند، تغییری نمی‌بیند.',
    needs: 'meetings',
    set: 'steps',
    cards: [],
    notificationTypes: [],
    defaultState: 'off',
    intro: 'از امروز جلسه‌ها فقط در «صورت‌جلسات» ساخته می‌شوند. دکمهٔ «جلسهٔ تازه» در تقویم شما را به همان‌جا می‌برد و جلسه پس از دعوت به تقویم حاضران می‌آید.',
  },
  {
    key: 'leavingFile',
    label: 'پروندهٔ خروج',
    hint: 'یک صفحه در «اداری و منابع انسانی» برای خروج هر همکار: تسویه‌حساب، تحویل کار، بستن حساب و جانشین، و نبودن در فهرست راهکاران، کنار هم با وضعیتشان. فرم تازه‌ای نمی‌سازد. فقط منابع انسانی، کارشناس آن و مدیریت کارکنان می‌بینند.',
    needs: 'hrServices',
    set: 'steps',
    cards: [],
    notificationTypes: [],
    defaultState: 'off',
    intro: 'از امروز منابع انسانی همهٔ کارهای خروج یک همکار را در یک صفحه دنبال می‌کند.',
  },
  // The home page changes one step at a time: each switch from here on adds one thing to the dashboard everyone
  // knows and moves nothing else on it (shared/dashboard.ts, `HOME_STEPS`). All of them start switched off.
  {
    key: 'waitingCard',
    label: 'پاسخ از روی کارت «منتظر من»',
    hint: 'همان کارت کارهای منتظر، در همان جا؛ فقط کنار هر سطر دکمهٔ پاسخ می‌آید («خواندم»، «می‌پذیرم»، «شرکت می‌کنم») تا لازم نباشد صفحهٔ دیگری باز شود. اگر «منوی تازه و «کار من»» خاموش باشد، کارهای ارجاعی و درخواست‌های منتظر تأیید هم از کارت‌های خودشان به این کارت می‌آیند.',
    set: 'home',
    cards: [],
    notificationTypes: [],
    defaultState: 'off',
    intro: 'از امروز در کارت «منتظر من» روی داشبورد، کنار هر کار دکمهٔ پاسخ آن هم هست: بخشنامه را همان‌جا «خواندم» بزنید، کار ارجاعی را بپذیرید و حضورتان را در رویداد اعلام کنید.',
  },
  {
    key: 'todayCard',
    label: 'کارت «امروز و فردا»',
    hint: 'یک کارت تازه زیر «یادداشت‌های من»: جلسه‌ها، رویدادها، دوره‌ها و یادداشت‌های امروز و فردای خود همکار.',
    set: 'home',
    cards: [],
    notificationTypes: [],
    defaultState: 'off',
    intro: 'از امروز کارت «امروز و فردا» روی داشبورد جلسه‌ها، رویدادها، دوره‌ها و یادداشت‌های این دو روز شما را یک‌جا نشان می‌دهد.',
  },
  {
    key: 'toolsCard',
    label: 'کارت «ابزار میز»',
    hint: 'یک کارت تازه زیر «یادداشت‌های من»: میان‌بر صفحه‌ها، فرم‌ها و سامانه‌های نقش هر همکار، مثلاً «ابزار فروش» یا «ابزار مالی». کسی که میزش خالی است آن را نمی‌بیند. قفسه‌های سند (لیست قیمت، کاتالوگ) وقتی در آن می‌آیند که صفحهٔ «میز فروش» هم روشن باشد. لینک‌ها در «کار من و میزها» چیده می‌شوند.',
    set: 'home',
    cards: [],
    notificationTypes: [],
    defaultState: 'off',
    intro: 'از امروز صفحه‌ها، فرم‌ها و سامانه‌هایی که در نقش خود بیشتر لازم دارید، در یک کارت روی داشبورد است.',
  },
  {
    key: 'unitCard',
    label: 'کارت «واحد من»',
    hint: 'یک کارت تازه زیر «یادداشت‌های من»، فقط برای مدیر هر واحد و جانشینش: چند کار، درخواست و اقدام باز در واحد هست و کدام عقب افتاده. بقیهٔ همکاران چیزی نمی‌بینند.',
    set: 'home',
    cards: [],
    notificationTypes: [],
    defaultState: 'off',
    intro: 'از امروز مدیر هر واحد روی داشبورد می‌بیند چند کار، درخواست و اقدام باز در واحدش هست و کدام عقب افتاده است.',
  },
  {
    key: 'deskPage',
    label: 'صفحهٔ «میز فروش»',
    hint: 'یک صفحهٔ تازه با لیست قیمت، کاتالوگ و شرایط فروش از «اسناد و فرم‌ها»، همیشه در آخرین نسخه. داشبورد را عوض نمی‌کند. فقط کسانی می‌بینند که میزشان قفسهٔ سند دارد؛ قفسه‌ها در «کار من و میزها» تعیین می‌شوند.',
    set: 'home',
    cards: [],
    notificationTypes: [],
    defaultState: 'off',
    intro: 'از امروز لیست قیمت، کاتالوگ و شرایط فروش در صفحهٔ «میز فروش» یک‌جاست و همیشه آخرین نسخه را نشان می‌دهد.',
  },
  {
    key: 'targetCard',
    label: 'کارت «تارگت من»',
    hint: 'یک کارت تازه زیر «یادداشت‌های من»: تارگت این ماه خود فروشنده، آنچه مانده و روزی چقدر. فقط خود فرد آن را می‌بیند.',
    set: 'home',
    needs: 'salesTarget',
    cards: [],
    notificationTypes: [],
    defaultState: 'off',
    intro: 'از امروز هر فروشنده تارگت این ماه خودش و آنچه مانده را روی داشبورد می‌بیند. این کارت را فقط خودتان می‌بینید.',
  },
  {
    key: 'unitTargetCard',
    label: 'کارت «تارگت واحد»',
    hint: 'یک کارت تازه زیر «یادداشت‌های من»: تارگت این ماه واحد فروش، برای اعضا و مدیر همان واحد.',
    set: 'home',
    needs: 'salesTarget',
    cards: [],
    notificationTypes: [],
    defaultState: 'off',
    intro: 'از امروز اعضا و مدیر هر واحد فروش تارگت این ماه واحدشان را روی داشبورد می‌بینند.',
  },
  {
    key: 'yearPathCard',
    label: 'کارت «مسیر سال»',
    hint: 'یک کارت تازه زیر «یادداشت‌های من»، برای همه: شرکت کجای تارگت امسال است و هر ماه چقدر فروخته است.',
    set: 'home',
    needs: 'salesTarget',
    cards: [],
    notificationTypes: [],
    defaultState: 'off',
    intro: 'از امروز روی داشبورد می‌بینید شرکت کجای مسیر تارگت امسال است.',
  },
  {
    key: 'followUpsCard',
    label: 'کارت «پیگیری مشتریان»',
    hint: 'یک کارت تازه زیر «یادداشت‌های من»: پیگیری‌های عقب‌افتاده و امروز هر فروشنده از CRM، و برای مدیرش فقط تعداد آن‌ها.',
    set: 'home',
    needs: 'crmFollowUps',
    cards: [],
    notificationTypes: [],
    defaultState: 'off',
    intro: 'از امروز پیگیری‌های عقب‌افتاده و امروز شما از CRM روی داشبورد هم هست.',
  },
  {
    // One switch for the two: the card on the first page only leads to the desk, and means nothing without it.
    key: 'myDesk',
    label: '«میز من» و کارت «کار امروز من»',
    hint: 'برگهٔ «میز من» در اول صفحهٔ «کار من» کارهای هر همکار را یک‌جا دارد: منتظر من با دکمهٔ پاسخ، امروز و فردا، یادداشت‌ها، درخواست‌های اداری و کارت‌های نقش او. در صفحهٔ اول، کارت کوتاه «کار امروز من» جای «منتظر اقدام شما» را می‌گیرد و با یک لمس به آن می‌رود؛ کسی نمی‌تواند پنهانش کند. بقیهٔ کارت‌های صفحهٔ اول می‌مانند. اگر «منوی تازه و «کار من»» خاموش باشد هم کار می‌کند و منو همان منوی قبلی است.',
    set: 'home',
    cards: [],
    notificationTypes: [],
    defaultState: 'off',
    intro: 'از امروز کارت «کار امروز من» بالای صفحهٔ اول می‌گوید چند کار منتظر شماست و کدام فوری‌تر است. با «برو به میز من» همهٔ کارها، برنامهٔ امروز و فردا، یادداشت‌ها و ابزارهای نقش خود را یک‌جا می‌بینید و همان‌جا پاسخ می‌دهید.',
  },
  {
    // Where the cards stand and how wide they are (shared/dashboardGrid.ts); which cards there are is not its business.
    key: 'cardSizes',
    label: 'اندازه و چینش کارت‌ها',
    hint: 'کارت‌های صفحهٔ اول ردیف‌به‌ردیف چیده می‌شوند و هر کارت یک سوم، دو سوم یا تمام یک ردیف را می‌گیرد، بدون جای خالی میان آن‌ها. هر همکار از «چیدمان داشبورد» کارت‌ها را با کشیدن جابه‌جا و اندازه‌شان را عوض می‌کند. کارتی کم یا زیاد نمی‌شود. تا روشن نشود، صفحه همان دو ستون قبلی است و چیدمان قبلی هر کس محفوظ می‌ماند.',
    set: 'home',
    cards: [],
    notificationTypes: [],
    defaultState: 'off',
    intro:
      'از امروز می‌توانید اندازهٔ کارت‌های صفحهٔ اول را هم خودتان تعیین کنید: روی «چیدمان داشبورد» بزنید، کارت را بگیرید و جای تازه‌اش رها کنید، و انتخاب کنید یک سوم، دو سوم یا تمام ردیف را بگیرد. این چیدمان فقط برای خودتان است.',
  },
  {
    // The one that replaces the whole home page. It has every card above in its own arrangement, whatever their
    // switches say.
    key: 'roleHome',
    label: 'خانهٔ تازه بر اساس نقش',
    hint: 'این کلید کل صفحهٔ اول را عوض می‌کند: داشبورد فعلی کنار می‌رود و خانه‌ای می‌آید که کارت‌هایش را نقش هر همکار تعیین می‌کند، با همهٔ کارت‌های بالا. کارت خالی جا نمی‌گیرد و هر نفر می‌تواند کارت‌ها را جابه‌جا، پنهان یا اضافه کند.',
    set: 'home',
    cards: [],
    notificationTypes: [],
    defaultState: 'off',
    intro:
      'از امروز خانهٔ پرتال با نقش شما هماهنگ است: کارهایی که منتظر شماست با دکمهٔ پاسخ بالای صفحه می‌آید، کنارش برنامهٔ امروز و فردا، و زیر آن ابزارهای کار خودتان. با دکمهٔ «چیدمان» می‌توانید کارت‌ها را جابه‌جا، پنهان یا اضافه کنید.',
  },
  {
    key: 'paymentsList',
    label: 'فهرست «پرداخت‌ها» برای مالی',
    hint: 'مدیر مالی و مسئول ثبت پرداخت، فهرست‌های مساعده و مساعده و تسویهٔ مأموریت‌ها را در یک زبانهٔ «پرداخت‌ها» می‌بینند: منتظر شما، در راه و پرداخت‌شده با تاریخ و شمارهٔ سند. امروز مأموریت در «کارتابل» و مساعده در «فهرست مساعده» است. صفحهٔ بقیهٔ همکاران عوض نمی‌شود.',
    needs: 'hrServices',
    set: 'steps',
    cards: [],
    notificationTypes: [],
    defaultState: 'off',
    intro: 'از امروز همهٔ پرداخت‌های بخش «اداری و منابع انسانی»، از فهرست مساعده تا مأموریت، برای واحد مالی در یک زبانهٔ «پرداخت‌ها» است.',
  },
  {
    // Only what opens the envelope changes (src/components/thanks/coin3d); the small coins stay as they are.
    key: 'coin3d',
    label: 'سکهٔ سه‌بعدی سپاس',
    hint: 'با باز شدن مهر یک قدردانی، سکه‌اش از پاکت بالا می‌آید و کنار کارت می‌نشیند: طلای سه‌بعدی که با ماوس می‌چرخد و پشتش نام فرستنده، ارزش و تاریخ حک شده است. هر بار که همان قدردانی باز شود، سکه‌اش هم هست. فقط روی کامپیوتر؛ روی گوشی، روز سوگواری، با جلوه‌های خاموش یا بدون کارت گرافیک، همان سکهٔ امروز می‌ماند. سهمیه و تعداد سکه‌ها عوض نمی‌شود.',
    needs: 'recognition',
    set: 'steps',
    cards: [],
    notificationTypes: [],
    defaultState: 'off',
    intro: 'از امروز هر قدردانی سکهٔ خودش را دارد: مهر پاکت را که باز کنید، سکه بالا می‌آید و کنار کارت می‌نشیند. با ماوس بچرخانیدش؛ پشت آن نام فرستنده، ارزش و تاریخ حک شده است.',
  },
  {
    // The extension is in public/jobinja-extension; server/routes/jobinja.ts hands it out and receives what it sends.
    key: 'jobinjaImport',
    label: 'آوردن رزومه از جابینجا',
    hint: 'کارشناس جذب افزونهٔ کروم پرتال را از صفحهٔ متقاضیان یک درخواست نیرو می‌گیرد و نصب می‌کند. بعد در پنل کارفرمایی جابینجا، در صفحهٔ متقاضیان هر آگهی، با یک دکمه رزومه‌های تازه را به همان درخواست نیرو می‌فرستد. پرتال به حساب جابینجا وصل نمی‌شود و رمز آن را نمی‌گیرد.',
    needs: 'recruitment',
    set: 'steps',
    cards: [],
    notificationTypes: [],
    defaultState: 'off',
    intro: 'از امروز کارشناسان جذب رزومه‌های رسیده در جابینجا را با یک دکمه به درخواست نیروی همان شغل در پرتال می‌آورند.',
  },
] as const satisfies readonly FeatureInfo[];

export type FeatureKey = (typeof FEATURES)[number]['key'];

export const isFeatureKey = (value: string): value is FeatureKey => FEATURES.some((f) => f.key === value);

export const featureInfo = (key: FeatureKey): FeatureInfo => FEATURES.find((f) => f.key === key)!;

/** The steps of the home page that read «کار من», with or without the new menu. */
export const INBOX_CARDS = ['waitingCard', 'unitCard', 'myDesk'] as const satisfies readonly FeatureKey[];

/** Whether its switch stands on «صفحهٔ اول» of the settings: it changes the first page, and nothing else. */
export const isOfHomePage = (key: FeatureKey) => key === 'homeOnce' || (isHomeStep(key) && key !== 'deskPage');

/** Whether its switch is one of the steps of the home page. */
export const isHomeStep = (key: FeatureKey) => featureInfo(key).set === 'home';
/** Whether it changes one thing in a part that is already there; it starts switched off. */
export const isChange = (key: FeatureKey) => featureInfo(key).set === 'steps';

/** The switches a section is made of, e.g. the two suggestion boxes; empty for a part with a switch of its own. */
export const groupMembers = (key: FeatureKey): FeatureKey[] =>
  FEATURES.filter((f) => (f as FeatureInfo).group === key).map((f) => f.key);

/** Whether an administrator switches the part itself (a section made of boxes is switched box by box). */
export const switchable = (key: FeatureKey) => groupMembers(key).length === 0;

/** The page a part belongs to: its own, or its section's. */
export function featureTab(key: FeatureKey): string | undefined {
  const info = featureInfo(key);
  return modulesOf(key)[0] ?? (info.group && isFeatureKey(info.group) ? modulesOf(info.group)[0] : undefined);
}

/** The parts a page (tab), dashboard card or notification type belongs to. */
export const featureOfTab = moduleFeature;
export const featureOfCard = (card: string) => FEATURES.find((f) => (f.cards as readonly string[]).includes(card))?.key;
export const featureOfNotification = (type: string) =>
  FEATURES.find((f) => (f.notificationTypes as readonly string[]).includes(type))?.key;

/** How long the «جدید» badge and the introduction card stay after a part is switched on. */
export const LAUNCH_NEWS_DAYS = 14;

/**
 * No introduction cards on the dashboard before the portal's full launch (10 Aban 1405); a part
 * switched on before then never gets one, even if the box was ticked.
 */
export const INTRO_CARDS_FROM = '2026-11-01T00:00:00+03:30';
export const introCardsAllowed = (at: Date | string = new Date()) => new Date(at).getTime() >= new Date(INTRO_CARDS_FROM).getTime();

export interface FeatureLaunch {
  /** When it was switched on for everyone (ISO). */
  at: string;
  /** «جدید» next to its name in the menu. */
  badge: boolean;
  /** A one-time introduction card on everyone's dashboard. */
  card: boolean;
}

export interface FeatureConfig {
  states: Partial<Record<string, FeatureState>>;
  pilotRoles: string[];
  pilotUserIds: string[];
}

const STATE_RANK: Record<FeatureState, number> = { off: 0, preview: 1, on: 2 };

export function featureState(config: Pick<FeatureConfig, 'states'>, key: FeatureKey): FeatureState {
  // A section is as open as its most open box.
  const members = groupMembers(key);
  if (members.length > 0) {
    return members.map((m) => featureState(config, m)).reduce((a, b) => (STATE_RANK[b] > STATE_RANK[a] ? b : a), 'off');
  }
  // Before the boxes had switches of their own, the whole section had one; both boxes start from it.
  const { group, defaultState } = featureInfo(key);
  return config.states[key] ?? (group ? config.states[group] : undefined) ?? defaultState;
}

/** Whoever a part is shown to or kept from. */
export interface FeatureViewer {
  id: string;
  role: string;
  /** An administrator looking at the portal as an ordinary colleague: outside the pilot group, however they belong to it. */
  asColleague?: boolean;
}

/** The administrator and the pilot group (by role or by name) see parts that are in preview. */
export function inPilotGroup(config: FeatureConfig, viewer: FeatureViewer | null) {
  if (!viewer || viewer.asColleague) return false;
  return viewer.role === ADMIN_ROLE_ID || config.pilotRoles.includes(viewer.role) || config.pilotUserIds.includes(viewer.id);
}

/** Whether this viewer (null for a guest) sees the part at all. A section is seen while any of its boxes is. */
export function featureVisible(config: FeatureConfig, key: FeatureKey, viewer: FeatureViewer | null): boolean {
  const state = featureState(config, key);
  return state === 'on' || (state === 'preview' && inPilotGroup(config, viewer));
}
