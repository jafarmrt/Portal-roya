import { and, desc, gte, ne } from 'drizzle-orm';
import { featureVisible } from '../../shared/features.js';
import { toPersianDigits } from '../../shared/jalali.js';
import { addJalaliDays } from '../../shared/todos.js';
import { momentSteps, monthName, type SalesMoment } from '../../shared/sales.js';
import { db } from '../db/index.js';
import { employees, salesMoments } from '../db/schema.js';
import { featureConfig } from '../features.js';
import { audienceIds, createNotifications } from '../notify.js';
import { colleaguesOf, type Figures, loadFigures } from './figures.js';
import { lastGood, loadSalesSettings } from './store.js';

// «لحظه‌های جشن»: the company or a unit reached 50%, 75% or all of the month's target. It is told once, and stays
// on the dashboard for a few days. A person reaching their own target is told to them alone.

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
const momentText = (who: string, step: number, month: number) =>
  step >= 100 ? `${who} به تارگت ${monthName(month)} رسید 🎉` : `${who} به ${toPersianDigits(step)}٪ تارگت ${monthName(month)} رسید`;

const UNIT = 'unit:';
const PERSON = 'person:';

/** Looks for shares of the month's target reached since the last reading. `silent` marks them without telling. */
export async function celebrate(now: Date, silent: boolean) {
  const [good, rules, features] = await Promise.all([lastGood(), loadSalesSettings(), featureConfig()]);
  if (!good) return;
  const figures = await loadFigures(good.id, now);
  const steps = momentSteps(rules.moments);

  const months = [{ month: figures.month, steps }];
  if (figures.month > 1 && Number(figures.today.slice(8)) <= LATE_DAYS) months.push({ month: figures.month - 1, steps: steps.filter((s) => s >= 100) });

  /** The highest step this subject has just reached in a month; lower ones passed on the way are marked too. */
  const reached = async (subject: string, list: ReturnType<Figures['company']>, month: number, wanted: number[]) => {
    const { target, achieved } = list[month - 1];
    if (target <= 0) return null;
    const passed = wanted.filter((s) => achieved * 100 >= target * s);
    let top: number | null = null;
    for (const step of [...passed].reverse()) {
      const news = !silent && step === passed.at(-1);
      if ((await claimMoment(subject, figures.year, month, step, news ? figures.today : '')) && news) top = step;
    }
    return top;
  };

  const people = await db.select({ id: employees.id, role: employees.role }).from(employees);
  const seeing = new Set(people.filter((p) => featureVisible(features, 'salesTarget', p)).map((p) => p.id));
  const tell = async (ids: string[], title: string, message: string) => {
    await createNotifications([...new Set(ids)].filter((id) => seeing.has(id)), { title, message, type: 'sales', linkTab: 'sales' });
  };

  for (const { month, steps: wanted } of months) {
    const company = await reached('company', figures.company(), month, wanted);
    if (company) await tell(await audienceIds(), momentText('شرکت', company, month), 'ممنون از همهٔ همکارانی که در این مسیر بودند.');
    for (const unit of figures.units) {
      const step = await reached(`${UNIT}${unit.code}`, figures.unit(unit.code), month, wanted);
      if (!step) continue;
      const ids = rules.momentsFor === 'all' ? await audienceIds() : [...(await colleaguesOf(figures.members(unit.code))), ...(rules.managers[unit.code] ?? [])];
      await tell(ids, momentText(unitTitle(unit.name), step, month), 'خسته نباشید به همهٔ همکاران این واحد.');
    }
    if (rules.moments === 'off') continue;
    for (const partyId of figures.parties()) {
      if (await reached(`${PERSON}${partyId}`, figures.of(partyId), month, [100])) {
        await tell(await colleaguesOf([partyId]), `به تارگت ${monthName(month)} خود رسیدید 🎉`, 'تبریک! این پیام فقط برای شماست.');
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
    const text = r.subject.startsWith(UNIT)
      ? seesUnit(r.subject.slice(UNIT.length)) && momentText(unitTitle(figures.unitName(r.subject.slice(UNIT.length))), r.step, r.month)
      : r.subject.startsWith(PERSON)
        ? partyId !== null && r.subject === `${PERSON}${partyId}` && `به تارگت ${monthName(r.month)} خود رسیدید 🎉`
        : r.subject === 'company' && momentText('شرکت', r.step, r.month);
    return text ? [{ id: r.id, text, day: r.day }] : [];
  });
}
