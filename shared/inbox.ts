import type { ModuleId } from './modules.js';
import { addJalaliDays } from './todos.js';

// «کار من»: everything that waits on a person, whatever part of the portal it comes from, in one shape.
// Each part gives its own list (server/inbox/); the page, the dashboard, the menu's number and the morning
// summary all read the same one, so they never disagree. What a row can be answered with comes with the row
// as a call to the part's own route, so a new part needs nothing on the page.

/** One request to the portal's API: what a button of a row sends. */
export interface InboxCall {
  /** Under /api, e.g. /tasks/t1/status. */
  path: string;
  body?: Record<string, unknown>;
}

export interface InboxAction {
  id: string;
  label: string;
  /** The answer most people give; the others are quiet. */
  primary?: boolean;
  call: InboxCall;
  /** What the person reads once it is done. */
  done: string;
  /** Takes it back («برگرداندن» on the message). */
  undo?: InboxCall;
  /** Cannot be taken back once sent (an approval): it is sent a few seconds later, unless the person stops it. */
  wait?: boolean;
  /** The row does not leave the list with this answer («می‌پذیرم»: the work is still to be done). */
  stays?: boolean;
}

interface InboxRow {
  /** Once per thing that waits; the same row keeps its key. */
  key: string;
  module: ModuleId;
  /** What it is, in a word or two: «کار ارجاعی», «بخشنامه». */
  kind: string;
  title: string;
  /** One more line, when it helps to decide. */
  detail?: string;
  /** Its last day (Jalali), when it has one. */
  due: string | null;
  /** When it came (ISO). */
  since: string;
  /** Where it opens. */
  link: { tab: ModuleId; id?: string };
}

/** Something that waits on this person. */
export interface InboxItem extends InboxRow {
  /** Who it comes from, when that is one person. */
  from?: string;
  /** The words of the button that opens it, when it is answered on its own page. */
  open?: string;
  actions: InboxAction[];
  /** «به جای …»: whose work it is, when it came to this person as their substitute. */
  standingFor?: string;
}

/** Work this person gave to others. */
export interface GivenItem extends InboxRow {
  /** Who has it. */
  to: string;
  status: string;
  tone: 'wait' | 'busy' | 'late' | 'stop';
}

/** A request this person sent that is still on its way. */
export interface RequestItem extends InboxRow {
  /** Who has it now; empty when nobody does (`stuck`) or it is between two steps. */
  with: string;
  /** The step it is on. */
  step: string;
  /** It came back to them. */
  returned: boolean;
  /** Nobody can act on it: whoever should has left or was never chosen. */
  stuck: boolean;
}

/** One row of «واحد من». It only opens where the head may already open it. */
export interface UnitRow extends Omit<InboxRow, 'link'> {
  /** The colleague of the unit it is about. */
  who: string;
  status: string;
  tone: GivenItem['tone'] | 'plain';
  link?: InboxRow['link'];
}

export const UNIT_PARTS = [
  { id: 'away', label: 'مأموریت امروز' },
  { id: 'requests', label: 'درخواست‌های در جریان' },
  { id: 'tasks', label: 'کارهای ارجاعی باز' },
  { id: 'actions', label: 'مصوبه‌های جلسه' },
  { id: 'training', label: 'آموزش' },
] as const;
export type UnitPart = (typeof UNIT_PARTS)[number]['id'];

/** «واحد من»: how the work of one unit stands, for its head. Never anyone's private notes or mood. */
export interface UnitWork {
  unit: string;
  /** Colleagues in it, the head left out. */
  people: number;
  /** A part the head does not see, or that is switched off, is left out. */
  parts: Partial<Record<UnitPart, UnitRow[]>>;
}

export interface Inbox {
  waiting: InboxItem[];
  given: GivenItem[];
  requests: RequestItem[];
  /** The parts whose list could not be read this time. */
  missing: ModuleId[];
  /** The units this person heads or is the deputy of: each has a «واحد من». */
  units: string[];
}

export const EMPTY_INBOX: Inbox = { waiting: [], given: [], requests: [], missing: [], units: [] };

export const INBOX_GROUPS = [
  { id: 'overdue', label: 'عقب‌افتاده' },
  { id: 'today', label: 'امروز' },
  { id: 'week', label: 'این هفته' },
  { id: 'later', label: 'بعد از این هفته' },
  { id: 'none', label: 'بدون مهلت' },
] as const;
export type InboxGroup = (typeof INBOX_GROUPS)[number]['id'];

/** «این هفته» is the seven days ahead, so the list reads the same on a Thursday as on a Saturday. */
export function inboxGroup(due: string | null, today: string): InboxGroup {
  if (!due) return 'none';
  if (due < today) return 'overdue';
  if (due === today) return 'today';
  return due <= addJalaliDays(today, 7) ? 'week' : 'later';
}

const RANK = Object.fromEntries(INBOX_GROUPS.map((g, i) => [g.id, i])) as Record<InboxGroup, number>;

/** Overdue first, then by the day it is due; what has no day comes last, the oldest first. */
export function sortInbox<T extends Pick<InboxRow, 'due' | 'since' | 'key'>>(items: T[], today: string): T[] {
  return [...items].sort(
    (a, b) =>
      RANK[inboxGroup(a.due, today)] - RANK[inboxGroup(b.due, today)] ||
      (a.due ?? '').localeCompare(b.due ?? '') ||
      a.since.localeCompare(b.since) ||
      a.key.localeCompare(b.key),
  );
}

/** What is late or due today: the ones the morning summary and the dashboard name first. */
export const pressing = (items: Pick<InboxRow, 'due'>[], today: string) => items.filter((i) => i.due && i.due <= today).length;

/** What the administrator sets for «کار من» (settings.my_work). */
export interface WorkSettings {
  /** The morning summary: one notification saying how much waits. */
  digest: boolean;
  /** From this hour (server local time). */
  digestHour: number;
  /** «واحد من»: heads of units see how the work and requests of their colleagues stand. */
  unitView: boolean;
  /** In it, the tasks others handed to their colleagues too (the title, the day and where it is). */
  unitTasks: boolean;
}
export const DEFAULT_WORK_SETTINGS: WorkSettings = { digest: true, digestHour: 8, unitView: true, unitTasks: true };

/** Whether the head of a unit sees the tasks handed to its colleagues. */
export const unitSeesTasks = (s: WorkSettings) => s.unitView && s.unitTasks;

export function workSettings(stored: Partial<WorkSettings> | null | undefined): WorkSettings {
  const s = { ...DEFAULT_WORK_SETTINGS, ...(stored ?? {}) };
  return { digest: Boolean(s.digest), unitView: Boolean(s.unitView), unitTasks: Boolean(s.unitTasks), digestHour: Number.isInteger(s.digestHour) && s.digestHour >= 0 && s.digestHour <= 23 ? s.digestHour : DEFAULT_WORK_SETTINGS.digestHour };
}
