import React, { useId, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { inputClass, labelClass, secondaryButtonClass } from '../common/Modal';
import { toPersianDigits } from '../../lib/jalali';
import { INSURANCE_PLANS_MAX, INSURANCE_TEXT_MAX } from '../../../shared/hrInsurance';

/** The supplementary insurance's plans colleagues pick from («طرح انتخابی» of F-HR-032). */
export const InsurancePlansEditor: React.FC<{ plans: string[]; onChange: (plans: string[]) => void; readOnly: boolean }> = ({ plans, onChange, readOnly }) => {
  const id = useId();
  const [draft, setDraft] = useState('');
  const add = () => {
    const plan = draft.trim();
    if (!plan || plans.includes(plan) || plans.length >= INSURANCE_PLANS_MAX) return;
    onChange([...plans, plan]);
    setDraft('');
  };
  return (
    <div className="space-y-2">
      {plans.length > 0 ? (
        <ul className="flex flex-wrap gap-2" aria-label="طرح‌های بیمهٔ تکمیلی">
          {plans.map((p) => (
            <li key={p} className="flex items-center gap-1 pl-1.5 pr-3 py-1 rounded-full bg-surface-strong text-sm font-bold text-ink">
              {p}
              {!readOnly && (
                <button type="button" onClick={() => onChange(plans.filter((x) => x !== p))} aria-label={`برداشتن ${p}`} className="p-0.5 rounded-full hover:bg-white/60">
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted">طرحی تعیین نشده است؛ همکاران نام طرح را خودشان می‌نویسند.</p>
      )}
      {!readOnly && plans.length < INSURANCE_PLANS_MAX && (
        <div className="flex flex-wrap items-end gap-2">
          <div className="flex-1 min-w-48">
            <label htmlFor={`${id}-plan`} className={labelClass}>
              طرح تازه (حداکثر {toPersianDigits(INSURANCE_PLANS_MAX)})
            </label>
            <input
              id={`${id}-plan`}
              value={draft}
              maxLength={INSURANCE_TEXT_MAX}
              placeholder="مثلاً طرح ۲ (پایه)"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  add();
                }
              }}
              className={inputClass}
            />
          </div>
          <button type="button" onClick={add} disabled={!draft.trim()} className={secondaryButtonClass}>
            <Plus className="w-4 h-4" /> افزودن
          </button>
        </div>
      )}
    </div>
  );
};
