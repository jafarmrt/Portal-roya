import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ArrowDown, ArrowUp, Pencil, Plus, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { cleanDepartmentName, departmentKey, findDepartment } from '../../../../shared/departments';
import { COMMITTEES, type Committee, type CommitteeId } from '../../../../shared/hiring';
import { DEPUTIES_MAX, type Deputyship } from '../../../../shared/recruitment';
import { fieldsOf, settingField } from '../../../../shared/settingsCentre';
import { usePortal } from '../../../context/PortalContext';
import { api, errorMessage } from '../../../lib/api';
import { showFieldErrors } from '../../../lib/fieldErrors';
import { toPersianDigits } from '../../../lib/jalali';
import { inputClass, primaryButtonClass, secondaryButtonClass } from '../../common/Modal';
import { SearchableSelect } from '../../common/SearchableSelect';
import { DelegationsAdmin } from '../../hr/Delegations';
import { PeoplePicker, useNameOf } from '../../recruitment/parts';
import { CommitteeEditor, DeputyEditor, newDeputyship } from '../../recruitment/SettingsEditors';
import { Card, SettingFrame, SettingNote } from './parts';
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

/** One kind of thing a unit is named in, with how many of them are still under way (GET …/departments/impact). */
interface UnitImpact {
  key: string;
  label: string;
  count: number;
  open: number;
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
  const { departmentPages, setActiveTab } = usePortal();
  const nameOf = useNameOf();
  const { value: list, set, changed } = useSetting<string[]>(key);
  const [usage, setUsage] = useState<ListUsage[]>([]);
  const [draft, setDraft] = useState('');
  const [action, setAction] = useState<{ kind: 'rename' | 'merge'; name: string; to: string } | null>(null);
  const [impact, setImpact] = useState<UnitImpact[] | null>(null);
  const [busy, setBusy] = useState(false);
  const deputies = centre.has('org.deputies') ? centre.value<Deputyship[]>('org.deputies') : null;

  const saved = centre.saved<string[]>(key).join('|');
  const load = useCallback(() => {
    api.get<ListUsage[]>(`/api/settings/${listKey}`).then(setUsage, (err) => toast.error(errorMessage(err)));
  }, [listKey]);
  useEffect(load, [load, saved]);
  // Everything that names the unit, the requests and minutes on their way too, before it is renamed or moved.
  const acting = action?.name;
  useEffect(() => {
    setImpact(null);
    if (!acting || listKey !== 'departments') return;
    let live = true;
    api
      .get<{ items: UnitImpact[] }>(`/api/settings/departments/impact?name=${encodeURIComponent(acting)}`)
      .then((r) => live && setImpact(r.items))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [acting, listKey]);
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
          const deputy = deputies?.find((d) => d.departments.includes(item));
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
                        {deputy && ` · ${deputy.title || 'معاونت'}`}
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
                    {impact?.length ? `${impact.map((i) => `${i.label}: ${fa(i.count)}${i.open > 0 && i.open < i.count ? ` (${fa(i.open)} در جریان)` : ''}`).join('، ')}. همه به این ${noun} وصل‌اند. ` : usageOf(item) ? `${usageOf(item)} به این ${noun} وصل‌اند. ` : `چیزی به این ${noun} وصل نیست. `}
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

/** Each role of the approval paths: who holds it, and how many forms wait for them. */
export const RolesPage: React.FC = () => {
  const centre = useCentre();
  const { forms } = useSettingsForms();
  const fields = fieldsOf('roles');
  const sections = [...new Set(fields.map((f) => f.section ?? ''))];
  const hints: Record<string, string> = {
    'تأیید و پرداخت درخواست‌ها': 'اگر برای یک نقش چند نفر بگذارید، اقدام یکی کافی است. هیچ‌کس درخواستی را که خودش فرستاده یا برای خودش است تأیید نمی‌کند.',
    'فرم‌های مدیران': 'جابه‌جایی، تغییر حقوق و تسویه‌حساب از این افراد هم می‌گذرد.',
  };
  const missing = (keys: string[]) => keys.filter((k) => centre.value<string[]>(k).length === 0).map((k) => `«${settingField(k)?.label}»`);
  const stops = [
    { without: missing(['org.hrManagerIds', 'org.financeManagerIds', 'org.paymentIds']), what: 'مساعده و مأموریت با مساعده' },
    { without: missing(['org.hrManagerIds', 'org.ceoIds']), what: 'درخواست نیرو' },
  ].filter((s) => s.without.length > 0);
  return (
    <>
      {stops.map((s) => (
        <p key={s.what} role="alert" className="flex items-center gap-2 p-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-950 text-xs font-bold">
          <AlertTriangle className="w-4 h-4 shrink-0" /> تا {s.without.join(' و ')} تعیین نشود، {s.what} فرستاده نمی‌شود.
        </p>
      ))}
      {sections.map((section) => (
        <Card key={section} title={section} hint={hints[section]}>
          <ul className="divide-y divide-line">
            {fields.filter((f) => (f.section ?? '') === section).map((f) => {
              const people = centre.value<string[]>(f.key);
              const paths = forms.filter((x) => x.roles.includes(f.key));
              return (
                <li key={f.key} id={`settings-${f.key}`} className="py-4 first:pt-0 last:pb-0 grid md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-6 gap-y-2 scroll-mt-28">
                  <div className="space-y-1">
                    <p className="text-xs font-bold text-ink">{f.label}</p>
                    <p className="text-xs text-muted leading-relaxed">{f.hint}</p>
                    {paths.length > 0 && (
                      <span title={paths.map((x) => x.label).join('، ')} className="inline-block px-2 py-0.5 rounded-lg bg-surface-strong text-xs font-bold text-ink-soft">{fa(paths.length)} مسیر تأیید</span>
                    )}
                  </div>
                  <div className="space-y-2">
                    {people.length === 0 && <p className={`text-xs font-bold ${paths.length > 0 && f.key.startsWith('org.') ? 'text-danger-700' : 'text-amber-800'}`}>تعیین نشده</p>}
                    <PeoplePicker value={people} onChange={(ids) => centre.set(f.key, ids)} max={f.kind === 'people' ? f.count : 10} label={f.label} />
                    <SettingNote settingKey={f.key} />
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      ))}
    </>
  );
};

/** Who heads each unit and which deputy stands over it; whoever sees the requests waiting needs to know both. */
const UnitHeads: React.FC<{ deputies: Deputyship[] }> = ({ deputies }) => {
  const { appSettings, departmentPages, setActiveTab } = usePortal();
  const nameOf = useNameOf();
  return (
    <Card
      title="مسئول هر واحد"
      hint="مسئول هر واحد در صفحهٔ همان واحد یا در «مدیریت کارکنان» تعیین می‌شود. مأموریت همکاران واحدی که مسئول ندارد مستقیم به معاونت یا منابع انسانی می‌رود و درخواست نیرویش را فقط مدیر جذب می‌فرستد."
    >
      <ul className="grid grid-cols-1 md:grid-cols-2 gap-x-6">
        {(appSettings?.departments ?? []).map((d) => {
          const head = departmentPages.find((p) => p.department === d)?.headId;
          const deputy = deputies.find((x) => x.departments.includes(d));
          return (
            <li key={d} className="py-2 border-b border-line/70 text-xs">
              <button type="button" onClick={() => setActiveTab('departments', d)} className="font-bold text-ink hover:underline">{d}</button>
              <span className="block text-muted">
                {head ? nameOf(head) : <span className="font-bold text-amber-800">بدون مسئول</span>}
                {deputy && ` · ${deputy.title || 'معاونت بی‌نام'}${deputy.personId ? ` (${nameOf(deputy.personId)})` : ' (بدون معاون)'}`}
              </span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
};

export const DeputiesPage: React.FC = () => {
  const { appSettings } = usePortal();
  const { value: deputies, set } = useSetting<Deputyship[]>('org.deputies');
  const taken = (index: number) => new Map(deputies.flatMap((d, i) => (i === index ? [] : d.departments.map((dep) => [dep, d.title || 'معاونت دیگر'] as const))));
  return (
    <>
    <Card
      id="settings-org.deputies"
      title="معاونت‌ها"
      hint="مأموریت و درخواست نیروی واحدهای زیر نظر یک معاونت، بعد از مسئول واحد، نزد معاون می‌رود. واحدهای دیگر این مرحله را ندارند. مساعدهٔ حقوق به معاونت نمی‌رود."
    >
      {deputies.length === 0 && <p className="text-xs text-muted">هنوز معاونتی ثبت نشده است.</p>}
      {deputies.map((d, i) => (
        <DeputyEditor
          key={d.id}
          deputy={d}
          departments={appSettings?.departments ?? []}
          takenElsewhere={taken(i)}
          disabled={false}
          onChange={(next) => set(deputies.map((x, j) => (j === i ? next : x)))}
          onRemove={() => set(deputies.filter((_, j) => j !== i))}
        />
      ))}
      {deputies.length < DEPUTIES_MAX && (
        <button type="button" onClick={() => set([...deputies, newDeputyship()])} className={secondaryButtonClass}><Plus className="w-4 h-4" /> معاونت دیگر</button>
      )}
      <SettingNote settingKey="org.deputies" />
    </Card>
    <UnitHeads deputies={deputies} />
    </>
  );
};

export const CommitteesPage: React.FC = () => {
  const { value, set } = useSetting<Record<CommitteeId, Committee>>('recruitment.committees');
  return (
    <Card
      title="کمیته‌های منابع انسانی"
      hint="رئیس کمیتهٔ فنی طرح‌ریزی مسیر جذب (F-HR-011) را پیش از مدیرعامل تأیید می‌کند. اعضای کمیته‌ها همهٔ پست‌ها را می‌بینند و صورتجلسه می‌نویسند؛ رئیس هر کمیته صورتجلسه را تأیید می‌کند."
    >
      <SettingFrame settingKey="recruitment.committees" hideLabel className="space-y-3">
        {COMMITTEES.map((c) => (
          <CommitteeEditor key={c.id} label={c.label} value={value[c.id]} disabled={false} onChange={(next) => set({ ...value, [c.id]: next })} />
        ))}
      </SettingFrame>
    </Card>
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
