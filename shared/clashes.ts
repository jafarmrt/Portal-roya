// «هشدار تداخل»: who is on a mission or in another meeting at the time of an invitation. It only tells; nobody
// is kept from inviting them.

/** Why someone is taken: a mission on that day, or another meeting at that hour (never which one). */
export type ClashReason = 'mission' | 'meeting';

export interface Clash {
  id: string;
  name: string;
  reasons: ClashReason[];
}

export const CLASH_LABELS: Record<ClashReason, string> = { mission: 'در مأموریت است', meeting: 'در این ساعت جلسه دارد' };

/** Names shown before «و … نفر دیگر». */
export const CLASHES_SHOWN = 8;

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

interface Hours {
  start?: string | null;
  end?: string | null;
}

/**
 * Whether two meetings of one day share a minute. One without an end is taken to last `assumed` minutes, and one
 * without a start could be at any hour, so it is not called a clash.
 */
export function hoursOverlap(a: Hours, b: Hours, assumed: number): boolean {
  if (!a.start || !b.start) return false;
  const span = (h: Hours) => {
    const from = minutes(h.start!);
    return [from, h.end && h.end > h.start! ? minutes(h.end) : from + assumed];
  };
  const [aFrom, aTo] = span(a);
  const [bFrom, bTo] = span(b);
  return aFrom < bTo && bFrom < aTo;
}
