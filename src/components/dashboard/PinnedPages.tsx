import React, { useState } from 'react';
import { Pin } from 'lucide-react';
import { mayPin, moduleInfo, type ModuleId, PINNED_MAX } from '../../../shared/modules';
import { usePortal } from '../../context/PortalContext';
import { toPersianDigits } from '../../lib/jalali';
import { useMenu } from '../../lib/useMenu';
import { useModules } from '../../lib/useModules';
import { ModuleIcon } from '../../moduleIcons';
import { LinkChooser } from '../common/LinkChooser';
import { Modal, primaryButtonClass, secondaryButtonClass } from '../common/Modal';

/** The pages this person keeps at the top of the dashboard, up to five, and the button that chooses them. */
export const PinnedPages: React.FC<{ /** Nothing at all until the person pins a page. */ quiet?: boolean }> = ({ quiet }) => {
  const { appSettings, setActiveTab } = usePortal();
  const offered = useModules();
  const [choosing, setChoosing] = useState(false);
  // One that was switched off since stays chosen, but is not shown.
  const pinned = (appSettings?.pinnedPages ?? []).filter(mayPin).filter(offered);
  if (quiet && pinned.length === 0) return null;
  return (
    <nav aria-label="صفحه‌های سنجاق‌شده" className="flex flex-wrap items-center gap-2">
      {pinned.map((id) => (
        <button
          key={id}
          type="button"
          onClick={() => setActiveTab(id)}
          className="inline-flex items-center gap-2 px-3.5 min-h-10 bg-white border border-line rounded-2xl shadow-xs text-xs font-bold text-ink hover:border-brand hover:text-brand-strong transition-colors"
        >
          <span className="text-brand-strong" aria-hidden="true">
            <ModuleIcon id={id} />
          </span>
          {moduleInfo(id).label}
        </button>
      ))}
      <button
        type="button"
        onClick={() => setChoosing(true)}
        aria-label="انتخاب صفحه‌های سنجاق‌شده"
        title="انتخاب صفحه‌های سنجاق‌شده"
        className="inline-flex items-center gap-1.5 px-3 min-h-10 rounded-2xl text-xs font-bold text-muted hover:text-brand-strong hover:bg-surface transition-colors"
      >
        <Pin className="w-4 h-4" />
        {pinned.length === 0 && 'سنجاق کردن صفحه‌های پرکاربرد'}
      </button>
      {choosing && <PinnedModal chosen={pinned} onClose={() => setChoosing(false)} />}
    </nav>
  );
};

/** Chooses the pinned pages; also opened from «چیدمان خانهٔ من», where nothing is pinned yet. */
export const PinnedModal: React.FC<{ chosen: ModuleId[]; onClose: () => void }> = ({ chosen, onClose }) => {
  const { setPinnedPages } = usePortal();
  const { groups } = useMenu();
  const [pages, setPages] = useState(chosen);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    if (await setPinnedPages(pages)) onClose();
    else setSaving(false);
  };
  return (
    <Modal
      title="صفحه‌های سنجاق‌شده"
      subtitle={`تا ${toPersianDigits(PINNED_MAX)} صفحه که بیشتر سراغشان می‌روید، بالای خانهٔ شما می‌ماند.`}
      icon={<Pin className="w-5 h-5" />}
      onClose={onClose}
      size="md"
      footer={
        <>
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            انصراف
          </button>
          <button type="button" onClick={() => void save()} disabled={saving} className={primaryButtonClass}>
            ذخیره
          </button>
        </>
      }
    >
      <LinkChooser
        chosen={pages}
        groups={groups.map((g) => ({
          id: g.id,
          label: g.label,
          options: g.items.filter((i) => mayPin(i.id) && !i.focus && !i.href && !(i.linked && groups.some((o) => o.items.some((x) => x.id === i.id && !x.linked)))).map((i) => ({ id: i.id, label: moduleInfo(i.id).label, icon: i.icon })),
        }))}
        max={PINNED_MAX}
        fullNote="برای افزودن صفحهٔ دیگر، یکی را بردارید."
        onChange={(next) => setPages(next.filter(mayPin))}
      />
    </Modal>
  );
};
