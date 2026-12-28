import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { ChevronLeft, Settings2, Store } from 'lucide-react';
import type { WorkSettings } from '../../../shared/inbox';
import { usePortal } from '../../context/PortalContext';
import { api, errorMessage } from '../../lib/api';
import { tabOn } from '../../lib/features';
import { toPersianDigits } from '../../lib/jalali';
import { inputClass, labelClass, Modal, primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { SkeletonRows } from '../common/Placeholder';

/** For everyone: the morning summary (on or off, and from which hour), and what heads of units see. */
export const WorkSettingsModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { setActiveTab, appSettings } = usePortal();
  const [draft, setDraft] = useState<WorkSettings | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    api
      .get<WorkSettings>('/api/inbox/settings')
      .then(setDraft)
      .catch((err) => {
        toast.error(errorMessage(err));
        onClose();
      });
    // Read once, when the window opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const save = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      await api.put('/api/inbox/settings', draft);
      toast.success('تنظیم «کار من» ذخیره شد.');
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
      setSaving(false);
    }
  };
  return (
    <Modal
      title="تنظیم «کار من»"
      subtitle="برای همهٔ همکارانی که «کار من» برایشان روشن است."
      icon={<Settings2 className="w-5 h-5" />}
      onClose={onClose}
      size="md"
      footer={
        <>
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            انصراف
          </button>
          <button type="button" onClick={() => void save()} disabled={!draft || saving} className={primaryButtonClass}>
            ذخیره
          </button>
        </>
      }
    >
      {!draft ? (
        <SkeletonRows rows={2} />
      ) : (
        <div className="space-y-4">
          <p className="text-xs text-muted leading-relaxed">خلاصهٔ صبح یک اعلان در روزهای کاری است که می‌گوید چند مورد منتظر هر همکار است. به کسی که چیزی منتظرش نیست فرستاده نمی‌شود.</p>
          <label className="flex items-center gap-2 text-sm font-bold text-ink cursor-pointer">
            <input type="checkbox" checked={draft.digest} onChange={(e) => setDraft({ ...draft, digest: e.target.checked })} className="w-4 h-4 accent-red-700" />
            خلاصهٔ صبح فرستاده شود
          </label>
          <div>
            <label htmlFor="digest-hour" className={labelClass}>
              از ساعت
            </label>
            <select id="digest-hour" value={draft.digestHour} disabled={!draft.digest} onChange={(e) => setDraft({ ...draft, digestHour: Number(e.target.value) })} className={inputClass}>
              {Array.from({ length: 24 }, (_, h) => (
                <option key={h} value={h}>
                  {toPersianDigits(String(h).padStart(2, '0'))}:{toPersianDigits('00')}
                </option>
              ))}
            </select>
          </div>
          <div className="pt-4 border-t border-line space-y-3">
            <label className="flex items-center gap-2 text-sm font-bold text-ink cursor-pointer">
              <input type="checkbox" checked={draft.unitView} onChange={(e) => setDraft({ ...draft, unitView: e.target.checked })} className="w-4 h-4 accent-red-700" />
              مدیر هر واحد و معاون آن «واحد من» را ببیند
            </label>
            <label className={`flex items-center gap-2 text-sm font-bold cursor-pointer ${draft.unitView ? 'text-ink' : 'text-faint'}`}>
              <input type="checkbox" checked={draft.unitTasks} disabled={!draft.unitView} onChange={(e) => setDraft({ ...draft, unitTasks: e.target.checked })} className="w-4 h-4 accent-red-700" />
              کارهای ارجاعی همکاران واحد هم در آن باشد
            </label>
            <p className="text-xs text-muted leading-relaxed">از هر کار فقط عنوان، موعد و وضعیت دیده می‌شود. یادداشت‌های شخصی و حال‌وهوا هرگز در این نما نیست.</p>
          </div>
          {tabOn(appSettings, 'work') && (
            <button
              type="button"
              onClick={() => setActiveTab('work', 'desks')}
              className="w-full flex items-center gap-3 p-3 bg-surface rounded-2xl text-right hover:bg-surface-soft border border-line"
            >
              <Store className="w-5 h-5 text-brand-strong shrink-0" />
              <span className="flex-1">
                <span className="block text-sm font-bold text-ink">میزهای نقش در منو</span>
                <span className="block text-xs text-muted">صفحه‌ها و سامانه‌های میز فروش، مالی، انبار و بقیه</span>
              </span>
              <ChevronLeft className="w-4 h-4 text-faint" />
            </button>
          )}
        </div>
      )}
    </Modal>
  );
};
