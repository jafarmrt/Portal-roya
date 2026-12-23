import moment from 'moment-jalaali';
import { db } from '../db/index.js';
import { employees } from '../db/schema.js';
import { readSalesViews, salesViewNames } from './views.js';

/**
 * Reads the views without storing anything, for `sales-test`: how much came and each unit's last two months, to
 * be held against Power BI. Nobody is named; the amounts are rials.
 */
export async function describeSales(now = new Date(), read = readSalesViews) {
  const { units, targets, daily, members, skipped } = await read(null);
  const people = new Set([...targets, ...daily, ...members].flatMap((r) => (r.partyId === null ? [] : [r.partyId])));
  const linked = new Set((await db.select({ partyId: employees.rahkaranPartyId }).from(employees)).map((e) => e.partyId));
  const months = [moment(now).startOf('jMonth').subtract(1, 'jMonth'), moment(now)].map((m) => m.format('jYYYY/jMM'));
  const sum = (list: { amount: number }[]) => list.reduce((total, r) => total + r.amount, 0);
  const totals = (code: string | null) =>
    Object.fromEntries(
      months.map((m) => {
        const own = targets.filter((t) => t.unitCode === code && `${t.year}/${String(t.month).padStart(2, '0')}` === m);
        const whole = own.filter((t) => t.partyId === null);
        return [m, { target: sum(whole.length ? whole : own), sales: sum(daily.filter((d) => d.unitCode === code && d.day.startsWith(m))) }];
      }),
    );
  const days = daily.map((d) => d.day).sort();
  return {
    views: salesViewNames(),
    targetRows: targets.length,
    salesRows: daily.length,
    memberRows: members.length,
    unreadableRows: skipped,
    firstDay: days[0] ?? null,
    lastDay: days.at(-1) ?? null,
    people: people.size,
    peopleLinkedInPortal: [...people].filter((p) => linked.has(p)).length,
    salesWithoutPerson: sum(daily.filter((d) => d.partyId === null)),
    units: units.map((u) => ({ ...u, ...totals(u.code) })),
    ...(targets.some((t) => t.unitCode === null) || daily.some((d) => d.unitCode === null) ? { withoutUnit: totals(null) } : {}),
  };
}
