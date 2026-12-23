import React from 'react';
import { ArrowUp, X } from 'lucide-react';

export interface LinkOption {
  id: string;
  label: string;
  icon: React.ReactNode;
}

/** A short ordered list picked from groups of options: chosen ones on top with their order, the rest below. */
export const LinkChooser: React.FC<{
  chosen: string[];
  groups: { id: string; label: string; options: LinkOption[] }[];
  max: number;
  /** Said once the list is full. */
  fullNote: string;
  onChange: (chosen: string[]) => void;
}> = ({ chosen, groups, max, fullNote, onChange }) => {
  const full = chosen.length >= max;
  const all = new Map(groups.flatMap((g) => g.options).map((o) => [o.id, o]));
  const up = (i: number) => onChange(chosen.map((id, at) => (at === i - 1 ? chosen[i] : at === i ? chosen[i - 1] : id)));
  return (
    <div className="space-y-4">
      {chosen.length > 0 && (
        <ol aria-label="انتخاب‌شده‌ها به ترتیب" className="space-y-1.5">
          {chosen.map((id, i) => {
            // One whose page or system is gone can still be taken off.
            const { label, icon } = all.get(id) ?? { label: 'دیگر در پرتال نیست', icon: null };
            return (
              <li key={id} className="flex items-center gap-2 px-3 py-1 bg-surface rounded-xl text-xs font-bold text-ink">
                {icon}
                <span className="flex-1 min-w-0 truncate">{label}</span>
                <button type="button" onClick={() => up(i)} disabled={i === 0} aria-label={`بالا بردن ${label}`} className="p-2.5 rounded-lg hover:bg-white disabled:opacity-30">
                  <ArrowUp className="w-4 h-4" />
                </button>
                <button type="button" onClick={() => onChange(chosen.filter((c) => c !== id))} aria-label={`برداشتن ${label}`} className="p-2.5 rounded-lg hover:bg-white">
                  <X className="w-4 h-4" />
                </button>
              </li>
            );
          })}
        </ol>
      )}
      {full && <p className="text-xs text-muted">{fullNote}</p>}
      {groups.map((g) => {
        const rest = g.options.filter((o) => !chosen.includes(o.id));
        return rest.length === 0 ? null : (
          <section key={g.id} aria-label={g.label} className="space-y-1.5">
            <h3 className="text-xs font-bold text-muted">{g.label}</h3>
            <div className="flex flex-wrap gap-2">
              {rest.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  disabled={full}
                  onClick={() => onChange([...chosen, o.id])}
                  className="inline-flex items-center gap-2 px-3 min-h-10 bg-white border border-line rounded-xl text-xs font-bold text-ink-soft hover:border-brand disabled:opacity-40"
                >
                  {o.icon} {o.label}
                </button>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
};
