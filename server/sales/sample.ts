import { toJalali } from '../../shared/jalali.js';
import type { SessionUser } from '../auth.js';
import { fullName } from '../serializers.js';
import { Figures, type FiguresInput, monthDays } from './figures.js';

// Made-up targets and sales, so the administrator can try «تارگت فروش» before Rahkaran's views are there. They
// are never stored, are marked «نمونه» on every card, and nobody but an administrator gets them.

const UNITS = ['واحد نمونهٔ یک', 'واحد نمونهٔ دو', 'واحد نمونهٔ سه'].map((name, i) => ({ code: `sample-${i + 1}`, name }));
const PEOPLE = ['نمونهٔ الف', 'نمونهٔ ب', 'نمونهٔ پ', 'نمونهٔ ت', 'نمونهٔ ث', 'نمونهٔ ج', 'نمونهٔ چ', 'نمونهٔ ح'];
/** The administrator stands in for the first salesperson and runs the first unit. */
export const SAMPLE_PARTY = -1;
export const SAMPLE_UNIT = UNITS[0].code;

const RIALS = 1e7; // a million tomans
const PRICE = 2.4; // millions of tomans for one of what is sold
/** Between 0.8 and 1.2, the same every time for the same month and person. */
const luck = (a: number, b: number) => 0.8 + ((Math.sin(a * 12.9898 + b * 78.233) * 43758.5453) % 1 + 1) % 1 * 0.4;

export async function sampleFigures(viewer: SessionUser, now = new Date()): Promise<Figures> {
  const today = toJalali(now);
  const [year, month] = today.split('/').map(Number);
  const days = await monthDays(now);
  const done = days.passed / Math.max(1, days.passed + days.left);
  const input: FiguresInput = { year, month, today, days, units: UNITS, targets: [], sales: [], soldToday: [], members: [], people: new Map() };
  [fullName(viewer), ...PEOPLE].forEach((name, i) => {
    const partyId = -(i + 1);
    const unitCode = UNITS[i % UNITS.length].code;
    input.people.set(partyId, { name, employeeId: i === 0 ? viewer.id : null });
    input.members.push({ unitCode, partyId });
    for (let m = 1; m <= 12; m++) {
      // Winter and the last days of the year sell more.
      const millions = 900 + 120 * (i % 3) + 60 * m;
      const target = { amount: millions * RIALS, quantity: Math.round(millions / PRICE) };
      input.targets.push({ month: m, unitCode, partyId, ...target });
      // The two do not go together: a month of small orders brings many and little money.
      const part = m < month ? 1 : done;
      if (m <= month) input.sales.push({ month: m, unitCode, partyId, amount: Math.round(target.amount * part * luck(m, i)), quantity: Math.round(target.quantity * part * luck(m + 20, i)) });
    }
    if (days.left > 0) input.soldToday.push({ unitCode, partyId, amount: Math.round(20 * luck(month, i) * RIALS), quantity: Math.round((20 * luck(month + 20, i)) / PRICE) });
  });
  return new Figures(input);
}
