import React, { useState } from 'react';
import { RotateCcw, Store } from 'lucide-react';
import { allDesks, DEFAULT_DESKS, DESK_LINKS_MAX, DESK_PLACES, type DeskId, type DeskLink, parseDeskLink } from '../../../shared/desks';
import { MENU_GROUPS, MODULES } from '../../../shared/modules';
import { DESKS } from '../../../shared/org';
import { systemLink } from '../../../shared/systemLinks';
import { usePortal } from '../../context/PortalContext';
import { toPersianDigits } from '../../lib/jalali';
import { placeIcon, systemIcon } from '../../lib/useDeskLinks';
import type { ExternalSystem } from '../../types';
import { LinkChooser, type LinkOption } from '../common/LinkChooser';
import { Modal, primaryButtonClass, secondaryButtonClass } from '../common/Modal';

const pageOption = (id: string): LinkOption[] => {
  const link = parseDeskLink(`page:${id}`);
  return link?.kind === 'page' ? [{ id: `page:${id}`, label: link.label, icon: placeIcon(link) }] : [];
};
const PLACES = DESK_PLACES.flatMap((p) => pageOption(p.id));
const PAGES = MENU_GROUPS.filter((g) => g.id !== 'home' && g.id !== 'manage').map((g) => ({
  id: g.id,
  label: g.id === 'desk' ? 'صفحه‌های ویژهٔ نقش‌ها' : g.label,
  options: [...(g.id === 'desk' ? PLACES : []), ...MODULES.filter((m) => m.group === g.id).flatMap((m) => pageOption(m.id))],
}));

/** One without an address is not shown to anyone until «سامانه‌ها» gives it one. */
const hasAddress = (s: ExternalSystem) => systemLink(s, true) !== '';

/** What each role's desk holds in the menu. A role is given its desk where the roles are kept. */
export const DesksModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { appSettings, updateSettings } = usePortal();
  const [desk, setDesk] = useState<DeskId>('sales');
  const [draft, setDraft] = useState(() => allDesks(appSettings?.desks));
  const [touched, setTouched] = useState<ReadonlySet<DeskId>>(new Set());
  const [saving, setSaving] = useState(false);
  const change = (links: DeskLink[]) => {
    setDraft({ ...draft, [desk]: links });
    setTouched(new Set([...touched, desk]));
  };
  const save = async () => {
    setSaving(true);
    // Only the desks that were changed: another administrator may be arranging another one.
    if (await updateSettings({ desks: Object.fromEntries([...touched].map((d) => [d, draft[d]])) })) onClose();
    else setSaving(false);
  };
  const systems = (appSettings?.systems ?? []).map((s) => ({ id: `system:${s.id}`, label: hasAddress(s) ? s.name : `${s.name} (هنوز آدرس ندارد)`, icon: systemIcon(s) }));
  const isDefault = JSON.stringify(draft[desk]) === JSON.stringify(DEFAULT_DESKS[desk]);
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
          <button type="button" onClick={() => void save()} disabled={touched.size === 0 || saving} className={primaryButtonClass}>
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
              onClick={() => setDesk(d.id)}
              className={`px-3 min-h-10 rounded-xl text-xs font-bold border transition-colors ${desk === d.id ? 'bg-ink text-white border-ink' : 'bg-white text-ink-soft border-line hover:border-line-strong'}`}
            >
              {d.label} {draft[d.id].length > 0 && toPersianDigits(draft[d.id].length)}
            </button>
          ))}
        </div>
        {draft[desk].length === 0 && <p className="p-3 rounded-xl bg-surface text-xs text-muted">این میز خالی است و در منوی کسی دیده نمی‌شود. از فهرست زیر انتخاب کنید.</p>}
        <LinkChooser
          key={desk}
          chosen={draft[desk]}
          groups={[{ id: 'systems', label: 'سامانه‌ها', options: systems }, ...[...PAGES].sort((a, b) => Number(b.id === 'desk') - Number(a.id === 'desk'))]}
          max={DESK_LINKS_MAX}
          fullNote={`هر میز حداکثر ${toPersianDigits(DESK_LINKS_MAX)} پیوند دارد.`}
          onChange={change}
        />
        {!isDefault && (
          <button type="button" onClick={() => change(DEFAULT_DESKS[desk])} className="inline-flex items-center gap-1.5 min-h-10 text-xs font-bold text-muted hover:text-ink">
            <RotateCcw className="w-3.5 h-3.5" /> بازگشت این میز به پیش‌فرض
          </button>
        )}
      </div>
    </Modal>
  );
};
