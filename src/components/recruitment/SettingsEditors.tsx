import React, { useId, useState } from 'react';
import { ChevronDown, Plus, Trash2 } from 'lucide-react';
import { SearchableSelect } from '../common/SearchableSelect';
import { inputClass, labelClass, secondaryButtonClass } from '../common/Modal';
import { DEPUTY_TITLE_MAX, type Deputyship } from '../../../shared/recruitment';
import { COMMITTEE_MEMBERS_MAX, type Committee } from '../../../shared/hiring';
import { ITEM_DETAILS_MAX, ITEM_TITLE_MAX, ITEMS_MAX, type Phase, PHASES, type Responsible, RESPONSIBLES, type TemplateItem } from '../../../shared/onboarding';
import { PeoplePicker, useAccountHolders } from './parts';

// The editors of the settings recruitment shares with the rest of the organisation, as «مرکز تنظیمات» shows them.

export const newDeputyship = (): Deputyship => ({ id: `dep-${Date.now().toString(36)}`, title: '', personId: null, departments: [] });

/** One deputyship: its name, its deputy and the units under it (a unit is under one deputyship at most). */
export const DeputyEditor: React.FC<{
  deputy: Deputyship;
  departments: string[];
  takenElsewhere: Map<string, string>;
  disabled: boolean;
  onChange: (d: Deputyship) => void;
  onRemove: () => void;
}> = ({ deputy, departments, takenElsewhere, disabled, onChange, onRemove }) => {
  const id = useId();
  const people = useAccountHolders();
  return (
    <div className="p-4 rounded-2xl border border-line bg-white space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor={`${id}-title`} className={labelClass}>نام معاونت</label>
          <input id={`${id}-title`} value={deputy.title} onChange={(e) => onChange({ ...deputy, title: e.target.value })} maxLength={DEPUTY_TITLE_MAX} className={inputClass} disabled={disabled} />
        </div>
        <div>
          <label htmlFor={`${id}-person`} className={labelClass}>معاون</label>
          <SearchableSelect id={`${id}-person`} value={deputy.personId ?? ''} onChange={(e) => onChange({ ...deputy, personId: e.target.value || null })} className={inputClass} disabled={disabled}>
            <option value="">تعیین نشده (این مرحله رد می‌شود)</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.firstName} {p.lastName} ({p.position || p.department})
              </option>
            ))}
          </SearchableSelect>
        </div>
      </div>
      <fieldset>
        <legend className={labelClass}>واحدهای زیر نظر این معاونت</legend>
        <div className="flex flex-wrap gap-2">
          {departments.map((d) => {
            const other = takenElsewhere.get(d);
            const checked = deputy.departments.includes(d);
            return (
              <label
                key={d}
                title={other ? `زیر «${other}» است` : undefined}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs cursor-pointer ${checked ? 'border-red-600 bg-brand-soft font-bold' : 'border-line-strong'} ${other ? 'opacity-50 cursor-not-allowed' : ''}`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={disabled || Boolean(other)}
                  onChange={(e) => onChange({ ...deputy, departments: e.target.checked ? [...deputy.departments, d] : deputy.departments.filter((x) => x !== d) })}
                  className="accent-red-700"
                />
                {d}
              </label>
            );
          })}
        </div>
      </fieldset>
      {!disabled && (
        <button type="button" onClick={onRemove} className={`${secondaryButtonClass} text-danger-800`}>
          <Trash2 className="w-4 h-4" /> حذف این معاونت
        </button>
      )}
    </div>
  );
};

/** The onboarding template (F-HR-033): the items every new plan starts from. */
export const TemplateEditor: React.FC<{ value: TemplateItem[]; disabled: boolean; onChange: (v: TemplateItem[]) => void }> = ({ value, disabled, onChange }) => {
  const id = useId();
  // Thirty-odd items open at once would be a page of nothing but boxes, so one is edited at a time.
  const [open, setOpen] = useState<number | null>(null);
  const set = (i: number, next: Partial<TemplateItem>) => onChange(value.map((t, j) => (j === i ? { ...t, ...next } : t)));
  return (
    <div className="space-y-2">
      <ul className="space-y-1.5">
        {value.map((t, i) => (
          <li key={i} className="rounded-xl border border-line">
            <button type="button" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)} className="w-full flex items-center gap-2 px-3 py-2 text-right text-xs hover:bg-surface rounded-xl">
              <span className="flex-1 min-w-0">
                <span className="font-bold text-ink">{t.title || 'آیتم بی‌عنوان'}</span>
                <span className="text-muted">
                  {' · '}
                  {PHASES.find((p) => p.id === t.phase)?.label} · {RESPONSIBLES.find((r) => r.id === t.responsible)?.label}
                  {t.gradeOneOnly && ' · فقط ردهٔ ۱'}
                </span>
              </span>
              <ChevronDown className={`w-4 h-4 text-muted shrink-0 transition-transform ${open === i ? 'rotate-180' : ''}`} />
            </button>
            {open === i && (
            <div className="p-3 pt-1 grid sm:grid-cols-6 gap-2">
            <div className="sm:col-span-3">
              <label htmlFor={`${id}-t${i}`} className={labelClass}>عنوان</label>
              <input id={`${id}-t${i}`} value={t.title} maxLength={ITEM_TITLE_MAX} onChange={(e) => set(i, { title: e.target.value })} disabled={disabled} className={inputClass} />
            </div>
            <div>
              <label htmlFor={`${id}-p${i}`} className={labelClass}>زمان</label>
              <select id={`${id}-p${i}`} value={t.phase} onChange={(e) => set(i, { phase: e.target.value as Phase })} disabled={disabled} className={inputClass}>
                {PHASES.map((p) => (
                  <option key={p.id} value={p.id}>{p.label}</option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor={`${id}-r${i}`} className={labelClass}>متولی</label>
              <select id={`${id}-r${i}`} value={t.responsible} onChange={(e) => set(i, { responsible: e.target.value as Responsible })} disabled={disabled} className={inputClass}>
                {RESPONSIBLES.map((r) => (
                  <option key={r.id} value={r.id}>{r.label}</option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-4">
              <label htmlFor={`${id}-d${i}`} className={labelClass}>شرح</label>
              <input id={`${id}-d${i}`} value={t.details} maxLength={ITEM_DETAILS_MAX} onChange={(e) => set(i, { details: e.target.value })} disabled={disabled} className={inputClass} />
            </div>
            <label className="sm:col-span-1 flex items-center gap-1.5 text-xs self-end pb-2">
              <input type="checkbox" checked={Boolean(t.gradeOneOnly)} onChange={(e) => set(i, { gradeOneOnly: e.target.checked })} disabled={disabled} /> فقط ردهٔ ۱
            </label>
            {!disabled && (
              <button type="button" onClick={() => { setOpen(null); onChange(value.filter((_, j) => j !== i)); }} aria-label={`حذف ${t.title}`} className="sm:col-span-1 self-end pb-2 flex items-center gap-1 text-xs font-bold text-danger-800 hover:underline">
                <Trash2 className="w-3.5 h-3.5" /> حذف
              </button>
            )}
            </div>
            )}
          </li>
        ))}
      </ul>
      {!disabled && value.length < ITEMS_MAX && (
        <div className="flex gap-3">
          <button type="button" onClick={() => { setOpen(value.length); onChange([...value, { title: '', details: '', phase: 'W1', responsible: 'hr' }]); }} className="flex items-center gap-1 text-sm font-bold text-brand-strong hover:underline">
            <Plus className="w-4 h-4" /> افزودن آیتم
          </button>
        </div>
      )}
    </div>
  );
};

/** A committee: its chair (who approves the minutes), its secretary (who writes them) and members. */
export const CommitteeEditor: React.FC<{ label: string; value: Committee; disabled: boolean; onChange: (c: Committee) => void }> = ({ label, value, disabled, onChange }) => {
  const id = useId();
  const people = useAccountHolders();
  const select = (key: 'chairId' | 'secretaryId', title: string) => (
    <div>
      <label htmlFor={`${id}-${key}`} className={labelClass}>{title}</label>
      <SearchableSelect id={`${id}-${key}`} value={value[key] ?? ''} onChange={(e) => onChange({ ...value, [key]: e.target.value || null })} className={inputClass} disabled={disabled}>
        <option value="">تعیین نشده</option>
        {people.map((p) => (
          <option key={p.id} value={p.id}>
            {p.firstName} {p.lastName} ({p.position || p.department})
          </option>
        ))}
      </SearchableSelect>
    </div>
  );
  return (
    <div className="p-4 rounded-2xl border border-line bg-white space-y-3">
      <h3 className="text-sm font-black text-ink">{label}</h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {select('chairId', 'رئیس (تأیید صورتجلسه)')}
        {select('secretaryId', 'دبیر (نوشتن صورتجلسه)')}
      </div>
      <div>
        <span className={labelClass}>اعضا</span>
        <PeoplePicker value={value.memberIds} onChange={(memberIds) => onChange({ ...value, memberIds })} max={COMMITTEE_MEMBERS_MAX} label={`اعضای ${label}`} disabled={disabled} />
      </div>
    </div>
  );
};
