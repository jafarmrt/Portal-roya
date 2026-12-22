import React, { useEffect, useId, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { AlertTriangle, ArrowRight, Plus, Save, Settings2, Trash2 } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { PageHeader } from '../common/PageHeader';
import { SearchableSelect } from '../common/SearchableSelect';
import { inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { api, errorMessage } from '../../lib/api';
import { APPROVERS_MAX, DEPUTIES_MAX, DEPUTY_TITLE_MAX, type Deputyship, type RecruitmentSettings, REMIND_DAYS_MAX } from '../../../shared/recruitment';
import { SOURCE_MAX, SOURCES_MAX } from '../../../shared/candidates';
import { COMMITTEE_MEMBERS_MAX, COMMITTEES, type Committee, RETENTION_YEARS_MAX, RETENTION_YEARS_MIN } from '../../../shared/hiring';
import { LINK_DAYS_MAX } from '../../../shared/orgResume';
import { DEFAULT_TEMPLATE, ITEM_DETAILS_MAX, ITEM_TITLE_MAX, ITEMS_MAX, type Phase, PHASES, type Responsible, RESPONSIBLES, type TemplateItem } from '../../../shared/onboarding';
import { PersonSelect } from './HiringPlanPanel';
import { recruitmentChanged, useRecruitmentSettings, type SettingsView } from './recruitmentStore';
import { PeoplePicker, useAccountHolders, useNameOf } from './parts';

export const newDeputyship = (): Deputyship => ({ id: `dep-${Date.now().toString(36)}`, title: '', personId: null, departments: [] });

/** One deputyship: its name, its deputy and the units under it (a unit is under one deputyship at most). */
export const DeputyEditor: React.FC<{
  deputy: Deputyship;
  departments: string[];
  takenElsewhere: Map<string, string>;
  disabled: boolean;
  onChange: (d: Deputyship) => void;
  onRemove: () => void;
}> = ({ deputy, departments, takenElsewhere, disabled, onChange, onRemove }) => {
  const id = useId();
  const people = useAccountHolders();
  return (
    <div className="p-4 rounded-2xl border border-line bg-white space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor={`${id}-title`} className={labelClass}>نام معاونت</label>
          <input id={`${id}-title`} value={deputy.title} onChange={(e) => onChange({ ...deputy, title: e.target.value })} maxLength={DEPUTY_TITLE_MAX} className={inputClass} disabled={disabled} />
        </div>
        <div>
          <label htmlFor={`${id}-person`} className={labelClass}>معاون</label>
          <SearchableSelect id={`${id}-person`} value={deputy.personId ?? ''} onChange={(e) => onChange({ ...deputy, personId: e.target.value || null })} className={inputClass} disabled={disabled}>
            <option value="">تعیین نشده (این مرحله رد می‌شود)</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.firstName} {p.lastName} ({p.position || p.department})
              </option>
            ))}
          </SearchableSelect>
        </div>
      </div>
      <fieldset>
        <legend className={labelClass}>واحدهای زیر نظر این معاونت</legend>
        <div className="flex flex-wrap gap-2">
          {departments.map((d) => {
            const other = takenElsewhere.get(d);
            const checked = deputy.departments.includes(d);
            return (
              <label
                key={d}
                title={other ? `زیر «${other}» است` : undefined}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs cursor-pointer ${checked ? 'border-red-600 bg-brand-soft font-bold' : 'border-line-strong'} ${other ? 'opacity-50 cursor-not-allowed' : ''}`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={disabled || Boolean(other)}
                  onChange={(e) => onChange({ ...deputy, departments: e.target.checked ? [...deputy.departments, d] : deputy.departments.filter((x) => x !== d) })}
                  className="accent-red-700"
                />
                {d}
              </label>
            );
          })}
        </div>
      </fieldset>
      {!disabled && (
        <button type="button" onClick={onRemove} className={`${secondaryButtonClass} text-danger-800`}>
          <Trash2 className="w-4 h-4" /> حذف این معاونت
        </button>
      )}
    </div>
  );
};

/** The onboarding template (F-HR-033): the items every new plan starts from. */
const TemplateEditor: React.FC<{ value: TemplateItem[]; disabled: boolean; onChange: (v: TemplateItem[]) => void }> = ({ value, disabled, onChange }) => {
  const id = useId();
  const set = (i: number, next: Partial<TemplateItem>) => onChange(value.map((t, j) => (j === i ? { ...t, ...next } : t)));
  return (
    <div className="space-y-2">
      <ul className="space-y-2">
        {value.map((t, i) => (
          <li key={i} className="p-3 rounded-xl border border-line grid sm:grid-cols-6 gap-2">
            <div className="sm:col-span-3">
              <label htmlFor={`${id}-t${i}`} className={labelClass}>عنوان</label>
              <input id={`${id}-t${i}`} value={t.title} maxLength={ITEM_TITLE_MAX} onChange={(e) => set(i, { title: e.target.value })} disabled={disabled} className={inputClass} />
            </div>
            <div>
              <label htmlFor={`${id}-p${i}`} className={labelClass}>زمان</label>
              <select id={`${id}-p${i}`} value={t.phase} onChange={(e) => set(i, { phase: e.target.value as Phase })} disabled={disabled} className={inputClass}>
                {PHASES.map((p) => (
                  <option key={p.id} value={p.id}>{p.label}</option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor={`${id}-r${i}`} className={labelClass}>متولی</label>
              <select id={`${id}-r${i}`} value={t.responsible} onChange={(e) => set(i, { responsible: e.target.value as Responsible })} disabled={disabled} className={inputClass}>
                {RESPONSIBLES.map((r) => (
                  <option key={r.id} value={r.id}>{r.label}</option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-4">
              <label htmlFor={`${id}-d${i}`} className={labelClass}>شرح</label>
              <input id={`${id}-d${i}`} value={t.details} maxLength={ITEM_DETAILS_MAX} onChange={(e) => set(i, { details: e.target.value })} disabled={disabled} className={inputClass} />
            </div>
            <label className="sm:col-span-1 flex items-center gap-1.5 text-xs self-end pb-2">
              <input type="checkbox" checked={Boolean(t.gradeOneOnly)} onChange={(e) => set(i, { gradeOneOnly: e.target.checked })} disabled={disabled} /> فقط ردهٔ ۱
            </label>
            {!disabled && (
              <button type="button" onClick={() => onChange(value.filter((_, j) => j !== i))} aria-label={`حذف ${t.title}`} className="sm:col-span-1 self-end pb-2 flex items-center gap-1 text-xs font-bold text-danger-800 hover:underline">
                <Trash2 className="w-3.5 h-3.5" /> حذف
              </button>
            )}
          </li>
        ))}
      </ul>
      {!disabled && value.length < ITEMS_MAX && (
        <div className="flex gap-3">
          <button type="button" onClick={() => onChange([...value, { title: '', details: '', phase: 'W1', responsible: 'hr' }])} className="flex items-center gap-1 text-sm font-bold text-brand-strong hover:underline">
            <Plus className="w-4 h-4" /> افزودن آیتم
          </button>
          <button type="button" onClick={() => onChange(DEFAULT_TEMPLATE)} className="text-xs font-bold text-muted hover:underline">
            بازگرداندن به الگوی F-HR-033
          </button>
        </div>
      )}
    </div>
  );
};

/** A committee: its chair (who approves the minutes), its secretary (who writes them) and members. */
const CommitteeEditor: React.FC<{ label: string; value: Committee; disabled: boolean; onChange: (c: Committee) => void }> = ({ label, value, disabled, onChange }) => {
  const id = useId();
  const people = useAccountHolders();
  const select = (key: 'chairId' | 'secretaryId', title: string) => (
    <div>
      <label htmlFor={`${id}-${key}`} className={labelClass}>{title}</label>
      <SearchableSelect id={`${id}-${key}`} value={value[key] ?? ''} onChange={(e) => onChange({ ...value, [key]: e.target.value || null })} className={inputClass} disabled={disabled}>
        <option value="">تعیین نشده</option>
        {people.map((p) => (
          <option key={p.id} value={p.id}>
            {p.firstName} {p.lastName} ({p.position || p.department})
          </option>
        ))}
      </SearchableSelect>
    </div>
  );
  return (
    <div className="p-4 rounded-2xl border border-line bg-white space-y-3">
      <h3 className="text-sm font-black text-ink">{label}</h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {select('chairId', 'رئیس (تأیید صورتجلسه)')}
        {select('secretaryId', 'دبیر (نوشتن صورتجلسه)')}
      </div>
      <div>
        <span className={labelClass}>اعضا</span>
        <PeoplePicker value={value.memberIds} onChange={(memberIds) => onChange({ ...value, memberIds })} max={COMMITTEE_MEMBERS_MAX} label={`اعضای ${label}`} disabled={disabled} />
      </div>
    </div>
  );
};

/** Each unit with its head (set on the unit's page) and its deputyship, so a missing head shows at once. */
export const UnitTable: React.FC<{ settings: Pick<RecruitmentSettings, 'deputies'>; departments: string[]; note?: string }> = ({ settings, departments, note }) => {
  const { departmentPages, setActiveTab } = usePortal();
  const nameOf = useNameOf();
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-right text-xs text-muted border-b border-line">
            <th className="py-2 font-bold">واحد</th>
            <th className="py-2 font-bold">مسئول واحد</th>
            <th className="py-2 font-bold">معاونت</th>
          </tr>
        </thead>
        <tbody>
          {departments.map((d) => {
            const head = departmentPages.find((p) => p.department === d)?.headId ?? null;
            const deputy = settings.deputies.find((x) => x.departments.includes(d));
            return (
              <tr key={d} className="border-b border-line last:border-0">
                <td className="py-2 font-bold text-ink">
                  <button type="button" onClick={() => setActiveTab('departments', d)} className="hover:underline">{d}</button>
                </td>
                <td className="py-2">{head ? nameOf(head) : <span className="text-amber-800 text-xs font-bold">تعیین نشده</span>}</td>
                <td className="py-2 text-ink-soft">{deputy ? `${deputy.title || 'بی‌نام'}${deputy.personId ? ` (${nameOf(deputy.personId)})` : ' (بدون معاون)'}` : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="text-xs text-muted mt-2">{note ?? 'مسئول هر واحد در صفحهٔ همان واحد یا در «مدیریت کارکنان» تعیین می‌شود. واحدی که مسئول ندارد فقط با مدیر جذب درخواست نیرو می‌فرستد.'}</p>
    </div>
  );
};

/** «تنظیمات جذب»: deputyships, the HR manager(s) and the final approvers with their rule. */
export const RecruitmentSettingsView: React.FC = () => {
  const { setActiveTab } = usePortal();
  const { data, error } = useRecruitmentSettings(true);
  const [draft, setDraft] = useState<RecruitmentSettings | null>(null);
  const [saving, setSaving] = useState(false);
  // The page reloads whenever anything in recruitment changes; what is typed and not saved yet stays.
  const stored = useRef<string | null>(null);
  useEffect(() => {
    if (!data) return;
    const before = stored.current;
    stored.current = JSON.stringify(data.settings);
    setDraft((now) => (now && before !== null && JSON.stringify(now) !== before ? now : data.settings));
  }, [data]);

  const back = (
    <button type="button" onClick={() => setActiveTab('recruitment')} className={secondaryButtonClass}>
      <ArrowRight className="w-4 h-4" /> درخواست‌ها
    </button>
  );
  if (!data || !draft) {
    return (
      <div className="space-y-6">
        <PageHeader icon={<Settings2 />} title="تنظیمات جذب">{back}</PageHeader>
        <p className="text-sm text-muted text-center py-10" role="status">{error ? 'تنظیمات جذب در دسترس نیست.' : 'در حال دریافت…'}</p>
      </div>
    );
  }
  const readOnly = !data.canManage;
  const taken = (index: number) => {
    const map = new Map<string, string>();
    draft.deputies.forEach((d, i) => i !== index && d.departments.forEach((dep) => map.set(dep, d.title || 'معاونت دیگر')));
    return map;
  };
  const save = async () => {
    setSaving(true);
    try {
      const sources = [...new Set(draft.sources.map((line) => line.trim()).filter(Boolean))];
      const saved = await api.put<SettingsView>('/api/recruitment/settings', { ...draft, sources });
      stored.current = JSON.stringify(saved.settings);
      setDraft(saved.settings);
      toast.success('تنظیمات جذب ذخیره شد.');
      recruitmentChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };
  const missing = [draft.hrApproverIds.length === 0 && 'مدیر منابع انسانی', draft.finalApproverIds.length === 0 && 'تأیید نهایی'].filter(Boolean);

  return (
    <div className="space-y-6">
      <PageHeader icon={<Settings2 />} title="تنظیمات جذب" description="چه کسی در هر مرحلهٔ درخواست نیرو تأیید می‌کند. تغییرها روی درخواست‌های در جریان هم اثر دارد. معاونت‌ها، مدیر منابع انسانی و مدیرعامل همان «ساختار سازمانی» بخش اداری و منابع انسانی است و تغییر در یکی، در دیگری هم دیده می‌شود.">
        {back}
        {!readOnly && (
          <button type="button" onClick={save} disabled={saving} className={primaryButtonClass}>
            <Save className="w-4 h-4" /> ذخیره
          </button>
        )}
      </PageHeader>

      {missing.length > 0 && (
        <p role="alert" className="flex items-center gap-2 p-3 rounded-xl bg-amber-50 text-amber-900 text-sm font-bold">
          <AlertTriangle className="w-4 h-4 shrink-0" /> تا {missing.join(' و ')} تعیین نشود، درخواست نیرو فرستاده نمی‌شود.
        </p>
      )}

      <section className="bg-white rounded-3xl border border-line p-5 space-y-4">
        <div>
          <h2 className="text-base font-black text-ink">معاونت‌ها</h2>
          <p className="text-xs text-muted">درخواست واحدهای زیر نظر یک معاونت، بعد از مسئول واحد، نزد معاون می‌رود. واحدهای دیگر این مرحله را ندارند.</p>
        </div>
        {draft.deputies.map((d, i) => (
          <DeputyEditor
            key={d.id}
            deputy={d}
            departments={data.departments}
            takenElsewhere={taken(i)}
            disabled={readOnly}
            onChange={(next) => setDraft({ ...draft, deputies: draft.deputies.map((x, j) => (j === i ? next : x)) })}
            onRemove={() => setDraft({ ...draft, deputies: draft.deputies.filter((_, j) => j !== i) })}
          />
        ))}
        {!readOnly && draft.deputies.length < DEPUTIES_MAX && (
          <button type="button" onClick={() => setDraft({ ...draft, deputies: [...draft.deputies, newDeputyship()] })} className={secondaryButtonClass}>
            <Plus className="w-4 h-4" /> معاونت دیگر
          </button>
        )}
      </section>

      <section className="bg-white rounded-3xl border border-line p-5 space-y-3">
        <div>
          <h2 className="text-base font-black text-ink">مدیر منابع انسانی</h2>
          <p className="text-xs text-muted">نیاز اعلام‌شده را بررسی می‌کند و ردهٔ شغل را اصلاح و قطعی می‌کند. اگر چند نفر باشند، تأیید یکی کافی است.</p>
        </div>
        <PeoplePicker value={draft.hrApproverIds} onChange={(ids) => setDraft({ ...draft, hrApproverIds: ids })} max={APPROVERS_MAX} label="مدیر منابع انسانی" disabled={readOnly} />
      </section>

      <section className="bg-white rounded-3xl border border-line p-5 space-y-3">
        <div>
          <h2 className="text-base font-black text-ink">تأیید نهایی: مدیرعامل و قائم‌مقام</h2>
          <p className="text-xs text-muted">آخرین مرحلهٔ هر درخواست.</p>
        </div>
        <PeoplePicker value={draft.finalApproverIds} onChange={(ids) => setDraft({ ...draft, finalApproverIds: ids })} max={APPROVERS_MAX} label="تأییدکنندگان نهایی" disabled={readOnly} />
        <fieldset>
          <legend className={labelClass}>اگر بیش از یک نفر باشند</legend>
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input type="radio" name="final-rule" checked={draft.finalRule === 'any'} onChange={() => setDraft({ ...draft, finalRule: 'any' })} disabled={readOnly} className="accent-red-700" />
              تأیید یکی کافی است
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input type="radio" name="final-rule" checked={draft.finalRule === 'all'} onChange={() => setDraft({ ...draft, finalRule: 'all' })} disabled={readOnly} className="accent-red-700" />
              همه باید تأیید کنند
            </label>
          </div>
        </fieldset>
      </section>

      <section className="bg-white rounded-3xl border border-line p-5 space-y-3">
        <div>
          <h2 className="text-base font-black text-ink">یادآوری کارهای منتظر</h2>
          <p className="text-xs text-muted">
            طرح‌ریزی، صورتجلسهٔ کمیته، رزومه‌ها، نتیجهٔ مصاحبه، تصمیم نهایی، جامعه‌پذیری و پایان دورهٔ آزمایشی: اگر این تعداد روز کاری منتظر کسی بماند، به او (و جانشینش) یادآوری می‌شود و هر بار پس از همین مدت تکرار می‌شود. صفر یعنی بدون یادآوری. یادآوری خود «درخواست نیرو» در فرم‌ساز تنظیم می‌شود.
          </p>
        </div>
        <label htmlFor="recruitment-remind" className={labelClass}>روز کاری</label>
        <input
          id="recruitment-remind"
          type="number"
          min={0}
          max={REMIND_DAYS_MAX}
          value={draft.remindAfterDays}
          onChange={(e) => setDraft({ ...draft, remindAfterDays: Math.min(REMIND_DAYS_MAX, Math.max(0, Math.floor(Number(e.target.value) || 0))) })}
          disabled={readOnly}
          className={`${inputClass} w-32`}
        />
      </section>

      <section className="bg-white rounded-3xl border border-line p-5 space-y-3">
        <div>
          <h2 className="text-base font-black text-ink">منابع رزومه (S-HR-001)</h2>
          <p className="text-xs text-muted">برای هر متقاضی ثبت می‌شود که رزومه‌اش از کجا آمده است. هر منبع در یک خط.</p>
        </div>
        <label htmlFor="recruitment-sources" className="sr-only">منابع رزومه</label>
        <textarea
          id="recruitment-sources"
          rows={5}
          value={draft.sources.join('\n')}
          onChange={(e) => setDraft({ ...draft, sources: e.target.value.split('\n').map((line) => line.slice(0, SOURCE_MAX)).slice(0, SOURCES_MAX) })}
          onBlur={() => setDraft({ ...draft, sources: [...new Set(draft.sources.map((line) => line.trim()).filter(Boolean))] })}
          disabled={readOnly}
          className={inputClass}
        />
      </section>

      <section className="bg-white rounded-3xl border border-line p-5 space-y-3">
        <div>
          <h2 className="text-base font-black text-ink">کمیته‌های منابع انسانی</h2>
          <p className="text-xs text-muted">
            رئیس کمیتهٔ فنی طرح‌ریزی مسیر جذب (F-HR-011) را پیش از مدیرعامل تأیید می‌کند. اعضای کمیته‌ها همهٔ پست‌ها را می‌بینند و صورتجلسه می‌نویسند؛ رئیس هر کمیته صورتجلسه را تأیید می‌کند.
          </p>
        </div>
        {COMMITTEES.map((c) => (
          <CommitteeEditor
            key={c.id}
            label={c.label}
            value={draft.committees[c.id]}
            disabled={readOnly}
            onChange={(next) => setDraft({ ...draft, committees: { ...draft.committees, [c.id]: next } })}
          />
        ))}
      </section>

      <section className="bg-white rounded-3xl border border-line p-5 space-y-3">
        <div>
          <h2 className="text-base font-black text-ink">نگهداری اطلاعات متقاضیان</h2>
          <p className="text-xs text-muted">
            چند سال بعد از بسته شدن آخرین پروندهٔ یک متقاضی، نام، تماس، فایل‌ها و یادداشت مصاحبه‌کننده‌هایش خودکار پاک شود. گرید، علت رد و آمار برای ممیزی می‌ماند. پروندهٔ استخدام‌شده‌ها پاک نمی‌شود.
          </p>
        </div>
        <label htmlFor="recruitment-retention" className={labelClass}>مدت نگهداری (سال)</label>
        <input
          id="recruitment-retention"
          type="number"
          min={RETENTION_YEARS_MIN}
          max={RETENTION_YEARS_MAX}
          value={draft.retentionYears}
          onChange={(e) => setDraft({ ...draft, retentionYears: Math.min(RETENTION_YEARS_MAX, Math.max(RETENTION_YEARS_MIN, Number(e.target.value) || RETENTION_YEARS_MIN)) })}
          disabled={readOnly}
          className={`${inputClass} w-32`}
        />
      </section>

      <section className="bg-white rounded-3xl border border-line p-5 space-y-3">
        <div>
          <h2 className="text-base font-black text-ink">لینک رزومهٔ سازمانی برای متقاضی</h2>
          <p className="text-xs text-muted">
            متقاضی فرم رزومهٔ سازمانی (F-HR-017) را از خانه و با یک لینک شخصی پر می‌کند. نشانی‌ای را بنویسید که پرتال از اینترنت با آن باز می‌شود؛ اگر خالی بماند، لینک فقط از شبکهٔ داخلی شرکت کار می‌کند.
          </p>
        </div>
        <div className="grid sm:grid-cols-[1fr_auto] gap-3">
          <div>
            <label htmlFor="recruitment-public-url" className={labelClass}>آدرس اینترنتی پرتال</label>
            <input
              id="recruitment-public-url"
              type="url"
              dir="ltr"
              placeholder="https://portal.example.com"
              value={draft.publicUrl}
              onChange={(e) => setDraft({ ...draft, publicUrl: e.target.value })}
              disabled={readOnly}
              maxLength={200}
              className={inputClass}
            />
          </div>
          <div>
            <label htmlFor="recruitment-link-days" className={labelClass}>اعتبار لینک (روز)</label>
            <input
              id="recruitment-link-days"
              type="number"
              min={1}
              max={LINK_DAYS_MAX}
              value={draft.linkDays}
              onChange={(e) => setDraft({ ...draft, linkDays: Math.min(LINK_DAYS_MAX, Math.max(1, Number(e.target.value) || 1)) })}
              disabled={readOnly}
              className={`${inputClass} w-32`}
            />
          </div>
        </div>
      </section>

      <section className="bg-white rounded-3xl border border-line p-5 space-y-3">
        <div>
          <h2 className="text-base font-black text-ink">جامعه‌پذیری (W-HR-007)</h2>
          <p className="text-xs text-muted">
            با ثبت هر استخدام، پیش‌نویس برنامهٔ جامعه‌پذیری از این الگو ساخته می‌شود. منابع انسانی هر برنامه را جدا اصلاح می‌کند و مدیرعامل تأیید می‌کند. کارهای «انفورماتیک» به همکاری که اینجا انتخاب می‌کنید می‌رسد.
          </p>
        </div>
        <div className="max-w-sm">
          <label htmlFor="recruitment-it" className={labelClass}>مسئول انفورماتیک</label>
          <PersonSelect id="recruitment-it" value={draft.itPersonId} onChange={(v) => setDraft({ ...draft, itPersonId: v })} empty="تعیین نشده" />
        </div>
        <TemplateEditor value={draft.onboardingTemplate} disabled={readOnly} onChange={(v) => setDraft({ ...draft, onboardingTemplate: v })} />
      </section>

      <section className="bg-white rounded-3xl border border-line p-5 space-y-3">
        <h2 className="text-base font-black text-ink">واحدها و مسئولانشان</h2>
        <UnitTable settings={draft} departments={data.departments} />
      </section>
    </div>
  );
};
