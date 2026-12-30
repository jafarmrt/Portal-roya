// «پیگیری مشتریان»: what a salesperson has to follow up today, read from the CRM («سرو») and never written there.
// Which fields of the CRM say the subject, the date and the owner is chosen in the settings from the fields the
// CRM itself lists, because its documentation does not name them (deploy/CRM.md).

export const CRM_MODULES = ['Tasks', 'Calls', 'Meetings', 'Leads'] as const;
export type CrmModule = (typeof CRM_MODULES)[number];
export const CRM_MODULE_LABELS: Record<CrmModule, { one: string; many: string }> = {
  Tasks: { one: 'کار', many: 'کارها' },
  Calls: { one: 'تماس', many: 'تماس‌ها' },
  Meetings: { one: 'جلسه', many: 'جلسه‌ها' },
  Leads: { one: 'سرنخ', many: 'سرنخ‌های تازه' },
};

/** The CRM's fields one kind of record is read by; '' = not chosen. */
export interface CrmSource {
  on: boolean;
  subject: string;
  /** When it is due; for a lead, when it came. */
  date: string;
  owner: string;
  ownerName: string;
  customer: string;
  status: string;
  /** Values of the status that mean nothing is left to do. */
  closed: string[];
}
export const CRM_FIELDS = ['subject', 'date', 'owner', 'ownerName', 'customer', 'status'] as const;
export type CrmFieldUse = (typeof CRM_FIELDS)[number];
/** Without these a record cannot be shown to the right person on the right day. */
export const NEEDED_FIELDS: readonly CrmFieldUse[] = ['subject', 'date', 'owner'];

const NO_SOURCE: CrmSource = { on: false, subject: '', date: '', owner: '', ownerName: '', customer: '', status: '', closed: [] };

export interface CrmSettings {
  sources: Record<CrmModule, CrmSource>;
  /** The portal's colleague behind a user of the CRM, by the CRM's user id. */
  links: Record<string, string>;
  everyMinutes: number;
  fromHour: number;
  toHour: number;
  /** How far ahead is shown, and how long something overdue (or a new lead) stays on the list. */
  aheadDays: number;
  pastDays: number;
  staleHours: number;
  /** Address of a record in the CRM, with {module} and {id}; '' = no link. */
  recordUrl: string;
  sample: boolean;
}

export const DEFAULT_CRM_SETTINGS: CrmSettings = {
  sources: { Tasks: NO_SOURCE, Calls: NO_SOURCE, Meetings: NO_SOURCE, Leads: NO_SOURCE },
  links: {},
  everyMinutes: 30,
  fromHour: 7,
  toHour: 20,
  aheadDays: 7,
  pastDays: 30,
  staleHours: 24,
  recordUrl: '',
  sample: true,
};

export const CRM_LIMITS = {
  everyMinutes: { min: 10, max: 720 },
  aheadDays: { min: 0, max: 60 },
  pastDays: { min: 1, max: 365 },
  staleHours: { min: 2, max: 168 },
} as const;

export const crmSettings = (stored: Partial<CrmSettings> | null | undefined): CrmSettings => ({
  ...DEFAULT_CRM_SETTINGS,
  ...stored,
  sources: { ...DEFAULT_CRM_SETTINGS.sources, ...stored?.sources },
});

export const sourceReady = (s: CrmSource) => s.on && NEEDED_FIELDS.every((f) => s[f] !== '');

// ——— Choosing the fields ———

export interface CrmField {
  name: string;
  label: string;
  type: string;
  /** The stored values of a list field with their labels. */
  options: { value: string; label: string }[];
}

/** Names worth proposing where the CRM lists them. Only a proposal: the administrator sees and saves it. */
const LIKELY: Record<CrmFieldUse, string[]> = {
  subject: ['name', 'full_name', 'last_name'],
  date: [],
  owner: ['assigned_user_id'],
  ownerName: ['assigned_user_name'],
  customer: ['parent_name', 'account_name', 'contact_name'],
  status: ['status'],
};
const LIKELY_DATE: Record<CrmModule, string[]> = { Tasks: ['date_due', 'due_date'], Calls: ['date_start'], Meetings: ['date_start'], Leads: ['date_entered'] };
const LIKELY_CLOSED = /^(completed?|closed|done|held|not held|cancel(l?ed)?|converted|dead|recycled)$/i;

export function proposeSource(module: CrmModule, fields: CrmField[]): CrmSource {
  const pick = (names: string[]) => names.find((n) => fields.some((f) => f.name === n)) ?? '';
  const chosen = Object.fromEntries(CRM_FIELDS.map((use) => [use, pick(use === 'date' ? LIKELY_DATE[module] : LIKELY[use])])) as Record<CrmFieldUse, string>;
  const options = fields.find((f) => f.name === chosen.status)?.options ?? [];
  return { on: true, ...chosen, closed: options.map((o) => o.value).filter((v) => LIKELY_CLOSED.test(v)) };
}

// ——— What the server answers ———

export type FollowUpGroup = 'overdue' | 'today' | 'ahead' | 'lead';
export const GROUP_LABELS: Record<FollowUpGroup, string> = { overdue: 'عقب‌افتاده', today: 'امروز', ahead: 'روزهای بعد', lead: 'سرنخ‌های تازه' };
export const FOLLOW_UP_GROUPS: readonly FollowUpGroup[] = ['overdue', 'today', 'lead', 'ahead'];

export const groupOf = (item: { module: CrmModule; day: string }, today: string): FollowUpGroup =>
  item.module === 'Leads' ? 'lead' : item.day < today ? 'overdue' : item.day === today ? 'today' : 'ahead';

export interface FollowUp {
  id: string;
  module: CrmModule;
  group: FollowUpGroup;
  subject: string;
  customer: string;
  day: string;
  /** «14:30»; '' when the CRM gives only a day. */
  time: string;
  url: string;
}

export type FollowUpCounts = Record<FollowUpGroup, number>;
export const NO_COUNTS: FollowUpCounts = { overdue: 0, today: 0, ahead: 0, lead: 0 };

export interface TeamLine {
  employeeId: string;
  name: string;
  counts: FollowUpCounts;
}

export interface FollowUpSummary {
  source: 'crm' | 'sample';
  updatedAt: string | null;
  today: string;
  /** The viewer is linked to a user of the CRM. */
  linked: boolean;
  items: FollowUp[];
  counts: FollowUpCounts;
  /** Numbers only, of the people the viewer manages. */
  team: TeamLine[];
}
/** `hidden`: not switched on, nothing read yet, or too old to act on. */
export type FollowUpAnswer = { hidden: true; reason: 'none' | 'stale' } | ({ hidden: false } & FollowUpSummary);
export const NO_FOLLOW_UPS: FollowUpAnswer = { hidden: true, reason: 'none' };

export interface CrmStatus {
  /** The address in .env; '' = not set up. */
  target: string;
  runs: { at: string; ok: boolean; error: string; by: string | null; counts: Partial<Record<CrmModule, number>> }[];
  lastOkAt: string | null;
  /** The CRM users who own something in the last reading. */
  owners: { id: string; name: string; items: number; proposal: string | null }[];
  sampleShown: boolean;
}
