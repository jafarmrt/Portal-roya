import React, { useId, useState } from 'react';
import { ArrowDown, ArrowUp, GripVertical, Heading, Pencil, Plus, Trash2, X } from 'lucide-react';
import { inputClass, labelClass, secondaryButtonClass } from '../../common/Modal';
import { toPersianDigits } from '../../../lib/jalali';
import { CASE_FILES_MAX, CASE_ROWS_MAX, type CaseField, type CaseFieldGroup, type CaseFieldType, groupFields } from '../../../../shared/hrCases';
import { canSum, COLUMN_TYPES, COLUMNS_MAX, FIELD_TYPES, fieldTypeLabel, FIELDS_MAX, newKey } from '../../../../shared/processForms';
import { Check, ConditionEditor, conditionText, FIELD_ICONS, Labeled, Problems } from './bits';

const iconButton = 'p-1.5 rounded-lg text-muted hover:text-ink hover:bg-surface disabled:opacity-30';

const newField = (type: CaseFieldType): CaseField => ({
  key: newKey('f'),
  label: '',
  type,
  ...(type === 'select' ? { options: ['گزینهٔ ۱', 'گزینهٔ ۲'] } : {}),
  ...(type === 'textarea' || type === 'rows' || type === 'file' ? { wide: true } : {}),
  ...(type === 'rows' ? { columns: [{ key: newKey('c'), label: 'شرح', type: 'text', required: true }], maxRows: 20 } : {}),
});

/** One choice a line; an empty last line may stay while it is typed. */
const OptionsInput: React.FC<{ id: string; label: string; value: string[]; onChange: (v: string[]) => void }> = ({ id, label, value, onChange }) => {
  const [text, setText] = useState(value.join('\n'));
  return (
    <Labeled label={label} htmlFor={id} hint="هر گزینه در یک خط.">
      <textarea
        id={id}
        rows={4}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          onChange(e.target.value.split('\n').map((o) => o.trim()).filter(Boolean));
        }}
        className={inputClass}
      />
    </Labeled>
  );
};

const NumberBox: React.FC<{ id: string; label: string; value: number; min?: number; max: number; onChange: (v: number) => void }> = ({ id, label, value, min = 1, max, onChange }) => (
  <Labeled label={label} htmlFor={id}>
    <input id={id} type="number" min={min} max={max} value={value} onChange={(e) => onChange(Math.min(max, Math.max(min, Math.floor(Number(e.target.value) || min))))} className={inputClass} />
  </Labeled>
);

/** The columns of a table, each a title and a kind of answer. */
const ColumnsEditor: React.FC<{ id: string; field: CaseField; onChange: (f: CaseField) => void }> = ({ id, field: f, onChange }) => {
  const columns = f.columns ?? [];
  const set = (i: number, part: Partial<CaseField>) => onChange({ ...f, columns: columns.map((c, j) => (j === i ? { ...c, ...part } : c)) });
  const move = (i: number, by: number) => {
    const next = [...columns];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    onChange({ ...f, columns: next });
  };
  const summable = columns.filter((c) => canSum(c.type));
  return (
    <div className="space-y-2">
      <span className={labelClass}>ستون‌ها</span>
      <ul className="space-y-2">
        {columns.map((c, i) => (
          <li key={c.key} className="p-2 rounded-xl border border-line bg-white space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <input aria-label={`عنوان ستون ${toPersianDigits(i + 1)}`} placeholder="عنوان ستون" value={c.label} maxLength={200} onChange={(e) => set(i, { label: e.target.value })} className={`${inputClass} flex-1 min-w-32`} />
              <select
                aria-label={`نوع ستون ${toPersianDigits(i + 1)}`}
                value={c.type}
                onChange={(e) => {
                  const type = e.target.value as CaseFieldType;
                  const next = columns.map((x, j) => (j === i ? { ...x, type, options: type === 'select' ? (x.options ?? ['گزینهٔ ۱', 'گزینهٔ ۲']) : undefined, max: undefined } : x));
                  onChange({ ...f, columns: next, sum: f.sum === c.key && !canSum(type) ? undefined : f.sum });
                }}
                className={`${inputClass} !w-auto`}
              >
                {FIELD_TYPES.filter((t) => COLUMN_TYPES.includes(t.type) || t.type === c.type).map((t) => (
                  <option key={t.type} value={t.type}>
                    {t.label}
                  </option>
                ))}
              </select>
              <button type="button" className={iconButton} disabled={i === 0} onClick={() => move(i, -1)} aria-label={`ستون «${c.label}» جلوتر`}>
                <ArrowUp className="w-4 h-4" />
              </button>
              <button type="button" className={iconButton} disabled={i === columns.length - 1} onClick={() => move(i, 1)} aria-label={`ستون «${c.label}» عقب‌تر`}>
                <ArrowDown className="w-4 h-4" />
              </button>
              <button
                type="button"
                className={iconButton}
                disabled={columns.length === 1}
                onClick={() => onChange({ ...f, columns: columns.filter((_, j) => j !== i), sum: f.sum === c.key ? undefined : f.sum })}
                aria-label={`حذف ستون «${c.label}»`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <Check checked={Boolean(c.required)} onChange={(v) => set(i, { required: v || undefined })}>
              در هر ردیف اجباری
            </Check>
            {c.type === 'select' && <OptionsInput id={`${id}-c${i}`} label="گزینه‌های این ستون" value={c.options ?? []} onChange={(options) => set(i, { options })} />}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-4">
        {columns.length < COLUMNS_MAX && (
          <button type="button" onClick={() => onChange({ ...f, columns: [...columns, { key: newKey('c'), label: '', type: 'text' }] })} className={secondaryButtonClass}>
            <Plus className="w-4 h-4" /> ستون
          </button>
        )}
        {summable.length > 0 && (
          <label className="flex items-center gap-2 text-xs font-bold text-ink-soft">
            جمع زیر جدول:
            <select value={f.sum ?? ''} onChange={(e) => onChange({ ...f, sum: e.target.value || undefined })} className={`${inputClass} !w-auto`}>
              <option value="">ندارد</option>
              {summable.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label || 'ستون بی‌نام'}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
    </div>
  );
};

const FieldForm: React.FC<{ field: CaseField; before: CaseField[]; onChange: (f: CaseField) => void }> = ({ field: f, before, onChange }) => {
  const id = useId();
  const set = (part: Partial<CaseField>) => onChange({ ...f, ...part });
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Labeled label="عنوان" htmlFor={`${id}-label`}>
          <input id={`${id}-label`} autoFocus value={f.label} maxLength={200} onChange={(e) => set({ label: e.target.value })} className={inputClass} />
        </Labeled>
        <Labeled label="راهنمای زیر فیلد (اختیاری)" htmlFor={`${id}-hint`}>
          <input id={`${id}-hint`} value={f.hint ?? ''} maxLength={500} onChange={(e) => set({ hint: e.target.value || undefined })} className={inputClass} />
        </Labeled>
        {f.type === 'rows' && <NumberBox id={`${id}-rows`} label="حداکثر ردیف" value={f.maxRows ?? CASE_ROWS_MAX} max={CASE_ROWS_MAX} onChange={(maxRows) => set({ maxRows })} />}
        {f.type === 'file' && <NumberBox id={`${id}-files`} label="حداکثر فایل" value={f.maxFiles ?? CASE_FILES_MAX} max={CASE_FILES_MAX} onChange={(maxFiles) => set({ maxFiles })} />}
        {f.type === 'int' && <NumberBox id={`${id}-max`} label="بزرگ‌ترین عدد مجاز" value={f.max ?? 100_000} max={1_000_000_000} onChange={(max) => set({ max })} />}
      </div>
      {f.type === 'select' && <OptionsInput id={`${id}-options`} label="گزینه‌ها" value={f.options ?? []} onChange={(options) => set({ options })} />}
      {f.type === 'rows' && <ColumnsEditor id={id} field={f} onChange={onChange} />}
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        <Check checked={Boolean(f.required)} onChange={(v) => set({ required: v || undefined })}>
          اجباری
        </Check>
        {!['rows', 'textarea', 'file'].includes(f.type) && (
          <Check checked={Boolean(f.wide)} onChange={(v) => set({ wide: v || undefined })}>
            تمام عرض فرم
          </Check>
        )}
        {f.type === 'person' && (
          <Check checked={Boolean(f.sees)} onChange={(v) => set({ sees: v || undefined })}>
            این همکار هم درخواست را می‌بیند
          </Check>
        )}
      </div>
      <ConditionEditor id={`${id}-if`} label="کی نشان داده شود؟" none="همیشه" value={f.showIf} fields={before} onChange={(showIf) => set({ showIf })} />
    </div>
  );
};

/** The fields of a form, or of a step's signer: opened one at a time, moved by dragging or with the arrows. */
export const FieldsEditor: React.FC<{
  groups: CaseFieldGroup[];
  onChange: (groups: CaseFieldGroup[]) => void;
  problems: (key: string) => string[];
  /** A step's own fields: only the list, with a smaller palette. */
  nested?: boolean;
}> = ({ groups, onChange, problems, nested }) => {
  const [open, setOpen] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const all = groupFields(groups);
  const placeOf = (key: string) => {
    const g = groups.findIndex((x) => x.fields.some((f) => f.key === key));
    return { g, i: groups[g].fields.findIndex((f) => f.key === key) };
  };
  const setGroup = (g: number, part: Partial<CaseFieldGroup>) => onChange(groups.map((x, j) => (j === g ? { ...x, ...part } : x)));
  const setField = (next: CaseField) => onChange(groups.map((g) => ({ ...g, fields: g.fields.map((f) => (f.key === next.key ? next : f)) })));
  const remove = (key: string) => onChange(groups.map((g) => ({ ...g, fields: g.fields.filter((f) => f.key !== key) })));
  const put = (key: string, g: number, i: number) => {
    const field = all.find((f) => f.key === key)!;
    const without = groups.map((x) => ({ ...x, fields: x.fields.filter((f) => f.key !== key) }));
    without[g].fields.splice(i, 0, field);
    onChange(without);
  };
  const move = (key: string, by: 1 | -1) => {
    const { g, i } = placeOf(key);
    if (i + by >= 0 && i + by < groups[g].fields.length) return put(key, g, i + by);
    // Past the end of a section it goes into the next one.
    if (groups[g + by]) put(key, g + by, by > 0 ? 0 : groups[g + by].fields.length);
  };
  const add = (type: CaseFieldType) => {
    const field = newField(type);
    const list = groups.length ? groups : [{ fields: [] }];
    const at = open ? placeOf(open).g : list.length - 1;
    onChange(list.map((x, j) => (j === at ? { ...x, fields: [...x.fields, field] } : x)));
    setOpen(field.key);
  };
  return (
    <div className="space-y-3">
      {groups.map((group, g) => (
        <div
          key={g}
          className="space-y-2"
          onDragOver={(e) => dragging && e.preventDefault()}
          onDrop={() => {
            if (dragging && group.fields.length === 0) put(dragging, g, 0);
            setDragging(null);
          }}
        >
          {(groups.length > 1 || group.title !== undefined) && (
            <div className="flex items-center gap-2">
              <Heading className="w-4 h-4 text-faint shrink-0" />
              <input aria-label={`عنوان بخش ${toPersianDigits(g + 1)}`} placeholder="عنوان بخش (اختیاری)" value={group.title ?? ''} maxLength={200} onChange={(e) => setGroup(g, { title: e.target.value })} className={inputClass} />
              <button
                type="button"
                className={iconButton}
                aria-label={`برداشتن بخش ${toPersianDigits(g + 1)}`}
                title="عنوان بخش برداشته می‌شود؛ فیلدهایش به بخش قبل می‌رود."
                onClick={() =>
                  g === 0
                    ? setGroup(0, { title: undefined })
                    : onChange(groups.flatMap((x, j) => (j === g ? [] : j === g - 1 ? [{ ...x, fields: [...x.fields, ...group.fields] }] : [x])))
                }
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
          <ul className="space-y-2">
            {group.fields.map((f) => {
              const Icon = FIELD_ICONS[f.type];
              const isOpen = open === f.key;
              const index = all.indexOf(f);
              const wrong = problems(f.key);
              return (
                <li
                  key={f.key}
                  onDragOver={(e) => dragging && e.preventDefault()}
                  onDrop={(e) => {
                    if (!dragging || dragging === f.key) return;
                    e.stopPropagation();
                    const to = placeOf(f.key);
                    put(dragging, to.g, to.i);
                    setDragging(null);
                  }}
                  className={`p-3 rounded-2xl border space-y-3 ${isOpen ? 'border-red-600 bg-red-50/40' : 'border-line bg-white'} ${dragging === f.key ? 'opacity-50' : ''}`}
                >
                  <div className="flex items-center gap-2">
                    <span draggable onDragStart={() => setDragging(f.key)} onDragEnd={() => setDragging(null)} className="hidden sm:block cursor-grab text-faint" aria-hidden="true">
                      <GripVertical className="w-4 h-4" />
                    </span>
                    <span className="w-9 h-9 rounded-xl bg-surface text-ink-soft grid place-items-center shrink-0" aria-hidden="true">
                      <Icon className="w-4 h-4" />
                    </span>
                    <button type="button" onClick={() => setOpen(isOpen ? null : f.key)} aria-expanded={isOpen} className="flex-1 min-w-0 text-right">
                      <span className="block text-sm font-black text-ink truncate">{f.label || 'فیلد بی‌نام'}</span>
                      <span className="block text-xs text-muted">
                        {fieldTypeLabel(f.type)}
                        {f.required ? ' · اجباری' : ''}
                        {f.showIf ? ` · ${conditionText(f.showIf, all)}` : ''}
                      </span>
                    </button>
                    <button type="button" className={iconButton} disabled={index === 0} onClick={() => move(f.key, -1)} aria-label={`«${f.label}» بالاتر`}>
                      <ArrowUp className="w-4 h-4" />
                    </button>
                    <button type="button" className={iconButton} disabled={index === all.length - 1} onClick={() => move(f.key, 1)} aria-label={`«${f.label}» پایین‌تر`}>
                      <ArrowDown className="w-4 h-4" />
                    </button>
                    {isOpen ? (
                      <button
                        type="button"
                        className={`${iconButton} hover:text-danger-700`}
                        onClick={() => {
                          setOpen(null);
                          remove(f.key);
                        }}
                        aria-label={`حذف «${f.label}»`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    ) : (
                      <button type="button" className={iconButton} onClick={() => setOpen(f.key)} aria-label={`ویرایش «${f.label}»`}>
                        <Pencil className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  <Problems list={wrong} />
                  {isOpen && <FieldForm key={f.key} field={f} before={all.slice(0, index)} onChange={setField} />}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {all.length < FIELDS_MAX && (
        <div className="p-3 rounded-2xl border border-dashed border-line-strong space-y-2">
          <span className="text-xs font-black text-ink">افزودن فیلد</span>
          <div className="flex flex-wrap gap-2">
            {FIELD_TYPES.filter((t) => t.type !== 'score').map(({ type, label }) => {
              const Icon = FIELD_ICONS[type];
              return (
                <button key={type} type="button" onClick={() => add(type)} className={secondaryButtonClass}>
                  <Icon className="w-4 h-4" /> {label}
                </button>
              );
            })}
            {!nested && (
              <button type="button" onClick={() => onChange([...groups, { title: '', fields: [] }])} className={secondaryButtonClass}>
                <Heading className="w-4 h-4" /> بخش تازه
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
