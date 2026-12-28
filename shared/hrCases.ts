// «ویژهٔ مدیران» in «اداری و منابع انسانی»: the official HR forms a manager (or HR) starts about a unit or a
// colleague: unit training (F-HR-018), transfer (F-HR-012), salary change (F-HR-037), exit clearance (F-HR-008)
// and work handover (F-HR-050). Each form is described here once, as data: its fields, and its steps with
// who signs each one and what the signer fills in. A step may be signed by several units in any order
// (the clearance of F-HR-008); it moves on once all of them have signed. Shared by the server, which enforces
// every rule, and the pages, which draw the forms from these descriptions.

import { isValidJalaliDate, jalaliMonthLabel, toLatinDigits, toPersianDigits } from './jalali.js';
import { AMOUNT_MAX, formatRial, hrNumber, JALALI_MONTH_RE } from './hrServices.js';

/**
 * The forms the portal ships with. Each is version 1 of its form in the database (server/processForms.ts);
 * from then on the versions there are what counts, so a request always runs on the version it started with.
 * Never change a description below to change a form already in use: publish a new version of it.
 */
export type CaseFormId = 'training' | 'transfer' | 'salary' | 'exit' | 'handover';

// ——— Fields ———

export type CaseFieldType = 'text' | 'textarea' | 'rial' | 'int' | 'score' | 'date' | 'month' | 'select' | 'department' | 'person' | 'bool' | 'file' | 'rows';

export interface CaseField {
  key: string;
  label: string;
  type: CaseFieldType;
  required?: boolean;
  hint?: string;
  placeholder?: string;
  /** For select. */
  options?: string[];
  /** For text and textarea: the longest it may be; for int, the largest value. */
  max?: number;
  /** For rows: the columns of each row, and how many rows at most. */
  columns?: CaseField[];
  maxRows?: number;
  /** For rows: the amount or number column whose total is shown under the table; conditions read that total. */
  sum?: string;
  /** For file: how many files at most. */
  maxFiles?: number;
  /** Shown and asked for only when an earlier field of the same set has this answer. */
  showIf?: CaseCondition;
  /** Takes the whole width of the form. */
  wide?: boolean;
  /** The subject's value this field starts with ('position' = their job title). */
  prefill?: 'position';
  /** A person field whose person may read the case (the receiver of a handover). */
  sees?: boolean;
}

/** One comparison with one answer; there is no way to join several, so a form stays readable as a sentence. */
export interface CaseCondition {
  field: string;
  op: 'gt' | 'lt' | 'is' | 'not';
  value: number | string | boolean;
}

/** A file attached to a form (kept in the private folder, served only to those who read the request). */
export interface CaseFile {
  id: string;
  name: string;
  size: number;
}

/** A set of fields shown together, with a title (the form's own boxes). */
export interface CaseFieldGroup {
  title?: string;
  hint?: string;
  fields: CaseField[];
}

export const CASE_TEXT_MAX = 200;
export const CASE_NOTE_MAX = 1500;
export const SCORE_MAX = 10;
export const INT_MAX = 100_000;
export const CASE_ROWS_MAX = 40;
export const CASE_FILES_MAX = 10;

export type CaseValues = Record<string, unknown>;
export type CaseRow = Record<string, unknown>;

/** What the checks need besides the values: the portal's units and its active colleagues. */
export interface FieldContext {
  departments: string[];
  hasPerson: (id: string) => boolean;
}

const isEmpty = (v: unknown) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);

/** The total of a table's `sum` column. */
export const rowsSum = (f: CaseField, value: unknown) =>
  f.sum && Array.isArray(value) ? (value as CaseRow[]).reduce((sum, row) => sum + (Number(row?.[f.sum!]) || 0), 0) : 0;

/** Whether a condition holds for these answers. An unanswered number is neither above nor below anything. */
export function conditionHolds(cond: CaseCondition, fields: CaseField[], values: CaseValues | null | undefined): boolean {
  const f = fields.find((x) => x.key === cond.field);
  const raw = values?.[cond.field];
  if (cond.op === 'is') return raw === cond.value;
  if (cond.op === 'not') return raw !== cond.value;
  if (!f || (isEmpty(raw) && f.type !== 'rows')) return false;
  const n = f.type === 'rows' ? rowsSum(f, raw) : Number(raw);
  return cond.op === 'gt' ? n > Number(cond.value) : n < Number(cond.value);
}

/** The fields asked for with these answers: one that hangs on a field which is itself hidden is hidden too. */
export function shownFields(fields: CaseField[], values: CaseValues | null | undefined): CaseField[] {
  const shown = new Set<string>();
  for (const f of fields) {
    if (!f.showIf || (shown.has(f.showIf.field) && conditionHolds(f.showIf, fields, values))) shown.add(f.key);
  }
  return fields.filter((f) => shown.has(f.key));
}

/** A row left completely empty is simply dropped. */
const isEmptyRow = (f: CaseField, row: CaseRow) =>
  (f.columns ?? []).every((c) => isEmpty(row[c.key]) || (typeof row[c.key] === 'string' && !(row[c.key] as string).trim()));

/** Checks one value and gives it back clean, or the reason it is wrong. */
function checkField(f: CaseField, raw: unknown, ctx: FieldContext): { value: unknown } | { error: string } {
  if (isEmpty(raw) || (f.type === 'rial' && raw === 0)) {
    if (f.required && f.type === 'file') return { error: `فایل «${f.label}» را پیوست کنید.` };
    if (f.required && f.type === 'bool') return { error: `پاسخ «${f.label}» را انتخاب کنید.` };
    if (f.required) return { error: f.type === 'rows' ? `دست‌کم یک ردیف در «${f.label}» بنویسید.` : `«${f.label}» را پر کنید.` };
    return { value: f.type === 'rows' || f.type === 'file' ? [] : f.type === 'rial' || f.type === 'int' || f.type === 'score' || f.type === 'bool' ? null : '' };
  }
  switch (f.type) {
    case 'text':
    case 'textarea': {
      if (typeof raw !== 'string') return { error: `«${f.label}» درست نیست.` };
      const value = raw.trim();
      if (!value && f.required) return { error: `«${f.label}» را پر کنید.` };
      const max = f.max ?? (f.type === 'text' ? CASE_TEXT_MAX : CASE_NOTE_MAX);
      if (value.length > max) return { error: `«${f.label}» بیش از ${toPersianDigits(max)} نویسه است.` };
      return { value };
    }
    case 'rial':
    case 'int':
    case 'score': {
      const n = typeof raw === 'string' ? Number(toLatinDigits(raw).replace(/[^\d.-]/g, '')) : raw;
      const max = f.type === 'rial' ? AMOUNT_MAX : f.type === 'score' ? SCORE_MAX : (f.max ?? INT_MAX);
      if (typeof n !== 'number' || !Number.isInteger(n) || n < 0) return { error: `«${f.label}» باید عدد صحیح باشد.` };
      if (n > max) return { error: `«${f.label}» حداکثر ${toPersianDigits(max)} است.` };
      return { value: n };
    }
    case 'date':
      return typeof raw === 'string' && isValidJalaliDate(raw) ? { value: raw } : { error: `تاریخ «${f.label}» را درست وارد کنید.` };
    case 'month':
      return typeof raw === 'string' && JALALI_MONTH_RE.test(raw) ? { value: raw } : { error: `ماه «${f.label}» را درست انتخاب کنید.` };
    case 'select':
      return typeof raw === 'string' && (f.options ?? []).includes(raw) ? { value: raw } : { error: `یکی از گزینه‌های «${f.label}» را انتخاب کنید.` };
    case 'department':
      return typeof raw === 'string' && ctx.departments.includes(raw) ? { value: raw } : { error: `واحد «${f.label}» در فهرست واحدهای پرتال نیست.` };
    case 'person':
      return typeof raw === 'string' && ctx.hasPerson(raw) ? { value: raw } : { error: `همکار «${f.label}» پیدا نشد.` };
    case 'bool':
      return typeof raw === 'boolean' ? { value: raw } : { error: `پاسخ «${f.label}» بله یا خیر است.` };
    case 'file': {
      if (!Array.isArray(raw)) return { error: `«${f.label}» درست نیست.` };
      const max = f.maxFiles ?? CASE_FILES_MAX;
      if (raw.length > max) return { error: `«${f.label}» حداکثر ${toPersianDigits(max)} فایل دارد.` };
      const files: CaseFile[] = [];
      for (const item of raw as Partial<CaseFile>[]) {
        if (typeof item?.id !== 'string') return { error: `«${f.label}» درست نیست.` };
        if (!files.some((x) => x.id === item.id)) files.push({ id: item.id, name: String(item.name ?? ''), size: Number(item.size) || 0 });
      }
      return { value: files };
    }
    case 'rows': {
      if (!Array.isArray(raw)) return { error: `«${f.label}» درست نیست.` };
      const max = f.maxRows ?? CASE_ROWS_MAX;
      const rows: CaseRow[] = [];
      for (const item of raw) {
        if (!item || typeof item !== 'object') return { error: `«${f.label}» درست نیست.` };
        const row = item as CaseRow;
        if (isEmptyRow(f, row)) continue;
        const checked = checkValues(f.columns ?? [], row, ctx);
        if ('error' in checked) return { error: `ردیف ${toPersianDigits(rows.length + 1)} «${f.label}»: ${checked.error}` };
        rows.push(checked.values);
      }
      if (rows.length > max) return { error: `«${f.label}» حداکثر ${toPersianDigits(max)} ردیف دارد.` };
      if (rows.length === 0 && f.required) return { error: `دست‌کم یک ردیف در «${f.label}» بنویسید.` };
      return { value: rows };
    }
  }
}

/** Checks the values of a set of fields; unknown keys are dropped. */
export function checkValues(fields: CaseField[], input: CaseValues | null | undefined, ctx: FieldContext): { values: CaseValues } | { error: string } {
  const values: CaseValues = {};
  // What a hidden field held is dropped with it.
  for (const f of shownFields(fields, input)) {
    const checked = checkField(f, input?.[f.key], ctx);
    if ('error' in checked) return checked;
    values[f.key] = checked.value;
  }
  return { values };
}

/**
 * Everything checkValues would refuse, not only the first, each with the path of its field («title», or
 * «rows.0.title» in a table), so the form can write it under that field.
 */
export function valueProblems(fields: CaseField[], input: CaseValues | null | undefined, ctx: FieldContext): { path: string; error: string }[] {
  return shownFields(fields, input).flatMap((f) => {
    const raw = input?.[f.key];
    if (f.type === 'rows' && Array.isArray(raw)) {
      const inRows = (raw as CaseRow[]).flatMap((row, i) =>
        isEmptyRow(f, row) ? [] : valueProblems(f.columns ?? [], row, ctx).map((p) => ({ ...p, path: `${f.key}.${i}.${p.path}` })),
      );
      if (inRows.length > 0) return inRows;
    }
    const checked = checkField(f, raw, ctx);
    return 'error' in checked ? [{ path: f.key, error: checked.error }] : [];
  });
}

export const groupFields = (groups: CaseFieldGroup[]) => groups.flatMap((g) => g.fields);

/** A value as the form shows it in reading (not for rows). */
export function fieldText(f: CaseField, value: unknown, names?: (id: string) => string): string {
  if (isEmpty(value)) return '';
  switch (f.type) {
    case 'rial':
      return `${formatRial(Number(value))} ریال`;
    case 'int':
    case 'score':
    case 'date':
      return toPersianDigits(String(value));
    case 'month':
      return jalaliMonthLabel(String(value));
    case 'bool':
      return value ? 'بله' : 'خیر';
    case 'file':
      return (value as CaseFile[]).map((x) => x.name).join('، ');
    case 'person':
      return names ? names(String(value)) : String(value);
    default:
      return String(value);
  }
}

// ——— Who signs ———

/**
 * The roles only these forms need. The deputies, HR, finance and the CEO come from «ساختار سازمانی»
 * (shared/hrServices.ts); these are set in the section's settings too, next to them.
 */
export interface CaseRoles {
  treasuryIds: string[];
  warehouseIds: string[];
  itIds: string[];
  assetsIds: string[];
  psychologistIds: string[];
  committeeIds: string[];
}
export type CaseRoleKey = keyof CaseRoles;
export const CASE_ROLES: { key: CaseRoleKey; label: string; hint: string }[] = [
  { key: 'committeeIds', label: 'اعضای کمیتهٔ منابع انسانی', hint: 'نظر کمیته را در جابه‌جایی ثبت می‌کنند (یکی کافی است) و تغییر حقوق را همه امضا می‌کنند.' },
  { key: 'psychologistIds', label: 'مشاور روان‌شناسی صنعتی و سازمانی', hint: 'در جابه‌جایی نظر می‌دهد. اگر کسی تعیین نشود، این مرحله رد می‌شود.' },
  { key: 'treasuryIds', label: 'خزانه‌داری', hint: 'در تسویه‌حساب امضا می‌کند.' },
  { key: 'warehouseIds', label: 'انبار', hint: 'در تسویه‌حساب امضا می‌کند.' },
  { key: 'itIds', label: 'انفورماتیک', hint: 'در تسویه‌حساب امضا می‌کند (حساب‌ها، رایانه و دسترسی‌ها).' },
  { key: 'assetsIds', label: 'جمع‌دار اموال', hint: 'در تسویه‌حساب امضا می‌کند.' },
];
export const CASE_ROLE_MAX = 10;

export function caseRoles(stored: Partial<CaseRoles> | null | undefined): CaseRoles {
  const ids = (value: unknown) => (Array.isArray(value) ? [...new Set(value.filter((v): v is string => typeof v === 'string'))] : []);
  return {
    treasuryIds: ids(stored?.treasuryIds),
    warehouseIds: ids(stored?.warehouseIds),
    itIds: ids(stored?.itIds),
    assetsIds: ids(stored?.assetsIds),
    psychologistIds: ids(stored?.psychologistIds),
    committeeIds: ids(stored?.committeeIds),
  };
}

/**
 * Who a step (or a part of one) goes to:
 * - head: the head or the deputy of the case's unit (either may sign: «مدیر/معاون واحد»);
 * - toHead: the same for the unit in the field `toDepartment` (the destination of a transfer);
 * - receiverHead: the same for the unit of the person in the field `receiverId` (a handover's receiver);
 * - unitHead: only the head of the case's unit; deputy: only its deputy;
 * - owner: the colleague a mission is for, or its sender when they have no account (steps in code only);
 * - subject: the colleague the case is about (HR signs instead when they have no account);
 * - hr, finance, ceo: from «ساختار سازمانی»; payment (who pays) too; the rest from CASE_ROLES;
 * - headOf:<field>: the head or the deputy of the unit in that field, or of the unit of the person in it;
 * - personIn:<field>: the colleague chosen in that field;
 * - role:<id>: a role made in the form builder (process_roles).
 */
export type CaseWho =
  | 'head'
  | 'toHead'
  | 'receiverHead'
  | 'unitHead'
  | 'deputy'
  | 'owner'
  | 'subject'
  | 'hr'
  | 'finance'
  | 'payment'
  | 'ceo'
  | CaseRoleKey
  | `headOf:${string}`
  | `personIn:${string}`
  | `role:${string}`;

/** One unit of a step signed by several units in any order. */
export interface CasePart {
  key: string;
  label: string;
  who: CaseWho[];
}

export type CaseDecision = 'approve' | 'reject' | 'return';

export interface CaseStepDef {
  key: string;
  /** What the step is, in the timeline. */
  label: string;
  /** Who signs it, in a word or two (the progress line). */
  signer: string;
  who: CaseWho[];
  /** What the signer fills in; a step with fields is never passed over, even when its signer sent the case. */
  fields?: CaseFieldGroup[];
  decisions: CaseDecision[];
  /** The approve button's words. */
  approveLabel?: string;
  /** Passed over when nobody holds its role. */
  optional?: boolean;
  /** Several units sign in any order; the step moves on once all have signed. */
  parts?: CasePart[];
  /** Every person of `who` signs, in any order (a committee). */
  everyone?: boolean;
  /** A short line for the signer on what they confirm. */
  hint?: string;
  /** The step is only for requests whose form says so (an amount above a limit); the others pass it by. */
  when?: CaseCondition;
  /**
   * The step is a job, not an approval. 'execute' («اجرا») is for any form: what was approved waits with whoever
   * carries it out until they say it is done. The others are of the forms in code (shared/codedForms.ts).
   */
  task?: 'pay' | 'receive' | 'report' | 'settle' | 'execute';
  /** For 'execute': the date field of the form whose day it waits for (the last day of a colleague who leaves). */
  from?: string;
  /** Forms in code: what the signer may change while approving. */
  sets?: 'amount' | 'grade';
}

/** Who may start a form: managers for their units and HR (the default), everyone, or some units' colleagues. */
export type CaseStarters = { who: 'managers' } | { who: 'everyone' } | { who: 'units'; units: string[] };
export type CaseTold = 'payment' | 'hr' | 'finance';

export interface CaseFormDef {
  /** A built-in form (CaseFormId) or one made in the portal. */
  id: string;
  code: string;
  revision: string;
  title: string;
  label: string;
  hint: string;
  minutes: number;
  keywords: string[];
  /** Whether the form is about one colleague (picked when it is started). */
  subject: 'colleague' | 'none';
  subjectLabel?: string;
  /** Whether that colleague reads the case and follows it. */
  subjectSees: boolean;
  fields: CaseFieldGroup[];
  steps: CaseStepDef[];
  /** What a finished case means, in a line. */
  doneText: string;
  /** Forms about the same colleague shown alongside (a clearance and its handover). */
  related?: string[];
  /** Roles told when a case is done (payroll, for a salary change). */
  notifyDone?: CaseTold[];
  starters?: CaseStarters;
  /** Working days a step waits before its signer is reminded, and between reminders; 0 for none. Two when not set. */
  remindAfter?: number;
  /** HR's specialists neither see nor send it: its managers and whoever its path reaches do. Always so for a salary change. */
  confidential?: boolean;
  /** Off when an away signer's substitute may not sign for them. */
  substitutes?: boolean;
  /**
   * Whose signature sending a request is. When not set, a step its sender could sign goes by. 'others': nobody
   * signs a request they sent or that is for them, so a step goes by only when nobody else holds it.
   * 'sender': as when not set, and their signature counts among those of a step everyone signs.
   */
  signs?: 'others' | 'sender';
}

/** Whether a form is kept from HR's specialists («کارشناس اداری و منابع انسانی»). */
export const isConfidential = (def: Pick<CaseFormDef, 'id' | 'confidential'>) => def.id === 'salary' || Boolean(def.confidential);

export const startersOf = (def: Pick<CaseFormDef, 'starters'>): CaseStarters => def.starters ?? { who: 'managers' };

/** Whose name stands for a request in lists: the colleague it is about, its sender when anyone may send it, or its unit. */
export const caseAbout = (def: CaseFormDef, c: { subject?: string; requester: string; department: string }) =>
  c.subject || (startersOf(def).who === 'managers' ? c.department : c.requester);

/** Whether a step is for a request with these answers. */
export const stepApplies = (def: CaseFormDef, step: CaseStepDef, data: CaseValues) => !step.when || conditionHolds(step.when, formFields(def), data);

/** Whether a step is «اجرا»: the request is approved and waits to be carried out. */
export const isExecution = (step: Pick<CaseStepDef, 'task'> | undefined) => step?.task === 'execute';

/** The day an «اجرا» step waits for in a request with these answers, if it waits for one. */
export function startsOn(step: Pick<CaseStepDef, 'task' | 'from'> | undefined, data: CaseValues): string | null {
  const day = step && isExecution(step) && step.from ? data[step.from] : null;
  return typeof day === 'string' && isValidJalaliDate(day) ? day : null;
}

const DECIDE_ALL: CaseDecision[] = ['approve', 'reject', 'return'];

const FIT_SCORES = (prefix: string): CaseField[] => [
  { key: `${prefix}General`, label: 'دانش عمومی', type: 'score' },
  { key: `${prefix}Special`, label: 'دانش تخصصی', type: 'score' },
  { key: `${prefix}Skill`, label: 'مهارت', type: 'score' },
  { key: `${prefix}Psych`, label: 'ویژگی‌های روان‌شناختی', type: 'score' },
];

export const TRANSFER_REASONS = ['نیاز واحد گیرنده', 'عدم نیاز واحد', 'عدم کارایی', 'درخواست شاغل', 'سایر'];

export const CASE_FORMS: Record<CaseFormId, CaseFormDef> = {
  training: {
    id: 'training',
    code: 'F-HR-018',
    revision: '01',
    title: 'فرم آموزش واحدی',
    label: 'آموزش واحدی',
    hint: 'آموزشی که واحد شما نیاز دارد، با علت و مشمولان آن؛ با تأیید منابع انسانی در برنامهٔ آموزش می‌آید.',
    minutes: 2,
    keywords: ['آموزش', 'آموزش واحدی', 'دوره', 'نیاز آموزشی', 'کارگاه'],
    subject: 'none',
    subjectSees: false,
    fields: [
      {
        fields: [{ key: 'department', label: 'واحد درخواست‌کننده', type: 'department', required: true }],
      },
      {
        title: 'آموزش‌های درخواستی',
        fields: [
          {
            key: 'items',
            label: 'آموزش‌ها',
            type: 'rows',
            required: true,
            maxRows: 10,
            columns: [
              { key: 'title', label: 'عنوان آموزش درخواستی', type: 'text', required: true },
              { key: 'reason', label: 'تشریح مسئله / علت نیاز به آموزش', type: 'textarea', required: true, max: 600 },
              { key: 'people', label: 'مشمولین آموزش', type: 'text', placeholder: 'مثلاً همهٔ کارشناسان فروش' },
            ],
          },
        ],
      },
    ],
    steps: [
      { key: 'head', label: 'تأیید مدیر/معاونت واحد درخواست‌کننده', signer: 'مدیر واحد', who: ['head'], decisions: DECIDE_ALL },
      { key: 'hr', label: 'تأیید مدیر اداری و منابع انسانی', signer: 'منابع انسانی', who: ['hr'], decisions: DECIDE_ALL },
    ],
    doneText: 'تأیید شد و در برنامهٔ آموزش می‌آید.',
  },
  transfer: {
    id: 'transfer',
    code: 'F-HR-012',
    revision: '01',
    title: 'فرم پیشنهاد جابه‌جایی منابع انسانی',
    label: 'جابه‌جایی همکار',
    hint: 'پیشنهاد انتقال همکار به واحد یا شغل دیگر، با میزان انطباق او با شغل فعلی و شغل تازه.',
    minutes: 4,
    keywords: ['جابه‌جایی', 'جابجایی', 'انتقال', 'تغییر واحد', 'تغییر شغل', 'جابه جایی'],
    subject: 'colleague',
    subjectLabel: 'همکاری که جابه‌جا می‌شود',
    subjectSees: false,
    fields: [
      {
        title: 'شغل فعلی',
        hint: 'میزان انطباق با استاندارد شغلی فعلی، امتیاز از ۱۰',
        fields: [{ key: 'currentTitle', label: 'عنوان شغل فعلی', type: 'text', required: true, prefill: 'position', wide: true }, ...FIT_SCORES('cur')],
      },
      {
        title: 'شغل تازه',
        hint: 'میزان انطباق با استاندارد شغلی جدید، امتیاز از ۱۰',
        fields: [
          { key: 'toDepartment', label: 'واحد مقصد', type: 'department', required: true },
          { key: 'newTitle', label: 'عنوان شغل جدید', type: 'text', required: true },
          ...FIT_SCORES('new'),
        ],
      },
      {
        title: 'علت جابه‌جایی',
        fields: [
          { key: 'reason', label: 'علت', type: 'select', required: true, options: TRANSFER_REASONS },
          { key: 'reasonNote', label: 'توضیح', type: 'textarea', wide: true },
        ],
      },
    ],
    steps: [
      { key: 'fromHead', label: 'تأیید مدیر/معاون واحد مبدأ (بر اساس استاندارد شغل)', signer: 'واحد مبدأ', who: ['head'], decisions: DECIDE_ALL },
      { key: 'toHead', label: 'تأیید مدیر/معاون واحد مقصد (بر اساس استاندارد شغل)', signer: 'واحد مقصد', who: ['toHead'], decisions: DECIDE_ALL },
      {
        key: 'psychologist',
        label: 'تأیید مشاور روان‌شناسی صنعتی و سازمانی',
        signer: 'مشاور روان‌شناسی',
        who: ['psychologistIds'],
        decisions: DECIDE_ALL,
        optional: true,
      },
      {
        key: 'committee',
        label: 'نظر کمیتهٔ منابع انسانی',
        signer: 'کمیتهٔ منابع انسانی',
        who: ['committeeIds', 'hr'],
        decisions: DECIDE_ALL,
        hint: 'نظر کمیته را در توضیح بنویسید؛ ثبت یکی از اعضا کافی است.',
      },
      { key: 'ceo', label: 'نظر نهایی مدیرعامل/قائم‌مقام', signer: 'مدیرعامل', who: ['ceo'], decisions: DECIDE_ALL },
    ],
    doneText: 'جابه‌جایی تأیید شد. منابع انسانی آن را اجرا و در سامانه‌ها ثبت می‌کند.',
    notifyDone: ['hr'],
  },
  salary: {
    id: 'salary',
    code: 'F-HR-037',
    revision: '01',
    title: 'درخواست تعیین/تغییر حقوق',
    label: 'تعیین یا تغییر حقوق',
    hint: 'پیشنهاد ترفیع یا تغییر حقوق همکار؛ منابع انسانی امتیازها را تعیین می‌کند و کمیته امضا می‌کند.',
    minutes: 3,
    keywords: ['حقوق', 'تغییر حقوق', 'افزایش حقوق', 'ترفیع', 'گروه و رتبه', 'رتبه'],
    subject: 'colleague',
    subjectLabel: 'همکار',
    subjectSees: false,
    fields: [
      {
        fields: [
          { key: 'jobTitle', label: 'عنوان شغل', type: 'text', required: true, prefill: 'position' },
          { key: 'currentGrade', label: 'گروه و رتبهٔ فعلی', type: 'text' },
          { key: 'managerNote', label: 'نظر مدیر مربوطه', type: 'textarea', required: true, wide: true, hint: 'چرا و چه تغییری پیشنهاد می‌کنید.' },
        ],
      },
    ],
    steps: [
      { key: 'head', label: 'نظر مدیر مربوطه', signer: 'مدیر واحد', who: ['head'], decisions: DECIDE_ALL },
      {
        key: 'hr',
        label: 'نظر مدیر اداری و منابع انسانی و تعیین امتیاز',
        signer: 'منابع انسانی',
        who: ['hr'],
        decisions: DECIDE_ALL,
        fields: [
          {
            title: 'وضعیت فعلی حقوق',
            fields: [
              { key: 'base', label: 'حقوق پایه', type: 'rial' },
              { key: 'attraction', label: 'حق جذب', type: 'rial' },
              { key: 'commute', label: 'ایاب و ذهاب', type: 'rial' },
              { key: 'children', label: 'حق اولاد', type: 'rial' },
              { key: 'other', label: 'سایر', type: 'rial' },
            ],
          },
          {
            title: 'تعیین امتیاز',
            fields: [
              { key: 'sEducation', label: '۱. تحصیلات', type: 'int', max: 1000 },
              { key: 'sExperience', label: '۲. تجربه', type: 'int', max: 1000 },
              { key: 'sExpertise', label: '۳. تخصص', type: 'int', max: 1000 },
              { key: 'sShortage', label: '۴. کمبود شغل', type: 'int', max: 1000 },
              { key: 'sSupervision', label: '۵. سرپرستی', type: 'int', max: 1000 },
              { key: 'sAge', label: '۶. سن', type: 'int', max: 1000 },
              { key: 'sTraining', label: '۷. دوره‌های آموزشی', type: 'int', max: 1000 },
              { key: 'sLanguage', label: '۸. تسلط به زبان', type: 'int', max: 1000 },
              { key: 'sComputer', label: '۹. تسلط به رایانه', type: 'int', max: 1000 },
              { key: 'sManagement', label: '۱۰. تسلط به مدیریت', type: 'int', max: 1000 },
            ],
          },
          {
            title: 'نتیجه',
            fields: [
              { key: 'group', label: 'گروه', type: 'text', max: 40 },
              { key: 'rank', label: 'رتبه', type: 'text', max: 40 },
              { key: 'newTitle', label: 'عنوان شغل', type: 'text' },
              { key: 'effectiveMonth', label: 'زمان اعمال در حقوق', type: 'month', required: true },
              { key: 'result', label: 'نتیجهٔ نهایی', type: 'textarea', required: true, wide: true },
            ],
          },
        ],
      },
      {
        key: 'committee',
        label: 'تأیید اعضای کمیته',
        signer: 'کمیته',
        who: ['committeeIds'],
        everyone: true,
        decisions: ['approve', 'return'],
        approveLabel: 'امضا می‌کنم',
        hint: 'همهٔ اعضای کمیته، به هر ترتیبی، امضا می‌کنند.',
      },
    ],
    doneText: 'تأیید شد و از ماه تعیین‌شده در حقوق اعمال می‌شود.',
    notifyDone: ['payment', 'hr'],
  },
  exit: {
    id: 'exit',
    code: 'F-HR-008',
    revision: '02',
    title: 'فرم تسویه حساب',
    label: 'تسویه‌حساب',
    hint: 'هنگام خروج همکار از شرکت: تأیید منابع انسانی و مدیرعامل، امضای واحدها به هر ترتیب، کارکرد و مبلغ تسویه.',
    minutes: 2,
    keywords: ['تسویه', 'تسویه حساب', 'تسویه‌حساب', 'خروج', 'استعفا', 'قطع همکاری', 'ترک کار'],
    subject: 'colleague',
    subjectLabel: 'همکاری که از شرکت می‌رود',
    subjectSees: true,
    fields: [
      {
        fields: [
          { key: 'jobTitle', label: 'عنوان شغل', type: 'text', required: true, prefill: 'position' },
          { key: 'lastDay', label: 'تاریخ اجرا (آخرین روز کار)', type: 'date', required: true },
          { key: 'note', label: 'توضیحات', type: 'textarea', wide: true },
        ],
      },
    ],
    steps: [
      { key: 'hr', label: 'نظر مدیر اداری و منابع انسانی', signer: 'منابع انسانی', who: ['hr'], decisions: DECIDE_ALL },
      { key: 'ceo', label: 'نظر مدیرعامل', signer: 'مدیرعامل', who: ['ceo'], decisions: DECIDE_ALL },
      {
        key: 'clearance',
        label: 'تسویه‌حساب با واحدها',
        signer: 'واحدها',
        who: [],
        decisions: ['approve'],
        approveLabel: 'تسویه شد',
        hint: 'اگر بدهی یا موردی مانده است، در توضیح بنویسید.',
        parts: [
          { key: 'unit', label: 'واحد مربوطه', who: ['head'] },
          { key: 'treasury', label: 'خزانه‌داری', who: ['treasuryIds'] },
          { key: 'warehouse', label: 'انبار', who: ['warehouseIds'] },
          { key: 'it', label: 'انفورماتیک', who: ['itIds'] },
          { key: 'assets', label: 'جمع‌دار اموال', who: ['assetsIds'] },
        ],
      },
      {
        key: 'work',
        label: 'کارکرد و مرخصی (منابع انسانی)',
        signer: 'منابع انسانی',
        who: ['hr'],
        decisions: ['approve', 'return'],
        fields: [
          {
            fields: [
              { key: 'fromDate', label: 'مشغول به کار از تاریخ', type: 'date', required: true },
              { key: 'toDate', label: 'تا تاریخ', type: 'date', required: true },
              { key: 'workDays', label: 'میزان کارکرد طی ماه (روز)', type: 'int', max: 31 },
              { key: 'overtime', label: 'میزان اضافه‌کار (ساعت)', type: 'int', max: 400 },
              { key: 'leaveDays', label: 'ماندهٔ مرخصی (روز)', type: 'int', max: 400 },
              { key: 'workNote', label: 'توضیحات', type: 'textarea', wide: true },
            ],
          },
        ],
      },
      {
        key: 'finance',
        label: 'مبلغ تسویه‌حساب (مدیر مالی)',
        signer: 'مدیر مالی',
        who: ['finance'],
        decisions: ['approve', 'return'],
        hint: 'بر اساس کارکرد اعلام‌شده، با کسر بدهی‌ها و افزودن اضافات قانونی.',
        fields: [
          {
            fields: [
              { key: 'settlement', label: 'مبلغ تسویه‌حساب', type: 'rial', required: true },
              { key: 'financeNote', label: 'توضیحات', type: 'textarea', wide: true },
            ],
          },
        ],
      },
      {
        key: 'pay',
        label: 'دستور پرداخت مدیرعامل',
        signer: 'مدیرعامل',
        who: ['ceo'],
        decisions: ['approve', 'return'],
        fields: [
          {
            fields: [
              { key: 'payAmount', label: 'مبلغ قابل پرداخت به نامبرده', type: 'rial', required: true },
              { key: 'payNote', label: 'توضیحات', type: 'textarea', wide: true },
            ],
          },
        ],
      },
    ],
    doneText: 'تسویه‌حساب تأیید شد. صفحهٔ دوم فرم (رسید و اثر انگشت) را چاپ کنید تا همکار امضا کند.',
    related: ['handover'],
    notifyDone: ['payment', 'hr'],
  },
  handover: {
    id: 'handover',
    code: 'F-HR-050',
    revision: '00',
    title: 'صورتجلسه تحویل کار',
    label: 'تحویل کار',
    hint: 'پیش از رفتن یا جابه‌جایی همکار: فایل‌ها، گزارش‌ها و پوشه‌ها به چه کسی و کجا تحویل شد.',
    minutes: 4,
    keywords: ['تحویل کار', 'تحویل', 'صورتجلسه', 'تحویل وظایف', 'فایل'],
    subject: 'colleague',
    subjectLabel: 'تحویل‌دهنده',
    subjectSees: true,
    fields: [
      {
        fields: [{ key: 'receiverId', label: 'تحویل‌گیرنده', type: 'person', required: true, sees: true }],
      },
      {
        title: 'مستندات، فایل‌ها و گزارش‌ها',
        fields: [
          {
            key: 'files',
            label: 'فایل‌ها و گزارش‌ها',
            type: 'rows',
            maxRows: CASE_ROWS_MAX,
            columns: [
              { key: 'name', label: 'نام فایل/گزارش', type: 'text', required: true },
              { key: 'place', label: 'محل ذخیره در سیستم', type: 'text' },
              { key: 'note', label: 'توضیحات', type: 'text' },
            ],
          },
        ],
      },
      {
        fields: [
          {
            key: 'accounts',
            label: 'سیستم‌ها و حساب‌های کاری که رمزشان تحویل شد',
            type: 'textarea',
            wide: true,
            hint: 'فقط نام سیستم یا حساب را بنویسید؛ خود رمز را هرگز اینجا ننویسید.',
          },
          { key: 'folders', label: 'پوشه‌ها و زونکن‌های فیزیکی تحویل‌شده', type: 'textarea', wide: true },
        ],
      },
    ],
    steps: [
      {
        key: 'giver',
        label: 'تأیید تحویل‌دهنده',
        signer: 'تحویل‌دهنده',
        who: ['subject'],
        decisions: ['approve', 'return'],
        approveLabel: 'همه را تحویل داده‌ام',
        hint: 'تأیید می‌کنم کلیهٔ فایل‌ها، گزارش‌ها و سوابق کاری خود را به‌طور کامل تحویل داده و هیچ سند یا فایلی را نزد خود نگه نداشته‌ام.',
      },
      {
        key: 'receiverHead',
        label: 'تأیید مدیر واحد تحویل‌گیرنده',
        signer: 'مدیر تحویل‌گیرنده',
        who: ['receiverHead'],
        decisions: ['approve', 'return'],
        hint: 'صحت تحویل موارد بالا و دسترسی به فایل‌های گفته‌شده را تأیید می‌کنم.',
      },
      {
        key: 'hr',
        label: 'تأیید منابع انسانی',
        signer: 'منابع انسانی',
        who: ['hr'],
        decisions: ['approve', 'return'],
        hint: 'صورتجلسه تکمیل و امضا شده و ترخیص/انتقال نامبرده از نظر تحویل وظایف بلامانع است.',
      },
    ],
    doneText: 'صورتجلسهٔ تحویل کار کامل شد.',
    related: ['exit'],
  },
};

const execution = (label: string, signer: string, who: CaseWho, approveLabel: string, hint: string, from?: string): CaseStepDef => ({
  key: 'execute',
  label,
  signer,
  who: [who],
  decisions: ['approve'],
  approveLabel,
  hint,
  task: 'execute',
  ...(from ? { from } : {}),
});

/**
 * What each form leaves to be done once it is approved, and what its end then means. Offered in the form builder
 * as the form's «اجرا» step; an installed portal got each as a draft to publish (drizzle/0101).
 */
export const FORM_EXECUTION: Partial<Record<string, { step: CaseStepDef; doneText: string }>> = {
  training: {
    step: execution('برنامه‌ریزی دوره', 'منابع انسانی', 'hr', 'برنامه‌ریزی شد', 'برای هر آموزش یک دوره بسازید یا بیرون از پرتال هماهنگ کنید.'),
    doneText: 'آموزش برنامه‌ریزی شد.',
  },
  transfer: {
    step: execution('اجرای جابه‌جایی', 'منابع انسانی', 'hr', 'انجام شد', 'واحد و سمت همکار را در پرتال و سامانه‌های دیگر عوض کنید.'),
    doneText: 'جابه‌جایی انجام شد.',
  },
  salary: {
    step: execution('اعمال در حقوق', 'مسئول پرداخت', 'payment', 'در حقوق اعمال شد', 'حقوق تازه را از ماه تعیین‌شده در محاسبهٔ حقوق وارد کنید.'),
    doneText: 'در حقوق اعمال شد.',
  },
  exit: {
    step: execution('بستن حساب و تعیین جانشین', 'منابع انسانی', 'hr', 'انجام شد', 'صفحهٔ دوم فرم (رسید و اثر انگشت) را چاپ کنید تا همکار امضا کند، بعد حساب او را ببندید و جانشینش را تعیین کنید.', 'lastDay'),
    doneText: 'تسویه‌حساب تمام شد.',
  },
};

/** The form with an «اجرا» step at its end: the one offered for it, or an empty one to fill in. */
export function withExecution(def: CaseFormDef): CaseFormDef {
  const own = FORM_EXECUTION[def.id];
  const step = own?.step ?? { ...execution('اجرا', '', 'hr', 'انجام شد', ''), who: [], hint: undefined };
  let key = step.key;
  for (let n = 2; def.steps.some((s) => s.key === key); n++) key = `${step.key}${n}`;
  const unchanged = isCaseForm(def.id) && def.doneText === CASE_FORMS[def.id].doneText;
  return { ...def, steps: [...def.steps, { ...step, key }], ...(own && unchanged ? { doneText: own.doneText } : {}) };
}

/** The forms live in the portal now, in the order of the catalog. */
export const CASE_FORM_IDS: CaseFormId[] = ['training', 'transfer', 'salary', 'exit', 'handover'];
export const isCaseForm = (value: unknown): value is CaseFormId => typeof value === 'string' && (CASE_FORM_IDS as string[]).includes(value);

export const stepDef = (def: CaseFormDef, key: string) => def.steps.find((s) => s.key === key);

/** Of the parts a step is signed in, those still waiting on this person: what their signature covers. */
export const partsToSign = <P extends { signed: unknown; approvers: { id: string }[] }>(parts: P[] | null | undefined, personId: string | undefined): P[] =>
  parts?.filter((p) => !p.signed && p.approvers.some((a) => a.id === personId)) ?? [];

/** Every field a form's starter fills in. */
export const formFields = (def: CaseFormDef) => groupFields(def.fields);

/** A form's version as the pages name it, in the lists they get («training@1»). */
export const versionKey = (form: string, version: number) => `${form}@${version}`;

// ——— Status and history ———

export type CaseStatus = 'pending' | 'returned' | 'rejected' | 'cancelled' | 'done';
export const CASE_STATUS_LABELS: Record<CaseStatus, string> = {
  pending: 'در گردش تأیید',
  returned: 'برگشت برای اصلاح',
  rejected: 'رد شد',
  cancelled: 'لغو شد',
  done: 'تأیید شد',
};

/** What a request that is approved and waits to be carried out is called; its status is still 'pending'. */
export const EXECUTION_LABEL = 'تأیید شد، منتظر اجرا';

/** A part of the step being signed now: who signed it and what they wrote. */
export interface CaseSignature {
  id: string;
  name: string;
  position: string;
  at: string;
  comment: string;
  /** Passed over because its only signer is the colleague the case is about. */
  auto?: boolean;
}

/** «۱۴۰۵/۰۰۳». */
export const caseNumber = hrNumber;

/** The total of the current pay boxes of F-HR-037 («جمع دریافتی»). */
export const SALARY_PARTS = ['base', 'attraction', 'commute', 'children', 'other'];
export const salaryTotal = (values: CaseValues | undefined) => SALARY_PARTS.reduce((sum, k) => sum + (Number(values?.[k]) || 0), 0);
/** The total of the ten scores of F-HR-037 («جمع امتیاز»). */
export const scoreTotal = (values: CaseValues | undefined) =>
  Object.entries(values ?? {}).reduce((sum, [k, v]) => sum + (/^s[A-Z]/.test(k) && typeof v === 'number' ? v : 0), 0);
