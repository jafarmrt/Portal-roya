import React, { useId, useState } from 'react';
import { ChevronDown, Plus, Trash2 } from 'lucide-react';
import { inputClass, labelClass } from '../common/Modal';
import { ITEM_DETAILS_MAX, ITEM_TITLE_MAX, ITEMS_MAX, type Phase, PHASES, type Responsible, RESPONSIBLES, type TemplateItem } from '../../../shared/onboarding';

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
