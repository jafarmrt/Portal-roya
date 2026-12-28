import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ArrowDown, ArrowUp, Pencil, Plus, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { cleanDepartmentName, departmentKey, findDepartment } from '../../../../shared/departments';
import { usePortal } from '../../../context/PortalContext';
import { api, errorMessage } from '../../../lib/api';
import { showFieldErrors } from '../../../lib/fieldErrors';
import { toPersianDigits } from '../../../lib/jalali';
import { inputClass, primaryButtonClass, secondaryButtonClass } from '../../common/Modal';
import { type AskedRole, askedRole, forgetAskedRole } from '../../../lib/askedRole';
import { SearchableSelect } from '../../common/SearchableSelect';
import { DelegationsAdmin } from '../../hr/Delegations';
import { OrgReviewPanel } from '../../org/OrgReviewPanel';
import { OrgRolesPanel } from '../../org/OrgRolesPanel';
import { useUnitImpact } from '../../org/parts';
import { UnitsPanel } from '../../org/UnitsPanel';
import { useNameOf } from '../../recruitment/parts';
import { Card, SettingNote } from './parts';
import { useCentre, useSetting } from './store';
import { useSettingsForms } from './useSettingsForms';

const fa = toPersianDigits;

interface ListUsage {
  name: string;
  employees: number;
  activeEmployees: number;
  news: number;
  documents: number;
  polls: number;
  events: number;
  guides: number;
  /** Requests, minutes, notices and deputyships that name it (units only). */
  other?: number;
}

const LISTS = {
  departments: {
    title: 'واحدهای سازمانی',
    hint: 'تنها فهرست واحدهای پرتال: پروفایل همکاران، دفتر تلفن، چارت سازمانی، ورود از اکسل و مخاطبان خبرها از همین فهرست استفاده می‌کنند.',
    noun: 'واحد',
    mayBeEmpty: false,
  },
  locations: {
    title: 'محل‌های استقرار',
    hint: 'شعبه، انبار یا طبقه‌ای که همکاران در آن کار می‌کنند. در پروفایل، دفتر تلفن و انتخاب مخاطبان خبرها (مثلاً فقط شعبهٔ شیراز) استفاده می‌شود.',
    noun: 'محل استقرار',
    mayBeEmpty: true,
  },
};

const KINDS: { key: keyof Omit<ListUsage, 'name' | 'employees' | 'activeEmployees'>; label: string }[] = [
  { key: 'news', label: 'خبر' },
  { key: 'documents', label: 'سند' },
  { key: 'guides', label: 'راهنما' },
  { key: 'polls', label: 'نظرسنجی' },
  { key: 'events', label: 'رویداد' },
];
/** «۷ همکار، ۲ سند», or '' where nothing uses it. */
function usageText(u: ListUsage | undefined) {
  if (!u) return '';
  const parts = [u.activeEmployees ? `${fa(u.activeEmployees)} همکار` : '', u.employees > u.activeEmployees ? `${fa(u.employees - u.activeEmployees)} همکار غیرفعال` : ''];
  for (const { key, label } of KINDS) if (u[key]) parts.push(`${fa(u[key])} ${label}`);
  if (u.other) parts.push(`${fa(u.other)} درخواست، صورت‌جلسه یا مورد دیگر`);
  return parts.filter(Boolean).join('، ');
}

/**
 * The units or the locations. Adding, ordering and removing gather like any other change. Renaming, and
 * moving everything of one into another, reach into every record that names it, so they are done on their
 * own, after what they touch is shown.
 */
export const ManagedListPage: React.FC<{ list: keyof typeof LISTS }> = ({ list: listKey }) => {
  const config = LISTS[listKey];
  const { noun } = config;
  const key = `portal.${listKey}`;
  const centre = useCentre();
  const { departmentPages, setActiveTab, org } = usePortal();
  const nameOf = useNameOf();
  const { value: list, set, changed } = useSetting<string[]>(key);
  const [usage, setUsage] = useState<ListUsage[]>([]);
  const [draft, setDraft] = useState('');
  const [action, setAction] = useState<{ kind: 'rename' | 'merge'; name: string; to: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const saved = centre.saved<string[]>(key).join('|');
  const load = useCallback(() => {
    api.get<ListUsage[]>(`/api/settings/${listKey}`).then(setUsage, (err) => toast.error(errorMessage(err)));
  }, [listKey]);
  useEffect(load, [load, saved]);
  // Everything that names the unit, the requests and minutes on their way too, before it is renamed or moved.
  const impact = useUnitImpact(listKey === 'departments' ? action?.name : undefined);
  const usageOf = (name: string) => usageText(usage.find((u) => u.name === name));

  const add = () => {
    const value = cleanDepartmentName(draft);
    if (!value) return;
    const existing = findDepartment(list, value);
    if (showFieldErrors({ [`${listKey}-new`]: existing && `${noun} «${existing}» از قبل در فهرست هست.` })) return;
    setDraft('');
    set([...list, value]);
  };
  const move = (index: number, delta: number) => {
    const next = [...list];
    const [item] = next.splice(index, 1);
    next.splice(index + delta, 0, item);
    set(next);
  };
  const remove = (name: string) => {
    if (usageOf(name)) setAction({ kind: 'merge', name, to: list.find((d) => d !== name) ?? '' });
    else set(list.filter((d) => d !== name));
  };
  const apply = async () => {
    if (!action) return;
    const to = action.to.trim();
    if (!to || to === action.name) return setAction(null);
    setBusy(true);
    try {
      const res = await api.post<{ to: string; merged: boolean }>(`/api/settings/${listKey}/rename`, { from: action.name, to });
      toast.success(res.merged ? `«${action.name}» در «${res.to}» ادغام شد.` : `نام ${noun} به «${res.to}» تغییر کرد.`);
      setAction(null);
      await centre.reload();
      load();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  // Another entry's name merges the two.
  const other = action && list.find((d) => d !== action.name && departmentKey(d) === departmentKey(action.to));
  const waiting = changed ? 'اول تغییرهای همین فهرست را ذخیره کنید.' : undefined;

  return (
    <Card title={config.title} hint={config.hint} id={`settings-${key}`}>
      {list.length === 0 && <p className="text-xs text-faint">فهرست خالی است.</p>}
      <ul className="space-y-1.5" aria-label={config.title}>
        {list.map((item, i) => {
          const head = departmentPages.find((p) => p.department === item)?.headId;
          const above = listKey === 'departments' ? org.units.find((u) => u.id === org.units.find((x) => x.name === item)?.parentId) : undefined;
          const isNew = !centre.saved<string[]>(key).includes(item);
          return (
            <li key={item} className="p-2.5 bg-surface rounded-xl text-xs">
              <div className="flex items-center gap-1">
                <span className="flex-1 min-w-0">
                  {listKey === 'departments' && !isNew ? (
                    <button type="button" onClick={() => setActiveTab('departments', item)} className="font-bold text-ink hover:underline text-right">{item}</button>
                  ) : (
                    <span className="font-bold text-ink">{item}</span>
                  )}
                  <span className="block text-muted leading-relaxed">
                    {isNew ? 'تازه، هنوز ذخیره نشده' : usageOf(item) || 'بدون همکار'}
                    {listKey === 'departments' && !isNew && (
                      <>
                        {' · '}
                        {head ? `مسئول: ${nameOf(head)}` : <span className="font-bold text-amber-800">بدون مسئول</span>}
                        {above && ` · زیر ${above.name}`}
                      </>
                    )}
                  </span>
                </span>
                <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`بالا بردن ${item}`} className="p-1.5 disabled:opacity-30"><ArrowUp className="w-3.5 h-3.5" /></button>
                <button type="button" onClick={() => move(i, 1)} disabled={i === list.length - 1} aria-label={`پایین بردن ${item}`} className="p-1.5 disabled:opacity-30"><ArrowDown className="w-3.5 h-3.5" /></button>
                <button type="button" onClick={() => setAction({ kind: 'rename', name: item, to: item })} disabled={changed} title={waiting} aria-label={`تغییر نام ${item}`} className="p-1.5 disabled:opacity-30"><Pencil className="w-3.5 h-3.5" /></button>
                <button type="button" onClick={() => remove(item)} disabled={list.length === 1 && !config.mayBeEmpty} aria-label={`حذف ${item}`} className="p-1.5 text-danger-700 disabled:opacity-30"><X className="w-3.5 h-3.5" /></button>
              </div>
              {action?.name === item && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void apply();
                  }}
                  className="mt-2 p-3 rounded-xl bg-amber-50 border border-amber-300 space-y-3"
                >
                  <p className="flex items-center gap-1.5 text-sm font-black text-amber-950">
                    <AlertTriangle className="w-4 h-4 shrink-0" /> {action.kind === 'rename' ? `پیش از تغییر نام «${item}»` : `«${item}» استفاده می‌شود`}
                  </p>
                  <p className="text-amber-950 leading-relaxed">
                    {impact ? `${impact}. همه به این ${noun} وصل‌اند. ` : usageOf(item) ? `${usageOf(item)} به این ${noun} وصل‌اند. ` : `چیزی به این ${noun} وصل نیست. `}
                    {action.kind === 'rename'
                      ? other
                        ? `«${other}» از قبل در فهرست هست؛ همه به آن منتقل و این دو یکی می‌شوند. ادغام از سابقه برنمی‌گردد.`
                        : 'همه با نام تازه ادامه پیدا می‌کنند. این تغییر در سابقه ثبت می‌شود و برمی‌گردد.'
                      : `برای حذف، همه را به ${noun} دیگری منتقل کنید. این کار از سابقه برنمی‌گردد.`}
                  </p>
                  {waiting && <p className="font-bold text-danger-700">{waiting}</p>}
                  <div className="flex flex-wrap gap-2">
                    {action.kind === 'rename' ? (
                      <input autoFocus aria-label={`نام تازهٔ ${item}`} value={action.to} maxLength={100} onChange={(e) => setAction({ ...action, to: e.target.value })} className={`${inputClass} flex-1 min-w-48`} />
                    ) : (
                      <div className="flex-1 min-w-48">
                        <SearchableSelect aria-label={`${noun} مقصد برای ${item}`} value={action.to} onChange={(e) => setAction({ ...action, to: e.target.value })} className={inputClass}>
                          {list.filter((d) => d !== item).map((d) => <option key={d} value={d}>{d}</option>)}
                        </SearchableSelect>
                      </div>
                    )}
                    <button type="submit" disabled={busy || changed || !action.to.trim()} className={primaryButtonClass}>{action.kind === 'merge' ? 'انتقال و حذف' : other ? 'ادغام' : 'تغییر نام'}</button>
                    <button type="button" onClick={() => setAction(null)} className={secondaryButtonClass}>انصراف</button>
                  </div>
                </form>
              )}
            </li>
          );
        })}
      </ul>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
        className="flex gap-2"
      >
        <input id={`${listKey}-new`} aria-label={`${noun} جدید`} value={draft} maxLength={100} onChange={(e) => setDraft(e.target.value)} placeholder={`${noun} جدید`} className={inputClass} />
        <button type="submit" className={`${secondaryButtonClass} whitespace-nowrap`} aria-label={`افزودن ${noun}`}><Plus className="w-4 h-4" /> افزودن</button>
      </form>
      <SettingNote settingKey={key} />
    </Card>
  );
};

/** «واحدها»: the tree of the units, each with what it is under and who answers for it. */
export const UnitsPage: React.FC = () => <UnitsPanel />;

/** «نقش‌ها»: what waits for someone's eye, then every role with its holders. */
export const RolesPage: React.FC<{ asked?: AskedRole & { at: number } }> = ({ asked }) => {
  // Another page may have sent them here for one role of one unit.
  const [open, setOpen] = useState<AskedRole | null>(askedRole);
  useEffect(forgetAskedRole, []);
  const [roleId, unitId, at] = [asked?.roleId, asked?.unitId, asked?.at];
  useEffect(() => {
    if (at) setOpen(roleId ? { roleId, unitId } : null);
  }, [roleId, unitId, at]);
  const { forms } = useSettingsForms();
  const pathsOf = useCallback((roleId: string) => forms.filter((f) => f.roles.includes(roleId)).map((f) => f.label), [forms]);
  return (
    <>
      <OrgReviewPanel onOpenRole={(role) => setOpen({ roleId: role })} />
      <OrgRolesPanel openRoleId={open?.roleId} forUnit={open?.unitId} onClosed={() => setOpen(null)} pathsOf={pathsOf} />
    </>
  );
};

export const SubstitutesPage: React.FC = () => (
  <Card
    title="جانشین‌ها"
    hint="کسی که در مرخصی است جانشین می‌گذارد تا کارهای منتظر او، در کارتابل و در همهٔ مرحله‌های جذب، به جانشین هم برسد. هر کس جانشین خودش را در کارتابل می‌گذارد؛ این‌جا برای هر همکار هم می‌شود گذاشت. ثبت و لغو جانشین همان لحظه انجام می‌شود."
  >
    <DelegationsAdmin />
  </Card>
);
