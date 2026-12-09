// The one-tap satisfaction rating a colleague gives once their request is closed. It takes the place of
// the paper survey F-HR-045 («نظرسنجی رضایت از خدمات اداری») for the requests of «اداری و منابع انسانی»,
// with the paper's five-point scale.

import type { HrFormId, HrStatus } from './hrServices.js';

export const HR_SURVEY_FORM = { code: 'F-HR-045', revision: '001', title: 'فرم نظرسنجی رضایت از خدمات اداری' } as const;

export type RatingScore = 1 | 2 | 3 | 4 | 5;
export const RATING_SCORES: RatingScore[] = [5, 4, 3, 2, 1];
/** F-HR-045's columns, best first. */
export const RATING_LABELS: Record<RatingScore, string> = { 5: 'عالی', 4: 'خوب', 3: 'متوسط', 2: 'ضعیف', 1: 'خیلی ضعیف' };
export const isRatingScore = (value: unknown): value is RatingScore => typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5;

/** A request is rated once it has ended with an answer (not when its requester cancelled it). */
export const RATABLE_STATUSES: HrStatus[] = ['done', 'rejected'];
/** How long after a request ends its rating may be given or changed. */
export const RATING_WINDOW_DAYS = 30;
export const RATING_COMMENT_MAX = 500;

export function ratingOpen(status: HrStatus, closedAt: Date, now = new Date()) {
  return RATABLE_STATUSES.includes(status) && now.getTime() - closedAt.getTime() <= RATING_WINDOW_DAYS * 86_400_000;
}

export interface RatingTally {
  count: number;
  /** One decimal; null with no ratings. */
  average: number | null;
  /** How many gave each score. */
  scores: Record<RatingScore, number>;
  /** Share (0–100) of «عالی» and «خوب». */
  satisfied: number | null;
}

export function tallyRatings(scores: number[]): RatingTally {
  const counts: Record<RatingScore, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  const valid = scores.filter(isRatingScore);
  for (const s of valid) counts[s]++;
  const count = valid.length;
  return {
    count,
    average: count ? Math.round((valid.reduce((a, b) => a + b, 0) / count) * 10) / 10 : null,
    scores: counts,
    satisfied: count ? Math.round(((counts[5] + counts[4]) / count) * 100) : null,
  };
}

/** The report HR reads: all ratings, by form, and the latest comments without the raters' names. */
export interface RatingReport {
  total: RatingTally;
  byForm: { form: HrFormId; tally: RatingTally }[];
  comments: { score: RatingScore; comment: string; form: HrFormId; month: string }[];
}
