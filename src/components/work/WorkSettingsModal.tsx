import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Sunrise } from 'lucide-react';
import type { WorkSettings } from '../../../shared/inbox';
import { api, errorMessage } from '../../lib/api';
import { toPersianDigits } from '../../lib/jalali';
import { inputClass, labelClass, Modal, primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { SkeletonRows } from '../common/Placeholder';

/** The morning summary for everyone: on or off, and from which hour. */
export const WorkSettingsModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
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
      toast.success('خلاصهٔ صبح ذخیره شد.');
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
      setSaving(false);
    }
  };
  return (
    <Modal
      title="خلاصهٔ صبح"
      subtitle="یک اعلان در روزهای کاری که می‌گوید چند مورد منتظر هر همکار است؛ به کسی که چیزی منتظرش نیست فرستاده نمی‌شود."
      icon={<Sunrise className="w-5 h-5" />}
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
        </div>
      )}
    </Modal>
  );
};
