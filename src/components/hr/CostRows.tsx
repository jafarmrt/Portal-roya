import React, { useId } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { inputClass, labelClass, secondaryButtonClass } from '../common/Modal';
import { MISSION_COST_PRESETS, MISSION_COSTS_MAX, type MissionCost, SHORT_MAX } from '../../../shared/hrServices';
import { AmountInput } from './parts';

export const emptyCost = (title = ''): MissionCost => ({ title, basis: '', amount: 0, note: '' });

/** The lines worth sending: a title and something in them. */
export const filledCosts = (costs: MissionCost[]) =>
  costs.filter((c) => c.title.trim() && (c.amount > 0 || c.basis.trim() || c.note.trim())).map((c) => ({ ...c, title: c.title.trim(), basis: c.basis.trim(), note: c.note.trim() }));

/**
 * F-HR-009's cost lines («شرح هزینه، مرجع برآورد، مبلغ، توضیحات»): the estimate before the trip, and the real
 * costs with their vouchers after it.
 */
export const CostRows: React.FC<{
  costs: MissionCost[];
  onChange: (costs: MissionCost[]) => void;
  basisLabel: string;
  basisPlaceholder: string;
}> = ({ costs, onChange, basisLabel, basisPlaceholder }) => {
  const id = useId();
  const setCost = (i: number, next: Partial<MissionCost>) => onChange(costs.map((c, j) => (j === i ? { ...c, ...next } : c)));
  const unusedPresets = MISSION_COST_PRESETS.filter((p) => !costs.some((c) => c.title === p));
  return (
    <>
      <ul className="space-y-3">
        {costs.map((c, i) => (
          <li key={i} className="p-3 rounded-2xl border border-line space-y-2 bg-white">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label htmlFor={`${id}-ct${i}`} className={labelClass}>
                  شرح هزینه
                </label>
                <input id={`${id}-ct${i}`} list={`${id}-presets`} value={c.title} maxLength={SHORT_MAX} onChange={(e) => setCost(i, { title: e.target.value })} className={inputClass} />
              </div>
              <div>
                <label htmlFor={`${id}-cb${i}`} className={labelClass}>
                  {basisLabel}
                </label>
                <input id={`${id}-cb${i}`} value={c.basis} maxLength={SHORT_MAX} placeholder={basisPlaceholder} onChange={(e) => setCost(i, { basis: e.target.value })} className={inputClass} />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-start">
              <AmountInput id={`${id}-ca${i}`} label="مبلغ" value={c.amount} onChange={(v) => setCost(i, { amount: v })} compact />
              <div>
                <label htmlFor={`${id}-cn${i}`} className={labelClass}>
                  توضیح (اختیاری)
                </label>
                <input id={`${id}-cn${i}`} value={c.note} maxLength={SHORT_MAX} onChange={(e) => setCost(i, { note: e.target.value })} className={inputClass} />
              </div>
            </div>
            <button type="button" onClick={() => onChange(costs.filter((_, j) => j !== i))} className="flex items-center gap-1 text-xs font-bold text-danger-800 hover:underline">
              <Trash2 className="w-3.5 h-3.5" /> حذف این هزینه
            </button>
          </li>
        ))}
      </ul>
      <datalist id={`${id}-presets`}>
        {MISSION_COST_PRESETS.map((p) => (
          <option key={p} value={p} />
        ))}
      </datalist>
      {costs.length < MISSION_COSTS_MAX && (
        <div className="flex flex-wrap gap-2">
          {unusedPresets.map((p) => (
            <button key={p} type="button" onClick={() => onChange([...costs, emptyCost(p)])} className={secondaryButtonClass}>
              <Plus className="w-3.5 h-3.5" /> {p}
            </button>
          ))}
          <button type="button" onClick={() => onChange([...costs, emptyCost()])} className={secondaryButtonClass}>
            <Plus className="w-3.5 h-3.5" /> هزینهٔ دیگر
          </button>
        </div>
      )}
    </>
  );
};
