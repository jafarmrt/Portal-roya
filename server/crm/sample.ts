import moment from 'moment-jalaali';
import { type CrmModule, crmSettings, type FollowUpAnswer, groupOf, NO_COUNTS } from '../../shared/crm.js';
import { toJalali } from '../../shared/jalali.js';
import { followUps } from './answers.js';

// Made-up follow-ups, so the administrator can try the part before the CRM is connected. They are never stored,
// are marked «نمونه», and nobody but an administrator gets them.

const ITEMS: [CrmModule, string, string, number, string][] = [
  ['Tasks', 'پیگیری پیش‌فاکتور', 'مشتری نمونهٔ یک', -3, ''],
  ['Calls', 'تماس برای تأیید رنگ‌ها', 'مشتری نمونهٔ دو', -1, '16:00'],
  ['Calls', 'تماس دربارهٔ زمان تحویل', 'مشتری نمونهٔ سه', 0, '10:30'],
  ['Meetings', 'جلسهٔ معرفی محصول تازه', 'پروژهٔ نمونهٔ الف', 0, '14:00'],
  ['Tasks', 'فرستادن کاتالوگ', 'مشتری نمونهٔ چهار', 0, ''],
  ['Tasks', 'بازدید از نمایشگاه مشتری', 'مشتری نمونهٔ پنج', 2, ''],
  ['Leads', 'سرنخ نمونه از نمایشگاه', '', -1, '11:15'],
  ['Leads', 'سرنخ نمونه از سایت', '', 0, '09:05'],
];

export function sampleFollowUps(now = new Date()): FollowUpAnswer {
  const today = toJalali(now);
  const day = (n: number) => moment(now).add(n, 'day').format('jYYYY/jMM/jDD');
  const items = followUps(ITEMS.map(([module, subject, customer, n, time], i) => ({ module, recordId: `sample-${i}`, subject, customer, day: day(n), time })), today, crmSettings({}));
  const counts = { ...NO_COUNTS };
  for (const i of items) counts[groupOf(i, today)]++;
  return {
    hidden: false,
    source: 'sample',
    updatedAt: null,
    today,
    linked: true,
    items,
    counts,
    team: [
      { employeeId: 'sample-1', name: 'همکار نمونهٔ الف', counts: { overdue: 0, today: 4, ahead: 6, lead: 1 } },
      { employeeId: 'sample-2', name: 'همکار نمونهٔ ب', counts: { overdue: 5, today: 2, ahead: 3, lead: 0 } },
    ],
  };
}
