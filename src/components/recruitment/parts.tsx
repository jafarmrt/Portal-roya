import React, { useMemo } from 'react';
import { X } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { SearchableSelect } from '../common/SearchableSelect';
import { inputClass } from '../common/Modal';
import { STATUS_LABELS, type RequestStatus } from '../../../shared/recruitment';
import type { RequestEventView, StaffingRequestDetail } from './recruitmentStore';

const STATUS_TONES: Record<RequestStatus, string> = {
  pending: 'bg-amber-100 text-amber-900',
  returned: 'bg-orange-100 text-orange-900',
  approved: 'bg-emerald-100 text-emerald-900',
  rejected: 'bg-danger-100 text-danger-800',
  cancelled: 'bg-stone-200 text-stone-700',
  closed: 'bg-stone-200 text-stone-700',
};

export const RequestStatusPill: React.FC<{ status: RequestStatus }> = ({ status }) => (
  <span className={`px-2 py-0.5 rounded-full text-xs font-bold whitespace-nowrap ${STATUS_TONES[status]}`}>{STATUS_LABELS[status]}</span>
);

/** Active colleagues who can sign in, as choices for the recruitment settings. */
export function useAccountHolders() {
  const { employees } = usePortal();
  return useMemo(
    () =>
      employees
        .filter((e) => e.isActive && e.hasAccount)
        .sort((a, b) => `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`, 'fa')),
    [employees],
  );
}

/** The name of a colleague by id, from the phone book. */
export function useNameOf() {
  const { employees } = usePortal();
  return useMemo(() => {
    const map = new Map(employees.map((e) => [e.id, `${e.firstName} ${e.lastName}`.trim()]));
    return (id: string | null | undefined) => (id ? (map.get(id) ?? 'همکار') : '');
  }, [employees]);
}

/** Picks one or more colleagues: chips of those chosen, and a searchable list to add another. */
export const PeoplePicker: React.FC<{
  /** The list's id, for a form that points out a missing person under it. */
  id?: string;
  value: string[];
  onChange: (ids: string[]) => void;
  max: number;
  label: string;
  disabled?: boolean;
}> = ({ id: fieldId, value, onChange, max, label, disabled }) => {
  const people = useAccountHolders();
  const nameOf = useNameOf();
  return (
    <div className="space-y-2">
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label={label}>
          {value.map((id) => (
            <li key={id} className="flex items-center gap-1 pl-1 pr-2.5 py-1 rounded-full bg-brand-soft text-brand-strong text-xs font-bold">
              {nameOf(id)}
              {!disabled && (
                <button type="button" onClick={() => onChange(value.filter((v) => v !== id))} aria-label={`برداشتن ${nameOf(id)}`} className="p-0.5 rounded-full hover:bg-white/60">
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!disabled && value.length < max && (
        <SearchableSelect id={fieldId} value="" onChange={(e) => e.target.value && onChange([...value, e.target.value])} aria-label={label} className={inputClass} placeholder="افزودن همکار…">
          <option value="">افزودن همکار…</option>
          {people
            .filter((p) => !value.includes(p.id))
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.firstName} {p.lastName} ({p.position || p.department})
              </option>
            ))}
        </SearchableSelect>
      )}
    </div>
  );
};

/** The events since the request was last sent: what the printed form and the step list show as signed. */
export function currentRound(detail: StaffingRequestDetail): RequestEventView[] {
  let start = 0;
  detail.events.forEach((e, i) => {
    if (e.action === 'submitted' || e.action === 'resubmitted') start = i;
  });
  return detail.events.slice(start);
}

/** Something that happened at a step, or at one of its several signatures. */
export const isAt = (e: RequestEventView, step: string) => e.step === step || Boolean(e.step?.startsWith(`${step}:`));

/** The signatures of a step in the current round (several where every approver must sign). */
export const signaturesOf = (round: RequestEventView[], step: string) =>
  round.filter((e) => isAt(e, step) && (e.action === 'approved' || e.action === 'auto_approved'));

/** Told to a substitute above what they decide: whose place they take. */
export const InPlaceOf: React.FC<{ name?: string }> = ({ name }) => (name ? <p className="text-xs font-bold text-ink-soft">به جانشینی از {name}</p> : null);
