import React, { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { X } from 'lucide-react';
import { type OrgRole, type OrgUnit, needsAccount } from '../../../shared/org';
import { usePortal } from '../../context/PortalContext';
import { api, errorMessage } from '../../lib/api';
import { toPersianDigits } from '../../lib/jalali';
import type { OrgData } from '../../types';
import { inputClass } from '../common/Modal';
import { SearchableSelect } from '../common/SearchableSelect';

export const cardClass = 'bg-white p-5 rounded-3xl border border-line/70 shadow-card space-y-3';

/** Sends a change of units, roles or holders; the answer is the organisation as it is after it. */
export function useOrgChange() {
  const { setOrg } = usePortal();
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async (change: () => Promise<unknown>, done?: string) => {
      setBusy(true);
      try {
        await change();
        setOrg(await api.get<OrgData>('/api/org'));
        if (done) toast.success(done);
        return true;
      } catch (err) {
        toast.error(errorMessage(err));
        return false;
      } finally {
        setBusy(false);
      }
    },
    [setOrg],
  );
  return { busy, run };
}

/** A colleague's name by id. */
export function usePersonName() {
  const { employees } = usePortal();
  const names = useMemo(() => new Map(employees.map((e) => [e.id, `${e.firstName} ${e.lastName}`.trim()])), [employees]);
  return useCallback((id: string) => names.get(id) ?? 'همکار', [names]);
}

export const peopleCount = (n: number) => `${toPersianDigits(n)} نفر`;

/** Units from the top down, each with how deep it is. */
export function unitTree(units: OrgUnit[]): { unit: OrgUnit; depth: number }[] {
  const ids = new Set(units.map((u) => u.id));
  const out: { unit: OrgUnit; depth: number }[] = [];
  const add = (parentId: string | null, depth: number) => {
    const under = units.filter((u) => (u.parentId && ids.has(u.parentId) ? u.parentId : null) === parentId);
    under.sort((a, b) => Number(b.kind === 'deputyship') - Number(a.kind === 'deputyship') || a.position - b.position);
    for (const unit of under) {
      out.push({ unit, depth });
      add(unit.id, depth + 1);
    }
  };
  add(null, 0);
  return out;
}

export const UnitSelect: React.FC<{ id?: string; label?: string; units: OrgUnit[]; value: string; onChange: (id: string) => void; empty: string; disabled?: boolean }> = ({
  id,
  label,
  units,
  value,
  onChange,
  empty,
  disabled,
}) => (
  <SearchableSelect id={id} aria-label={label} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} className={inputClass}>
    <option value="">{empty}</option>
    {unitTree(units).map(({ unit }) => (
      <option key={unit.id} value={unit.id}>{unit.name}</option>
    ))}
  </SearchableSelect>
);

/** Chooses colleagues for a role: whoever can hold it and is not left out. */
export const HolderPicker: React.FC<{ id?: string; role: OrgRole; value: string[]; onChange: (ids: string[]) => void; without?: string[] }> = ({ id, role, value, onChange, without = [] }) => {
  const { employees } = usePortal();
  const nameOf = usePersonName();
  const people = useMemo(
    () =>
      employees
        .filter((e) => e.isActive && (e.hasAccount || !needsAccount(role)))
        .sort((a, b) => `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`, 'fa')),
    [employees, role],
  );
  const full = role.single && value.length > 0;
  return (
    <div className="space-y-2">
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {value.map((personId) => (
            <li key={personId} className="flex items-center gap-1 pl-1 pr-2.5 py-1 rounded-full bg-brand-soft text-brand-strong text-xs font-bold">
              {nameOf(personId)}
              <button type="button" onClick={() => onChange(value.filter((v) => v !== personId))} aria-label={`برداشتن ${nameOf(personId)}`} className="p-0.5 rounded-full hover:bg-white/60">
                <X className="w-3.5 h-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {!full && (
        <SearchableSelect id={id} value="" onChange={(e) => e.target.value && onChange([...value, e.target.value])} className={inputClass} placeholder="انتخاب همکار…" aria-label={`همکار برای نقش ${role.name}`}>
          <option value="">انتخاب همکار…</option>
          {people
            .filter((p) => !value.includes(p.id) && !without.includes(p.id))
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

/** Everything that names a unit, in words («همکار: ۷، درخواست: ۳ (۱ در جریان)»), for before it is renamed or moved. */
export function useUnitImpact(name: string | undefined) {
  const [impact, setImpact] = useState('');
  useEffect(() => {
    setImpact('');
    if (!name) return;
    let live = true;
    api
      .get<{ items: { label: string; count: number; open: number }[] }>(`/api/settings/departments/impact?name=${encodeURIComponent(name)}`)
      .then((r) => live && setImpact(r.items.map((i) => `${i.label}: ${toPersianDigits(i.count)}${i.open > 0 && i.open < i.count ? ` (${toPersianDigits(i.open)} در جریان)` : ''}`).join('، ')))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [name]);
  return impact;
}
