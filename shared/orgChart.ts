// «چارت سازمانی»: the reporting tree the page draws, worked out from each colleague's direct manager
// (else the head of their unit, see managerOf), the deputyships of the recruitment settings and the
// open seats of approved staffing requests. Pure, so the page and the tests share it.

import { managerOf } from './profile.js';

/** What /api/orgchart answers. */
export interface OrgChartData {
  /** Deputyships that have someone in them: their title names the branch of the tree under that person. */
  deputies: { id: string; title: string; personId: string; departments: string[] }[];
  /** The CEO and deputy CEO (the final approvers of recruitment), preferred as the top of the tree. */
  leaderIds: string[];
  /** Seats being filled: approved staffing requests with people still to hire. Title only. */
  vacancies: OrgVacancy[];
}

export interface OrgVacancy {
  id: string;
  department: string;
  jobTitle: string;
  open: number;
}

export const EMPTY_ORG_CHART: OrgChartData = { deputies: [], leaderIds: [], vacancies: [] };

export interface OrgPerson {
  id: string;
  firstName: string;
  lastName: string;
  position: string;
  department: string;
  directManagerId: string | null;
}

/** A colleague whose position or unit is not set yet; they are listed apart instead of in the tree. */
export const isIncomplete = (p: { position: string; department: string }) => !p.position.trim() || !p.department.trim();

export interface Org<P extends OrgPerson = OrgPerson> {
  byId: ReadonlyMap<string, P>;
  /** Each person's manager in the tree (null for a top). */
  managerOf: ReadonlyMap<string, string | null>;
  /** Direct reports, managers first, then by name. */
  reportsOf: (id: string) => P[];
  /** Everyone under a person, at any depth. */
  sizeOf: (id: string) => number;
  /** Every unit someone under (or at) this person is in. */
  departmentsUnder: (id: string) => Set<string>;
  /** The top of the chart: a leader when one is a top, else the top with the most people under them. */
  root: P | null;
  /** Other tops with people under them, drawn as trees of their own. */
  otherRoots: P[];
  /** Tops nobody reports to and who report to nobody. */
  loose: P[];
  /** People without a position or unit (and nobody under them), kept out of the tree. */
  incomplete: P[];
  /** From a person up to the top. */
  chainOf: (id: string) => P[];
}

const byName = (a: OrgPerson, b: OrgPerson) =>
  `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`, 'fa');

export function buildOrg<P extends OrgPerson>(people: readonly P[], heads: ReadonlyMap<string, string>, leaderIds: readonly string[] = []): Org<P> {
  const byId = new Map(people.map((p) => [p.id, p]));
  const manager = new Map<string, string | null>();
  for (const p of people) {
    const m = managerOf(p, heads, (id) => byId.has(id))?.id;
    manager.set(p.id, m && m !== p.id ? m : null);
  }
  // A reporting cycle would leave its people unreachable: break it at the first person seen in it.
  for (const p of people) {
    const seen = new Set<string>();
    let at: string | null = p.id;
    while (at && !seen.has(at)) {
      seen.add(at);
      at = manager.get(at) ?? null;
    }
    if (at) manager.set(at, null);
  }

  const children = new Map<string, P[]>();
  for (const p of people) {
    const m = manager.get(p.id);
    if (m) children.set(m, [...(children.get(m) ?? []), p]);
  }
  const hasReports = (id: string) => (children.get(id)?.length ?? 0) > 0;
  const incomplete = people.filter((p) => isIncomplete(p) && !hasReports(p.id)).sort(byName);
  const hidden = new Set(incomplete.map((p) => p.id));

  const sizes = new Map<string, number>();
  const sizeOf = (id: string): number => {
    const known = sizes.get(id);
    if (known !== undefined) return known;
    const n = reportsOf(id).reduce((sum, r) => sum + 1 + sizeOf(r.id), 0);
    sizes.set(id, n);
    return n;
  };
  const reportsOf = (id: string): P[] =>
    (children.get(id) ?? [])
      .filter((p) => !hidden.has(p.id))
      .sort((a, b) => Number(hasReports(b.id)) - Number(hasReports(a.id)) || byName(a, b));

  const departmentsUnder = (id: string) => {
    const out = new Set<string>();
    const walk = (p: P) => {
      if (p.department) out.add(p.department);
      reportsOf(p.id).forEach(walk);
    };
    const start = byId.get(id);
    if (start) walk(start);
    return out;
  };

  const tops = people.filter((p) => !manager.get(p.id) && !hidden.has(p.id));
  const withReports = tops.filter((p) => hasReports(p.id));
  const leaders = withReports.filter((p) => leaderIds.includes(p.id));
  const pool = leaders.length ? leaders : withReports;
  const root = pool.reduce<P | null>((best, p) => (!best || sizeOf(p.id) > sizeOf(best.id) ? p : best), null);

  const chainOf = (id: string) => {
    const out: P[] = [];
    let at: string | null = id;
    while (at && out.length < 50) {
      const p = byId.get(at);
      if (!p) break;
      out.push(p);
      at = manager.get(at) ?? null;
    }
    return out;
  };

  return {
    byId,
    managerOf: manager,
    reportsOf,
    sizeOf,
    departmentsUnder,
    root,
    otherRoots: withReports.filter((p) => p !== root).sort((a, b) => sizeOf(b.id) - sizeOf(a.id)),
    loose: tops.filter((p) => p !== root && !hasReports(p.id)).sort(byName),
    incomplete,
    chainOf,
  };
}

/** What a branch of the tree is called: the person's deputyship, else their unit, else their position. */
export function branchTitle(p: OrgPerson, deputies: OrgChartData['deputies']) {
  return deputies.find((d) => d.personId === p.id)?.title || p.department || p.position;
}

/** The units a person answers for: the ones they head and the ones under their deputyship. */
export function unitsLedBy(id: string, heads: ReadonlyMap<string, string>, deputies: OrgChartData['deputies']) {
  const out = new Set<string>();
  for (const [department, head] of heads) if (head === id) out.add(department);
  for (const d of deputies) if (d.personId === id) d.departments.forEach((x) => out.add(x));
  return out;
}

/** Open seats in any of these units. */
export const vacanciesIn = (vacancies: readonly OrgVacancy[], departments: ReadonlySet<string>) =>
  vacancies.filter((v) => departments.has(v.department));

/** Total seats of a list of vacancies. */
export const seats = (vacancies: readonly OrgVacancy[]) => vacancies.reduce((n, v) => n + v.open, 0);

/** People whose name, position or unit holds every word of the query. */
export function searchPeople<P extends OrgPerson>(people: readonly P[], query: string, limit = 8): P[] {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return people
    .filter((p) => {
      const text = normalize(`${p.firstName} ${p.lastName} ${p.position} ${p.department}`);
      return words.every((w) => text.includes(w));
    })
    .slice(0, limit);
}

const normalize = (s: string) => s.replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/‌/g, ' ').toLowerCase();
