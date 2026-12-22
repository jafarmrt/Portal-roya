import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { Plus, Save, Trash2, UserCog } from 'lucide-react';
import { inputClass, Modal, primaryButtonClass, secondaryButtonClass } from '../../common/Modal';
import { api, errorMessage } from '../../../lib/api';
import { toPersianDigits } from '../../../lib/jalali';
import { FORM_ROLE_MAX, FORM_ROLES_MAX, type FormRole } from '../../../../shared/processForms';
import { PeoplePicker } from '../../recruitment/parts';
import { hrChanged } from '../hrStore';

/** Roles of one's own for the paths («کارشناس بیمه», «مسئول بایگانی»), next to those of «ساختار سازمانی». */
export const RolesModal: React.FC<{ roles: FormRole[]; onClose: () => void; onSaved?: (roles: FormRole[]) => void }> = ({ roles, onClose, onSaved }) => {
  const [list, setList] = useState<{ id?: string; key: string; label: string; personIds: string[] }[]>(() => roles.map((r) => ({ ...r, key: r.id })));
  const [saving, setSaving] = useState(false);
  const set = (key: string, part: { label?: string; personIds?: string[] }) => setList(list.map((r) => (r.key === key ? { ...r, ...part } : r)));
  const save = async () => {
    setSaving(true);
    try {
      const saved = await api.put<{ roles: FormRole[] }>('/api/hr/forms/roles', { roles: list.map(({ id, label, personIds }) => ({ id, label, personIds })) });
      toast.success('نقش‌ها ذخیره شد.');
      hrChanged();
      onSaved?.(saved.roles);
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal
      title="نقش‌های فرم‌ساز"
      subtitle="برای مرحله‌هایی که در ساختار سازمانی نقشی ندارند"
      icon={<UserCog className="w-5 h-5" />}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            انصراف
          </button>
          <button type="button" onClick={save} disabled={saving} className={primaryButtonClass}>
            <Save className="w-4 h-4" /> ذخیرهٔ نقش‌ها
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-ink-soft">تغییر افراد یک نقش، روی درخواست‌های در جریان هم همان لحظه اثر دارد.</p>
        {list.map((r, i) => (
          <div key={r.key} className="p-3 rounded-2xl border border-line space-y-2">
            <div className="flex items-center gap-2">
              <input aria-label={`نام نقش ${toPersianDigits(i + 1)}`} placeholder="نام نقش، مثلاً کارشناس بیمه" value={r.label} maxLength={100} onChange={(e) => set(r.key, { label: e.target.value })} className={inputClass} />
              <button type="button" onClick={() => setList(list.filter((x) => x.key !== r.key))} aria-label={`حذف نقش «${r.label}»`} className="p-2 rounded-lg text-muted hover:text-danger-700">
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
            <PeoplePicker value={r.personIds} onChange={(personIds) => set(r.key, { personIds })} max={FORM_ROLE_MAX} label={r.label || 'افراد این نقش'} />
          </div>
        ))}
        {list.length < FORM_ROLES_MAX && (
          <button type="button" onClick={() => setList([...list, { key: `new-${Date.now()}`, label: '', personIds: [] }])} className={secondaryButtonClass}>
            <Plus className="w-4 h-4" /> نقش تازه
          </button>
        )}
      </div>
    </Modal>
  );
};
