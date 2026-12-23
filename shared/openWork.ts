// What a colleague still holds in the portal: the roles requests go through, and the work open in their name.
// Shown before they are deactivated or lose their account, so a successor («جانشین») is named in time.

export interface OpenWorkItem {
  key: string;
  label: string;
  count: number;
  /** A few names (units, request numbers); never the title of a task, a meeting or a document. */
  examples: string[];
  kind: 'role' | 'work';
  /** Requests stop, now or when the next one comes, if nobody takes it over. */
  stalls: boolean;
  /** Goes to the successor; otherwise someone sees to it by hand. */
  moves: boolean;
}

export interface OpenWork {
  items: OpenWorkItem[];
  /** Their direct manager, when that is someone who can sign in. */
  suggestedId: string | null;
}

export const stallsWithout = (items: OpenWorkItem[]) => items.some((i) => i.stalls);

/** «مسئول واحد (فروش)، درخواست‌های منتظر او (۳)». */
export const openWorkText = (items: OpenWorkItem[], digits: (n: number) => string) =>
  items.map((i) => (i.examples.length > 0 && i.examples.length === i.count ? `${i.label} (${i.examples.join('، ')})` : i.count > 1 ? `${i.label} (${digits(i.count)})` : i.label)).join('، ');
