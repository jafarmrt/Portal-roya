import React, { useEffect, useId, useState } from 'react';
import { CalendarClock, History, Plus, Star, Trash2, UserCog, X } from 'lucide-react';
import { DESKS, type Desk, headRoleOf, needsAccount, type OrgAssignment, type OrgRole, type OrgUnit } from '../../../shared/org';
import { PERMISSIONS } from '../../../shared/permissions';
import { usePortal } from '../../context/PortalContext';
import { api } from '../../lib/api';
import { toPersianDigits } from '../../lib/jalali';
import type { Permission } from '../../types';
import { inputClass, labelClass, Modal, primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { JalaliDateInput } from '../common/JalaliDateInput';
import { cardClass, HolderPicker, peopleCount, UnitSelect, useOrgChange, usePersonName } from './parts';

/** The units a role held for one unit can be given for. */
const unitsFor = (role: OrgRole, units: OrgUnit[]) => {
  if (role.id === 'deputy') return units.filter((u) => u.kind === 'deputyship');
  if (role.id === 'unit-head' || role.id === 'branch-manager') return units.filter((u) => headRoleOf(u) === role.id && u.listed);
  return units;
};

const Holding: React.FC<{ a: OrgAssignment; role: OrgRole; busy: boolean; run: ReturnType<typeof useOrgChange>['run'] }> = ({ a, role, busy, run }) => {
  const { org } = usePortal();
  const nameOf = usePersonName();
  const [ending, setEnding] = useState<string | null>(null);
  const unit = org.units.find((u) => u.id === a.unitId);
  const name = nameOf(a.personId);
  return (
    <li className="p-2.5 bg-surface rounded-xl space-y-2">
      <div className="flex items-center gap-2">
        <span className="flex-1 min-w-0">
          <span className="font-bold text-ink">{name}</span>
          {unit && <span className="text-muted"> · {unit.name}</span>}
          <span className="block text-muted">
            {a.current ? 'از' : 'شروع از'} {toPersianDigits(a.fromDate)}
            {a.toDate ? ` تا ${toPersianDigits(a.toDate)}` : ''}
          </span>
        </span>
        {org.canManage.assign && (
          <>
            {role.kind === 'job' && a.current && (
              <button
                type="button"
                disabled={busy || a.isPrimary}
                onClick={() => run(() => api.patch(`/api/org/assignments/${a.id}`, { isPrimary: true }), `نقش اصلی ${name} «${role.name}» شد.`)}
                title={a.isPrimary ? 'نقش اصلی' : 'این نقش، نقش اصلی او شود'}
                aria-label={a.isPrimary ? `نقش اصلی ${name}` : `نقش اصلی ${name} شود`}
                className="p-1.5 rounded-lg text-muted hover:text-ink disabled:text-amber-600"
              >
                <Star className={`w-4 h-4 ${a.isPrimary ? 'fill-current' : ''}`} />
              </button>
            )}
            <button type="button" disabled={busy} onClick={() => setEnding(ending === null ? (a.toDate ?? '') : null)} aria-label={`تاریخ پایان نقش ${name}`} title="تاریخ پایان" className="p-1.5 rounded-lg text-muted hover:text-ink">
              <CalendarClock className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => window.confirm(`نقش «${role.name}» از ${name} برداشته شود؟`) && void run(() => api.delete(`/api/org/assignments/${a.id}`), 'نقش برداشته شد.')}
              aria-label={`برداشتن نقش از ${name}`}
              title="برداشتن نقش"
              className="p-1.5 rounded-lg text-muted hover:text-danger-700"
            >
              <X className="w-4 h-4" />
            </button>
          </>
        )}
      </div>
      {ending !== null && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (await run(() => api.patch(`/api/org/assignments/${a.id}`, { toDate: ending || null }), 'تاریخ پایان ذخیره شد.')) setEnding(null);
          }}
          className="flex flex-wrap items-end gap-2"
        >
          <div className="flex-1 min-w-40">
            <label htmlFor={`end-${a.id}`} className={labelClass}>آخرین روز (خالی یعنی تا اطلاع بعدی)</label>
            <JalaliDateInput id={`end-${a.id}`} value={ending} onChange={setEnding} />
          </div>
          <button type="submit" disabled={busy} className={primaryButtonClass}>ذخیره</button>
        </form>
      )}
    </li>
  );
};

interface PastHolding {
  id: number;
  name: string;
  unitName: string;
  fromDate: string;
  toDate: string | null;
}

/** Who holds a role, giving it to others, and (for an admin) what it is called and what it lets its holders do. */
const RoleModal: React.FC<{ role: OrgRole; /** Opened for this unit alone. */ forUnit?: string; onClose: () => void }> = ({ role, forUnit, onClose }) => {
  const { org } = usePortal();
  const id = useId();
  const { busy, run } = useOrgChange();
  const holdings = org.assignments.filter((a) => a.roleId === role.id);
  const [only, setOnly] = useState(role.scope === 'unit' ? org.units.find((u) => u.id === forUnit) : undefined);
  const shown = only ? holdings.filter((a) => a.unitId === only.id) : holdings;
  const [people, setPeople] = useState<string[]>([]);
  const [unitId, setUnitId] = useState(only?.id ?? '');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [main, setMain] = useState(false);
  const [past, setPast] = useState<PastHolding[] | null>(null);
  const [name, setName] = useState(role.name);
  const [description, setDescription] = useState(role.description);
  const [desk, setDesk] = useState<Desk>(role.desk);
  const [permissions, setPermissions] = useState<Permission[]>(role.permissions);
  const perUnit = role.scope === 'unit';
  const replaces = role.single && holdings.some((a) => !perUnit || a.unitId === unitId);

  const give = async (e: React.FormEvent) => {
    e.preventDefault();
    const done = await run(
      () => api.post('/api/org/assignments', { personIds: people, roleId: role.id, unitId: perUnit ? unitId : null, ...(from ? { fromDate: from } : {}), toDate: to || null, isPrimary: main }),
      `نقش «${role.name}» داده شد.`,
    );
    if (!done) return;
    setPeople([]);
    setUnitId(only?.id ?? '');
    setFrom('');
    setTo('');
    setMain(false);
  };
  const dirty =
    name.trim() !== role.name || description.trim() !== role.description || desk !== role.desk || permissions.length !== role.permissions.length || permissions.some((p) => !role.permissions.includes(p));

  return (
    <Modal title={role.name} subtitle={role.description || undefined} icon={<UserCog className="w-5 h-5" />} onClose={onClose}>
      <div className="space-y-6">
        <section className="space-y-2" aria-label="دارندگان نقش">
          <div className="flex flex-wrap items-center gap-x-3">
            <h4 className="text-sm font-black text-ink">{only ? `دارندهٔ این نقش در ${only.name}` : 'دارندگان'}</h4>
            {only && holdings.length > shown.length && <button type="button" onClick={() => setOnly(undefined)} className="font-bold text-red-700 hover:underline">همهٔ واحدها</button>}
          </div>
          {shown.length === 0 && <p className="text-muted">هنوز کسی این نقش را ندارد.</p>}
          <ul className="space-y-1.5">
            {shown.map((a) => <Holding key={a.id} a={a} role={role} busy={busy} run={run} />)}
          </ul>
          {org.canManage.assign && (
            past === null ? (
              <button type="button" onClick={() => void api.get<PastHolding[]>(`/api/org/roles/${role.id}/history`).then(setPast, () => setPast([]))} className="flex items-center gap-1 font-bold text-red-700 hover:underline">
                <History className="w-3.5 h-3.5" /> دارندگان پیشین
              </button>
            ) : (
              <div className="p-3 rounded-xl border border-line space-y-1">
                {past.length === 0 && <p className="text-muted">پیش از این کسی این نقش را نداشته است.</p>}
                {past.map((p) => (
                  <p key={p.id}>
                    <span className="font-bold">{p.name}</span>
                    <span className="text-muted">{p.unitName && ` · ${p.unitName}`} · {toPersianDigits(p.fromDate)} تا {toPersianDigits(p.toDate ?? '')}</span>
                  </p>
                ))}
              </div>
            )
          )}
        </section>

        {org.canManage.assign && (
          <form onSubmit={give} className="p-4 rounded-2xl border border-line space-y-3" aria-label="دادن نقش">
            <h4 className="text-sm font-black text-ink">دادن این نقش</h4>
            {perUnit && (
              <div>
                <label htmlFor={`${id}-unit`} className={labelClass}>برای کدام واحد</label>
                <UnitSelect id={`${id}-unit`} units={unitsFor(role, org.units)} value={unitId} onChange={setUnitId} empty="انتخاب واحد…" />
              </div>
            )}
            <div>
              <label htmlFor={`${id}-people`} className={labelClass}>{role.single ? 'همکار' : 'همکاران'}</label>
              <HolderPicker id={`${id}-people`} role={role} value={people} onChange={setPeople} without={role.scope === 'company' ? holdings.map((a) => a.personId) : []} />
              {needsAccount(role) && <p className="text-muted mt-1">فقط همکاران دارای حساب پرتال؛ چون این نقش در پرتال تأیید یا امضا می‌کند.</p>}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor={`${id}-from`} className={labelClass}>از (خالی یعنی همین امروز)</label>
                <JalaliDateInput id={`${id}-from`} value={from} onChange={setFrom} />
              </div>
              <div>
                <label htmlFor={`${id}-to`} className={labelClass}>تا (اختیاری)</label>
                <JalaliDateInput id={`${id}-to`} value={to} onChange={setTo} />
              </div>
            </div>
            {role.kind === 'job' && (
              <label className="flex items-center gap-2 font-bold cursor-pointer">
                <input type="checkbox" checked={main} onChange={(e) => setMain(e.target.checked)} className="accent-red-700" /> نقش اصلی او باشد
              </label>
            )}
            {replaces && <p className="p-2.5 rounded-xl bg-amber-50 text-amber-900">این نقش یک نفر دارد؛ دارندهٔ فعلی تا روز پیش از شروع نفر تازه می‌ماند.</p>}
            <button type="submit" disabled={busy || people.length === 0 || (perUnit && !unitId)} className={primaryButtonClass}>دادن نقش</button>
          </form>
        )}

        {org.canManage.roles && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void run(() => api.patch(`/api/org/roles/${role.id}`, { name: name.trim(), description: description.trim(), desk, permissions }), 'نقش ذخیره شد.');
            }}
            className="p-4 rounded-2xl border border-line space-y-3"
            aria-label="مشخصات نقش"
          >
            <h4 className="text-sm font-black text-ink">مشخصات نقش</h4>
            <div>
              <label htmlFor={`${id}-name`} className={labelClass}>نام نقش</label>
              <input id={`${id}-name`} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label htmlFor={`${id}-description`} className={labelClass}>توضیح</label>
              <input id={`${id}-description`} value={description} maxLength={300} onChange={(e) => setDescription(e.target.value)} className={inputClass} />
            </div>
            {role.kind === 'job' && (
              <div>
                <label htmlFor={`${id}-desk`} className={labelClass}>میز کار</label>
                <select id={`${id}-desk`} value={desk} onChange={(e) => setDesk(e.target.value as Desk)} className={inputClass}>
                  <option value="">بدون میز ویژه</option>
                  {DESKS.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
                </select>
              </div>
            )}
            <details className="rounded-xl border border-line p-3">
              <summary className="font-bold cursor-pointer">دسترسی‌هایی که این نقش می‌دهد ({permissions.length > 0 ? toPersianDigits(permissions.length) : 'هیچ'})</summary>
              <p className="text-muted py-2 leading-relaxed">این‌ها به سطح دسترسی خود همکار اضافه می‌شوند و با پایان نقش از او گرفته می‌شوند.</p>
              {PERMISSIONS.map((p) => (
                <label key={p.key} className="flex items-start gap-2 p-1.5 rounded-xl hover:bg-surface cursor-pointer">
                  <input
                    type="checkbox"
                    checked={permissions.includes(p.key)}
                    onChange={() => setPermissions((list) => (list.includes(p.key) ? list.filter((x) => x !== p.key) : [...list, p.key]))}
                    className="mt-0.5 accent-red-700"
                  />
                  <span>
                    <span className="block font-bold text-ink">{p.label}</span>
                    <span className="block text-faint">{p.hint}</span>
                  </span>
                </label>
              ))}
            </details>
            <div className="flex items-center justify-between gap-2">
              {!(role.builtIn && needsAccount(role)) ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    if (window.confirm(`نقش «${role.name}» حذف شود؟`) && (await run(() => api.delete(`/api/org/roles/${role.id}`), 'نقش حذف شد.'))) onClose();
                  }}
                  className="flex items-center gap-1 font-bold text-danger-700"
                >
                  <Trash2 className="w-3.5 h-3.5" /> حذف نقش
                </button>
              ) : (
                <span className="text-faint">پرتال به این نقش نیاز دارد و حذف نمی‌شود.</span>
              )}
              <button type="submit" disabled={busy || !dirty || !name.trim()} className={primaryButtonClass}>ذخیرهٔ مشخصات</button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
};

const NewRole: React.FC<{ kind: OrgRole['kind']; onMade: (id: string) => void }> = ({ kind, onMade }) => {
  const { busy, run } = useOrgChange();
  const [name, setName] = useState('');
  const what = kind === 'job' ? 'نقش کاری' : 'مسئولیت';
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        let made = '';
        const add = async () => {
          made = (await api.post<OrgRole>('/api/org/roles', { name: name.trim(), description: '', desk: '', permissions: [], kind })).id;
        };
        if (!(await run(add, `«${name.trim()}» اضافه شد.`))) return;
        setName('');
        onMade(made);
      }}
      className="flex gap-2"
    >
      <input aria-label={`${what} تازه`} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder={kind === 'job' ? 'نقش کاری تازه، مثلاً «سرپرست تولید»' : 'مسئولیت تازه، مثلاً «مسئول بایگانی»'} className={inputClass} />
      <button type="submit" disabled={busy || !name.trim()} className={`${secondaryButtonClass} whitespace-nowrap`}><Plus className="w-4 h-4" /> افزودن</button>
    </form>
  );
};

const GROUPS: { kind: OrgRole['kind']; title: string; hint: string }[] = [
  { kind: 'job', title: 'نقش‌های کاری', hint: 'کاری که همکار در شرکت دارد. هر همکار می‌تواند چند نقش داشته باشد و یکی نقش اصلی اوست.' },
  { kind: 'duty', title: 'مسئولیت‌ها در فرایندها', hint: 'سهم همکار در یک فرایند مشخص، مثل تسویه‌حساب یا کمیته‌ها.' },
];

/** The roles in the organisation, who holds each, and giving and taking them. */
export const OrgRolesPanel: React.FC<{ openRoleId?: string | null; forUnit?: string; onClosed?: () => void; /** The forms whose approval path goes to a role. */ pathsOf?: (roleId: string) => string[] }> = ({ openRoleId = null, forUnit, onClosed, pathsOf }) => {
  const { org } = usePortal();
  const nameOf = usePersonName();
  const [open, setOpen] = useState<string | null>(openRoleId);
  useEffect(() => {
    if (openRoleId) setOpen(openRoleId);
  }, [openRoleId]);
  const chosen = org.roles.find((r) => r.id === open);
  return (
    <section className={cardClass} aria-labelledby="org-roles-title">
      <div>
        <h3 id="org-roles-title" className="text-sm font-black text-ink">نقش‌های سازمانی</h3>
        <p className="text-xs text-muted leading-relaxed">مسیر تأیید فرم‌ها و مخاطب خبرها نقش را می‌شناسد، نه نام همکار را. با عوض شدن دارندهٔ نقش، درخواست‌ها همان لحظه به نفر تازه می‌رسند.</p>
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {GROUPS.map((g) => (
          <div key={g.kind} className="space-y-2">
            <div>
              <h4 className="text-xs font-black text-ink">{g.title}</h4>
              <p className="text-xs text-muted">{g.hint}</p>
            </div>
            <ul className="space-y-1.5">
              {org.roles
                .filter((r) => r.kind === g.kind)
                .map((r) => {
                  const people = [...new Set(org.assignments.filter((a) => a.current && a.roleId === r.id).map((a) => a.personId))];
                  const paths = pathsOf?.(r.id) ?? [];
                  return (
                    <li key={r.id}>
                      <button type="button" onClick={() => setOpen(r.id)} className="w-full flex items-center gap-2 p-2.5 text-right bg-surface hover:bg-line/60 rounded-xl">
                        <span className="flex-1 min-w-0">
                          <span className="block text-xs font-bold text-ink">{r.name}</span>
                          <span className="block text-xs text-muted truncate">{people.length === 0 ? 'بدون دارنده' : people.slice(0, 3).map(nameOf).join('، ')}{people.length > 3 && ' و …'}</span>
                        </span>
                        {paths.length > 0 && <span title={paths.join('، ')} className="shrink-0 text-xs text-muted">{toPersianDigits(paths.length)} مسیر تأیید</span>}
                        {people.length > 0 && <span className="shrink-0 px-2 py-0.5 rounded-lg bg-white text-xs font-bold text-muted">{peopleCount(people.length)}</span>}
                      </button>
                    </li>
                  );
                })}
            </ul>
            {org.canManage.roles && <NewRole kind={g.kind} onMade={setOpen} />}
          </div>
        ))}
      </div>
      {chosen && <RoleModal key={`${chosen.id}@${forUnit ?? ''}`} role={chosen} forUnit={forUnit} onClose={() => (setOpen(null), onClosed?.())} />}
    </section>
  );
};
