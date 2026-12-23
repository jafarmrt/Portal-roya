import React, { useId, useState } from 'react';
import { Building2, Network, Pencil, Plus, Store, Trash2 } from 'lucide-react';
import { headRoleOf, type OrgUnit, UNIT_KINDS, type UnitKind } from '../../../shared/org';
import { usePortal } from '../../context/PortalContext';
import { api } from '../../lib/api';
import { toPersianDigits } from '../../lib/jalali';
import { inputClass, labelClass, Modal, primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { cardClass, HolderPicker, UnitSelect, unitTree, useOrgChange, usePersonName, useUnitImpact } from './parts';

const ICONS: Record<UnitKind, React.ReactNode> = {
  deputyship: <Network className="w-4 h-4" />,
  unit: <Building2 className="w-4 h-4" />,
  branch: <Store className="w-4 h-4" />,
};
/** Who answers for a unit: its head, and the deputy of a deputyship (which has a head too when colleagues work in it). */
type Seat = 'deputy' | 'head';
const seatsOf = (unit: Pick<OrgUnit, 'kind' | 'listed'>): Seat[] => (unit.kind !== 'deputyship' ? ['head'] : unit.listed ? ['deputy', 'head'] : ['deputy']);
const seatRole = (seat: Seat, kind: UnitKind) => (seat === 'deputy' ? 'deputy' : headRoleOf({ kind }));
const seatName = (seat: Seat, kind: UnitKind) => (seat === 'deputy' ? 'معاون' : kind === 'branch' ? 'مدیر شعبه' : 'مدیر واحد');

const KindField: React.FC<{ value: UnitKind; onChange: (kind: UnitKind) => void; kinds: readonly UnitKind[] }> = ({ value, onChange, kinds }) => (
  <fieldset>
    <legend className={labelClass}>نوع</legend>
    <div className="flex flex-wrap gap-2">
      {UNIT_KINDS.filter((k) => kinds.includes(k.id)).map((k) => (
        <button
          key={k.id}
          type="button"
          aria-pressed={value === k.id}
          onClick={() => onChange(k.id)}
          className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${value === k.id ? 'bg-action text-white border-action' : 'bg-white border-line-strong hover:border-red-300'}`}
        >
          {k.label}
        </button>
      ))}
    </div>
  </fieldset>
);

/** What a unit is, what it is under and who answers for it. */
const UnitModal: React.FC<{ unit: OrgUnit; onClose: () => void }> = ({ unit, onClose }) => {
  const { org } = usePortal();
  const id = useId();
  const { busy, run } = useOrgChange();
  const [name, setName] = useState(unit.name);
  const [kind, setKind] = useState(unit.kind);
  const renaming = unit.listed && org.canManage.units && name.trim() !== '' && name.trim() !== unit.name;
  const impact = useUnitImpact(renaming ? unit.name : undefined);
  const [parentId, setParentId] = useState(unit.parentId ?? '');
  const heldIn = (seat: Seat) => org.assignments.filter((a) => a.current && a.unitId === unit.id && a.roleId === seatRole(seat, unit.kind));
  const [chiefs, setChiefs] = useState<Record<Seat, string[]>>(() => ({ deputy: heldIn('deputy').map((a) => a.personId), head: heldIn('head').map((a) => a.personId) }));
  const seats = seatsOf({ kind, listed: unit.listed }).flatMap((seat) => {
    const role = org.roles.find((r) => r.id === seatRole(seat, kind));
    return role ? [{ seat, role }] : [];
  });

  // A unit cannot be under itself or anything below it.
  const below = new Set([unit.id]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const u of org.units) if (u.parentId && below.has(u.parentId) && !below.has(u.id)) grew = Boolean(below.add(u.id));
  }

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const done = await run(async () => {
      if (org.canManage.units) {
        if (unit.listed && name.trim() !== unit.name) await api.post('/api/settings/departments/rename', { from: unit.name, to: name.trim() });
        await api.patch(`/api/org/units/${unit.id}`, { ...(unit.listed ? {} : { name: name.trim() }), kind, parentId: parentId || null });
      }
      if (!org.canManage.assign) return;
      // A change of kind above has moved the head along to the new kind's role, and ended the role of a deputy.
      for (const { seat, role } of seats) {
        const before = heldIn(seat);
        const [chosen] = chiefs[seat];
        if (chosen && !before.some((a) => a.personId === chosen)) await api.post('/api/org/assignments', { personIds: [chosen], roleId: role.id, unitId: unit.id });
        else if (!chosen) for (const a of before) await api.delete(`/api/org/assignments/${a.id}`);
      }
    }, 'واحد ذخیره شد.');
    if (done) onClose();
  };

  return (
    <Modal
      title={unit.name}
      subtitle="نوع، جایگاه و مسئول این واحد"
      icon={ICONS[unit.kind]}
      size="md"
      onClose={onClose}
      footer={
        <>
          {org.canManage.units && !unit.listed && (
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                if (!window.confirm(`«${unit.name}» حذف شود؟ واحدهای زیر آن می‌مانند و یک پله بالاتر می‌روند.`)) return;
                if (await run(() => api.delete(`/api/org/units/${unit.id}`), 'حذف شد.')) onClose();
              }}
              className="ml-auto flex items-center gap-1 text-xs font-bold text-danger-700"
            >
              <Trash2 className="w-3.5 h-3.5" /> حذف
            </button>
          )}
          <button type="button" onClick={onClose} className={secondaryButtonClass}>انصراف</button>
          <button type="submit" form={`${id}-form`} disabled={busy || !name.trim()} className={primaryButtonClass}>{busy ? 'در حال ذخیره...' : 'ذخیره'}</button>
        </>
      }
    >
      <form id={`${id}-form`} onSubmit={save} className="space-y-4">
        {org.canManage.units && (
          <>
            <div>
              <label htmlFor={`${id}-name`} className={labelClass}>نام</label>
              <input id={`${id}-name`} value={name} maxLength={100} onChange={(e) => setName(e.target.value)} className={inputClass} />
              {unit.listed && !impact && <p className="text-xs text-muted mt-1">نام تازه همه‌جا، در پروفایل همکاران و درخواست‌ها، اعمال می‌شود.</p>}
              {impact && <p role="status" className="mt-1.5 p-2.5 rounded-xl bg-amber-50 text-amber-900 text-xs leading-relaxed">این‌ها به نام «{unit.name}» وصل‌اند و با نام تازه ادامه پیدا می‌کنند. {impact}.</p>}
              {unit.aliases.length > 0 && <p className="text-xs text-muted mt-1">نام‌های پیشین: {unit.aliases.join('، ')}</p>}
            </div>
            {unit.listed && <KindField value={kind} onChange={setKind} kinds={['deputyship', 'unit', 'branch']} />}
            <div>
              <label htmlFor={`${id}-parent`} className={labelClass}>زیر نظر</label>
              <UnitSelect id={`${id}-parent`} units={org.units.filter((u) => !below.has(u.id))} value={parentId} onChange={setParentId} empty="هیچ واحدی (مستقیم زیر مدیرعامل)" />
              <p className="text-xs text-muted mt-1">مرحلهٔ «معاونت» درخواست‌ها به نزدیک‌ترین معاونت بالادست می‌رود.</p>
            </div>
          </>
        )}
        {org.canManage.assign &&
          seats.map(({ seat, role }) => (
            <div key={seat}>
              <label htmlFor={`${id}-${seat}`} className={labelClass}>{seatName(seat, kind)}</label>
              <HolderPicker id={`${id}-${seat}`} role={role} value={chiefs[seat]} onChange={(ids) => setChiefs({ ...chiefs, [seat]: ids })} />
            </div>
          ))}
      </form>
    </Modal>
  );
};

const NewUnitModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { org } = usePortal();
  const id = useId();
  const { busy, run } = useOrgChange();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<UnitKind>('unit');
  const [parentId, setParentId] = useState('');
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await run(() => api.post('/api/org/units', { name: name.trim(), kind, parentId: parentId || null, listed: kind !== 'deputyship' }), `«${name.trim()}» اضافه شد.`)) onClose();
  };
  return (
    <Modal
      title="واحد تازه"
      icon={<Plus className="w-4 h-4" />}
      size="md"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={secondaryButtonClass}>انصراف</button>
          <button type="submit" form={`${id}-form`} disabled={busy || !name.trim()} className={primaryButtonClass}>افزودن</button>
        </>
      }
    >
      <form id={`${id}-form`} onSubmit={save} className="space-y-4">
        <div>
          <label htmlFor={`${id}-name`} className={labelClass}>نام</label>
          <input id={`${id}-name`} autoFocus value={name} maxLength={100} onChange={(e) => setName(e.target.value)} className={inputClass} />
        </div>
        <KindField value={kind} onChange={setKind} kinds={['unit', 'branch', 'deputyship']} />
        {kind === 'deputyship' && <p className="text-xs text-muted">این معاونت فقط واحدها را کنار هم می‌گذارد. اگر همکارانی هم مستقیم در آن کار می‌کنند، اول آن را «واحد» بسازید و سپس نوعش را «معاونت» کنید.</p>}
        <div>
          <label htmlFor={`${id}-parent`} className={labelClass}>زیر نظر</label>
          <UnitSelect id={`${id}-parent`} units={org.units} value={parentId} onChange={setParentId} empty="هیچ واحدی (مستقیم زیر مدیرعامل)" />
        </div>
      </form>
    </Modal>
  );
};

/** The units as a tree: what each is, who answers for it and how many work in it. */
export const UnitsPanel: React.FC = () => {
  const { org, employees } = usePortal();
  const nameOf = usePersonName();
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const mayEdit = org.canManage.units || org.canManage.assign;
  const chosen = org.units.find((u) => u.id === open);
  const chiefsOf = (unit: OrgUnit) =>
    seatsOf(unit).map((seat) => ({
      seat,
      name: seatName(seat, unit.kind),
      personId: org.assignments.find((a) => a.current && a.unitId === unit.id && a.roleId === seatRole(seat, unit.kind))?.personId,
    }));

  return (
    <section className={cardClass} aria-labelledby="org-units-title">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-0">
          <h3 id="org-units-title" className="text-sm font-black text-ink">ساختار واحدها</h3>
          <p className="text-xs text-muted leading-relaxed">هر واحد زیر کدام معاونت است و چه کسی مسئول آن است. مسیر تأیید درخواست‌ها از همین‌جا خوانده می‌شود.</p>
        </div>
        {org.canManage.units && (
          <button type="button" onClick={() => setAdding(true)} className={secondaryButtonClass}><Plus className="w-4 h-4" /> واحد تازه</button>
        )}
      </div>
      <ul className="space-y-1.5">
        {unitTree(org.units).map(({ unit, depth }) => {
          const chiefs = chiefsOf(unit);
          // The deputy answers for the colleagues of a deputyship too, so it needs no head of its own.
          const shown = chiefs.filter((c) => c.personId || c.seat === chiefs[0].seat);
          const staff = employees.filter((e) => e.isActive && e.department === unit.name).length;
          return (
            <li key={unit.id} id={`settings-org-unit.${unit.id}`} style={{ marginInlineStart: `${Math.min(depth, 4) * 1.25}rem` }} className="flex items-center gap-2.5 p-2.5 bg-surface rounded-xl">
              <span className="text-muted shrink-0">{ICONS[unit.kind]}</span>
              <span className="flex-1 min-w-0">
                <span className="block text-xs font-bold text-ink">{unit.name}</span>
                <span className="block text-xs text-muted">
                  {shown.map((c, i) => (
                    <React.Fragment key={c.seat}>
                      {i > 0 && ' · '}
                      {c.personId ? `${c.name}: ${nameOf(c.personId)}` : <span className="text-amber-800 font-bold">{c.name} تعیین نشده</span>}
                    </React.Fragment>
                  ))}
                  {unit.listed && ` · ${toPersianDigits(staff)} همکار`}
                </span>
              </span>
              {mayEdit && (
                <button type="button" onClick={() => setOpen(unit.id)} aria-label={`ویرایش ${unit.name}`} className="p-2 rounded-lg text-muted hover:text-ink hover:bg-white"><Pencil className="w-4 h-4" /></button>
              )}
            </li>
          );
        })}
      </ul>
      {chosen && <UnitModal unit={chosen} onClose={() => setOpen(null)} />}
      {adding && <NewUnitModal onClose={() => setAdding(false)} />}
    </section>
  );
};
