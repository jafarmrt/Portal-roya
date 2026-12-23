import { toPersianDigits } from './jalali.js';
import { leagueTable, rankingTable, type AwardStage, type Format, type RankBy } from './specialEvents.js';

// «نشان‌های رویداد»: what a colleague won at a special event, shown as a badge in their profile once the
// portal's administrator approves it. This file works out who won what from the event's results.

export const HONOR_STATUSES = ['waiting', 'approved', 'declined'] as const;
export type HonorStatus = (typeof HONOR_STATUSES)[number];

/** One badge for one colleague. `key` says what it is for: «competition:<id>:<place>», «award:<id>», «overall:<place>». */
export interface Honor {
  key: string;
  employeeId: string;
  icon: string;
  label: string;
}

const PLACE_ICONS = ['🏆', '🥈', '🥉'];
const PLACE_NAMES = ['قهرمان', 'نایب‌قهرمان', 'مقام سوم'];
const OVERALL_ICONS = ['🥇', '🥈', '🥉'];

export type MedalKind = 'game' | 'title' | 'overall';

/** The medal a badge is drawn as: a place in a competition, a title («ترین‌ها»), or a place among the overall winners. */
export function medalOf(key: string): { kind: MedalKind; place: number } {
  const [type, ...rest] = key.split(':');
  if (type === 'award') return { kind: 'title', place: 1 };
  return { kind: type === 'overall' ? 'overall' : 'game', place: Number(rest.at(-1)) || 1 };
}

export const isOverallHonor = (key: string) => key.startsWith('overall:');

interface HonorMatch {
  round: number;
  third: boolean;
  entryA: string | null;
  entryB: string | null;
  scoreA: number | null;
  scoreB: number | null;
  winnerId: string | null;
  done: boolean;
}

/** The part of an event's page the honors come from. */
export interface HonorSource {
  competitions: {
    id: string;
    title: string;
    format: Format;
    rankBy: RankBy;
    champion: string | null;
    entries: { id: string; members: string[] }[];
    matches: HonorMatch[];
  }[];
  awards: { id: string; title: string; icon: string; stage: AwardStage; winnerId: string | null }[];
  overall: { settings: { winners: number }; leaders: { employeeId: string; rank: number }[] };
}

/** Which entries came first, second and third in a competition that has a champion. */
export function competitionPlaces(c: HonorSource['competitions'][number]): { entryId: string; place: number }[] {
  if (!c.champion) return [];
  const places = [{ entryId: c.champion, place: 1 }];
  if (c.format === 'knockout') {
    const rounds = Math.max(0, ...c.matches.map((m) => m.round));
    const final = c.matches.find((m) => m.round === rounds && !m.third);
    const second = final && (final.entryA === c.champion ? final.entryB : final.entryA);
    if (second) places.push({ entryId: second, place: 2 });
    const third = c.matches.find((m) => m.third)?.winnerId;
    if (third) places.push({ entryId: third, place: 3 });
    return places;
  }
  const rows =
    c.format === 'league'
      ? leagueTable([...new Set(c.matches.flatMap((m) => [m.entryA, m.entryB]).filter((id): id is string => Boolean(id)))], c.matches)
      : rankingTable(
          c.matches.filter((m) => m.entryA).map((m) => ({ entryId: m.entryA!, value: m.scoreA, done: m.done })),
          c.rankBy,
        );
  for (const r of rows) {
    if (r.entryId === c.champion || r.rank === null || r.rank > 3) continue;
    // Level with the champion, whom the jury picked: second.
    places.push({ entryId: r.entryId, place: Math.max(2, r.rank) });
  }
  return places;
}

/** Everyone who won something at the event: places of the competitions, the awards opened on stage, the overall winners. */
export function honorsOf(view: HonorSource): Honor[] {
  const honors: Honor[] = [];
  for (const c of view.competitions) {
    for (const { entryId, place } of competitionPlaces(c)) {
      for (const employeeId of c.entries.find((e) => e.id === entryId)?.members ?? []) {
        honors.push({ key: `competition:${c.id}:${place}`, employeeId, icon: PLACE_ICONS[place - 1], label: `${PLACE_NAMES[place - 1]} ${c.title}` });
      }
    }
  }
  for (const a of view.awards) {
    if (a.stage === 'revealed' && a.winnerId) honors.push({ key: `award:${a.id}`, employeeId: a.winnerId, icon: a.icon, label: a.title });
  }
  for (const l of view.overall.leaders) {
    if (l.rank > view.overall.settings.winners) continue;
    honors.push({ key: `overall:${l.rank}`, employeeId: l.employeeId, icon: OVERALL_ICONS[l.rank - 1] ?? '🏅', label: `نفر ${toPersianDigits(l.rank)} برندگان همگانی` });
  }
  return honors;
}

/** «شب یلدا ۱۴۰۵»: badges stay for years, so the event's name carries its year. */
export function eventNameWithYear(title: string, programDate: string) {
  const year = toPersianDigits(programDate.slice(0, 4));
  return toPersianDigits(title).includes(year) ? title : `${title} ${year}`;
}
