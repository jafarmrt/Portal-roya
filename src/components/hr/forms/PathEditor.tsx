import React, { useId, useState } from 'react';
import { ArrowDown, ArrowUp, ClipboardCheck, Columns3, GitBranch, GripVertical, Lock, Pencil, Plus, Trash2, X } from 'lucide-react';
import { inputClass, labelClass, secondaryButtonClass } from '../../common/Modal';
import { toPersianDigits } from '../../../lib/jalali';
import { isCodedForm, setsLabel } from '../../../../shared/codedForms';
import { type CaseDecision, type CaseFormDef, type CaseStepDef, type CaseWho, formFields, groupFields, isExecution, withExecution } from '../../../../shared/hrCases';
import { type FormProblem, type PathRole, newKey, newStep, PARTS_MAX, STEPS_MAX, whoChoices, whoLabel } from '../../../../shared/processForms';
import { Check, ConditionEditor, conditionText, Labeled, Problems } from './bits';
import { FieldsEditor } from './FieldsEditor';

const iconButton = 'p-1.5 rounded-lg text-muted hover:text-ink hover:bg-surface disabled:opacity-30';
const DECISIONS: Record<CaseDecision, string> = { approve: 'تأیید', return: 'برگشت', reject: 'رد' };

/** Who signs: one role, or several of which any one is enough. */
const WhoPicker: React.FC<{ id: string; label: string; value: CaseWho[]; def: CaseFormDef; roles: PathRole[]; onChange: (v: CaseWho[]) => void }> = ({ id, label, value, def, roles, onChange }) => {
  const fields = formFields(def);
  const choices = whoChoices(def, roles).filter((w) => !value.includes(w));
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {value.map((w) => (
            <li key={w} className="flex items-center gap-1 pl-1 pr-2.5 py-1 rounded-full bg-brand-soft text-brand-strong text-xs font-bold">
              {whoLabel(w, fields, roles)}
              <button type="button" onClick={() => onChange(value.filter((x) => x !== w))} aria-label={`برداشتن ${whoLabel(w, fields, roles)}`} className="p-0.5 rounded-full hover:bg-white/60">
                <X className="w-3.5 h-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <select id={id} value="" onChange={(e) => e.target.value && onChange([...value, e.target.value as CaseWho])} className={inputClass}>
        <option value="">{value.length ? 'افزودن فرد دیگر…' : 'انتخاب کنید…'}</option>
        {choices.map((w) => (
          <option key={w} value={w}>
            {whoLabel(w, fields, roles)}
          </option>
        ))}
      </select>
    </div>
  );
};

const StepForm: React.FC<{ step: CaseStepDef; def: CaseFormDef; roles: PathRole[]; problems: (at: string) => string[]; onChange: (s: CaseStepDef) => void }> = ({ step: s, def, roles, problems, onChange }) => {
  const id = useId();
  const set = (part: Partial<CaseStepDef>) => onChange({ ...s, ...part });
  const coded = isCodedForm(def.id);
  // «اجرا» is done by one person, who only says it is done.
  const run = isExecution(s);
  const dates = formFields(def).filter((f) => f.type === 'date' && f.required);
  const settles = setsLabel(def.id);
  // How many of the CEO and the deputy sign is a setting of recruitment.
  const ruledElsewhere = def.id === 'staffing' && s.key === 'final';
  const setDecision = (d: CaseDecision, on: boolean) => set({ decisions: (['approve', 'reject', 'return'] as const).filter((x) => (x === d ? on : s.decisions.includes(x))) });
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Labeled label="نام مرحله" htmlFor={`${id}-label`}>
          <input id={`${id}-label`} value={s.label} maxLength={200} onChange={(e) => set({ label: e.target.value })} className={inputClass} />
        </Labeled>
        <Labeled label={run ? 'مسئول اجرا در یک یا دو کلمه' : 'امضاکننده در یک یا دو کلمه'} htmlFor={`${id}-signer`}>
          <input id={`${id}-signer`} value={s.signer} maxLength={100} placeholder="مثلاً مدیر مالی" onChange={(e) => set({ signer: e.target.value })} className={inputClass} />
        </Labeled>
      </div>
      {s.parts ? (
        <div className="space-y-2">
          <span className={labelClass}>امضاها، به هر ترتیب</span>
          <ul className="space-y-2">
            {s.parts.map((p, i) => (
              <li key={p.key} className="p-3 rounded-xl border border-line bg-white space-y-2">
                <div className="flex items-center gap-2">
                  <input aria-label={`نام امضای ${toPersianDigits(i + 1)}`} placeholder="نام امضا، مثلاً انبار" value={p.label} maxLength={100} onChange={(e) => set({ parts: s.parts!.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} className={inputClass} />
                  <button type="button" className={iconButton} disabled={s.parts!.length <= 2} onClick={() => set({ parts: s.parts!.filter((_, j) => j !== i) })} aria-label={`حذف امضای «${p.label}»`}>
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <WhoPicker id={`${id}-p${i}`} label="با چه کسی؟" value={p.who} def={def} roles={roles} onChange={(who) => set({ parts: s.parts!.map((x, j) => (j === i ? { ...x, who } : x)) })} />
              </li>
            ))}
          </ul>
          {s.parts.length < PARTS_MAX && (
            <button type="button" onClick={() => set({ parts: [...s.parts!, { key: newKey('p'), label: '', who: [] }] })} className={secondaryButtonClass}>
              <Plus className="w-4 h-4" /> امضا
            </button>
          )}
        </div>
      ) : (
        <>
          <WhoPicker id={`${id}-who`} label="با چه کسی است؟" value={s.who} def={def} roles={roles} onChange={(who) => set({ who, signer: s.signer || (who[0] ? whoLabel(who[0], formFields(def), roles).slice(0, 100) : '') })} />
          {run ? null : ruledElsewhere ? (
            <p className="text-xs text-muted">اینکه تأیید یکی کافی است یا همه باید امضا کنند، در «مرکز تنظیمات» تعیین می‌شود.</p>
          ) : (
            <Labeled label="اگر این نقش چند نفر دارد" htmlFor={`${id}-every`}>
              <select id={`${id}-every`} value={s.everyone ? 'all' : 'one'} disabled={Boolean(s.fields || s.sets)} onChange={(e) => set({ everyone: e.target.value === 'all' || undefined })} className={inputClass}>
                <option value="one">تأیید یکی کافی است</option>
                <option value="all">همه باید امضا کنند</option>
              </select>
            </Labeled>
          )}
          {settles && !s.everyone && !ruledElsewhere && (
            <Check checked={s.sets === settles.sets} onChange={(v) => set({ sets: v ? settles.sets : undefined })}>
              {settles.label}
            </Check>
          )}
        </>
      )}
      {run ? (
        <Labeled label="از چه روزی منتظر او باشد؟" htmlFor={`${id}-from`}>
          <select id={`${id}-from`} value={s.from ?? ''} onChange={(e) => set({ from: e.target.value || undefined })} className={inputClass}>
            <option value="">بلافاصله پس از آخرین تأیید</option>
            {dates.map((f) => (
              <option key={f.key} value={f.key}>
                از روز «{f.label}»
              </option>
            ))}
          </select>
        </Labeled>
      ) : (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <span className="text-xs font-bold text-muted">به‌جز تأیید، می‌تواند:</span>
          <Check checked={s.decisions.includes('return')} onChange={(v) => setDecision('return', v)}>
            برای اصلاح برگرداند
          </Check>
          <Check checked={s.decisions.includes('reject')} onChange={(v) => setDecision('reject', v)}>
            رد کند
          </Check>
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Labeled label={run ? 'نوشتهٔ دکمه (اختیاری)' : 'نوشتهٔ دکمهٔ تأیید (اختیاری)'} htmlFor={`${id}-approve`}>
          <input id={`${id}-approve`} value={s.approveLabel ?? ''} maxLength={60} placeholder={run ? 'انجام شد' : 'تأیید'} onChange={(e) => set({ approveLabel: e.target.value || undefined })} className={inputClass} />
        </Labeled>
        <Labeled label={run ? 'چه کاری باید انجام شود؟ (اختیاری)' : 'راهنما برای امضاکننده (اختیاری)'} htmlFor={`${id}-hint`}>
          <input id={`${id}-hint`} value={s.hint ?? ''} maxLength={600} onChange={(e) => set({ hint: e.target.value || undefined })} className={inputClass} />
        </Labeled>
      </div>
      <ConditionEditor id={`${id}-when`} label="این مرحله برای کدام درخواست‌هاست؟" none="همهٔ درخواست‌ها" value={s.when} fields={formFields(def)} onChange={(when) => set({ when })} />
      {!s.parts && (
        <Check checked={Boolean(s.optional)} onChange={(v) => set({ optional: v || undefined })}>
          اگر کسی این نقش را نداشت، از این مرحله بگذرد
        </Check>
      )}
      {!coded && !s.parts && !s.everyone && (
        <div className="space-y-2">
          <Check checked={Boolean(s.fields)} onChange={(v) => set({ fields: v ? [{ fields: [] }] : undefined })}>
            {run ? 'هنگام ثبت، چیزی هم پر می‌کند (مثلاً شمارهٔ حکم)' : 'امضاکننده چیزی هم پر می‌کند (مثلاً شمارهٔ سند)'}
          </Check>
          {s.fields && <FieldsEditor nested groups={s.fields} onChange={(fields) => set({ fields })} problems={(key) => problems(`step:${s.key}/field:${key}`)} />}
        </div>
      )}
    </div>
  );
};

/** The approval path: each step reads as a sentence and opens to be changed. */
export const PathEditor: React.FC<{ def: CaseFormDef; roles: PathRole[]; problems: FormProblem[]; onChange: (part: Pick<CaseFormDef, 'steps'> & Partial<CaseFormDef>) => void }> = ({ def, roles, problems, onChange: change }) => {
  const [open, setOpen] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const { steps } = def;
  const onChange = (next: CaseStepDef[]) => change({ steps: next });
  const coded = isCodedForm(def.id);
  const fields = formFields(def);
  const at = (place: string) => problems.filter((p) => p.at === place).map((p) => p.error);
  const put = (key: string, to: number) => {
    const next = steps.filter((s) => s.key !== key);
    next.splice(to, 0, steps.find((s) => s.key === key)!);
    onChange(next);
  };
  const add = (step: CaseStepDef) => {
    // An approval comes before «اجرا».
    const at = steps.findIndex(isExecution);
    onChange(at < 0 ? [...steps, step] : [...steps.slice(0, at), step, ...steps.slice(at)]);
    setOpen(step.key);
  };
  const addExecution = () => {
    const next = withExecution(def);
    change({ steps: next.steps, doneText: next.doneText });
    setOpen(next.steps.at(-1)!.key);
  };
  return (
    <div className="space-y-3">
      <Problems list={at('path')} />
      <ol className="space-y-3">
        {steps.map((s, i) => {
          // A job of the portal itself (a payment, the trip's report): it stays where it is.
          const run = isExecution(s);
          const job = Boolean(s.task) && !run;
          const isOpen = open === s.key && !job;
          const who = s.parts ? s.parts.map((p) => p.label || 'بی‌نام').join('، ') : s.who.map((w) => whoLabel(w, fields, roles)).join(' یا ') || 'هنوز تعیین نشده';
          const nested = problems.filter((p) => p.at.startsWith(`step:${s.key}/`)).length > 0 && !isOpen ? ['یکی از فیلدهای این مرحله کامل نیست.'] : [];
          return (
            <li
              key={s.key}
              onDragOver={(e) => dragging && e.preventDefault()}
              onDrop={() => {
                if (dragging && dragging !== s.key) put(dragging, i);
                setDragging(null);
              }}
              className={`p-3 sm:p-4 rounded-2xl border space-y-3 ${isOpen ? 'border-red-600 bg-red-50/40' : 'border-line bg-white'} ${dragging === s.key ? 'opacity-50' : ''}`}
            >
              <div className="flex items-start gap-3">
                <span className="w-7 h-7 rounded-full bg-action text-white text-xs font-black grid place-items-center shrink-0">{toPersianDigits(i + 1)}</span>
                <button type="button" disabled={job} onClick={() => setOpen(isOpen ? null : s.key)} aria-expanded={isOpen} className="flex-1 min-w-0 text-right space-y-1">
                  <span className="block text-sm font-black text-ink">
                    {s.label || 'مرحلهٔ بی‌نام'}
                    {run && <span className="mr-2 px-2 py-0.5 rounded-full bg-sky-100 text-sky-900 text-[11px]">اجرا</span>}
                  </span>
                  <span className="block text-xs text-ink-soft">
                    {who}
                    {s.parts ? ' (هم‌زمان)' : s.everyone ? ' (همه امضا کنند)' : ''} · {(['approve', 'return', 'reject'] as const).filter((d) => s.decisions.includes(d)).map((d) => (d === 'approve' && (s.approveLabel || (run && 'انجام شد'))) || DECISIONS[d]).join(' / ')}
                  </span>
                  {s.fields && <span className="block text-xs text-muted">پر می‌کند: {groupFields(s.fields).map((f) => f.label || 'بی‌نام').join('، ') || 'هنوز فیلدی ندارد'}</span>}
                  {s.when && (
                    <span className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-sky-50 text-sky-900 text-xs font-bold">
                      <GitBranch className="w-3.5 h-3.5 shrink-0" /> {s.when.field === 'balance' ? 'فقط اگر هزینه‌ها با مساعده برابر نباشد' : conditionText(s.when, fields)}
                    </span>
                  )}
                </button>
                {job ? (
                  <span className="flex items-center gap-1 text-xs text-muted shrink-0">
                    <Lock className="w-3.5 h-3.5" /> کار خود پرتال
                  </span>
                ) : (
                  <span className="flex items-center shrink-0">
                    <span draggable onDragStart={() => setDragging(s.key)} onDragEnd={() => setDragging(null)} className="hidden sm:block cursor-grab text-faint p-1" aria-hidden="true">
                      <GripVertical className="w-4 h-4" />
                    </span>
                    <button type="button" className={iconButton} disabled={i === 0} onClick={() => put(s.key, i - 1)} aria-label={`مرحلهٔ «${s.label}» بالاتر`}>
                      <ArrowUp className="w-4 h-4" />
                    </button>
                    <button type="button" className={iconButton} disabled={i === steps.length - 1} onClick={() => put(s.key, i + 1)} aria-label={`مرحلهٔ «${s.label}» پایین‌تر`}>
                      <ArrowDown className="w-4 h-4" />
                    </button>
                    {isOpen ? (
                      <button type="button" className={`${iconButton} hover:text-danger-700`} onClick={() => onChange(steps.filter((x) => x.key !== s.key))} aria-label={`حذف مرحلهٔ «${s.label}»`}>
                        <Trash2 className="w-4 h-4" />
                      </button>
                    ) : (
                      <button type="button" className={iconButton} onClick={() => setOpen(s.key)} aria-label={`ویرایش مرحلهٔ «${s.label}»`}>
                        <Pencil className="w-4 h-4" />
                      </button>
                    )}
                  </span>
                )}
              </div>
              <Problems list={[...at(`step:${s.key}`), ...nested]} />
              {isOpen && <StepForm step={s} def={def} roles={roles} problems={at} onChange={(next) => onChange(steps.map((x) => (x.key === s.key ? next : x)))} />}
            </li>
          );
        })}
      </ol>
      {steps.length < STEPS_MAX && (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => add({ ...newStep(), who: [] })} className={secondaryButtonClass}>
            <Plus className="w-4 h-4" /> مرحله
          </button>
          <button
            type="button"
            onClick={() => add({ ...newStep(), who: [], decisions: ['approve'], parts: [{ key: newKey('p'), label: '', who: [] }, { key: newKey('p'), label: '', who: [] }] })}
            className={secondaryButtonClass}
          >
            <Columns3 className="w-4 h-4" /> چند امضای هم‌زمان
          </button>
          {!coded && !steps.some(isExecution) && (
            <button type="button" onClick={addExecution} className={secondaryButtonClass}>
              <ClipboardCheck className="w-4 h-4" /> اجرا پس از تأیید
            </button>
          )}
        </div>
      )}
      {steps.some(isExecution) && <p className="text-xs text-muted">مرحلهٔ «اجرا» امضا نیست: پس از آخرین تأیید در «منتظر من» مسئولش می‌ماند تا انجامش را ثبت کند، و بعد به فرستنده خبر می‌رود.</p>}
      <p className="text-xs text-muted">اگر فرستنده خودش امضاکنندهٔ یک مرحله باشد، ارسال او همان امضاست و درخواست به مرحلهٔ بعد می‌رود{coded ? '.' : '؛ مگر مرحله‌ای که فیلد دارد.'}</p>
    </div>
  );
};
