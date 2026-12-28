import type { DashboardCardKey } from './dashboard.js';
import { reorder } from './homeCards.js';

// «اندازه و چینش کارت‌ها»: the dashboard as rows of three thirds. Every card takes a third, two thirds or a whole
// row, and a short card stands on another one beside a tall card, so a row has no hole in it. The arrangement
// everyone starts with is set in «مرکز تنظیمات»; each colleague may make their own. On a phone the cards are one
// column in the same order. Without the switch (`cardSizes`) the page stays as shared/dashboard.ts lays it out.

/** How many thirds of a row. */
export type GridSize = 1 | 2 | 3;
export const GRID_SIZES: { id: GridSize; label: string }[] = [
  { id: 1, label: 'یک سوم ردیف' },
  { id: 2, label: 'دو سوم ردیف' },
  { id: 3, label: 'تمام ردیف' },
];

/** The cards of the dashboard, and those that stood with «منتظر اقدام شما» and the notes in the older layout. */
export type GridCardId = DashboardCardKey | 'firstWeek' | 'onboarding' | 'hr' | 'posts' | 'profile';

export interface GridCard {
  id: GridCardId;
  size: GridSize;
}

interface GridCardInfo extends GridCard {
  label: string;
  /** About how tall it is, in steps of some 100 pixels: decides what fits beside what. */
  tall: number;
}

/**
 * The arrangement everyone starts with. Work first: what waits on the person beside the news, then their own notes
 * and figures in thirds, the calendar with the birthdays beside it, and colleagues' news last.
 */
export const GRID_CARDS: readonly GridCardInfo[] = [
  { id: 'systems', label: 'سامانه‌ها', size: 3, tall: 2 },
  { id: 'anniversary', label: 'تبریک تولد و سالگرد همکاری', size: 3, tall: 2 },
  { id: 'firstWeek', label: 'هفتهٔ اول من', size: 1, tall: 4 },
  { id: 'onboarding', label: 'جامعه‌پذیری', size: 1, tall: 3 },
  { id: 'myTasks', label: 'منتظر اقدام شما', size: 1, tall: 3 },
  { id: 'news', label: 'آخرین اخبار و اطلاعیه‌ها', size: 2, tall: 4 },
  { id: 'hr', label: 'درخواست‌های اداری من', size: 1, tall: 1 },
  { id: 'todos', label: 'یادداشت‌های من', size: 1, tall: 2 },
  { id: 'today', label: 'امروز و فردا', size: 1, tall: 3 },
  { id: 'followUps', label: 'پیگیری مشتریان', size: 1, tall: 3 },
  { id: 'salesTarget', label: 'تارگت من', size: 1, tall: 3 },
  { id: 'unitTarget', label: 'تارگت واحد', size: 1, tall: 3 },
  { id: 'yearPath', label: 'مسیر سال', size: 1, tall: 3 },
  { id: 'tools', label: 'ابزار میز', size: 1, tall: 3 },
  { id: 'unit', label: 'واحد من', size: 1, tall: 3 },
  { id: 'posts', label: 'درخواست‌های نیروی من', size: 1, tall: 2 },
  { id: 'thanks', label: 'سپاس', size: 1, tall: 3 },
  { id: 'poll', label: 'نظرسنجی ویژه', size: 1, tall: 2 },
  { id: 'calendar', label: 'تقویم', size: 2, tall: 6 },
  { id: 'birthdays', label: 'تولد همکاران', size: 1, tall: 5 },
  { id: 'online', label: 'همکاران آنلاین', size: 1, tall: 1 },
  { id: 'welcome', label: 'خوش‌آمد همکاران جدید', size: 2, tall: 3 },
  { id: 'training', label: 'دورهٔ آموزشی پیش‌رو', size: 1, tall: 2 },
  { id: 'profile', label: 'تکمیل کارت من', size: 1, tall: 1 },
  { id: 'mood', label: 'حال‌وهوای روزانه', size: 1, tall: 2 },
];

const BY_ID = new Map<string, GridCardInfo>(GRID_CARDS.map((c) => [c.id, c]));
export const gridCard = (id: GridCardId): GridCardInfo => BY_ID.get(id)!;
const START: GridCard[] = GRID_CARDS.map(({ id, size }) => ({ id, size }));

/** A stored arrangement: anything unknown is left out below. */
export type StoredGrid = readonly { id: string; size: number }[];

/** `saved` over `base`: unknown and repeated cards leave, and a card it does not name follows the one it stands after in `base`. */
function over(base: readonly GridCard[], saved: StoredGrid | null | undefined): GridCard[] {
  const sizes = new Map(base.map((c) => [c.id as string, c.size]));
  for (const { id, size } of saved ?? []) if (sizes.has(id) && (size === 1 || size === 2 || size === 3)) sizes.set(id, size);
  const order = reorder(base.map((c) => c.id), [...new Set((saved ?? []).map((c) => c.id))]);
  return order.map((id) => ({ id, size: sizes.get(id)! }));
}

/** Every card in its place: the person's arrangement over the administrator's over the built-in one. */
export const gridOf = (everyone?: StoredGrid | null, mine?: StoredGrid | null): GridCard[] => over(over(START, everyone), mine);

export const sameGrid = (a: readonly GridCard[], b: readonly GridCard[]) => a.length === b.length && a.every((c, i) => c.id === b[i].id && c.size === b[i].size);

/** `id` takes the place of `target`, and the cards between them move up by one. */
export function moveTo<T extends string>(order: readonly T[], id: T, target: T): T[] {
  const to = order.indexOf(target);
  if (to < 0 || !order.includes(id)) return [...order];
  const rest = order.filter((x) => x !== id);
  rest.splice(to, 0, id);
  return rest;
}

/** The place of a card in a grid of six columns; rows and columns count from one. */
export interface GridPlace {
  id: GridCardId;
  column: number;
  /** Of six columns. */
  span: 2 | 3 | 4 | 6;
  row: number;
  rows: number;
}

interface Column {
  size: GridSize;
  ids: GridCardId[];
}
const tallOf = (column: Column) => column.ids.reduce((sum, id) => sum + gridCard(id).tall, 0);

/**
 * Lays the cards into rows, in order. A card too wide for the rest of a row lets the next narrow one take it. Narrow
 * cards then stand on each other as far as the tallest card of the row reaches. What still would be a hole (at
 * the end of the page) is shared by the cards of that row.
 */
export function gridPlaces(cards: readonly GridCard[]): GridPlace[] {
  const left = [...cards];
  const rows: Column[][] = [];
  const next = (size: GridSize) => left.findIndex((c) => c.size === size);
  while (left.length > 0) {
    const row: Column[] = [];
    let room = 3;
    for (let i = 0; i < left.length && room > 0; ) {
      if (left[i].size <= room) {
        const [{ id, size }] = left.splice(i, 1);
        room -= size;
        row.push({ size, ids: [id] });
      } else i++;
    }
    // Two narrow cards and no third: they stand on each other, and a wide one comes beside them.
    if (room === 1 && row.length === 2 && next(2) >= 0) {
      const [{ id }] = left.splice(next(2), 1);
      row.splice(0, 2, { size: 1, ids: [...row[0].ids, ...row[1].ids] }, { size: 2, ids: [id] });
      room = 0;
    }
    // One narrow card is left at the end: it goes under the shortest one of the row above, where there is one.
    const above = (rows.at(-1) ?? []).filter((c) => c.size === 1).sort((a, b) => tallOf(a) - tallOf(b))[0];
    if (row.length === 1 && room === 2 && above) {
      above.ids.push(...row[0].ids);
      continue;
    }
    if (room === 0) {
      const reach = Math.max(...row.map(tallOf));
      for (let i = next(1); i >= 0; i = next(1)) {
        const column = row.filter((c) => c.size === 1).sort((a, b) => tallOf(a) - tallOf(b))[0];
        if (!column || tallOf(column) + gridCard(left[i].id).tall > reach) break;
        column.ids.push(left.splice(i, 1)[0].id);
      }
    }
    rows.push(row);
  }

  const places: GridPlace[] = [];
  let line = 1;
  for (const row of rows) {
    const used = row.reduce((sum, c) => sum + c.size, 0);
    const lines = Math.max(...row.map((c) => c.ids.length));
    let column = 1;
    for (const { size, ids } of row) {
      const span = ((size * 6) / used) as GridPlace['span'];
      ids.forEach((id, i) => places.push({ id, column, span, row: line + i, rows: i === ids.length - 1 ? lines - i : 1 }));
      column += span;
    }
    line += lines;
  }
  return places;
}
