import React, { useEffect, useId, useState } from 'react';
import { ArrowLeft, RotateCcw, Undo2, X } from 'lucide-react';
import { fieldsOf, sameSetting, settingField, settingText, type SettingField, type SettingsPageId } from '../../../../shared/settingsCentre';
import { toLatinDigits, toPersianDigits } from '../../../lib/jalali';
import { inputClass } from '../../common/Modal';
import { PeoplePicker, useNameOf } from '../../recruitment/parts';
import { useCentre } from './store';

const fa = toPersianDigits;

export const Card: React.FC<{ title?: string; hint?: React.ReactNode; action?: React.ReactNode; id?: string; children?: React.ReactNode }> = ({ title, hint, action, id, children }) => {
  const titleId = useId();
  return (
    <section id={id} className="bg-white p-4 sm:p-5 rounded-3xl border border-line/70 shadow-card space-y-4 scroll-mt-24" aria-labelledby={title ? titleId : undefined}>
      {(title || action) && (
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            {title && <h3 id={titleId} className="text-sm font-black text-ink">{title}</h3>}
            {hint && <p className="text-xs text-muted leading-relaxed mt-0.5">{hint}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
};

export const chipClass = (active: boolean) =>
  `px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors ${active ? 'bg-action text-white border-action' : 'bg-white text-ink border-line-strong hover:border-red-300'}`;

const linkClass = 'inline-flex items-center gap-1 font-bold text-brand-strong hover:underline';

/**
 * Under a setting: what is wrong with it, that it is not saved yet (with a way to drop the change), and
 * the default beside every value that is not the default, with the way back to it.
 */
export const SettingNote: React.FC<{ settingKey: string }> = ({ settingKey }) => {
  const centre = useCentre();
  const nameOf = useNameOf();
  const field = settingField(settingKey);
  const problem = centre.problem(settingKey);
  const changed = centre.changed(settingKey);
  const fallback = centre.defaultOf(settingKey);
  const differs = fallback !== undefined && !sameSetting(centre.value(settingKey), fallback);
  if (!problem && !changed && !differs) return null;
  // A list or a picture has no short words for its default; the button says enough. A setting without a
  // default (the pilot group) has nothing to word.
  const words = differs && field && field.kind !== 'custom' && field.kind !== 'lines' ? settingText(field, fallback, nameOf) : '';
  return (
    <div className="space-y-1 text-xs">
      {problem && <p role="alert" id={`problem-${settingKey}`} className="font-bold text-danger-700">{problem}</p>}
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {changed && (
          <span className="inline-flex items-center gap-1.5 text-amber-800">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-500" aria-hidden="true" /> ذخیره نشده
            <button type="button" onClick={() => centre.revert(settingKey)} className={linkClass}>
              <Undo2 className="w-3 h-3" /> برگردان
            </button>
          </span>
        )}
        {differs && (
          <span className="inline-flex flex-wrap items-center gap-1.5 text-muted">
            {words && `پیش‌فرض: ${words}`}
            <button type="button" onClick={() => centre.set(settingKey, fallback)} className={linkClass}>
              <RotateCcw className="w-3 h-3" /> بازگشت به پیش‌فرض
            </button>
          </span>
        )}
      </p>
    </div>
  );
};

/** The frame of one setting: where the search scrolls to, its name and hint, its control, and the note under it. */
export const SettingFrame: React.FC<{ settingKey: string; controlId?: string; label?: string; hint?: string; hideLabel?: boolean; className?: string; children: React.ReactNode }> = ({
  settingKey,
  controlId,
  label,
  hint,
  hideLabel,
  className = '',
  children,
}) => {
  const field = settingField(settingKey);
  const name = label ?? field?.label ?? '';
  const text = hint ?? field?.hint;
  return (
    <div id={`settings-${settingKey}`} {...(controlId ? {} : { role: 'group', 'aria-label': name })} className={`scroll-mt-28 rounded-2xl space-y-1.5 min-w-0 ${className}`}>
      {!hideLabel && (controlId ? <label htmlFor={controlId} className="block text-xs font-bold text-ink">{name}</label> : <span className="block text-xs font-bold text-ink">{name}</span>)}
      {!hideLabel && text && <p id={controlId && `${controlId}-hint`} className="text-xs text-muted leading-relaxed">{text}</p>}
      {children}
      <SettingNote settingKey={settingKey} />
    </div>
  );
};

/** A whole number typed in Persian or Latin digits; an empty or impossible one is told, not corrected while typing. */
const NumberInput: React.FC<{ id: string; field: SettingField & { kind: 'number' }; value: unknown; disabled: boolean; invalid: boolean; onChange: (value: number | null) => void }> = ({
  id,
  field,
  value,
  disabled,
  invalid,
  onChange,
}) => (
  <div className="flex items-center gap-2">
    <input
      id={id}
      inputMode="numeric"
      maxLength={6}
      value={typeof value === 'number' ? fa(value) : ''}
      disabled={disabled}
      aria-invalid={invalid}
      aria-describedby={field.hint ? `${id}-hint` : undefined}
      onChange={(e) => {
        const digits = toLatinDigits(e.target.value).replace(/\D/g, '');
        onChange(digits ? Number(digits) : null);
      }}
      className={`${inputClass} !w-24 text-center`}
    />
    <span className="text-xs text-muted">
      {field.unit}
      {field.zero && `${field.unit ? '، ' : ''}صفر یعنی ${field.zero}`}
    </span>
  </div>
);

/** Days as chips: the days of a month the list closes, or days before a due date. */
const DaysInput: React.FC<{ field: SettingField & { kind: 'days' }; value: number[]; disabled: boolean; onChange: (value: number[]) => void }> = ({ field, value, disabled, onChange }) => (
  <div className="flex flex-wrap items-center gap-2">
    {[...value].sort((a, b) => a - b).map((d) => (
      <span key={d} className="flex items-center gap-1 pl-1 pr-2.5 py-1 rounded-full bg-brand-soft text-brand-strong text-xs font-bold">
        {fa(d)}
        <button type="button" disabled={disabled} onClick={() => onChange(value.filter((x) => x !== d))} aria-label={`برداشتن ${fa(d)}`} className="p-0.5 rounded-full hover:bg-white/60">
          <X className="w-3 h-3" />
        </button>
      </span>
    ))}
    {value.length < field.count && (
      <select aria-label={`افزودن به ${field.label}`} value="" disabled={disabled} onChange={(e) => e.target.value && onChange([...value, Number(e.target.value)].sort((a, b) => a - b))} className={`${inputClass} !w-32`}>
        <option value="">افزودن…</option>
        {Array.from({ length: field.max - field.min + 1 }, (_, i) => i + field.min)
          .filter((d) => !value.includes(d))
          .map((d) => (
            <option key={d} value={d}>{fa(d)}</option>
          ))}
      </select>
    )}
  </div>
);

/** One setting drawn from its description in shared/settingsCentre.ts. */
export const Setting: React.FC<{ settingKey: string; className?: string }> = ({ settingKey, className }) => {
  const id = useId();
  const centre = useCentre();
  const field = settingField(settingKey);
  // Kept as typed, so a new line or a space in the middle of typing is not taken away.
  const [text, setText] = useState<string | null>(null);
  const value = centre.has(settingKey) ? centre.value<unknown>(settingKey) : undefined;
  useEffect(() => {
    if (!centre.changed(settingKey)) setText(null);
  }, [centre, settingKey]);
  if (!field || value === undefined) return null;
  const disabled = Boolean(field.onlyWith && !centre.value(field.onlyWith));
  const invalid = Boolean(centre.problem(settingKey));
  const set = (next: unknown) => centre.set(settingKey, next);

  if (field.kind === 'toggle') {
    return (
      <div id={`settings-${settingKey}`} className={`scroll-mt-28 rounded-2xl space-y-1.5 ${className ?? ''}`}>
        <label className={`flex items-start gap-3 ${disabled ? 'opacity-50' : 'cursor-pointer'}`}>
          <input type="checkbox" checked={Boolean(value)} disabled={disabled} onChange={(e) => set(e.target.checked)} className="mt-0.5 w-4 h-4 shrink-0 accent-red-700" />
          <span>
            <span className="block text-xs font-bold text-ink">{field.label}</span>
            {field.hint && <span className="block text-xs text-muted mt-0.5 leading-relaxed">{field.hint}</span>}
          </span>
        </label>
        <div className="ps-7"><SettingNote settingKey={settingKey} /></div>
      </div>
    );
  }
  let control: React.ReactNode = null;
  switch (field.kind) {
    case 'number':
      control = <NumberInput id={id} field={field} value={value} disabled={disabled} invalid={invalid} onChange={set} />;
      break;
    case 'days':
      control = <DaysInput field={field} value={value as number[]} disabled={disabled} onChange={set} />;
      break;
    case 'select':
      control = (
        <select id={id} value={String(value)} disabled={disabled} onChange={(e) => set(field.options.find((o) => String(o.id) === e.target.value)?.id)} className={`${inputClass} max-w-xs`}>
          {field.options.map((o) => (
            <option key={o.id} value={String(o.id)}>{o.label}</option>
          ))}
        </select>
      );
      break;
    case 'text':
      control = (
        <input
          id={id}
          value={value as string}
          maxLength={field.max}
          dir={field.ltr ? 'ltr' : undefined}
          placeholder={field.placeholder}
          disabled={disabled}
          aria-invalid={invalid}
          onChange={(e) => set(e.target.value)}
          className={`${inputClass} max-w-md ${field.ltr ? 'text-left' : ''}`}
        />
      );
      break;
    case 'lines':
      control = (
        <textarea
          id={id}
          rows={5}
          value={text ?? (value as string[]).join('\n')}
          disabled={disabled}
          aria-invalid={invalid}
          onChange={(e) => {
            setText(e.target.value);
            set(e.target.value.split('\n'));
          }}
          className={inputClass}
        />
      );
      break;
    case 'people':
      control = <PeoplePicker id={id} value={value as string[]} onChange={set} max={field.count} label={field.label} disabled={disabled} />;
      break;
  }
  return (
    <SettingFrame settingKey={settingKey} controlId={field.kind === 'days' ? undefined : id} className={className}>
      {control}
    </SettingFrame>
  );
};

/** Every plain setting of a page, a card for each of its sections. */
export const FieldCards: React.FC<{ page: SettingsPageId; title?: string; hints?: Record<string, React.ReactNode>; children?: React.ReactNode }> = ({ page, title, hints, children }) => {
  const centre = useCentre();
  const fields = fieldsOf(page).filter((f) => f.kind !== 'custom' && centre.has(f.key));
  const sections = [...new Set(fields.map((f) => f.section ?? title ?? ''))];
  return (
    <>
      {sections.map((section) => (
        <Card key={section} title={section || undefined} hint={hints?.[section]}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-5">
            {fields.filter((f) => (f.section ?? title ?? '') === section).map((f) => (
              <Setting key={f.key} settingKey={f.key} className={f.kind === 'lines' ? 'md:col-span-2' : ''} />
            ))}
          </div>
          {children}
        </Card>
      ))}
    </>
  );
};

/** Settings that are kept on a page of their own, next to what they are about. */
export const PageLinks: React.FC<{ pages: { title: string; hint: string; open: () => void }[] }> = ({ pages }) => (
  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3">
    {pages.map((p) => (
      <li key={p.title}>
        <button type="button" onClick={p.open} className="w-full h-full flex items-center gap-3 p-4 rounded-2xl border border-line-strong text-right hover:bg-surface">
          <span className="flex-1">
            <span className="block text-sm font-black text-ink">{p.title}</span>
            <span className="block text-xs text-muted mt-0.5">{p.hint}</span>
          </span>
          <ArrowLeft className="w-4 h-4 text-muted" />
        </button>
      </li>
    ))}
  </ul>
);
