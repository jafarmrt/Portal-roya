import React, { useId, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, Eye, EyeOff, FolderPlus, Lock, Monitor, Pencil, RotateCcw, Smartphone, Trash2, Undo2 } from 'lucide-react';
import { type FeatureKey, FEATURES, type FeatureState, featureState } from '../../../../shared/features';
import {
  addGroup,
  DESK_GROUP,
  editEntry,
  entryId,
  isGroup,
  mayHide,
  mayRemoveGroup,
  MENU_GROUPS_MAX,
  MENU_NAME_MAX,
  MENU_TEMPLATES,
  type MenuEntry,
  type MenuLayout,
  moveEntry,
  placePage,
  removeGroup,
  shownMenu,
  unplacedPages,
} from '../../../../shared/menuLayout';
import { mayOpen, type ModuleId, moduleInfo } from '../../../../shared/modules';
import { sameSetting } from '../../../../shared/settingsCentre';
import { usePortal } from '../../../context/PortalContext';
import { eventInMenu } from '../../../lib/eventInMenu';
import { groupIcon } from '../../../lib/menuIcons';
import { useShelves } from '../../../lib/useShelves';
import { ModuleIcon } from '../../../moduleIcons';
import { inputClass, secondaryButtonClass } from '../../common/Modal';
import { Card, chipClass } from './parts';
import { useCentre, useSetting } from './store';

const iconButton = 'p-2 rounded-lg text-muted hover:text-ink hover:bg-white disabled:opacity-30 disabled:hover:bg-transparent';
const OUTSIDE = '';

/** The state of every part as it stands in the settings, unsaved changes included. */
function useStates() {
  const centre = useCentre();
  const states = Object.fromEntries(FEATURES.filter((f) => centre.has(`feature.${f.key}`)).map((f) => [f.key, centre.value<FeatureState>(`feature.${f.key}`)]));
  return (id: ModuleId): FeatureState => {
    const { feature } = moduleInfo(id);
    return feature ? featureState({ states }, feature as FeatureKey) : 'on';
  };
}

/** A page's own name; inside a group it may be another one («منتظر من و سپرده‌ها» under «کار من»). */
const ownName = (id: ModuleId, inGroup: boolean) => (inGroup && moduleInfo(id).menuLabel) || moduleInfo(id).label;
const nameOf = (entry: MenuEntry, inGroup = false) => (isGroup(entry) ? entry.name : (entry.name ?? ownName(entry.page, inGroup)));

/** One line of the menu: its name, and the buttons that move, rename and hide it. */
const Row: React.FC<{
  entry: MenuEntry;
  first: boolean;
  last: boolean;
  /** Said when its part is not on for everyone, so a page that is not seen has its reason beside it. */
  note?: string;
  inGroup?: boolean;
  onMove: (by: -1 | 1) => void;
  onEdit: (change: { name?: string; hidden?: boolean }) => void;
  children?: React.ReactNode;
}> = ({ entry, first, last, note, inGroup, onMove, onEdit, children }) => {
  const [naming, setNaming] = useState(false);
  const group = isGroup(entry);
  const name = nameOf(entry, inGroup);
  const own = group ? '' : ownName(entry.page, Boolean(inGroup));
  return (
    <div className={`flex flex-wrap items-center gap-x-1 gap-y-1.5 px-3 py-1 rounded-xl ${group ? 'bg-surface-soft' : 'bg-surface'}`}>
      <span className={`shrink-0 me-1.5 ${entry.hidden ? 'text-faint' : 'text-brand-strong'}`} aria-hidden="true">
        {group ? groupIcon(entry.group, entry.pages[0]?.page) : <ModuleIcon id={entry.page} />}
      </span>
      <span className="flex-1 min-w-32 py-1.5">
        {naming ? (
          <input
            autoFocus
            aria-label={`نام ${group ? 'گروه' : own}`}
            value={group ? entry.name : (entry.name ?? own)}
            maxLength={MENU_NAME_MAX}
            onChange={(e) => onEdit({ name: e.target.value })}
            onBlur={() => {
              // An emptied name goes back to the page's own.
              if (!group && (!entry.name?.trim() || entry.name.trim() === own)) onEdit({ name: undefined });
              setNaming(false);
            }}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === 'Escape') && e.currentTarget.blur()}
            className={`${inputClass} !py-1.5 text-xs`}
          />
        ) : (
          <span className={`block text-xs ${group ? 'font-black' : 'font-bold'} ${entry.hidden ? 'text-muted line-through decoration-line-strong' : 'text-ink'}`}>{name || 'بی‌نام'}</span>
        )}
        {!naming && (note || (!group && entry.name)) && (
          <span className="block text-[11px] text-muted">{[!group && entry.name ? `نام اصلی: ${own}` : '', note].filter(Boolean).join(' · ')}</span>
        )}
      </span>
      <span className="flex items-center ms-auto">
        {children}
        <button type="button" onClick={() => setNaming(true)} aria-label={`تغییر نام ${name}`} title="تغییر نام" className={iconButton}>
          <Pencil className="w-4 h-4" />
        </button>
        <button type="button" onClick={() => onMove(-1)} disabled={first} aria-label={`بالا بردن ${name}`} title="بالا" className={iconButton}>
          <ArrowUp className="w-4 h-4" />
        </button>
        <button type="button" onClick={() => onMove(1)} disabled={last} aria-label={`پایین بردن ${name}`} title="پایین" className={iconButton}>
          <ArrowDown className="w-4 h-4" />
        </button>
        {mayHide(entry) ? (
          <button type="button" onClick={() => onEdit({ hidden: !entry.hidden })} aria-pressed={Boolean(entry.hidden)} aria-label={`پنهان کردن ${name}`} title={entry.hidden ? 'نمایش در منو' : 'پنهان کردن از منو'} className={iconButton}>
            {entry.hidden ? <EyeOff className="w-4 h-4 text-danger-700" /> : <Eye className="w-4 h-4" />}
          </button>
        ) : (
          <span className="p-2 text-faint" role="img" aria-label="همیشه در منو" title="این گزینه همیشه در منو می‌ماند تا راه برگشت بسته نشود.">
            <Lock className="w-4 h-4" />
          </span>
        )}
      </span>
    </div>
  );
};

type Viewer = 'colleague' | 'admin' | 'guest';
const VIEWERS: { id: Viewer; label: string }[] = [
  { id: 'colleague', label: 'همکار' },
  { id: 'admin', label: 'مدیر سامانه' },
  { id: 'guest', label: 'مهمان' },
];

/** The menu as a colleague, the administrator or a visitor will have it once this is published. */
const Preview: React.FC<{ layout: MenuLayout; stateOf: (id: ModuleId) => FeatureState }> = ({ layout, stateOf }) => {
  const { specialEvent } = usePortal();
  const centre = useCentre();
  const shelves = useShelves();
  const [viewer, setViewer] = useState<Viewer>('colleague');
  const [device, setDevice] = useState<'computer' | 'phone'>('computer');
  const [open, setOpen] = useState<string | null>(null);
  const event = specialEvent?.event ?? null;

  const isAdmin = viewer === 'admin';
  const rights = { isGuest: viewer === 'guest', isAdmin, can: () => isAdmin, guestDirectory: centre.value<boolean>('portal.guestDirectory') };
  const offered = (id: ModuleId) => {
    const state = stateOf(id);
    if (state === 'off' || (state === 'preview' && !isAdmin) || !mayOpen(id, rights)) return false;
    // «جذب و استخدام» is only for managers and the people of a request.
    if (id === 'recruitment') return isAdmin;
    if (id === 'desk') return shelves.length > 0;
    if (id === 'event') return eventInMenu(specialEvent) && (isAdmin || event?.status === 'active');
    return true;
  };
  const menu = shownMenu(layout, offered);
  const labelOf = (entry: MenuEntry, inGroup = false) => (!isGroup(entry) && entry.page === 'event' && !entry.name && event ? event.title : nameOf(entry, inGroup));
  const opened = menu.find((e) => entryId(e) === open);
  return (
    <Card title="پیش‌نمایش" hint="هر تغییری که پایین بدهید همین‌جا دیده می‌شود. تا منتشر نکنید کس دیگری آن را نمی‌بیند.">
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="منوی چه کسی">
          {VIEWERS.map((v) => (
            <button key={v.id} type="button" aria-pressed={viewer === v.id} onClick={() => setViewer(v.id)} className={chipClass(viewer === v.id)}>{v.label}</button>
          ))}
        </div>
        <div className="flex gap-1.5" role="group" aria-label="روی چه دستگاهی">
          <button type="button" aria-pressed={device === 'computer'} onClick={() => setDevice('computer')} className={`${chipClass(device === 'computer')} inline-flex items-center gap-1.5`}><Monitor className="w-3.5 h-3.5" /> رایانه</button>
          <button type="button" aria-pressed={device === 'phone'} onClick={() => setDevice('phone')} className={`${chipClass(device === 'phone')} inline-flex items-center gap-1.5`}><Smartphone className="w-3.5 h-3.5" /> گوشی</button>
        </div>
      </div>
      <div role="region" aria-label="پیش‌نمایش منو">
        {device === 'computer' ? (
          <div className="rounded-2xl border border-line overflow-hidden">
            <div className="flex flex-wrap gap-1 p-2 bg-brand-deep text-on-brand-muted">
              {menu.map((e) => {
                const id = entryId(e);
                return isGroup(e) ? (
                  <button key={id} type="button" aria-expanded={open === id} onClick={() => setOpen(open === id ? null : id)} className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold ${open === id ? 'bg-brand text-white' : 'hover:bg-white/10'}`}>
                    {groupIcon(e.group, e.pages[0]?.page)} {e.name} <ChevronDown className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <span key={id} className="flex items-center gap-2 px-3 py-2 text-xs font-semibold">
                    <ModuleIcon id={e.page} /> {labelOf(e)}
                  </span>
                );
              })}
            </div>
            {opened && isGroup(opened) ? (
              <ul className="p-3 bg-surface-soft flex flex-wrap gap-2" aria-label={opened.name}>
                {opened.pages.map((p) => (
                  <li key={p.page} className="flex items-center gap-2 px-3 py-2 rounded-xl bg-white border border-line text-xs font-semibold text-ink">
                    <ModuleIcon id={p.page} /> {labelOf(p, true)}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-3 py-2.5 text-xs text-muted">روی هر گروه بزنید تا گزینه‌هایش را ببینید. اگر نوار جا نداشته باشد، آخرین گزینه‌ها در «بیشتر» می‌روند.</p>
            )}
          </div>
        ) : (
          <div className="max-w-xs rounded-3xl border border-line bg-surface-soft p-3 space-y-3 max-h-120 overflow-y-auto">
            {menu.map((e) => (
              <div key={entryId(e)} className="space-y-1">
                {isGroup(e) && <p className="px-2 text-xs font-bold text-muted">{e.name}</p>}
                <ul className="bg-white border border-line rounded-2xl divide-y divide-line">
                  {(isGroup(e) ? e.pages : [e]).map((p) => (
                    <li key={p.page} className="flex items-center gap-3 px-3 py-2.5 text-xs font-bold text-ink">
                      <span className="text-brand-strong"><ModuleIcon id={p.page} /></span> {labelOf(p, isGroup(e))}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </div>
      <p className="text-xs text-muted leading-relaxed">
        {viewer === 'colleague' && 'همکارِ بدون اجازهٔ ویژه. '}
        «سامانه‌ها» روی گوشی همیشه در منوست، و پیوندهای میز هر نقش در گروه «میز من» می‌آید. دکمه‌های نوار پایین گوشی ثابت‌اند، ولی صفحه‌ای که پنهان کنید از آن هم برداشته می‌شود.
      </p>
    </Card>
  );
};

/** «منوساز»: the order, names, groups and visibility of the menu, seen here first and published with the save bar. */
export const MenuBuilderPage: React.FC = () => {
  const { featureOn } = usePortal();
  const { value: saved, set, problem } = useSetting<MenuLayout | null>('portal.menu');
  const centre = useCentre();
  const stateOf = useStates();
  const [groupName, setGroupName] = useState('');
  const newGroupId = useId();
  // Nothing published or changed yet: the menu this person has now.
  const start = MENU_TEMPLATES.find((t) => t.id === (featureOn('myWork') ? 'grouped' : 'classic'))!;
  const layout = saved ?? start.layout;
  const published = centre.saved<MenuLayout | null>('portal.menu') !== null;
  const changed = centre.changed('portal.menu');
  const groups = layout.entries.filter(isGroup);
  const waiting = saved ? unplacedPages(layout) : [];

  const noteOf = (id: ModuleId) => {
    const state = stateOf(id);
    if (state === 'off') return 'این بخش خاموش است و دیده نمی‌شود';
    if (state === 'preview') return 'پیش‌نمایش: فقط مدیر سامانه و گروه آزمایشی';
    return id === 'event' ? 'فقط تا پایان نمایش رویداد' : undefined;
  };
  const place = (id: ModuleId, now: string) => (
    <select aria-label={`جای ${moduleInfo(id).label}`} title="در کدام گروه" value={now} onChange={(e) => set(placePage(layout, id, e.target.value || null))} className="max-w-32 sm:max-w-40 rounded-lg border border-line-strong bg-white px-2 py-1.5 text-xs text-ink">
      <option value={OUTSIDE}>بیرون از گروه‌ها</option>
      {groups.map((g) => (
        <option key={g.group} value={g.group}>{g.name}</option>
      ))}
    </select>
  );
  const rowOf = (entry: MenuEntry, i: number, list: readonly MenuEntry[], extra: React.ReactNode, note?: string, inGroup = false) => (
    <Row entry={entry} first={i === 0} last={i === list.length - 1} note={note} inGroup={inGroup} onMove={(by) => set(moveEntry(layout, entryId(entry), by))} onEdit={(change) => set(editEntry(layout, entryId(entry), change))}>
      {extra}
    </Row>
  );

  return (
    <>
      <Preview layout={layout} stateOf={stateOf} />
      <Card
        id="settings-portal.menu"
        title="چیدن منو"
        hint="گزینه‌ها را جابه‌جا کنید، نام دیگری بگذارید، در گروه‌ها بچینید یا پنهان کنید. پنهان کردن فقط گزینه را از منو برمی‌دارد؛ خود بخش با لینک و جست‌وجو باز می‌شود. برای خاموش کردن کامل یک بخش به «بخش‌های پرتال» بروید."
      >
        <p role="status" className={`p-3 rounded-xl border text-xs leading-relaxed ${changed ? 'bg-amber-50 border-amber-200 text-amber-950' : 'bg-surface border-line text-ink-soft'}`}>
          {changed
            ? 'تغییرها هنوز منتشر نشده و کسی آن‌ها را نمی‌بیند. پیش‌نمایش را ببینید و در نوار پایین «انتشار منو» را بزنید.'
            : published
              ? 'این منو منتشر شده و همه همین را می‌بینند. با به‌روزرسانی پرتال هم عوض نمی‌شود تا خودتان دوباره منتشر کنید.'
              : 'هنوز منویی منتشر نکرده‌اید و همه همان منوی فعلی خودشان را می‌بینند. فهرست زیر منوی فعلی شماست؛ از همین شروع کنید یا الگوی دیگری بردارید.'}
        </p>
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="شروع از یک الگو">
          <span className="text-xs font-bold text-muted">شروع از:</span>
          {MENU_TEMPLATES.map((t) => (
            <button key={t.id} type="button" title={t.hint} aria-pressed={sameSetting(layout, t.layout)} onClick={() => set(t.layout)} className={chipClass(sameSetting(layout, t.layout))}>{t.label}</button>
          ))}
          {changed && (
            <button type="button" onClick={() => centre.revert('portal.menu')} className="inline-flex items-center gap-1.5 min-h-9 px-2 text-xs font-bold text-muted hover:text-ink">
              <Undo2 className="w-3.5 h-3.5" /> دور ریختن تغییرها
            </button>
          )}
          {published && saved !== null && (
            <button type="button" onClick={() => set(null)} className="inline-flex items-center gap-1.5 min-h-9 px-2 text-xs font-bold text-muted hover:text-ink">
              <RotateCcw className="w-3.5 h-3.5" /> برداشتن این منو و برگشت به منوی اولیه
            </button>
          )}
        </div>
        {problem && <p role="alert" className="text-xs font-bold text-danger-700">{problem}</p>}

        {waiting.length > 0 && (
          <section aria-label="صفحه‌های تازه" className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-2">
            <p className="text-xs text-emerald-950 leading-relaxed">این صفحه‌ها با نسخهٔ تازه آمده‌اند و هنوز در منو نیستند. هر وقت خواستید جایشان را بدهید؛ تا آن موقع منو عوض نمی‌شود.</p>
            <div className="flex flex-wrap gap-2">
              {waiting.map((id) => (
                <button key={id} type="button" onClick={() => set(placePage(layout, id, null))} className="inline-flex items-center gap-1.5 px-3 min-h-9 bg-white border border-line rounded-xl text-xs font-bold text-ink hover:border-brand">
                  <ModuleIcon id={id} /> افزودن {moduleInfo(id).label}
                </button>
              ))}
            </div>
          </section>
        )}

        <ol className="space-y-2" aria-label="گزینه‌های منو">
          {layout.entries.map((e, i) =>
            isGroup(e) ? (
              <li key={entryId(e)} className="rounded-2xl border border-line p-1.5 space-y-1.5">
                {rowOf(
                  e,
                  i,
                  layout.entries,
                  mayRemoveGroup(e.group) && (
                    <button type="button" onClick={() => set(removeGroup(layout, e.group))} aria-label={`حذف گروه ${e.name}`} title="حذف گروه؛ گزینه‌هایش بیرون می‌آیند" className={iconButton}>
                      <Trash2 className="w-4 h-4" />
                    </button>
                  ),
                  e.hidden ? 'گروه و همهٔ گزینه‌هایش پنهان است' : e.group === DESK_GROUP ? 'پیوندهای میز نقش هر همکار هم اینجا می‌آید' : undefined,
                )}
                <ol className="space-y-1 ps-3 sm:ps-6" aria-label={`گزینه‌های ${e.name}`}>
                  {e.pages.map((p, j) => (
                    <li key={p.page}>{rowOf(p, j, e.pages, place(p.page, e.group), noteOf(p.page), true)}</li>
                  ))}
                  {e.pages.length === 0 && <li className="px-3 py-2 text-xs text-muted">هنوز گزینه‌ای ندارد؛ از فهرستِ کنار هر گزینه، این گروه را انتخاب کنید. گروه خالی در منو دیده نمی‌شود.</li>}
                </ol>
              </li>
            ) : (
              <li key={entryId(e)}>{rowOf(e, i, layout.entries, place(e.page, OUTSIDE), noteOf(e.page))}</li>
            ),
          )}
        </ol>

        {groups.length < MENU_GROUPS_MAX && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const name = groupName.trim();
              if (!name) return;
              set(addGroup(layout, name));
              setGroupName('');
            }}
            className="flex flex-wrap items-center gap-2"
          >
            <label htmlFor={newGroupId} className="text-xs font-bold text-ink">گروه تازه</label>
            <input id={newGroupId} value={groupName} maxLength={MENU_NAME_MAX} onChange={(e) => setGroupName(e.target.value)} placeholder="نام گروه" className={`${inputClass} !w-48`} />
            <button type="submit" disabled={!groupName.trim()} className={secondaryButtonClass}>
              <FolderPlus className="w-4 h-4" /> افزودن گروه
            </button>
          </form>
        )}
      </Card>
    </>
  );
};
