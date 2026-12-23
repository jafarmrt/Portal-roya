import type { UnitRow } from '../../../shared/inbox';

/** The colours of how a thing stands, the same in «سپرده‌های من» and «واحد من». */
export const TONES: Record<UnitRow['tone'], string> = {
  wait: 'bg-amber-100 text-amber-900',
  busy: 'bg-violet-100 text-violet-900',
  late: 'bg-danger-100 text-danger-800',
  stop: 'bg-danger-50 text-danger-700 ring-1 ring-danger-200',
  plain: 'bg-surface text-ink-soft',
};
