import React, { useState } from 'react';
import { Plus, RotateCcw, Store } from 'lucide-react';
import { allDesks, allExtras, DEFAULT_DESKS, DEFAULT_EXTRAS, DESK_EXTRAS_MAX, DESK_FORMS, DESK_LINKS_MAX, DESK_PLACES, type DeskId, deskLabel, type DeskLink, parseDeskLink, SHELF_NAME_MAX, shelfNames } from '../../../shared/desks';
import { MENU_GROUPS, MODULES } from '../../../shared/modules';
import { DESKS } from '../../../shared/org';
import { systemLink } from '../../../shared/systemLinks';
import { usePortal } from '../../context/PortalContext';
import { featureOn } from '../../lib/features';
import { toPersianDigits } from '../../lib/jalali';
import { placeIcon, shelfIcon, systemIcon } from '../../lib/useDeskLinks';
import type { ExternalSystem } from '../../types';
import { LinkChooser, type LinkOption } from '../common/LinkChooser';
import { inputClass, Modal, primaryButtonClass, secondaryButtonClass } from '../common/Modal';

const pageOption = (id: string): LinkOption[] => {
  const link = parseDeskLink(`page:${id}`);
  return link?.kind === 'page' ? [{ id: `page:${id}`, label: link.label, icon: placeIcon(link) }] : [];
};
const isForm = (id: string) => DESK_FORMS.some((f) => f.id === id);
const PLACES = DESK_PLACES.filter((p) => !isForm(p.id)).flatMap((p) => pageOption(p.id));
const FORMS = DESK_FORMS.flatMap((p) => pageOption(p.id));
const PAGES = MENU_GROUPS.filter((g) => g.id !== 'home' && g.id !== 'manage').map((g) => ({
  id: g.id,
  label: g.id === 'desk' ? 'صفحه‌های ویژهٔ نقش‌ها' : g.label,
  options: [...(g.id === 'desk' ? PLACES : []), ...MODULES.filter((m) => m.group === g.id).flatMap((m) => pageOption(m.id))],
}));

/** One without an address is not shown to anyone until «سامانه‌ها» gives it one. */
const hasAddress = (s: ExternalSystem) => systemLink(s, true) !== '';

/** What each role's desk holds in the menu, and what single roles have besides it. A role is given its desk where the roles are kept. */
export const DesksModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { appSettings, updateSettings, org, documents, setActiveTab } = usePortal();
  const [desk, setDesk] = useState<DeskId>('sales');
  /** '' is the desk itself; otherwise the role whose own links are arranged. */
  const [role, setRole] = useState('');
  const [draft, setDraft] = useState(() => allDesks(appSettings?.desks));
  const [extras, setExtras] = useState(() => allExtras(appSettings?.deskExtras));
  const [touched, setTouched] = useState<ReadonlySet<DeskId>>(new Set());
  const [extrasTouched, setExtrasTouched] = useState(false);
  const [added, setAdded] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const roles = org.roles.filter((r) => r.desk === desk);
  const chosen = role ? (extras[role] ?? []) : draft[desk];
  const max = role ? DESK_EXTRAS_MAX : DESK_LINKS_MAX;
  const change = (links: DeskLink[]) => {
    if (role) {
      setExtras({ ...extras, [role]: links });
      setExtrasTouched(true);
      return;
    }
    setDraft({ ...draft, [desk]: links });
    setTouched(new Set([...touched, desk]));
  };
  const save = async () => {
    setSaving(true);
    // Only the desks that were changed: another administrator may be arranging another one.
    const desks = Object.fromEntries([...touched].map((d) => [d, draft[d]]));
    if (await updateSettings({ ...(touched.size > 0 ? { desks } : {}), ...(extrasTouched ? { deskExtras: extras } : {}) })) onClose();
    else setSaving(false);
  };
  const systems = (appSettings?.systems ?? []).map((s) => ({ id: `system:${s.id}`, label: hasAddress(s) ? s.name : `${s.name} (هنوز آدرس ندارد)`, icon: systemIcon(s) }));
  const shelves = [...new Set([...shelfNames(null, null), ...shelfNames(draft, extras), ...(appSettings?.documentCategories ?? []), ...documents.map((d) => d.category), ...added])].flatMap((category) =>
    parseDeskLink(`docs:${category}`) ? [{ id: `docs:${category}`, label: category, icon: shelfIcon() }] : [],
  );
  const addShelf = () => {
    const link = `docs:${name.trim()}`;
    if (!parseDeskLink(link)) return;
    setAdded([...added, name.trim()]);
    if (!chosen.includes(link) && chosen.length < max) change([...chosen, link]);
    setName('');
  };
  const start = role ? (DEFAULT_EXTRAS[role] ?? []) : DEFAULT_DESKS[desk];
  const isDefault = JSON.stringify(chosen) === JSON.stringify(start);
  // What the desk already gives to all of its roles is not offered to one of them again.
  const offered = (options: LinkOption[]) => (role ? options.filter((o) => !draft[desk].includes(o.id)) : options);
  const groups = [
    { id: 'docs', label: 'قفسه‌های اسناد', options: shelves },
    { id: 'forms', label: 'فرم‌ها', options: FORMS },
    { id: 'systems', label: 'سامانه‌ها', options: systems },
    ...[...PAGES].sort((a, b) => Number(b.id === 'desk') - Number(a.id === 'desk')),
  ].map((g) => ({ ...g, options: offered(g.options) }));
  return (
    <Modal
      title="میزهای نقش در منو"
      subtitle="هر همکار میز نقش خودش را در منو می‌بیند. صفحه‌ای که کسی اجازهٔ دیدنش را ندارد، برای او نشان داده نمی‌شود."
      icon={<Store className="w-5 h-5" />}
      onClose={onClose}
      size="lg"
      footer={
        <>
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            انصراف
          </button>
          <button type="button" onClick={() => void save()} disabled={(touched.size === 0 && !extrasTouched) || saving} className={primaryButtonClass}>
            ذخیره
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="میزها">
          {DESKS.map((d) => (
            <button
              key={d.id}
              type="button"
              role="tab"
              aria-selected={desk === d.id}
              onClick={() => {
                setDesk(d.id);
                setRole('');
              }}
              className={`px-3 min-h-10 rounded-xl text-xs font-bold border transition-colors ${desk === d.id ? 'bg-ink text-white border-ink' : 'bg-white text-ink-soft border-line hover:border-line-strong'}`}
            >
              {d.label} {draft[d.id].length > 0 && toPersianDigits(draft[d.id].length)}
            </button>
          ))}
        </div>
        {roles.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="برای چه کسی">
            {[{ id: '', name: `همهٔ میز ${deskLabel(desk)}` }, ...roles].map((r) => (
              <button
                key={r.id}
                type="button"
                aria-pressed={role === r.id}
                onClick={() => setRole(r.id)}
                className={`px-3 min-h-9 rounded-full text-xs font-bold border transition-colors ${role === r.id ? 'bg-brand-soft text-brand-strong border-brand' : 'bg-white text-ink-soft border-line hover:border-line-strong'}`}
              >
                {r.id ? `فقط ${r.name}` : r.name} {r.id && (extras[r.id]?.length ?? 0) > 0 && toPersianDigits(extras[r.id].length)}
              </button>
            ))}
          </div>
        )}
        {chosen.length === 0 && (
          <p className="p-3 rounded-xl bg-surface text-xs text-muted">{role ? 'این نقش چیزی بیشتر از میزش ندارد. از فهرست زیر انتخاب کنید.' : 'این میز خالی است و در منوی کسی دیده نمی‌شود. از فهرست زیر انتخاب کنید.'}</p>
        )}
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            addShelf();
          }}
        >
          <label className="flex-1 min-w-48 text-xs font-bold text-muted space-y-1.5">
            <span className="block">قفسهٔ تازه برای اسناد</span>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={SHELF_NAME_MAX} placeholder="مثلاً نمونه پروژه‌ها" className={inputClass} />
          </label>
          <button type="submit" disabled={!name.trim() || chosen.length >= max} className={secondaryButtonClass}>
            <Plus className="w-4 h-4" /> افزودن
          </button>
        </form>
        <p className="text-xs text-muted leading-relaxed">هر قفسه یک دستهٔ «اسناد و فرم‌ها» است و همیشه آخرین نسخه را نشان می‌دهد. قفسهٔ خالی را فقط مسئول اسناد می‌بیند تا پرش کند.</p>
        <LinkChooser
          key={`${desk}/${role}`}
          chosen={chosen}
          groups={groups}
          max={max}
          fullNote={role ? `هر نقش حداکثر ${toPersianDigits(max)} پیوند جدا دارد.` : `هر میز حداکثر ${toPersianDigits(max)} پیوند دارد.`}
          onChange={change}
        />
        <div className="flex flex-wrap items-center gap-4">
          {!isDefault && (
            <button type="button" onClick={() => change(start)} className="inline-flex items-center gap-1.5 min-h-10 text-xs font-bold text-muted hover:text-ink">
              <RotateCcw className="w-3.5 h-3.5" /> بازگشت {role ? 'این نقش' : 'این میز'} به پیش‌فرض
            </button>
          )}
          {featureOn(appSettings, 'roleHome') && touched.size === 0 && !extrasTouched && draft[desk].some((l) => l.startsWith('docs:')) && (
            <button type="button" onClick={() => setActiveTab('desk', desk)} className="min-h-10 text-xs font-bold text-brand hover:underline">
              دیدن صفحهٔ میز {deskLabel(desk)}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
};
