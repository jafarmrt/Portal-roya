import type { FeatureKey } from './features.js';

// The dashboard cards each colleague may put in their own order (they cannot hide any). On a phone the
// cards are one column in exactly this order; on a computer every card stays in its own part of the
// page (across the top, the wide column or the side column) and follows the same order there.

export type DashboardZone = 'top' | 'main' | 'side';

export const DASHBOARD_ZONE_LABELS: Record<DashboardZone, string> = {
  top: 'بالای صفحه',
  main: 'ستون پهن',
  side: 'ستون کناری',
};

/**
 * The built-in order, which is also the order on a phone: the organisation's apps first, then what the
 * person has to do. New colleagues are welcomed before the calendar and the birthdays. On a computer the apps run across the top and «منتظر اقدام شما» and «یادداشت‌های من»
 * open the side column (the left one, as the page reads right to left).
 */
export const DASHBOARD_LAYOUT = [
  { id: 'systems', label: 'سامانه‌ها', zone: 'top' },
  { id: 'myTasks', label: 'منتظر اقدام شما', zone: 'side' },
  { id: 'todos', label: 'یادداشت‌های من', zone: 'side' },
  // Each has a switch of its own in «بخش‌های پرتال» (HOME_STEPS) and starts switched off.
  { id: 'today', label: 'امروز و فردا', zone: 'side' },
  { id: 'followUps', label: 'پیگیری مشتریان', zone: 'side' },
  { id: 'salesTarget', label: 'تارگت من', zone: 'side' },
  { id: 'unitTarget', label: 'تارگت واحد', zone: 'side' },
  { id: 'yearPath', label: 'مسیر سال', zone: 'side' },
  { id: 'tools', label: 'ابزار میز', zone: 'side' },
  { id: 'unit', label: 'واحد من', zone: 'side' },
  { id: 'anniversary', label: 'تبریک تولد و سالگرد همکاری', zone: 'top' },
  { id: 'news', label: 'آخرین اخبار و اطلاعیه‌ها', zone: 'main' },
  { id: 'welcome', label: 'خوش‌آمد همکاران جدید', zone: 'main' },
  // In the side column after the colleague's own cards; on a phone after the news.
  { id: 'thanks', label: 'سپاس', zone: 'side' },
  { id: 'online', label: 'همکاران آنلاین', zone: 'side' },
  { id: 'calendar', label: 'تقویم', zone: 'main' },
  { id: 'birthdays', label: 'تولد همکاران', zone: 'side' },
  { id: 'poll', label: 'نظرسنجی ویژه', zone: 'main' },
  { id: 'training', label: 'دورهٔ آموزشی پیش‌رو', zone: 'main' },
  { id: 'mood', label: 'حال‌وهوای روزانه', zone: 'side' },
] as const satisfies readonly { id: string; label: string; zone: DashboardZone }[];

export type DashboardCardKey = (typeof DASHBOARD_LAYOUT)[number]['id'];

/** The cards added to this dashboard one by one, each with the switch it waits for. */
export const HOME_STEPS = {
  today: 'todayCard',
  followUps: 'followUpsCard',
  salesTarget: 'targetCard',
  unitTarget: 'unitTargetCard',
  yearPath: 'yearPathCard',
  tools: 'toolsCard',
  unit: 'unitCard',
} as const satisfies Partial<Record<DashboardCardKey, FeatureKey>>;
export type HomeStep = keyof typeof HOME_STEPS;
export const isHomeStepCard = (id: DashboardCardKey): id is HomeStep => id in HOME_STEPS;
/** The card they come after for whoever arranged their dashboard before there were such cards. */
const STEPS_AFTER: DashboardCardKey = 'todos';

const KNOWN = new Set<string>(DASHBOARD_LAYOUT.map((c) => c.id));

const clean = (list: readonly string[]) => {
  const seen = new Set<string>();
  return list.filter((id) => KNOWN.has(id) && !seen.has(id) && seen.add(id)) as DashboardCardKey[];
};

/**
 * A saved order cleaned of unknown or repeated cards; cards it does not mention follow in the
 * fallback order (the administrator's order for everyone, itself completed by the built-in one). The
 * cards of HOME_STEPS that neither names stand together after the notes, not at the far end of the page.
 */
export function dashboardOrder(saved: readonly string[], fallback: readonly string[] = []): DashboardCardKey[] {
  const base = [...clean(fallback), ...DASHBOARD_LAYOUT.map((c) => c.id)];
  const order = clean([...saved, ...base]);
  const named = new Set([...saved, ...fallback]);
  const late = order.filter((id) => isHomeStepCard(id) && !named.has(id));
  const rest = order.filter((id) => !late.includes(id));
  const at = rest.indexOf(STEPS_AFTER) + 1;
  return [...rest.slice(0, at), ...late, ...rest.slice(at)];
}
