import React, { useState } from 'react';
import { ArrowUp, Pin, X } from 'lucide-react';
import { mayPin, moduleInfo, type ModuleId, PINNED_MAX } from '../../../shared/modules';
import { usePortal } from '../../context/PortalContext';
import { toPersianDigits } from '../../lib/jalali';
import { useMenu } from '../../lib/useMenu';
import { useModules } from '../../lib/useModules';
import { ModuleIcon } from '../../moduleIcons';
import { Modal, primaryButtonClass, secondaryButtonClass } from '../common/Modal';

/** The pages this person keeps at the top of the dashboard, up to five, and the button that chooses them. */
export const PinnedPages: React.FC = () => {
  const { appSettings, setActiveTab } = usePortal();
  const offered = useModules();
  const [choosing, setChoosing] = useState(false);
  // One that was switched off since stays chosen, but is not shown.
  const pinned = (appSettings?.pinnedPages ?? []).filter(mayPin).filter(offered);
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

const PinnedModal: React.FC<{ chosen: ModuleId[]; onClose: () => void }> = ({ chosen, onClose }) => {
  const { setPinnedPages } = usePortal();
  const { groups } = useMenu();
  const [pages, setPages] = useState(chosen);
  const [saving, setSaving] = useState(false);
  const full = pages.length >= PINNED_MAX;
  const save = async () => {
    setSaving(true);
    if (await setPinnedPages(pages)) onClose();
    else setSaving(false);
  };
  const up = (i: number) => setPages(pages.map((id, at) => (at === i - 1 ? pages[i] : at === i ? pages[i - 1] : id)));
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
      <div className="space-y-4">
        {pages.length > 0 && (
          <ol aria-label="ترتیب سنجاق‌ها" className="space-y-1.5">
            {pages.map((id, i) => (
              <li key={id} className="flex items-center gap-2 px-3 py-1.5 bg-surface rounded-xl text-xs font-bold text-ink">
                <ModuleIcon id={id} />
                <span className="flex-1">{moduleInfo(id).label}</span>
                <button type="button" onClick={() => up(i)} disabled={i === 0} aria-label={`بالا بردن ${moduleInfo(id).label}`} className="p-2 rounded-lg hover:bg-white disabled:opacity-30">
                  <ArrowUp className="w-4 h-4" />
                </button>
                <button type="button" onClick={() => setPages(pages.filter((p) => p !== id))} aria-label={`برداشتن ${moduleInfo(id).label}`} className="p-2 rounded-lg hover:bg-white">
                  <X className="w-4 h-4" />
                </button>
              </li>
            ))}
          </ol>
        )}
        {full && <p className="text-xs text-muted">برای افزودن صفحهٔ دیگر، یکی را بردارید.</p>}
        {groups.map((g) => {
          const rest = g.items.filter((i) => mayPin(i.id) && !pages.includes(i.id));
          return rest.length === 0 ? null : (
            <section key={g.id} aria-label={g.label} className="space-y-1.5">
              <h3 className="text-xs font-bold text-muted">{g.label}</h3>
              <div className="flex flex-wrap gap-2">
                {rest.map((i) => (
                  <button
                    key={i.id}
                    type="button"
                    disabled={full}
                    onClick={() => setPages([...pages, i.id])}
                    className="inline-flex items-center gap-2 px-3 min-h-9 bg-white border border-line rounded-xl text-xs font-bold text-ink-soft hover:border-brand disabled:opacity-40"
                  >
                    {i.icon} {moduleInfo(i.id).label}
                  </button>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </Modal>
  );
};
