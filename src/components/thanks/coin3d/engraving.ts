import { formatDate } from '../../../lib/jalali';
import type { OpenedCard } from '../thanksStore';

/** What is engraved on the back of a coin. The message itself stays on the card. */
export interface Engraving {
  name: string;
  reason: string;
  date: string;
}

export const engravingOf = (card: Pick<OpenedCard, 'from' | 'value' | 'at'>): Engraving => ({
  name: card.from.name.trim(),
  reason: card.value.label.trim() && `برای ${card.value.label.trim()}`,
  date: formatDate(card.at),
});

/** The coin in words, for someone who does not see it. */
export const engravingLabel = (e: Engraving) => `سکهٔ سپاس. پشت آن حک شده: ${['از طرف ' + e.name, e.reason, e.date].filter(Boolean).join('، ')}`;

const broken = (text: string, width: number, measure: (text: string) => number) => {
  const out: string[] = [];
  for (const word of text.trim().split(/\s+/)) {
    const next = out.length > 0 ? `${out[out.length - 1]} ${word}` : word;
    if (out.length > 0 && measure(next) <= width) out[out.length - 1] = next;
    else out.push(word);
  }
  return out;
};

/** The text in as few lines as the width allows, all of about the same length: no lone word at the end. */
export function balancedLines(text: string, width: number, measure: (text: string) => number): string[] {
  let best = broken(text, width, measure);
  for (let w = width * 0.95; w > width * 0.3; w -= width * 0.05) {
    const next = broken(text, w, measure);
    if (next.length > best.length || next.some((line) => measure(line) > w)) break;
    best = next;
  }
  return best;
}

/** The largest size, going down from `size`, at which the text takes at most `maxLines` lines of the width. */
export function fitLines(text: string, box: { width: number; size: number; min: number; maxLines: number }, measure: (text: string, size: number) => number) {
  for (let size = box.size; ; size -= 4) {
    const lines = balancedLines(text, box.width, (t) => measure(t, size));
    const fits = lines.length <= box.maxLines && lines.every((line) => measure(line, size) <= box.width);
    if (fits || size - 4 < box.min) return { size, lines: lines.slice(0, box.maxLines) };
  }
}
