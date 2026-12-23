import { and, desc, gte, ne } from 'drizzle-orm';
import { featureVisible } from '../../shared/features.js';
import { toPersianDigits } from '../../shared/jalali.js';
import { addJalaliDays } from '../../shared/todos.js';
import { type Measure, MEASURE_LABELS, momentSteps, type MonthFigures, monthName, type SalesMoment } from '../../shared/sales.js';
import { db } from '../db/index.js';
import { employees, salesMoments } from '../db/schema.js';
import { featureConfig } from '../features.js';
import { audienceIds, createNotifications } from '../notify.js';
import { colleaguesOf, type Figures, loadFigures } from './figures.js';
import { lastGood, loadSalesSettings } from './store.js';

// «لحظه‌های جشن»: the company or a unit reached 50%, 75% or all of the month's target. It is told once, and stays
// on the dashboard for a few days. A person reaching their own target is told to them alone. Of the two targets
// only the main one is told; the other is marked in silence, so making it the main one brings no old news.

/** Days a moment stays on the cards, with the day it happened. */
const SHOWN_DAYS = 3;
/** Sales entered in the first days of a month may still complete the month before. */
const LATE_DAYS = 3;

/** True for whoever marks it first; false when it was told already. */
export async function claimMoment(subject: string, year: number, month: number, step: number, day: string) {
  const rows = await db.insert(salesMoments).values({ subject, year, month, step, day }).onConflictDoNothing().returning({ id: salesMoments.id });
  return rows.length > 0;
}

const unitTitle = (name: string) => (/^(واحد|شعبه|فروش|دفتر)(\s|$)/.test(name) ? name : `واحد ${name}`);
/** «تارگت دی», or «تارگت عددی دی» where there are two. */
const targetOf = (figures: Figures, measure: Measure, month: number) => `تارگت ${figures.targeted.length > 1 ? `${MEASURE_LABELS[measure]} ` : ''}${monthName(month)}`;
const momentText = (who: string, step: number, target: string) => (step >= 100 ? `${who} به ${target} رسید 🎉` : `${who} به ${toPersianDigits(step)}٪ ${target} رسید`);
const ownText = (target: string) => `به ${target} خود رسیدید 🎉`;

const UNIT = 'unit:';
const PERSON = 'person:';
const COUNTED = '#quantity';

/** Looks for shares of the month's target reached since the last reading. `silent` marks them without telling. */
export async function celebrate(now: Date, silent: boolean) {
  const [good, rules, features] = await Promise.all([lastGood(), loadSalesSettings(), featureConfig()]);
  if (!good) return;
  const figures = await loadFigures(good.id, now);
  const steps = momentSteps(rules.moments);

  const months = [{ month: figures.month, steps }];
  if (figures.month > 1 && Number(figures.today.slice(8)) <= LATE_DAYS) months.push({ month: figures.month - 1, steps: steps.filter((s) => s >= 100) });

  /** The highest step this subject has just reached in a month; lower ones passed on the way are marked too. */
  const reached = async (subject: string, list: MonthFigures[], month: number, wanted: number[], quiet: boolean) => {
    const { target, achieved } = list[month - 1];
    if (target <= 0) return null;
    const passed = wanted.filter((s) => achieved * 100 >= target * s);
    let top: number | null = null;
    for (const step of [...passed].reverse()) {
      const news = !quiet && step === passed.at(-1);
      if ((await claimMoment(subject, figures.year, month, step, news ? figures.today : '')) && news) top = step;
    }
    return top;
  };

  const people = await db.select({ id: employees.id, role: employees.role }).from(employees);
  const seeing = new Set(people.filter((p) => featureVisible(features, 'salesTarget', p)).map((p) => p.id));
  const tell = async (ids: string[], title: string, message: string) => {
    await createNotifications([...new Set(ids)].filter((id) => seeing.has(id)), { title, message, type: 'sales', linkTab: 'sales' });
  };

  const main = figures.targeted.includes(rules.main) ? rules.main : figures.targeted[0];
  for (const { month, steps: wanted } of months) {
    for (const t of figures.tallies) {
      const quiet = silent || t.measure !== main;
      const mark = t.measure === 'quantity' ? COUNTED : '';
      const target = targetOf(figures, t.measure, month);
      const company = await reached(`company${mark}`, t.company(), month, wanted, quiet);
      if (company) await tell(await audienceIds(), momentText('شرکت', company, target), 'ممنون از همهٔ همکارانی که در این مسیر بودند.');
      for (const unit of figures.units) {
        const step = await reached(`${UNIT}${unit.code}${mark}`, t.unit(unit.code), month, wanted, quiet);
        if (!step) continue;
        const ids = rules.momentsFor === 'all' ? await audienceIds() : [...(await colleaguesOf(figures.members(unit.code))), ...(rules.managers[unit.code] ?? [])];
        await tell(ids, momentText(unitTitle(unit.name), step, target), 'خسته نباشید به همهٔ همکاران این واحد.');
      }
      if (rules.moments === 'off') continue;
      for (const partyId of figures.parties()) {
        if (await reached(`${PERSON}${partyId}${mark}`, t.person(partyId), month, [100], quiet)) {
          await tell(await colleaguesOf([partyId]), ownText(target), 'تبریک! این پیام فقط برای شماست.');
        }
      }
    }
  }
}

/** What happened in the last days that this viewer is part of. */
export async function recentMoments(figures: Figures, partyId: number | null, seesUnit: (code: string) => boolean): Promise<SalesMoment[]> {
  const rows = await db
    .select()
    .from(salesMoments)
    .where(and(ne(salesMoments.day, ''), gte(salesMoments.day, addJalaliDays(figures.today, 1 - SHOWN_DAYS))))
    .orderBy(desc(salesMoments.id));
  return rows.flatMap((r) => {
    const counted = r.subject.endsWith(COUNTED);
    const subject = counted ? r.subject.slice(0, -COUNTED.length) : r.subject;
    const target = targetOf(figures, counted ? 'quantity' : 'amount', r.month);
    const unit = subject.startsWith(UNIT) ? subject.slice(UNIT.length) : null;
    const text =
      unit !== null
        ? seesUnit(unit) && momentText(unitTitle(figures.unitName(unit)), r.step, target)
        : subject.startsWith(PERSON)
          ? partyId !== null && subject === `${PERSON}${partyId}` && ownText(target)
          : subject === 'company' && momentText('شرکت', r.step, target);
    return text ? [{ id: r.id, text, day: r.day }] : [];
  });
}
