// What «شروع روز» offers beside the mood is counted anonymously, for the managers' report. The steps of
// «یک قدم برای امروز» and «می‌دانستید؟» were taken off the dashboard in v3.34.0; they keep their names
// here because the report still shows the counts of the days they were on.

export const DAY_STEPS = ['care', 'acks', 'tasksWaiting', 'plan', 'thanks', 'poll', 'training', 'coins'] as const;
export type DayStepKind = (typeof DAY_STEPS)[number];

/** How each step is called in the numbers of «شروع روز». */
export const DAY_STEP_LABELS: Record<DayStepKind, string> = {
  care: 'پیام ناشناس در روز سخت',
  acks: 'بخشنامهٔ تأییدنشده',
  tasksWaiting: 'کار ارجاعی منتظر پاسخ',
  plan: 'سه کار امروز',
  thanks: 'قدردانی از یک همکار',
  poll: 'نظرسنجی باز',
  training: 'دورهٔ این هفته',
  coins: 'سکه‌های مانده',
};

/**
 * What is counted beside the steps, in the same anonymous way: the afternoon wrap-up of the day's notes,
 * and «می‌دانستید؟» of «کشف پرتال».
 */
export const DAY_COUNT_KINDS = [...DAY_STEPS, 'wrap', 'discover'] as const;
export type DayCountKind = (typeof DAY_COUNT_KINDS)[number];
export const DAY_COUNT_LABELS: Record<DayCountKind, string> = { ...DAY_STEP_LABELS, wrap: 'جمع‌بندی عصر', discover: 'می‌دانستید؟ (کشف پرتال)' };

export const DAY_STEP_OUTCOMES = ['shown', 'done', 'closed', 'muted'] as const;
export type DayStepOutcome = (typeof DAY_STEP_OUTCOMES)[number];
