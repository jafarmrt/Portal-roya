import { toPersianDigits } from './jalali.js';

// «یک پیام صبح»: the day's reminders and the summary of «کار من» in one notification, each with its own link.

/** One reminder in the morning message. */
export interface MorningItem {
  title: string;
  message: string;
  /** The type it would have had as a notification of its own. */
  type: string;
  linkTab?: string;
  linkId?: string;
  /** What it was about no longer waits on this person. */
  done?: boolean;
}

/** The reminders themselves are gathered from this hour, so the message never leaves before it. */
export const MORNING_FROM = 8;
/** What comes up from this hour on waits for the next morning. */
export const MORNING_UNTIL = 18;

/** From which hour the message goes, by the hour chosen in «تنظیم «کار من»». */
export const morningHour = (chosen: number) => Math.max(chosen, MORNING_FROM);

/** Whether the message (or a reminder that came up during the day) may go at this hour. */
export function morningOpen(hour: number, chosen: number) {
  const from = morningHour(chosen);
  return hour >= from && hour < Math.max(MORNING_UNTIL, from + 1);
}

/** The heading of a message that has no summary of «کار من» in it. */
export const remindersTitle = (count: number) => (count === 1 ? 'یک یادآوری برای امروز' : `${toPersianDigits(count)} یادآوری برای امروز`);

/** The message in a few lines, for a phone or an e-mail, where the reminders are not links of their own. */
export const morningBody = (message: string, items: Pick<MorningItem, 'title'>[]) => [message, ...items.map((i) => `• ${i.title}`)].filter(Boolean).join('\n');
