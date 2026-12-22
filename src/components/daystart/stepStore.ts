import { api } from '../../lib/api';
import type { DayCountKind, DayStepOutcome } from '../../../shared/dayStep';

const counted = new Set<string>();

/**
 * One more for the day's anonymous count of what «شروع روز» offered (shown, taken, closed). Once per
 * kind and outcome while the page is open; quiet, and never worth an error message.
 */
export function countStep(kind: DayCountKind, outcome: DayStepOutcome, date: string) {
  const id = `${date}:${kind}:${outcome}`;
  if (counted.has(id)) return;
  counted.add(id);
  void api.post('/api/moods/steps', { kind, outcome }).catch(() => undefined);
}
