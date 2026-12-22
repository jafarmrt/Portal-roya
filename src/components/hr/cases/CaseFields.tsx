import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { usePortal } from '../../../context/PortalContext';
import { inputClass, labelClass, secondaryButtonClass } from '../../common/Modal';
import { JalaliDateInput } from '../../common/JalaliDateInput';
import { SearchableSelect } from '../../common/SearchableSelect';
import { toJalali, toLatinDigits, toPersianDigits } from '../../../lib/jalali';
import { CASE_ROWS_MAX, type CaseField, type CaseFieldGroup, type CaseRow, type CaseValues, fieldText, SCORE_MAX } from '../../../../shared/hrCases';
import { AmountInput, monthLabel, monthsFrom } from '../parts';

/** The months a month field offers: from two months back to a year and a half ahead. */
const monthChoices = () => {
  const now = toJalali(new Date(), 'jYYYY/jMM');
  const [y, m] = now.split('/').map(Number);
  const total = y * 12 + (m - 1) - 2;
  return monthsFrom(`${Math.floor(total / 12)}/${String((total % 12) + 1).padStart(2, '0')}`, 20);
};

export interface FieldOptions {
  /** The units a department field offers (by the field's key; all of the portal's otherwise). */
  departments: (field: CaseField) => string[];
}

const NumberInput: React.FC<{ id: string; value: unknown; onChange: (v: number | null) => void; max: number; narrow?: boolean }> = ({ id, value, onChange, max, narrow }) => (
  <input
    id={id}
    inputMode="numeric"
    dir="ltr"
    value={typeof value === 'number' ? toPersianDigits(value) : ''}
    placeholder={max === SCORE_MAX ? '۰ تا ۱۰' : '۰'}
    onChange={(e) => {
      const digits = toLatinDigits(e.target.value).replace(/\D/g, '');
      onChange(digits ? Math.min(Number(digits), max) : null);
    }}
    className={`${inputClass} text-left tabular-nums ${narrow ? 'sm:w-28' : ''}`}
  />
);

/** One field, as the form fills it in. */
const FieldInput: React.FC<{ id: string; field: CaseField; value: unknown; onChange: (v: unknown) => void; options: FieldOptions; label?: boolean }> = ({
  id,
  field: f,
  value,
  onChange,
  options,
  label = true,
}) => {
  const { employees } = usePortal();
  const caption = label ? (
    <label htmlFor={id} className={labelClass}>
      {f.label}
      {f.required && <span className="text-danger-700"> *</span>}
    </label>
  ) : null;
  const hint = f.hint ? <p className="mt-1 text-[12px] text-muted">{f.hint}</p> : null;
  let input: React.ReactNode;
  switch (f.type) {
    case 'rial':
      return <AmountInput id={id} label={f.label} value={typeof value === 'number' ? value : 0} onChange={(v) => onChange(v || null)} hint={f.hint} />;
    case 'textarea':
      input = <textarea id={id} rows={3} value={String(value ?? '')} maxLength={f.max ?? 1500} placeholder={f.placeholder} onChange={(e) => onChange(e.target.value)} className={inputClass} />;
      break;
    case 'int':
    case 'score':
      input = <NumberInput id={id} value={value} onChange={onChange} max={f.type === 'score' ? SCORE_MAX : (f.max ?? 100_000)} narrow={f.type === 'score'} />;
      break;
    case 'date':
      input = <JalaliDateInput id={id} value={String(value ?? '')} onChange={onChange} />;
      break;
    case 'month':
      input = (
        <select id={id} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} className={inputClass}>
          <option value="">انتخاب ماه…</option>
          {monthChoices().map((m) => (
            <option key={m} value={m}>
              {monthLabel(m)}
            </option>
          ))}
        </select>
      );
      break;
    case 'select':
      input = (
        <select id={id} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} className={inputClass}>
          <option value="">انتخاب کنید…</option>
          {(f.options ?? []).map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      );
      break;
    case 'department':
      input = (
        <select id={id} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} className={inputClass}>
          <option value="">انتخاب واحد…</option>
          {options.departments(f).map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
      );
      break;
    case 'person': {
      const people = employees.filter((e) => e.isActive).sort((a, b) => `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`, 'fa'));
      input = (
        <SearchableSelect id={id} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} className={inputClass}>
          <option value="">انتخاب همکار…</option>
          {people.map((e) => (
            <option key={e.id} value={e.id}>
              {e.firstName} {e.lastName} ({e.position || e.department})
            </option>
          ))}
        </SearchableSelect>
      );
      break;
    }
    case 'rows':
      return <RowsInput id={id} field={f} value={Array.isArray(value) ? (value as CaseRow[]) : []} onChange={onChange} options={options} />;
    default:
      input = <input id={id} value={String(value ?? '')} maxLength={f.max ?? 200} placeholder={f.placeholder} onChange={(e) => onChange(e.target.value)} className={inputClass} />;
  }
  return (
    <div>
      {caption}
      {input}
      {hint}
    </div>
  );
};

/** The rows of a table on the form (trainings asked for, files handed over): one card a row. */
const RowsInput: React.FC<{ id: string; field: CaseField; value: CaseRow[]; onChange: (v: CaseRow[]) => void; options: FieldOptions }> = ({ id, field: f, value, onChange, options }) => {
  const rows = value.length > 0 ? value : [{}];
  const max = f.maxRows ?? CASE_ROWS_MAX;
  const set = (i: number, key: string, v: unknown) => onChange(rows.map((r, j) => (j === i ? { ...r, [key]: v } : r)));
  return (
    <div id={id} className="space-y-2">
      <ol className="space-y-2">
        {rows.map((row, i) => (
          <li key={i} className="p-3 rounded-2xl border border-line bg-surface/60 space-y-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-black text-ink">ردیف {toPersianDigits(i + 1)}</span>
              <span className="flex-1" />
              {rows.length > 1 && (
                <button type="button" onClick={() => onChange(rows.filter((_, j) => j !== i))} aria-label={`حذف ردیف ${toPersianDigits(i + 1)}`} className="p-1.5 rounded-lg text-muted hover:text-danger-700 hover:bg-white">
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {(f.columns ?? []).map((c) => (
                <div key={c.key} className={c.type === 'textarea' || c.wide ? 'sm:col-span-2' : undefined}>
                  <FieldInput id={`${id}.${i}.${c.key}`} field={c} value={row[c.key]} onChange={(v) => set(i, c.key, v)} options={options} />
                </div>
              ))}
            </div>
          </li>
        ))}
      </ol>
      {rows.length < max && (
        <button type="button" onClick={() => onChange([...rows, {}])} className={secondaryButtonClass}>
          <Plus className="w-4 h-4" /> ردیف دیگر
        </button>
      )}
    </div>
  );
};

/** The groups of fields of a form, or of a step's signer, filled in. A field's id is `idPrefix-` and its path in valueProblems. */
export const CaseFieldsEditor: React.FC<{ idPrefix: string; groups: CaseFieldGroup[]; values: CaseValues; onChange: (values: CaseValues) => void; options: FieldOptions }> = ({
  idPrefix,
  groups,
  values,
  onChange,
  options,
}) => (
  <div className="space-y-5">
    {groups.map((g, gi) => (
      <section key={gi} className="space-y-3">
        {g.title && (
          <div>
            <h4 className="text-sm font-black text-ink">{g.title}</h4>
            {g.hint && <p className="text-xs text-muted">{g.hint}</p>}
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {g.fields.map((f) => (
            <div key={f.key} className={f.wide || f.type === 'rows' || f.type === 'textarea' ? 'sm:col-span-2' : undefined}>
              <FieldInput id={`${idPrefix}-${f.key}`} field={f} value={values[f.key]} onChange={(v) => onChange({ ...values, [f.key]: v })} options={options} />
            </div>
          ))}
        </div>
      </section>
    ))}
  </div>
);

const Item: React.FC<{ label: string; children: React.ReactNode; wide?: boolean }> = ({ label, children, wide }) => (
  <div className={wide ? 'sm:col-span-2' : undefined}>
    <dt className="text-xs font-bold text-muted">{label}</dt>
    <dd className="text-sm text-ink whitespace-pre-line">{children || <span className="text-faint">—</span>}</dd>
  </div>
);

/** The groups of fields as they were filled in, for reading. */
export const CaseFieldsView: React.FC<{ groups: CaseFieldGroup[]; values: CaseValues; names?: Record<string, string>; skip?: string[] }> = ({ groups, values, names = {}, skip = [] }) => (
  <div className="space-y-4">
    {groups.map((g, gi) => {
      const fields = g.fields.filter((f) => !skip.includes(f.key));
      if (fields.length === 0) return null;
      return (
        <section key={gi} className="space-y-2">
          {g.title && <h5 className="text-xs font-black text-ink-soft">{g.title}</h5>}
          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {fields.map((f) => {
              const wide = f.wide || f.type === 'textarea' || f.type === 'rows';
              if (f.type === 'rows') {
                const rows = Array.isArray(values[f.key]) ? (values[f.key] as CaseRow[]) : [];
                return (
                  <div key={f.key} className="col-span-2 sm:col-span-4 overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="text-right text-muted border-b border-line">
                          <th className="py-1.5 font-bold w-8">ردیف</th>
                          {(f.columns ?? []).map((c) => (
                            <th key={c.key} className="py-1.5 font-bold">
                              {c.label}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {rows.length === 0 ? (
                          <tr>
                            <td colSpan={(f.columns ?? []).length + 1} className="py-2 text-faint">
                              —
                            </td>
                          </tr>
                        ) : (
                          rows.map((r, i) => (
                            <tr key={i} className="border-b border-line last:border-0 align-top">
                              <td className="py-1.5 text-muted">{toPersianDigits(i + 1)}</td>
                              {(f.columns ?? []).map((c) => (
                                <td key={c.key} className="py-1.5 pl-2 whitespace-pre-line">
                                  {fieldText(c, r[c.key]) || '—'}
                                </td>
                              ))}
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                );
              }
              return (
                <div key={f.key} className={wide ? 'col-span-2 sm:col-span-4' : undefined}>
                  <Item label={f.label}>{fieldText(f, values[f.key], (id) => names[f.key] ?? id)}</Item>
                </div>
              );
            })}
          </dl>
        </section>
      );
    })}
  </div>
);
