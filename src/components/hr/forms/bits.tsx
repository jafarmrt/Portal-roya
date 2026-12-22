import React from 'react';
import { AlignRight, Banknote, Building2, Calendar, CalendarRange, Hash, List, Paperclip, Star, Table, ToggleRight, Type, User } from 'lucide-react';
import { inputClass, labelClass } from '../../common/Modal';
import { toPersianDigits } from '../../../lib/jalali';
import type { CaseCondition, CaseField, CaseFieldType } from '../../../../shared/hrCases';
import { formatRial } from '../../../../shared/hrServices';
import { conditionKind } from '../../../../shared/processForms';
import { AmountInput } from '../parts';

export const FIELD_ICONS: Record<CaseFieldType, React.FC<{ className?: string }>> = {
  text: Type,
  textarea: AlignRight,
  rial: Banknote,
  int: Hash,
  score: Star,
  date: Calendar,
  month: CalendarRange,
  select: List,
  bool: ToggleRight,
  person: User,
  department: Building2,
  rows: Table,
  file: Paperclip,
};

export const Check: React.FC<{ checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; children: React.ReactNode }> = ({ checked, onChange, disabled, children }) => (
  <label className="flex items-center gap-2 text-xs font-bold text-ink-soft cursor-pointer">
    <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="w-4 h-4 accent-red-600" />
    {children}
  </label>
);

export const Labeled: React.FC<{ label: string; htmlFor: string; hint?: string; className?: string; children: React.ReactNode }> = ({ label, htmlFor, hint, className, children }) => (
  <div className={className}>
    <label htmlFor={htmlFor} className={labelClass}>
      {label}
    </label>
    {children}
    {hint && <p className="mt-1 text-[12px] text-muted">{hint}</p>}
  </div>
);

/** What is still wrong here, in a line each. */
export const Problems: React.FC<{ list: string[] }> = ({ list }) =>
  list.length === 0 ? null : (
    <ul className="space-y-0.5 text-xs font-bold text-amber-800">
      {[...new Set(list)].map((p) => (
        <li key={p}>{p}</li>
      ))}
    </ul>
  );

/** «جمع هزینه‌ها» for a table with a total, the field's own title otherwise. */
const conditionLabel = (f: CaseField) => (f.type === 'rows' ? `جمع ${f.label}` : f.label);

/** «اگر «جمع هزینه‌ها» بیشتر از ۵۰٬۰۰۰٬۰۰۰ ریال باشد». */
export function conditionText(cond: CaseCondition, fields: CaseField[]): string {
  const f = fields.find((x) => x.key === cond.field);
  if (!f) return 'شرط ناقص است';
  if (conditionKind(f) === 'number') {
    const money = f.type === 'rial' || f.columns?.find((c) => c.key === f.sum)?.type === 'rial';
    const value = money ? `${formatRial(Number(cond.value))} ریال` : toPersianDigits(Number(cond.value));
    return `فقط اگر «${conditionLabel(f)}» ${cond.op === 'gt' ? 'بیشتر' : 'کمتر'} از ${value} باشد`;
  }
  const answer = typeof cond.value === 'boolean' ? (cond.value ? 'بله' : 'خیر') : cond.value;
  return `فقط اگر پاسخ «${f.label}» «${answer}» ${cond.op === 'is' ? 'باشد' : 'نباشد'}`;
}

/** Chooses one condition, or none. */
export const ConditionEditor: React.FC<{ id: string; label: string; none: string; value: CaseCondition | undefined; fields: CaseField[]; onChange: (v: CaseCondition | undefined) => void }> = ({
  id,
  label,
  none,
  value,
  fields,
  onChange,
}) => {
  const usable = fields.filter((f) => conditionKind(f));
  const field = fields.find((f) => f.key === value?.field);
  const kind = field && conditionKind(field);
  const pick = (key: string) => {
    const f = usable.find((x) => x.key === key);
    if (!f) return onChange(undefined);
    onChange(conditionKind(f) === 'number' ? { field: key, op: 'gt', value: 0 } : { field: key, op: 'is', value: f.type === 'bool' ? true : (f.options?.[0] ?? '') });
  };
  const money = field && (field.type === 'rial' || field.columns?.find((c) => c.key === field.sum)?.type === 'rial');
  return (
    <div className="space-y-2">
      <Labeled label={label} htmlFor={id} hint={usable.length === 0 ? 'برای شرط، یک فیلد مبلغ، عدد، انتخاب، بله/خیر یا جدولِ دارای جمع لازم است.' : undefined}>
        <select id={id} value={value?.field ?? ''} onChange={(e) => pick(e.target.value)} className={inputClass}>
          <option value="">{none}</option>
          {value && !field && <option value={value.field}>فیلد حذف‌شده</option>}
          {usable.map((f) => (
            <option key={f.key} value={f.key}>
              فقط اگر «{conditionLabel(f)}»…
            </option>
          ))}
        </select>
      </Labeled>
      {value && field && kind && (
        <div className="grid grid-cols-[auto_1fr] gap-2 items-start">
          <select aria-label="مقایسه" value={value.op} onChange={(e) => onChange({ ...value, op: e.target.value as CaseCondition['op'] })} className={inputClass}>
            {(kind === 'number' ? (['gt', 'lt'] as const) : (['is', 'not'] as const)).map((op) => (
              <option key={op} value={op}>
                {{ gt: 'بیشتر از', lt: 'کمتر از', is: 'این باشد:', not: 'این نباشد:' }[op]}
              </option>
            ))}
          </select>
          {kind === 'number' ? (
            money ? (
              <AmountInput id={`${id}-value`} label="حد" value={Number(value.value) || 0} onChange={(v) => onChange({ ...value, value: v })} />
            ) : (
              <input type="number" min={0} aria-label="حد" value={Number(value.value)} onChange={(e) => onChange({ ...value, value: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} className={inputClass} />
            )
          ) : (
            <select
              aria-label="پاسخ"
              value={String(value.value)}
              onChange={(e) => onChange({ ...value, value: field.type === 'bool' ? e.target.value === 'true' : e.target.value })}
              className={inputClass}
            >
              {(field.type === 'bool' ? ['true', 'false'] : (field.options ?? [])).map((o) => (
                <option key={o} value={o}>
                  {field.type === 'bool' ? (o === 'true' ? 'بله' : 'خیر') : o}
                </option>
              ))}
            </select>
          )}
        </div>
      )}
    </div>
  );
};
