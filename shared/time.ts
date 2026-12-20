import { toLatinDigits } from './jalali.js';

/**
 * Reads what was typed as a 24-hour time: «۹» → 09:00, «۹۳۰» → 09:30, «14.5» → 14:05, «1430» → 14:30.
 * Returns null when it is not a time of day.
 */
export function readTime(raw: string): string | null {
  const text = toLatinDigits(raw).trim().replace(/[.,٫:،\s]+/g, ':');
  if (!text) return '';
  let h: number;
  let m: number;
  const parts = /^(\d{1,2}):(\d{1,2})$/.exec(text);
  if (parts) {
    h = Number(parts[1]);
    m = Number(parts[2]);
  } else if (/^\d{1,4}$/.test(text)) {
    if (text.length <= 2) {
      h = Number(text);
      m = 0;
    } else {
      h = Number(text.slice(0, text.length - 2));
      m = Number(text.slice(-2));
    }
  } else return null;
  if (h > 23 || m > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
