import { and, eq, isNull, lte, ne } from 'drizzle-orm';
import moment from 'moment-jalaali';
import { db } from './db/index.js';
import { birthdayAnnouncements, employees, news, occasionAnnouncements } from './db/schema.js';
import { defaultFoundingMessage, yearsLabel, yearsSince } from '../shared/celebrations.js';
import { broadcastChange } from './events.js';
import { registerJobs, runJobs, type Job } from './jobs.js';
import { runNightlyMaintenance } from './maintenance.js';
import { processMorning } from './morning.js';
import { audienceIds, createNotifications } from './notify.js';
import { processDocumentReviews } from './routes/documents.js';
import { processGuideReviews } from './routes/guides.js';
import { processPollDeadlines } from './routes/polls.js';
import { processEventReminders } from './routes/calendar.js';
import { processTrainingReminders } from './routes/trainings.js';
import { processTodoReminders } from './routes/todos.js';
import { processInboxDigest } from './routes/inbox.js';
import { processTaskOverdue, processTaskReminders } from './routes/tasks.js';
import { processMeetingInviteReminders, processMeetingReminders, processMeetingReviews } from './meetings.js';
import { processMeetingDigest } from './meetingsReports.js';
import { processRecruitmentReminders } from './routes/recruitment.js';
import { processWaitingReminders } from './recruitmentReminders.js';
import { processHrReminders } from './routes/hr.js';
import { processCaseReminders } from './routes/hrCases.js';
import { removeUnsentCaseFiles } from './processFiles.js';
import { processOnboardingReminders } from './routes/onboarding.js';
import { startDueNotices } from './routes/notices.js';
import { processSpecialEvents, removeStaleScreens } from './routes/specialEvents.js';
import { releaseAnonymousSuggestions } from './routes/suggestions.js';
import { indexMissingDocumentTexts } from './textExtract.js';
import { startMeetingFileTexts } from './meetingsOcr.js';
import { announceNews, processAckDeadlines } from './routes/news.js';
import { processMonthlySummary } from './reports.js';
import { processDayStartReminders } from './dayWeek.js';
import { processRahkaranSync } from './rahkaran.js';
import { processCrmSync } from './crm/sync.js';
import { processSalesSync } from './sales/sync.js';
import { deliverDueRecognitions, markRecognitionStarts, processRecognitionReminders } from './recognition.js';
import { processVacancies } from './orgVacancies.js';
import { fullName } from './serializers.js';
import { ensureSettings } from './settings.js';

const INTERVAL_MS = 60_000;
/** Birthday notifications go out from this hour (server local time) so they greet people in the morning. */
export const BIRTHDAY_NOTIFY_HOUR = 8;

/** Announces scheduled news once their publish time has passed. */
export async function publishDueNews() {
  const due = await db
    .select()
    .from(news)
    .where(and(eq(news.isDraft, false), isNull(news.notifiedAt), lte(news.publishAt, new Date())));
  for (const item of due) await announceNews(item);
  if (due.length > 0) broadcastChange('news');
  return due.length;
}

/** The 'MM/DD' birthdays that fall on the given day; Esfand 30 birthdays move to the 29th in common years. */
export function birthdayKeysFor(now: Date) {
  const today = moment(now);
  const key = today.format('jMM/jDD');
  if (key === '12/29' && !moment.jIsLeapYear(today.jYear())) return [key, '12/30'];
  return [key];
}

/**
 * Tells everyone whose birthday it is today, once per colleague and year. Colleagues who hid
 * their birthday are skipped. Returns how many birthdays were announced.
 */
export async function announceBirthdays(now = new Date()) {
  if (now.getHours() < BIRTHDAY_NOTIFY_HOUR) return 0;
  const keys = birthdayKeysFor(now);
  const year = moment(now).jYear();
  const candidates = await db
    .select()
    .from(employees)
    .where(and(eq(employees.isActive, true), eq(employees.hideBirthday, false), ne(employees.birthDate, '')));
  let announced = 0;
  for (const emp of candidates.filter((e) => keys.includes(e.birthDate.slice(5)))) {
    const claimed = await db
      .insert(birthdayAnnouncements)
      .values({ employeeId: emp.id, jalaliYear: year })
      .onConflictDoNothing()
      .returning();
    if (claimed.length === 0) continue;
    const name = fullName(emp);
    await createNotifications([emp.id], {
      title: 'تولدتان مبارک! 🎉',
      message: `${name} عزیز، خانوادهٔ رویا زادروزتان را تبریک می‌گوید.`,
      type: 'birthday',
      linkTab: 'dashboard',
    });
    await createNotifications(await audienceIds([], emp.id), {
      title: 'امروز تولد همکارمان است 🎂',
      message: `امروز زادروز ${name} (${emp.position}) است. از داشبورد برایش پیام تبریک بفرستید.`,
      type: 'birthday',
      linkTab: 'dashboard',
    });
    announced++;
  }
  return announced;
}

/** Claims an announcement for this year; false when it already went out (e.g. after a restart). */
async function claimOccasion(kind: 'anniversary' | 'founding', subjectId: string, year: number) {
  const claimed = await db.insert(occasionAnnouncements).values({ kind, subjectId, jalaliYear: year }).onConflictDoNothing().returning();
  return claimed.length > 0;
}

/**
 * Congratulates colleagues on the anniversary of their hire date, once a year from 08:00, and lets
 * their own department know so they can send a card. Colleagues who opted out are skipped.
 */
export async function announceWorkAnniversaries(now = new Date()) {
  if (now.getHours() < BIRTHDAY_NOTIFY_HOUR) return 0;
  const keys = birthdayKeysFor(now);
  const year = moment(now).jYear();
  const candidates = await db
    .select()
    .from(employees)
    .where(and(eq(employees.isActive, true), eq(employees.hideAnniversary, false), ne(employees.hireDate, '')));
  let announced = 0;
  for (const emp of candidates.filter((e) => keys.includes(e.hireDate.slice(5)))) {
    const years = yearsSince(emp.hireDate, now);
    if (years < 1 || !(await claimOccasion('anniversary', emp.id, year))) continue;
    const name = fullName(emp);
    await createNotifications([emp.id], {
      title: 'سالگرد همکاری‌تان مبارک! 🎉',
      message: `${name} عزیز، ${yearsLabel(years)} همراهی‌تان با رویا را تبریک می‌گوییم و از تلاش‌هایتان سپاسگزاریم.`,
      type: 'birthday',
      linkTab: 'dashboard',
    });
    await createNotifications(await audienceIds([emp.department], emp.id), {
      title: 'سالگرد همکاری همکارمان 🎉',
      message: `امروز ${yearsLabel(years)} از همکاری ${name} با رویا می‌گذرد. از داشبورد برایش کارت تبریک بفرستید.`,
      type: 'birthday',
      linkTab: 'dashboard',
    });
    announced++;
  }
  return announced;
}

/** On the company's founding day everyone gets the founding message, once a year from 08:00. */
export async function announceFoundingDay(now = new Date()) {
  if (now.getHours() < BIRTHDAY_NOTIFY_HOUR) return false;
  const { foundingDate, foundingMessage } = await ensureSettings();
  const years = yearsSince(foundingDate, now);
  if (years < 1 || !birthdayKeysFor(now).includes(foundingDate.slice(5))) return false;
  if (!(await claimOccasion('founding', 'company', moment(now).jYear()))) return false;
  await createNotifications(await audienceIds(), {
    title: `${yearsLabel(years)} با رویا؛ سالگرد تأسیس مبارک! 🎉`,
    message: foundingMessage || defaultFoundingMessage(years),
    type: 'birthday',
    linkTab: 'dashboard',
  });
  return true;
}

/** What runs in the background, as «کارهای زمان‌بندی‌شده» in the settings lists it. */
const JOBS: Job[] = [
  { id: 'maintenance', label: 'پشتیبان شبانه و پاک‌سازی', when: 'هر شب', run: () => runNightlyMaintenance() },
  { id: 'rahkaran', label: 'همگام‌سازی همکاران با راهکاران', when: 'هر شب', run: () => processRahkaranSync() },
  { id: 'sales', label: 'خواندن تارگت و فروش از راهکاران', when: 'هر شب، و در طول روز طبق «تارگت فروش»', run: () => processSalesSync() },
  { id: 'crm', label: 'خواندن پیگیری‌ها از CRM', when: 'در طول روز طبق «پیگیری مشتریان»', run: () => processCrmSync() },
  { id: 'news', label: 'انتشار خبرهای زمان‌بندی‌شده', when: 'هر دقیقه', run: () => publishDueNews() },
  { id: 'newsAck', label: 'یادآوری تأیید بخشنامه‌ها', when: 'هر دقیقه', run: () => processAckDeadlines(), reminds: true },
  { id: 'notices', label: 'نمایش آگهی‌های زمان‌بندی‌شده', when: 'هر دقیقه', run: () => startDueNotices() },
  { id: 'birthdays', label: 'تبریک تولدها', when: 'هر روز صبح', run: () => announceBirthdays() },
  { id: 'anniversaries', label: 'تبریک سالگرد همکاری', when: 'هر روز صبح', run: () => announceWorkAnniversaries() },
  { id: 'founding', label: 'تبریک سالروز تأسیس', when: 'سالی یک بار', run: () => announceFoundingDay() },
  { id: 'dayStart', label: 'یادآوری «شروع روز»', when: 'هر روز صبح', run: () => processDayStartReminders() },
  { id: 'recognitionDelivery', label: 'رساندن پیام‌های سپاس', when: 'هر دقیقه', run: () => deliverDueRecognitions() },
  { id: 'recognitionStart', label: 'آغاز دورهٔ سپاس', when: 'هر دقیقه', run: () => markRecognitionStarts() },
  { id: 'recognitionReminders', label: 'یادآوری‌های سپاس', when: 'هر روز', run: () => processRecognitionReminders() },
  { id: 'documentReviews', label: 'یادآوری بازبینی سندها', when: 'هر روز', run: () => processDocumentReviews(), reminds: true },
  { id: 'guideReviews', label: 'یادآوری بازبینی راهنماها', when: 'هر روز', run: () => processGuideReviews(), reminds: true },
  { id: 'polls', label: 'یادآوری مهلت نظرسنجی‌ها', when: 'هر دقیقه', run: () => processPollDeadlines(), reminds: true },
  { id: 'events', label: 'یادآوری رویدادهای تقویم', when: 'هر دقیقه', run: () => processEventReminders(), reminds: true },
  { id: 'trainings', label: 'یادآوری دوره‌های آموزشی', when: 'هر دقیقه', run: () => processTrainingReminders(), reminds: true },
  { id: 'todos', label: 'یادآوری کارهای شخصی', when: 'هر دقیقه', run: () => processTodoReminders(), reminds: true },
  { id: 'tasks', label: 'یادآوری موعد کارهای ارجاعی', when: 'هر روز', run: () => processTaskReminders(), reminds: true },
  { id: 'tasksOverdue', label: 'خبر کارهای ارجاعی عقب‌افتاده', when: 'هر روز', run: () => processTaskOverdue(), reminds: true },
  { id: 'inboxDigest', label: 'خلاصهٔ صبح «کار من»', when: 'هر روز کاری صبح', run: () => processInboxDigest() },
  { id: 'meetings', label: 'یادآوری اقدام‌های جلسه‌ها', when: 'هر روز', run: () => processMeetingReminders(), reminds: true },
  { id: 'meetingReviews', label: 'پیگیری تأیید صورت‌جلسه‌ها', when: 'هر روز', run: () => processMeetingReviews(), reminds: true },
  { id: 'meetingDigest', label: 'خلاصهٔ اقدام‌های جلسه‌ها', when: 'روز تعیین‌شده در تنظیمات', run: () => processMeetingDigest(), reminds: true },
  { id: 'meetingInvites', label: 'یادآوری دعوت جلسه‌ها', when: 'هر دقیقه', run: () => processMeetingInviteReminders(), reminds: true },
  { id: 'recruitment', label: 'یادآوری درخواست‌های نیرو', when: 'هر روز', run: () => processRecruitmentReminders(), reminds: true },
  { id: 'recruitmentStages', label: 'یادآوری مرحله‌های جذب', when: 'هر روز', run: () => processWaitingReminders(), reminds: true },
  { id: 'vacancies', label: 'خبر نقش‌های بی‌دارنده در مسیر تأیید', when: 'هر روز', run: () => processVacancies(), reminds: true },
  { id: 'onboarding', label: 'یادآوری برنامه‌های جامعه‌پذیری', when: 'هر روز', run: () => processOnboardingReminders(), reminds: true },
  { id: 'hr', label: 'یادآوری درخواست‌های اداری', when: 'هر روز', run: () => processHrReminders(), reminds: true },
  { id: 'hrCases', label: 'یادآوری فرم‌های مدیران', when: 'هر روز', run: () => processCaseReminders(), reminds: true },
  { id: 'caseFiles', label: 'پاک کردن پیوست فرم‌های نفرستاده', when: 'هر روز', run: () => removeUnsentCaseFiles() },
  { id: 'specialEvents', label: 'مرحله‌های رویدادهای ویژه', when: 'هر دقیقه', run: () => processSpecialEvents() },
  { id: 'eventScreens', label: 'پاک کردن نمایشگرهای رهاشدهٔ رویداد', when: 'هر دقیقه', run: () => removeStaleScreens() },
  { id: 'suggestions', label: 'آزاد کردن پیشنهادهای بی‌نام', when: 'هر دقیقه', run: () => releaseAnonymousSuggestions() },
  { id: 'monthlySummary', label: 'گزارش ماهانهٔ مدیران', when: 'ماهی یک بار', run: () => processMonthlySummary() },
  { id: 'morning', label: 'پیام صبح', when: 'هر روز صبح، و یادآوری‌های میان روز', run: () => processMorning(), afterReminders: true },
];

export function startScheduler() {
  // Documents uploaded before search looked inside files are read once, in the background.
  setTimeout(() => indexMissingDocumentTexts().catch((err) => console.error('Document text error:', err)), 10_000).unref();
  // Scans attached to meetings are read (OCR) in the background; one cut off by a restart starts again.
  setTimeout(() => startMeetingFileTexts().catch((err) => console.error('Meeting file text error:', err)), 15_000).unref();
  registerJobs(JOBS);
  const timer = setInterval(() => void runJobs(), INTERVAL_MS);
  timer.unref();
}
