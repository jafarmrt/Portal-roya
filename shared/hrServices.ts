// «اداری و منابع انسانی»: colleagues fill in the official HR forms in the portal and each one moves through
// its approval chain. Phase 1: the salary advance (F-FI-006) with its list for finance (F-FI-007), and the
// out-of-town mission with its advance (F-HR-009). Shared by the server, which enforces every rule, and the
// pages, which only show what the server allows.

import { type Deputyship, recruitmentSettings, type RecruitmentSettings } from './recruitment.js';
import { JALALI_MONTH_NAMES, toPersianDigits } from './jalali.js';

export type HrFormId = 'advance' | 'mission' | 'insurance';
export const HR_FORM_IDS: HrFormId[] = ['advance', 'mission', 'insurance'];
export const isHrForm = (value: unknown): value is HrFormId => HR_FORM_IDS.includes(value as HrFormId);

export interface HrFormInfo {
  id: HrFormId;
  /** The official form this request is the electronic copy of; kept on every request for quality audits. */
  code: string;
  revision: string;
  title: string;
  /** The plain name on the card, the notifications and the lists. */
  label: string;
  hint: string;
  /** Roughly how long filling it in takes. */
  minutes: number;
  /** Words people search for it by (Ctrl+K). */
  keywords: string[];
}

export const HR_FORMS: Record<HrFormId, HrFormInfo> = {
  advance: {
    id: 'advance',
    code: 'F-FI-006',
    revision: '01',
    title: 'فرم درخواست مساعده',
    label: 'مساعدهٔ حقوق',
    hint: 'پیش‌پرداخت از حقوق، تا نصف حقوق ناخالص. با تأیید منابع انسانی در فهرست مساعدهٔ بعدی برای مالی می‌رود.',
    minutes: 1,
    keywords: ['مساعده', 'مساعدهٔ حقوق', 'علی‌الحساب', 'پیش‌پرداخت', 'پیش پرداخت', 'وام', 'حقوق'],
  },
  mission: {
    id: 'mission',
    code: 'F-HR-009',
    revision: '05',
    title: 'فرم مأموریت برون‌شهری',
    label: 'مأموریت برون‌شهری',
    hint: 'مأموریت به شهر یا کشور دیگر، با برآورد هزینه‌ها و مساعدهٔ مأموریت، و تسویه بعد از برگشت.',
    minutes: 3,
    keywords: ['مأموریت', 'ماموریت', 'سفر', 'مساعدهٔ مأموریت', 'مساعده ماموریت', 'برون‌شهری', 'برون شهری'],
  },
  insurance: {
    id: 'insurance',
    code: 'F-HR-032',
    revision: '01',
    title: 'فرم درخواست بیمه تکمیلی',
    label: 'بیمهٔ تکمیلی',
    hint: 'ثبت‌نام خودتان و افراد تحت تکفل در بیمهٔ تکمیلی شرکت؛ سهم شما از حقوق کسر می‌شود.',
    minutes: 4,
    keywords: ['بیمه', 'بیمه تکمیلی', 'بیمهٔ تکمیلی', 'درمان', 'تکمیلی', 'افراد تحت تکفل', 'خانواده'],
  },
};

/**
 * The cap on an advance: half the gross monthly pay. The portal only reminds of it; HR checks it by hand when
 * approving (the user's decision, 2026-12-09), so no payroll data is needed for it.
 */
export const ADVANCE_CAP_HINT = 'حداکثر نصف حقوق ناخالص ماه';

/** The list HR sends to finance once or twice a month. */
export const ADVANCE_LIST_FORM = { code: 'F-FI-007', revision: '01', title: 'لیست درخواست مساعده ماه' } as const;

/**
 * The steps of a request. The approval steps (unit head, deputy, HR, finance) are signed by people in the
 * organisation's structure; at the payment step finance records the payment, and at the receipt step the
 * colleague confirms they received it. A mission then has its settlement (F-HR-009, page 2): back from the
 * trip the colleague reports what it really cost, the unit head and HR approve the costs, and finance
 * settles the difference with the advance.
 */
export type HrStep = 'unitHead' | 'deputy' | 'hr' | 'finance' | 'payment' | 'receipt' | 'report' | 'reportHead' | 'reportHr' | 'settle';
export const APPROVAL_STEPS: HrStep[] = ['unitHead', 'deputy', 'hr', 'finance', 'reportHead', 'reportHr'];
/** Steps only a request that carries money goes through (a mission without an advance skips them). */
export const MONEY_STEPS: HrStep[] = ['finance', 'payment', 'receipt'];
export const isApprovalStep = (step: HrStep) => APPROVAL_STEPS.includes(step);
/** A mission's settlement after the trip; its approvers check the real costs, not the request. */
export const SETTLEMENT_STEPS: HrStep[] = ['report', 'reportHead', 'reportHr', 'settle'];
/** The settlement steps whose approver may lower the approved costs («مجموع هزینه‌های تأیید شده»). */
export const SETTLEMENT_REVIEW_STEPS: HrStep[] = ['reportHead', 'reportHr'];
export const isSettlementStep = (step: HrStep) => SETTLEMENT_STEPS.includes(step);

export const HR_STEP_LABELS: Record<HrStep, string> = {
  unitHead: 'تأیید مدیر واحد',
  deputy: 'موافقت معاونت',
  hr: 'تأیید مدیر اداری و منابع انسانی',
  finance: 'دستور پرداخت مدیر مالی',
  payment: 'پرداخت مساعده (واحد مالی)',
  receipt: 'تأیید دریافت مساعده',
  report: 'گزارش تسویهٔ مأموریت',
  reportHead: 'تأیید تسویه، مدیر واحد',
  reportHr: 'تصویب تسویه، مدیر منابع انسانی',
  settle: 'تسویهٔ نهایی (واحد مالی)',
};
export const HR_STEP_SIGNERS: Record<HrStep, string> = {
  unitHead: 'مدیر واحد',
  deputy: 'معاونت',
  hr: 'مدیر منابع انسانی',
  finance: 'مدیر مالی',
  payment: 'واحد مالی',
  receipt: 'دریافت‌کننده',
  report: 'گزارش مأمور',
  reportHead: 'مدیر واحد',
  reportHr: 'مدیر منابع انسانی',
  settle: 'تسویهٔ مالی',
};
/** The steps whose approver may change the amount (F-HR-009: «موافقت و مبلغ … تعیین می‌گردد»). */
export const AMOUNT_STEPS: Record<HrFormId, HrStep[]> = { advance: ['hr'], mission: ['unitHead', 'deputy', 'hr'], insurance: [] };
/** Forms an approver may approve several of at once from the inbox. */
export const BULK_FORMS: HrFormId[] = ['advance'];

export type HrStatus = 'pending' | 'returned' | 'rejected' | 'cancelled' | 'approved' | 'done';
export const OPEN_HR_STATUSES: HrStatus[] = ['pending', 'returned'];

/**
 * What a request's status reads as; an approved advance waits for the list, then is in it, and a mission
 * waits for its settlement report once its advance is received.
 */
export function hrStatusLabel(form: HrFormId, status: HrStatus, listed = false, step: HrStep | null = null): string {
  switch (status) {
    case 'pending':
      if (step === 'report') return 'منتظر گزارش تسویه';
      if (step && isSettlementStep(step)) return 'در گردش تسویه';
      return 'در گردش تأیید';
    case 'returned':
      return 'برگشت برای اصلاح';
    case 'rejected':
      return 'رد شد';
    case 'cancelled':
      return 'لغو شد';
    case 'approved':
      return listed ? 'در فهرست مساعده، نزد مالی' : 'تأیید شد، منتظر فهرست مساعده';
    case 'done':
      return form === 'advance' ? 'واریز شد' : form === 'insurance' ? 'ثبت شد' : 'انجام شد';
  }
}

export type HrDecision = 'approve' | 'reject' | 'return';
export const HR_DECISIONS: HrDecision[] = ['approve', 'reject', 'return'];

/** What happened on a request or a list, in order; the history is only ever added to. */
export type HrAction =
  | 'submitted'
  | 'resubmitted'
  | 'approved'
  | 'auto_approved'
  | 'rejected'
  | 'returned'
  | 'cancelled'
  | 'paid'
  | 'received'
  | 'listed'
  | 'list_approved'
  | 'list_removed'
  | 'list_paid'
  | 'list_closed'
  | 'reported'
  | 'settled';
export const HR_ACTION_LABELS: Record<HrAction, string> = {
  submitted: 'ثبت و ارسال',
  resubmitted: 'اصلاح و ارسال دوباره',
  approved: 'تأیید',
  auto_approved: 'بدون این مرحله (درخواست خود تأییدکننده)',
  rejected: 'رد',
  returned: 'برگشت برای اصلاح',
  cancelled: 'لغو',
  paid: 'پرداخت شد',
  received: 'دریافت شد',
  listed: 'رفتن در فهرست مساعده',
  list_approved: 'تأیید فهرست مساعده',
  list_removed: 'حذف از فهرست مساعده',
  list_paid: 'واریز فهرست مساعده',
  list_closed: 'بستن فهرست و ارسال برای مالی',
  reported: 'ارسال گزارش تسویه',
  settled: 'تسویهٔ نهایی',
};

/**
 * «فهرست ۲ آذر ۱۴۰۵» for the list numbered '1405/09-2': read in words, so the number does not turn round in
 * right-to-left text.
 */
export function batchLabel(number: string): string {
  const [month = '', n = ''] = number.split('-');
  const [y, m] = month.split('/').map(Number);
  return `فهرست ${toPersianDigits(n)} ${JALALI_MONTH_NAMES[m - 1] ?? ''} ${y ? toPersianDigits(y) : ''}`.replace(/\s+/g, ' ').trim();
}

/** A list of approved advances on its way through finance. */
export type BatchStatus = 'finance' | 'payment' | 'paid' | 'closed';
export const BATCH_STATUS_LABELS: Record<BatchStatus, string> = {
  finance: 'منتظر تأیید مدیر مالی',
  payment: 'منتظر واریز',
  paid: 'واریز شد',
  closed: 'بسته شد، همهٔ ردیف‌ها رد شد',
};

// ——— The organisation's structure, shared with «جذب و استخدام» ———

/**
 * Who holds each role the forms go through. The deputyships, the HR manager and the CEO were first set in
 * «تنظیمات جذب»; they live here now, and recruitment reads them from here.
 */
export interface OrgStructure {
  deputies: Deputyship[];
  hrManagerIds: string[];
  /** The CEO and deputy CEO (recruitment's final approvers). */
  ceoIds: string[];
  financeManagerIds: string[];
  /** Who records a payment in finance (usually the payroll expert, «کارشناس حقوق و دستمزد»). */
  paymentIds: string[];
}
export type StoredOrgStructure = Partial<OrgStructure>;

export type OrgRoleKey = 'hrManagerIds' | 'financeManagerIds' | 'paymentIds' | 'ceoIds';
export const ORG_ROLES: { key: OrgRoleKey; label: string; hint: string }[] = [
  { key: 'hrManagerIds', label: 'مدیر اداری و منابع انسانی', hint: 'مساعده، مأموریت و تسویهٔ مأموریت را تأیید می‌کند و فهرست مساعده را برای مالی می‌فرستد. اگر چند نفر باشند، تأیید یکی کافی است.' },
  { key: 'financeManagerIds', label: 'مدیر مالی', hint: 'فهرست مساعده و مساعدهٔ مأموریت را برای پرداخت تأیید می‌کند.' },
  { key: 'paymentIds', label: 'ثبت پرداخت در مالی', hint: 'معمولاً کارشناس حقوق و دستمزد: مبلغ را در راهکاران ثبت می‌کند و در پرتال «پرداخت شد» را می‌زند؛ تسویهٔ مأموریت بعد از برگشت هم با اوست.' },
  { key: 'ceoIds', label: 'مدیرعامل / قائم‌مقام', hint: 'تأیید نهایی درخواست نیرو در «جذب و استخدام». فرم‌های این بخش به آن‌ها نمی‌رسد.' },
];
export const ORG_ROLE_MAX = 10;

/** The stored structure, with whatever was never saved here taken from the recruitment settings. */
export function orgStructure(stored: StoredOrgStructure | null | undefined, recruitment?: Partial<RecruitmentSettings> | null): OrgStructure {
  const rec = recruitmentSettings(recruitment);
  const ids = (value: unknown, fallback: string[]) => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : fallback);
  return {
    deputies: Array.isArray(stored?.deputies) ? stored.deputies : rec.deputies,
    hrManagerIds: ids(stored?.hrManagerIds, rec.hrApproverIds),
    ceoIds: ids(stored?.ceoIds, rec.finalApproverIds),
    financeManagerIds: ids(stored?.financeManagerIds, []),
    paymentIds: ids(stored?.paymentIds, []),
  };
}

/** The deputyship a unit is under, if it has someone in it. */
export const deputyshipFor = (org: Pick<OrgStructure, 'deputies'>, department: string) =>
  org.deputies.find((d) => d.personId && d.departments.includes(department));

/**
 * The steps a request goes through. A mission passes its unit's head (when the unit has one), its deputy
 * (only for units under a deputyship), HR, and then finance, the payment and the colleague's receipt; an
 * advance passes HR and then goes to finance in the list; supplementary insurance (no money) passes HR only.
 */
export function hrChain(form: HrFormId, org: Pick<OrgStructure, 'deputies'>, department: string, unitHasHead: boolean): HrStep[] {
  if (form === 'advance' || form === 'insurance') return ['hr'];
  const head = unitHasHead ? (['unitHead'] as const) : [];
  return [
    ...head,
    ...(deputyshipFor(org, department) ? (['deputy'] as const) : []),
    'hr',
    'finance',
    'payment',
    'receipt',
    // F-HR-009, page 2: «تأیید مدیر واحد» and «تصویب مدیر منابع انسانی»; the CEO's «در صورت نیاز» is left out,
    // as the CEO signs no mission in practice.
    'report',
    ...(unitHasHead ? (['reportHead'] as const) : []),
    'reportHr',
    'settle',
  ];
}

// ——— Delegation («جانشین») ———

/**
 * An approver away on leave names a colleague to act for them for some days: whatever waits on the approver
 * (a request's step, an advance list) waits on the substitute too, and either may act. What the substitute
 * signs is marked «به جانشینی از …». One hop only: a substitute's own substitute does not act for the first.
 */
export interface Delegation {
  id: string;
  /** The approver who is away. */
  personId: string;
  substituteId: string;
  /** Jalali YYYY/MM/DD, both days included. */
  from: string;
  to: string;
  note: string;
  createdBy: string;
  createdAt: string;
}
export const DELEGATION_DAYS_MAX = 90;
export const DELEGATIONS_MAX = 200;

/** The stored delegations, with anything malformed dropped. */
export function delegationsOf(stored: unknown): Delegation[] {
  if (!Array.isArray(stored)) return [];
  const day = /^\d{4}\/\d{2}\/\d{2}$/;
  return stored.filter(
    (d): d is Delegation =>
      Boolean(d) &&
      typeof d.id === 'string' &&
      typeof d.personId === 'string' &&
      typeof d.substituteId === 'string' &&
      typeof d.from === 'string' &&
      day.test(d.from) &&
      typeof d.to === 'string' &&
      day.test(d.to),
  );
}

/** The delegations in force on `today` (Jalali). */
export const activeDelegations = (list: Delegation[], today: string) => list.filter((d) => d.from <= today && today <= d.to);

/** Whether a delegation still matters: in force now or later. */
export const delegationCurrent = (d: Pick<Delegation, 'to'>, today: string) => d.to >= today;

// ——— The section's own settings ———

export interface HrSettings {
  /** The attendance system (leave, overtime, in-town missions) the section links to; '' = no link. */
  attendanceUrl: string;
  /** The days of the month HR closes the advance list and sends it to finance. */
  listDays: number[];
  /** Advances one colleague may ask for against one month's salary. */
  maxPerMonth: number;
  /** No advance in the first months after the hire date (the probation period). */
  probationMonths: number;
  /** The supplementary insurance's plans a colleague picks from («طرح انتخابی»); [] = typed by hand. */
  insurancePlans: string[];
}

export const LIST_DAYS_DEFAULT = [15, 25];
/** List days stay within 1–29 so every month has them (Esfand has 29 days in a common year). */
export const LIST_DAY_MAX = 29;
export const LIST_DAYS_MAX = 4;
export const MAX_PER_MONTH_LIMIT = 4;
export const PROBATION_MONTHS_MAX = 12;

export const DEFAULT_HR_SETTINGS: HrSettings = { attendanceUrl: '', listDays: LIST_DAYS_DEFAULT, maxPerMonth: 2, probationMonths: 3, insurancePlans: [] };

/** The stored settings with the defaults for whatever was never saved. */
export function hrSettings(stored: Partial<HrSettings> | null | undefined): HrSettings {
  const days = Array.isArray(stored?.listDays)
    ? [...new Set(stored.listDays.filter((d) => Number.isInteger(d) && d >= 1 && d <= LIST_DAY_MAX))].sort((a, b) => a - b).slice(0, LIST_DAYS_MAX)
    : [];
  const within = (value: unknown, min: number, max: number, fallback: number) =>
    typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : fallback;
  return {
    attendanceUrl: typeof stored?.attendanceUrl === 'string' ? stored.attendanceUrl : '',
    listDays: days.length > 0 ? days : LIST_DAYS_DEFAULT,
    maxPerMonth: within(stored?.maxPerMonth, 1, MAX_PER_MONTH_LIMIT, DEFAULT_HR_SETTINGS.maxPerMonth),
    probationMonths: within(stored?.probationMonths, 0, PROBATION_MONTHS_MAX, DEFAULT_HR_SETTINGS.probationMonths),
    insurancePlans: Array.isArray(stored?.insurancePlans)
      ? [...new Set(stored.insurancePlans.filter((p): p is string => typeof p === 'string').map((p) => p.trim()).filter(Boolean))].slice(0, 8)
      : [],
  };
}

/** The next day (Jalali YYYY/MM/DD) the advance list closes, today included. */
export function nextListDay(listDays: number[], today: string): string {
  const [y, m, d] = today.split('/').map(Number);
  const days = [...listDays].sort((a, b) => a - b);
  const pad = (n: number) => String(n).padStart(2, '0');
  const same = days.find((day) => day >= d);
  if (same !== undefined) return `${y}/${pad(m)}/${pad(same)}`;
  const [ny, nm] = m === 12 ? [y + 1, 1] : [y, m + 1];
  return `${ny}/${pad(nm)}/${pad(days[0] ?? LIST_DAYS_DEFAULT[0])}`;
}

export const isListDay = (listDays: number[], today: string) => listDays.includes(Number(today.split('/')[2]));

/** Whether a colleague hired on `hireDate` (Jalali) is still in their first `months` months on `today`. */
export function inProbation(hireDate: string, today: string, months: number): boolean {
  if (!months || !/^\d{4}\/\d{2}\/\d{2}$/.test(hireDate)) return false;
  const [hy, hm, hd] = hireDate.split('/').map(Number);
  const total = hy * 12 + (hm - 1) + months;
  const end = `${Math.floor(total / 12)}/${String((total % 12) + 1).padStart(2, '0')}/${String(hd).padStart(2, '0')}`;
  return today < end;
}

// ——— The forms' fields ———

/** A Jalali month, 'YYYY/MM'. */
export const JALALI_MONTH_RE = /^1[34]\d{2}\/(0[1-9]|1[0-2])$/;

/** F-FI-006: «مساعده از حقوق ماه … با بازپرداخت به صورت کسر از حقوق ماه …». */
export interface AdvanceData {
  month: string;
  deductMonth: string;
  note: string;
}

/** One line of F-HR-009's estimate: «شرح هزینه، مرجع برآورد، مبلغ، توضیحات». */
export interface MissionCost {
  title: string;
  basis: string;
  amount: number;
  note: string;
}

export interface MissionData {
  destination: string;
  purpose: string;
  fromDate: string;
  toDate: string;
  costs: MissionCost[];
  /** Filled in after the trip. */
  settlement?: MissionSettlement;
}

/**
 * F-HR-009's «گزارش تسویه مأموریت»: what the trip really cost (one line per cost, with its voucher), what the
 * approvers accepted, and how finance settled the difference with the advance.
 */
export interface MissionSettlement {
  costs: MissionCost[];
  note: string;
  reportedTotal: number;
  /** «مجموع هزینه‌های تأیید شده»: the reported total, or less where an approver lowered it. */
  approvedTotal: number;
  reportedAt: string;
  /** Finance's record of the settlement: the voucher number and a note. */
  reference?: string;
  settledAt?: string;
}

/** «وضعیت نهایی»: positive when the company owes the colleague, negative when the colleague returns money. */
export const settlementBalance = (approvedTotal: number, advancePaid: number) => approvedTotal - advancePaid;

/** The balance in words, for the form, the inbox and the print. */
export function balanceLabel(balance: number): string {
  if (balance > 0) return `${formatRial(balance)} ریال به همکار پرداخت می‌شود`;
  if (balance < 0) return `همکار ${formatRial(-balance)} ریال برمی‌گرداند`;
  return 'بی‌حساب؛ پرداخت یا برگشتی ندارد';
}

/** The lines the paper form starts with; up to three more can be added. */
export const MISSION_COST_PRESETS = ['هزینهٔ ایاب و ذهاب', 'هزینهٔ اقامت', 'هزینهٔ غذا', 'علی‌الحساب شخصی'];
export const MISSION_COSTS_MAX = 8;

export const missionTotal = (costs: Pick<MissionCost, 'amount'>[]) => costs.reduce((sum, c) => sum + (Number.isFinite(c.amount) ? c.amount : 0), 0);

export const AMOUNT_MAX = 100_000_000_000;
export const NOTE_MAX = 1000;
export const COMMENT_MAX = 1500;
export const SHORT_MAX = 200;
export const REFERENCE_MAX = 60;

/** A request waits on its step this many working days before its approvers are reminded. */
export const REMIND_AFTER_WORKDAYS = 2;
export const REMIND_HOUR = 9;

/** «۱۴۰۵/۰۱۲»: the year and the request's place among that form's requests of the year. */
export const hrNumber = (year: string, sequence: number) => `${year}/${String(sequence).padStart(3, '0')}`;

// ——— Amounts in rials, as the forms write them ———

/** «۲۰٬۰۰۰٬۰۰۰» */
export const formatRial = (amount: number) => toPersianDigits(Math.round(amount).toLocaleString('en-US').replace(/,/g, '٬'));

const ONES = ['', 'یک', 'دو', 'سه', 'چهار', 'پنج', 'شش', 'هفت', 'هشت', 'نه'];
const TEENS = ['ده', 'یازده', 'دوازده', 'سیزده', 'چهارده', 'پانزده', 'شانزده', 'هفده', 'هجده', 'نوزده'];
const TENS = ['', '', 'بیست', 'سی', 'چهل', 'پنجاه', 'شصت', 'هفتاد', 'هشتاد', 'نود'];
const HUNDREDS = ['', 'یکصد', 'دویست', 'سیصد', 'چهارصد', 'پانصد', 'ششصد', 'هفتصد', 'هشتصد', 'نهصد'];
const SCALES = ['', 'هزار', 'میلیون', 'میلیارد', 'هزار میلیارد'];

function belowThousand(n: number): string {
  const parts: string[] = [];
  const h = Math.floor(n / 100);
  const rest = n % 100;
  if (h) parts.push(HUNDREDS[h]);
  if (rest >= 10 && rest < 20) parts.push(TEENS[rest - 10]);
  else {
    if (Math.floor(rest / 10)) parts.push(TENS[Math.floor(rest / 10)]);
    if (rest % 10) parts.push(ONES[rest % 10]);
  }
  return parts.join(' و ');
}

/** «بیست میلیون و پانصد هزار»: the amount in words, so a missing zero is noticed. */
export function numberToWords(value: number): string {
  let n = Math.floor(Math.abs(value));
  if (n === 0) return 'صفر';
  const groups: string[] = [];
  for (let scale = 0; n > 0 && scale < SCALES.length; scale++) {
    const g = n % 1000;
    if (g) groups.unshift(`${belowThousand(g)}${SCALES[scale] ? ` ${SCALES[scale]}` : ''}`);
    n = Math.floor(n / 1000);
  }
  return groups.join(' و ');
}

export const rialWords = (amount: number) => `${numberToWords(amount)} ریال`;
