import { and, desc, eq, isNotNull } from 'drizzle-orm';
import { featureState } from '../../shared/features.js';
import { ADMIN_ROLE_ID } from '../../shared/permissions.js';
import type { PersonLine, SalesAnswer, SalesPageData, SalesSettings, SalesStatus, UnitDetail, UnitLine } from '../../shared/sales.js';
import { can, type SessionUser } from '../auth.js';
import { db } from '../db/index.js';
import { employees, salesSyncs, salesUnits } from '../db/schema.js';
import { withoutSecrets } from '../errorLog.js';
import { featureConfig } from '../features.js';
import { HttpError } from '../http.js';
import { fullName } from '../serializers.js';
import { colleaguesOf, type Figures, lastMonth, loadFigures } from './figures.js';
import { recentMoments } from './moments.js';
import { SAMPLE_PARTY, SAMPLE_UNIT, sampleFigures } from './sample.js';
import { isSalesSetUp, isStale, lastGood, loadSalesSettings } from './store.js';
import { salesViewNames } from './views.js';

// Who sees what of «تارگت فروش», decided here and never in the browser: the company is everyone's; a unit's
// amounts are for its people, those who run it and their direct managers; a person's figures are for them, their
// direct manager, whoever runs their unit, and holders of «مشاهدهٔ تارگت همهٔ واحدها».

interface View {
  figures: Figures;
  rules: SalesSettings;
  source: 'rahkaran' | 'sample';
  updatedAt: string | null;
  /** The viewer's own number in the views. */
  party: number | null;
  /** The viewer's direct reports, by their number in the views. */
  reports: number[];
  all: boolean;
  runs: (code: string) => boolean;
}

/** Made-up figures are shown to an admin, only in preview and only while no views are set up. */
async function sampleShown(viewer: SessionUser, rules: SalesSettings) {
  return rules.sample && viewer.role === ADMIN_ROLE_ID && !isSalesSetUp() && featureState(await featureConfig(), 'salesTarget') === 'preview';
}

async function viewFor(viewer: SessionUser, now: Date): Promise<View | 'none' | 'stale'> {
  const rules = await loadSalesSettings();
  const all = can(viewer, 'sales.view');
  if (await sampleShown(viewer, rules)) {
    const figures = await sampleFigures(viewer, now);
    return { figures, rules, source: 'sample', updatedAt: null, party: SAMPLE_PARTY, reports: [], all, runs: (code) => code === SAMPLE_UNIT };
  }
  const good = isSalesSetUp() ? await lastGood() : undefined;
  if (!good) return 'none';
  if (isStale(good.startedAt, now, rules)) return 'stale';
  const [figures, reports] = await Promise.all([
    loadFigures(good.id, now),
    db
      .select({ partyId: employees.rahkaranPartyId })
      .from(employees)
      .where(and(eq(employees.directManagerId, viewer.id), eq(employees.isActive, true), isNotNull(employees.rahkaranPartyId))),
  ]);
  return {
    figures,
    rules,
    source: 'rahkaran',
    updatedAt: good.startedAt.toISOString(),
    party: viewer.rahkaranPartyId,
    reports: reports.map((r) => r.partyId!),
    all,
    runs: (code) => rules.managers[code]?.includes(viewer.id) ?? false,
  };
}

/** The units this viewer may see, those of their own first. */
function unitLines(v: View): UnitLine[] {
  const { figures, rules } = v;
  return figures.units
    .flatMap((u): UnitLine[] => {
      const mine = figures.isMember(u.code, v.party) || v.runs(u.code);
      const near = mine || v.all || v.reports.some((p) => figures.isMember(u.code, p));
      if (!near && rules.unitsForAll === 'none') return [];
      const month = figures.monthOf(figures.unit(u.code), rules.tolerance);
      const amounts = near || rules.unitsForAll === 'amount';
      return [
        {
          code: u.code,
          name: u.name,
          month: { percent: month.percent, expected: month.expected, pace: month.pace },
          amounts: amounts ? month : null,
          today: amounts ? figures.soldToday(u.code) : null,
          mine,
          open: v.all || v.runs(u.code),
        },
      ];
    })
    .sort((a, b) => Number(b.mine) - Number(a.mine));
}

/** People by name: the portal does not rank them. */
function personLines(v: View, parties: number[], unit?: string): PersonLine[] {
  return parties
    .map((partyId): PersonLine => {
      const months = v.figures.of(partyId, unit);
      return { partyId, ...v.figures.person(partyId), month: v.figures.monthOf(months, v.rules.tolerance), year: v.figures.yearOf(months, v.rules.tolerance) };
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'fa'));
}

export async function salesSummary(viewer: SessionUser, now = new Date()): Promise<SalesAnswer> {
  const v = await viewFor(viewer, now);
  if (typeof v === 'string') return { hidden: true, reason: v };
  const { figures, rules, party } = v;
  const { tolerance } = rules;
  const company = figures.company();
  const own = party !== null && figures.hasFigures(party) ? figures.of(party) : null;
  const best = own?.filter((m) => m.month <= figures.month).reduce((a, b) => (b.achieved > a.achieved ? b : a));
  const units = unitLines(v);
  return {
    hidden: false,
    source: v.source,
    updatedAt: v.updatedAt,
    year: figures.year,
    month: figures.month,
    days: figures.days,
    currency: rules.currency,
    powerBiUrl: rules.powerBiUrl,
    company: {
      year: figures.yearOf(company, tolerance),
      month: figures.monthOf(company, tolerance),
      months: company,
      last: v.source === 'sample' ? null : await lastMonth(figures),
    },
    units,
    mine: own && { month: figures.monthOf(own, tolerance), year: figures.yearOf(own, tolerance), best: best && best.achieved > 0 ? { month: best.month, amount: best.achieved } : null },
    moments: v.source === 'sample' ? [] : await recentMoments(figures, party, (code) => rules.momentsFor === 'all' || units.some((u) => u.code === code && (u.mine || u.open))),
  };
}

async function needView(viewer: SessionUser, now: Date): Promise<View> {
  const v = await viewFor(viewer, now);
  if (typeof v === 'string') throw new HttpError(404, v === 'stale' ? 'عددهای تارگت و فروش کهنه‌اند و تا خواندن دوباره از راهکاران نشان داده نمی‌شوند.' : 'هنوز تارگت و فروشی از راهکاران خوانده نشده است.');
  return v;
}

export async function salesPage(viewer: SessionUser, now = new Date()): Promise<SalesPageData> {
  const v = await needView(viewer, now);
  return { units: unitLines(v), reports: personLines(v, v.reports.filter((p) => v.figures.hasFigures(p))) };
}

export async function salesUnit(viewer: SessionUser, code: string, now = new Date()): Promise<UnitDetail> {
  const v = await needView(viewer, now);
  const unit = v.figures.units.find((u) => u.code === code);
  // The same answer whether it is not there or not theirs.
  if (!unit || !(v.all || v.runs(code))) throw new HttpError(404, 'این واحد فروش پیدا نشد یا برای شما باز نیست.');
  const months = v.figures.unit(code);
  return {
    code,
    name: unit.name,
    month: v.figures.monthOf(months, v.rules.tolerance),
    year: v.figures.yearOf(months, v.rules.tolerance),
    months,
    people: personLines(v, v.figures.peopleOf(code), code),
  };
}

/** The colleagues in the sales units this person runs, for other parts that show a manager their people. */
export async function managedInSales(viewer: SessionUser, now = new Date()): Promise<string[]> {
  const { managers } = await loadSalesSettings();
  const codes = Object.keys(managers).filter((code) => managers[code].includes(viewer.id));
  const good = codes.length ? await lastGood() : undefined;
  if (!good) return [];
  const figures = await loadFigures(good.id, now);
  return colleaguesOf([...new Set(codes.flatMap((code) => figures.members(code)))]);
}

/** For the settings: the views, the last readings, and whom the views name that the portal does not know. */
export async function salesStatus(viewer: SessionUser, now = new Date()): Promise<SalesStatus> {
  const [rules, good, runs, units] = await Promise.all([
    loadSalesSettings(),
    lastGood(),
    db
      .select({ at: salesSyncs.startedAt, ok: salesSyncs.ok, full: salesSyncs.full, error: salesSyncs.error, counts: salesSyncs.counts, firstName: employees.firstName, lastName: employees.lastName })
      .from(salesSyncs)
      .leftJoin(employees, eq(employees.id, salesSyncs.actorId))
      .orderBy(desc(salesSyncs.id))
      .limit(5),
    db.select().from(salesUnits),
  ]);
  const figures = good && (await loadFigures(good.id, now));
  return {
    views: salesViewNames(),
    runs: runs.map(({ at, firstName, lastName, error, ...r }) => ({ ...r, at: at.toISOString(), error: withoutSecrets(error), by: firstName === null ? null : fullName({ firstName, lastName: lastName ?? '' }) })),
    lastOkAt: good?.startedAt.toISOString() ?? null,
    units: units.map((u) => ({ ...u, people: figures?.members(u.code).length ?? 0 })).sort((a, b) => a.name.localeCompare(b.name, 'fa')),
    unknownPeople: figures ? figures.parties().map((partyId) => ({ partyId, ...figures.person(partyId) })).filter((p) => p.employeeId === null).map(({ partyId, name }) => ({ partyId, name })) : [],
    sampleShown: await sampleShown(viewer, rules),
  };
}
