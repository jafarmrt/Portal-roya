// The form builder of the process engine («فرم‌ساز»): what a form may be made of, and what is still wrong with
// one before it is published. Shared by the server, which refuses a broken form, and the builder, which points
// each problem out where it is.

import { codedProblems } from './codedForms.js';
import {
  CASE_ROLES,
  type CaseCondition,
  type CaseField,
  type CaseFieldGroup,
  type CaseFieldType,
  type CaseFormDef,
  type CaseStepDef,
  type CaseWho,
  formFields,
  groupFields,
  isCaseForm,
  isExecution,
  startersOf,
} from './hrCases.js';

export const FIELDS_MAX = 60;
export const COLUMNS_MAX = 8;
export const STEPS_MAX = 15;
export const PARTS_MAX = 10;
export const OPTIONS_MAX = 40;
export const REMIND_MAX = 30;
export const FORM_ROLE_MAX = 10;
export const FORM_ROLES_MAX = 50;

/** A role a step can go to, by its id and name (shared/orgPaths.ts `pathRoles`). */
export type PathRole = Pick<FormRole, 'id' | 'label'>;

/** A role made in the builder: a name and the colleagues who hold it. */
export interface FormRole {
  id: string;
  label: string;
  personIds: string[];
}

export const FIELD_TYPES: { type: CaseFieldType; label: string }[] = [
  { type: 'text', label: 'متن کوتاه' },
  { type: 'textarea', label: 'متن بلند' },
  { type: 'rial', label: 'مبلغ' },
  { type: 'int', label: 'عدد' },
  { type: 'date', label: 'تاریخ' },
  { type: 'month', label: 'ماه' },
  { type: 'select', label: 'انتخاب' },
  { type: 'bool', label: 'بله / خیر' },
  { type: 'person', label: 'همکار' },
  { type: 'department', label: 'واحد' },
  { type: 'score', label: 'امتیاز از ۱۰' },
  { type: 'rows', label: 'جدول' },
  { type: 'file', label: 'پیوست' },
];
export const fieldTypeLabel = (type: CaseFieldType) => FIELD_TYPES.find((t) => t.type === type)?.label ?? type;

/** A column of a table is a plain answer: no table in a table and no files. */
export const COLUMN_TYPES: CaseFieldType[] = ['text', 'textarea', 'rial', 'int', 'date', 'month', 'select', 'bool', 'person', 'department'];
export const canSum = (type: CaseFieldType) => type === 'rial' || type === 'int';

/** The comparisons a field can be asked in a condition: a limit for numbers and totals, an answer for choices. */
export function conditionKind(f: CaseField): 'number' | 'choice' | null {
  if (f.type === 'rial' || f.type === 'int' || f.type === 'score' || (f.type === 'rows' && f.sum)) return 'number';
  return f.type === 'select' || f.type === 'bool' ? 'choice' : null;
}

const WHO_LABELS: Record<string, string> = {
  head: 'مدیر یا معاون واحد',
  unitHead: 'مدیر واحد',
  deputy: 'معاون واحد',
  owner: 'خود همکار',
  toHead: 'مدیر واحد مقصد',
  receiverHead: 'مدیر واحد تحویل‌گیرنده',
  subject: 'خود همکار موضوع فرم',
  hr: 'مدیر اداری و منابع انسانی',
  finance: 'مدیر مالی',
  payment: 'مسئول پرداخت',
  ceo: 'مدیرعامل / قائم‌مقام',
  ...Object.fromEntries(CASE_ROLES.map((r) => [r.key, r.label])),
};

export function whoLabel(who: CaseWho, fields: CaseField[], roles: PathRole[]): string {
  const [kind, ref] = [who.slice(0, who.indexOf(':')), who.slice(who.indexOf(':') + 1)];
  if (!who.includes(':')) return WHO_LABELS[who] ?? who;
  if (kind === 'role') return roles.find((r) => r.id === ref)?.label ?? 'نقش حذف‌شده';
  const field = fields.find((f) => f.key === ref);
  const name = field?.label ?? 'فیلد حذف‌شده';
  return kind === 'personIn' ? `همکار «${name}»` : field?.type === 'person' ? `مدیر واحدِ «${name}»` : `مدیر «${name}»`;
}

/** Everyone a step of this form can go to, for the builder's list. */
export function whoChoices(def: CaseFormDef, roles: PathRole[]): CaseWho[] {
  const fields = formFields(def);
  const has = (key: string, type: CaseFieldType) => fields.some((f) => f.key === key && f.type === type);
  return [
    'head',
    'unitHead',
    'deputy',
    ...(def.subject === 'colleague' ? (['subject'] as CaseWho[]) : []),
    ...(has('toDepartment', 'department') ? (['toHead'] as CaseWho[]) : []),
    ...(has('receiverId', 'person') ? (['receiverHead'] as CaseWho[]) : []),
    ...fields.flatMap((f): CaseWho[] =>
      f.type === 'person' ? [`personIn:${f.key}`, ...(f.key === 'receiverId' ? [] : [`headOf:${f.key}` as CaseWho])] : f.type === 'department' && f.key !== 'department' && f.key !== 'toDepartment' ? [`headOf:${f.key}`] : [],
    ),
    'hr',
    'finance',
    'payment',
    'ceo',
    ...CASE_ROLES.map((r) => r.key),
    ...roles.map((r): CaseWho => `role:${r.id}`),
  ];
}

/** What is wrong with a form, each with the place it is in: 'form', 'starters', 'field:<key>' or 'step:<key>'. */
export interface FormProblem {
  at: string;
  error: string;
}

const conditionProblem = (cond: CaseCondition, fields: CaseField[]): string | null => {
  const f = fields.find((x) => x.key === cond.field);
  if (!f) return 'فیلد شرط دیگر در فرم نیست.';
  const kind = conditionKind(f);
  if (!kind) return `«${f.label}» را نمی‌شود شرط کرد.`;
  if (kind === 'number') return (cond.op === 'gt' || cond.op === 'lt') && typeof cond.value === 'number' ? null : `حد «${f.label}» را در شرط بنویسید.`;
  if (cond.op !== 'is' && cond.op !== 'not') return `شرط «${f.label}» درست نیست.`;
  if (f.type === 'bool') return typeof cond.value === 'boolean' ? null : `پاسخ «${f.label}» را در شرط انتخاب کنید.`;
  return (f.options ?? []).includes(String(cond.value)) ? null : `گزینهٔ شرط در «${f.label}» نیست.`;
};

function fieldsProblems(groups: CaseFieldGroup[], place: string): FormProblem[] {
  const out: FormProblem[] = [];
  const fields = groupFields(groups);
  const seen = new Set<string>();
  fields.forEach((f, i) => {
    const at = `${place}field:${f.key}`;
    const say = (error: string) => out.push({ at, error });
    if (seen.has(f.key)) say('دو فیلد یک شناسه دارند.');
    seen.add(f.key);
    if (!f.label.trim()) say('عنوان فیلد را بنویسید.');
    if (f.type === 'select' && (f.options ?? []).filter((o) => o.trim()).length < 2) say(`برای «${f.label}» دست‌کم دو گزینه بنویسید.`);
    if (f.type === 'select' && new Set(f.options).size !== (f.options ?? []).length) say(`«${f.label}» گزینهٔ تکراری دارد.`);
    if (f.type === 'rows') {
      const columns = f.columns ?? [];
      if (columns.length === 0) say(`جدول «${f.label}» ستون ندارد.`);
      if (new Set(columns.map((c) => c.key)).size !== columns.length) say('دو ستون یک شناسه دارند.');
      for (const c of columns) {
        if (!c.label.trim()) say(`عنوان همهٔ ستون‌های «${f.label}» را بنویسید.`);
        if (!COLUMN_TYPES.includes(c.type) && c.type !== 'score') say(`ستون «${c.label}» نمی‌تواند از این نوع باشد.`);
        if (c.type === 'select' && (c.options ?? []).filter((o) => o.trim()).length < 2) say(`برای ستون «${c.label}» دست‌کم دو گزینه بنویسید.`);
      }
      if (f.sum && !columns.some((c) => c.key === f.sum && canSum(c.type))) say(`ستون جمع «${f.label}» باید مبلغ یا عدد باشد.`);
    }
    if (f.showIf) {
      // Only an earlier field, so the form can be answered from top to bottom.
      const wrong = conditionProblem(f.showIf, fields.slice(0, i));
      if (wrong) say(`شرط نمایش «${f.label}»: ${fields.slice(i).some((x) => x.key === f.showIf!.field) ? 'فیلد شرط باید بالاتر از خود آن باشد.' : wrong}`);
    }
  });
  if (fields.length > FIELDS_MAX) out.push({ at: 'form', error: 'تعداد فیلدها زیاد است.' });
  return out;
}

/** Everything that keeps a form from being published. */
export function formProblems(def: CaseFormDef, ctx: { roles: PathRole[]; departments: string[] }): FormProblem[] {
  const out: FormProblem[] = [];
  const fields = formFields(def);
  if (!def.label.trim()) out.push({ at: 'form', error: 'نام فرم را بنویسید.' });
  if (fields.length === 0) out.push({ at: 'form', error: 'فرم هنوز هیچ فیلدی ندارد.' });
  if (def.steps.length === 0) out.push({ at: 'path', error: 'مسیر تأیید هنوز هیچ مرحله‌ای ندارد.' });
  out.push(...fieldsProblems(def.fields, ''));
  const unit = fields.find((f) => f.key === 'department');
  if (unit && (unit.type !== 'department' || !unit.required)) out.push({ at: 'field:department', error: 'واحد درخواست باید اجباری باشد.' });

  // What the rules of the portal's own forms are written for (server/routes/hrCases.ts).
  const needs = def.id === 'transfer' ? 'toDepartment' : def.id === 'handover' ? 'receiverId' : def.id === 'training' ? 'department' : null;
  if (needs && !fields.some((f) => f.key === needs && f.required)) out.push({ at: 'form', error: 'این فرم بدون فیلد اجباری واحد یا تحویل‌گیرنده کار نمی‌کند.' });

  const starters = startersOf(def);
  if (def.subject === 'colleague' && starters.who !== 'managers') out.push({ at: 'starters', error: 'فرمی که دربارهٔ یک همکار است فقط از طرف مدیران و منابع انسانی فرستاده می‌شود.' });
  if (starters.who === 'units' && starters.units.length === 0) out.push({ at: 'starters', error: 'واحدهایی را که این فرم را می‌فرستند انتخاب کنید.' });
  if (starters.who === 'units' && starters.units.some((u) => !ctx.departments.includes(u))) out.push({ at: 'starters', error: 'یکی از واحدها دیگر در پرتال نیست.' });

  out.push(...codedProblems(def));
  const choices = whoChoices(def, ctx.roles);
  const keys = new Set<string>();
  // What is approved is carried out: «اجرا» comes after every approval, and never instead of one.
  const firstRun = def.steps.findIndex(isExecution);
  if (firstRun === 0) out.push({ at: 'path', error: 'پیش از مرحلهٔ «اجرا» دست‌کم یک مرحلهٔ تأیید لازم است.' });
  if (firstRun >= 0 && def.steps.slice(firstRun).some((s) => !isExecution(s))) out.push({ at: 'path', error: 'مرحلهٔ «اجرا» پس از همهٔ مرحله‌های تأیید می‌آید.' });
  for (const s of def.steps) {
    const at = `step:${s.key}`;
    const say = (error: string) => out.push({ at, error });
    if (keys.has(s.key)) say('دو مرحله یک شناسه دارند.');
    keys.add(s.key);
    // A job in code is as the code has it.
    if (s.task && !isExecution(s)) continue;
    if (isExecution(s)) {
      if (s.parts || s.everyone) say(`«${s.label}» را یک نفر انجام می‌دهد، نه چند امضا.`);
      if (s.decisions.length !== 1) say(`«${s.label}» فقط «انجام شد» دارد.`);
      if (s.from && !fields.some((f) => f.key === s.from && f.type === 'date' && f.required)) say(`روز شروع «${s.label}» باید یک تاریخ اجباری در فرم باشد.`);
    }
    if (!s.label.trim()) say('نام مرحله را بنویسید.');
    if (!s.decisions.includes('approve')) say('هر مرحله باید «تأیید» داشته باشد.');
    if (s.parts) {
      if (s.parts.length < 2) say(`«${s.label}» دست‌کم دو امضا می‌خواهد.`);
      if (s.parts.some((p) => !p.label.trim())) say('نام هر امضا را بنویسید.');
      if (s.fields) say('مرحله‌ای که چند نفر هم‌زمان امضا می‌کنند فیلد ندارد.');
      if (new Set(s.parts.map((p) => p.key)).size !== s.parts.length) say('دو امضا یک شناسه دارند.');
    }
    if (s.everyone && s.fields) say('مرحله‌ای که همه امضا می‌کنند فیلد ندارد.');
    for (const who of s.parts ? s.parts.map((p) => p.who) : [s.who]) {
      if (who.length === 0) say(`بگویید «${s.label}» با چه کسی است.`);
      if (who.some((w) => !choices.includes(w))) say(`«${s.label}» با کسی است که دیگر در این فرم نیست.`);
    }
    if (s.when) {
      const wrong = conditionProblem(s.when, fields);
      if (wrong) say(`شرط «${s.label}»: ${wrong}`);
    }
    if (s.fields) {
      if (groupFields(s.fields).length === 0) say(`فیلدهای «${s.label}» خالی است.`);
      out.push(...fieldsProblems(s.fields, `${at}/`));
    }
  }
  return out;
}

/** A short random key for a new field, column or step; it never changes afterwards, even when the title does. */
export const newKey = (prefix: string) => `${prefix}${Array.from({ length: 8 }, () => 'abcdefghijkmnpqrstuvwxyz23456789'[Math.floor(Math.random() * 32)]).join('')}`;

export const newStep = (): CaseStepDef => ({ key: newKey('s'), label: '', signer: '', who: ['head'], decisions: ['approve', 'reject', 'return'] });

/** What a new form starts from: one question, and the unit's manager. */
export const blankForm = (id: string, label: string): CaseFormDef => ({
  id,
  code: '',
  revision: '00',
  title: label,
  label,
  hint: '',
  minutes: 2,
  keywords: [],
  subject: 'none',
  subjectSees: false,
  fields: [{ fields: [{ key: newKey('f'), label: 'شرح درخواست', type: 'textarea', required: true, wide: true }] }],
  steps: [{ ...newStep(), label: 'تأیید مدیر واحد', signer: 'مدیر واحد' }],
  doneText: 'درخواست تأیید شد.',
  starters: { who: 'everyone' },
});

/** The forms the portal ships with keep some rules in code; the builder says so. */
export const isBuiltIn = (id: string) => isCaseForm(id);
