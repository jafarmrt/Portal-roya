// The forms whose questions, money and what happens afterwards are written in code, while who approves them and
// in what order is a path of the process engine: supplementary insurance (F-HR-032), the staffing request
// (F-HR-010), the salary advance (F-FI-006) and the mission (F-HR-009). Each is described here the way the
// managers' forms are (shared/hrCases.ts); its `fields` are not the form's questions but what a condition on a
// step may look at.

import { type CaseField, type CaseFormDef, type CaseStepDef } from './hrCases.js';
import { HR_FORMS, HR_STEP_LABELS, HR_STEP_SIGNERS, type HrStep } from './hrServices.js';
import { GRADES, ORIGINS, STAFFING_FORM, STEP_LABELS, STEP_SIGNERS } from './recruitment.js';

export type CodedFormId = 'insurance' | 'staffing' | 'advance' | 'mission';

const DECIDE = ['approve', 'reject', 'return'] as const;
const hrStep = (key: HrStep, more: Partial<CaseStepDef>): CaseStepDef => ({
  key,
  label: HR_STEP_LABELS[key],
  signer: HR_STEP_SIGNERS[key],
  who: [],
  decisions: [...DECIDE],
  ...more,
});
const hrForm = (id: 'insurance' | 'advance' | 'mission', fields: CaseField[], steps: CaseStepDef[], doneText: string): CaseFormDef => {
  const { code, revision, title, label, hint, minutes, keywords } = HR_FORMS[id];
  return { id, code, revision, title, label, hint, minutes, keywords, subject: 'none', subjectSees: true, signs: 'others', fields: [{ fields }], steps, doneText, starters: { who: 'everyone' } };
};

const amount: CaseField = { key: 'amount', label: 'مبلغ مساعده', type: 'rial' };
/** A mission without an advance passes the money steps by. */
const withMoney = { field: 'amount', op: 'gt', value: 0 } as const;

/**
 * Version 1 of each: the path these forms had before they came to the engine. A request sent before then has no
 * version of its own and keeps to this. Never change a path below to change a form in use: publish a new
 * version of it in the form builder.
 */
export const CODED_FORMS: Record<CodedFormId, CaseFormDef> = {
  insurance: hrForm('insurance', [{ key: 'people', label: 'تعداد افراد تحت تکفل', type: 'int' }], [hrStep('hr', { who: ['hr'] })], 'ثبت شد.'),
  staffing: {
    id: 'staffing',
    code: STAFFING_FORM.code,
    revision: STAFFING_FORM.revision,
    title: STAFFING_FORM.title,
    label: 'درخواست نیرو',
    hint: 'درخواست مدیر واحد برای نیروی تازه؛ با تأیید نهایی، پست باز می‌شود.',
    minutes: 3,
    keywords: ['درخواست نیرو', 'نیرو', 'استخدام', 'جذب'],
    subject: 'none',
    subjectSees: false,
    signs: 'sender',
    fields: [
      {
        fields: [
          { key: 'headcount', label: 'تعداد نیرو', type: 'int' },
          { key: 'grade', label: 'رده', type: 'select', options: GRADES.map((g) => g.label) },
          { key: 'origin', label: 'منشأ درخواست', type: 'select', options: ORIGINS.map((o) => o.label) },
        ],
      },
    ],
    steps: [
      { key: 'deputy', label: STEP_LABELS.deputy, signer: STEP_SIGNERS.deputy, who: ['deputy'], decisions: [...DECIDE], optional: true },
      { key: 'hr', label: STEP_LABELS.hr, signer: STEP_SIGNERS.hr, who: ['hr'], decisions: [...DECIDE], sets: 'grade' },
      { key: 'final', label: STEP_LABELS.final, signer: STEP_SIGNERS.final, who: ['ceo'], decisions: [...DECIDE] },
    ],
    doneText: 'همهٔ تأییدها را گرفت و پست باز است.',
    starters: { who: 'managers' },
  },
  advance: hrForm('advance', [amount], [hrStep('hr', { who: ['hr'], sets: 'amount' })], 'تأیید شد و در فهرست مساعدهٔ بعدی برای مالی می‌رود.'),
  mission: hrForm(
    'mission',
    [amount, { key: 'days', label: 'تعداد روز مأموریت', type: 'int' }],
    [
      hrStep('unitHead', { who: ['unitHead'], optional: true, sets: 'amount' }),
      hrStep('deputy', { who: ['deputy'], optional: true, sets: 'amount' }),
      hrStep('hr', { who: ['hr'], sets: 'amount' }),
      hrStep('finance', { who: ['finance'], when: withMoney }),
      hrStep('payment', { who: ['payment'], task: 'pay', decisions: ['approve'], when: withMoney }),
      hrStep('receipt', { who: ['owner'], task: 'receive', decisions: ['approve'], when: withMoney }),
      // F-HR-009, page 2: «تأیید مدیر واحد» and «تصویب مدیر منابع انسانی»; the CEO's «در صورت نیاز» is left out,
      // as the CEO signs no mission in practice.
      hrStep('report', { who: ['owner'], task: 'report', decisions: ['approve'] }),
      hrStep('reportHead', { who: ['unitHead'], optional: true, sets: 'amount', decisions: ['approve', 'return'] }),
      hrStep('reportHr', { who: ['hr'], sets: 'amount', decisions: ['approve', 'return'] }),
      // Nothing to pay or give back when the approved costs equal the advance.
      hrStep('settle', { who: ['payment'], task: 'settle', decisions: ['approve'], when: { field: 'balance', op: 'not', value: 0 } }),
    ],
    'تسویه شد.',
  ),
};

/** Those of them whose new requests run on the form builder's versions. */
export const CODED_FORM_IDS: CodedFormId[] = ['insurance', 'staffing'];
export const isCodedForm = (id: string): id is CodedFormId => id in CODED_FORMS;

/** A step of the settlement after the trip: the report itself and whatever comes after it. */
export function isSettlement(def: Pick<CaseFormDef, 'steps'>, key: string): boolean {
  const report = def.steps.findIndex((s) => s.task === 'report');
  return report >= 0 && def.steps.findIndex((s) => s.key === key) >= report;
}

/**
 * A form in code as the builder may change it: its path, its reminders and its paper number. The rest stays as
 * the code has it, and so do the steps that are a job in code (a payment, the trip's report).
 */
export function codedForm(id: CodedFormId, changed: Pick<CaseFormDef, 'code' | 'revision' | 'steps' | 'remindAfter' | 'substitutes'>): CaseFormDef {
  const own = CODED_FORMS[id];
  const jobs = new Map(own.steps.filter((s) => s.task).map((s) => [s.key, s]));
  return {
    ...own,
    code: changed.code,
    revision: changed.revision,
    remindAfter: changed.remindAfter,
    substitutes: changed.substitutes,
    steps: changed.steps.map((s) => jobs.get(s.key) ?? { ...s, task: undefined, fields: undefined }),
  };
}

/** What is wrong with the path of a form in code, beyond what every form is checked for. */
export function codedProblems(def: CaseFormDef): { at: string; error: string }[] {
  if (!isCodedForm(def.id)) return [];
  const out: { at: string; error: string }[] = [];
  const jobs = CODED_FORMS[def.id].steps.filter((s) => s.task).map((s) => s.key);
  const at = (key: string) => def.steps.findIndex((s) => s.key === key);
  if (jobs.some((k) => at(k) < 0)) return [{ at: 'path', error: 'مرحله‌های پرداخت و تسویه از مسیر برداشته نمی‌شوند.' }];
  if (jobs.some((k, i) => i > 0 && at(k) < at(jobs[i - 1]))) out.push({ at: 'path', error: 'ترتیب پرداخت، دریافت، گزارش و تسویه عوض نمی‌شود.' });
  if (jobs.length) {
    if (at('receipt') !== at('payment') + 1 || at('report') !== at('receipt') + 1) out.push({ at: 'path', error: 'بین پرداخت، دریافت و گزارش تسویه مرحلهٔ دیگری نمی‌آید.' });
    if (at('settle') !== def.steps.length - 1) out.push({ at: 'path', error: 'تسویهٔ نهایی آخرین مرحله است.' });
  }
  // Someone always approves: a request, and then the costs of a trip, never go through on their own.
  const sure = (s: CaseStepDef) => !s.task && !s.when && !s.optional;
  const first = jobs.length ? def.steps.slice(0, at(jobs[0])) : def.steps;
  if (!first.some(sure)) out.push({ at: 'path', error: 'دست‌کم یک مرحلهٔ تأیید باید برای همهٔ درخواست‌ها باشد (بی‌شرط و همیشگی).' });
  if (jobs.length && !def.steps.slice(at('report'), at('settle')).some(sure)) out.push({ at: 'path', error: 'هزینه‌های مأموریت دست‌کم یک تأیید بی‌شرط و همیشگی می‌خواهد.' });
  for (const s of def.steps) {
    if (s.task) continue;
    if (s.sets && (s.parts || s.everyone)) out.push({ at: `step:${s.key}`, error: `مرحله‌ای که مبلغ یا رده را تعیین می‌کند با یک نفر است.` });
    if (isSettlement(def, s.key) && s.decisions.includes('reject')) out.push({ at: `step:${s.key}`, error: 'گزارش تسویه رد نمی‌شود؛ فقط تأیید می‌شود یا برمی‌گردد.' });
  }
  return out;
}

/** What a step of this form may settle besides its approval, in the builder's words. */
export const setsLabel = (id: string): { sets: 'amount' | 'grade'; label: string } | null =>
  id === 'staffing' ? { sets: 'grade', label: 'ردهٔ قطعی را هم تعیین می‌کند' } : id === 'advance' || id === 'mission' ? { sets: 'amount', label: 'مبلغ را هم می‌تواند عوض کند' } : null;

