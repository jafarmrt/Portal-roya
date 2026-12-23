import React, { useState } from 'react';
import { Info, Lock, Pencil, Plus, Trash2 } from 'lucide-react';
import { PERMISSIONS, type Permission } from '../../../../shared/permissions';
import { usePortal } from '../../../context/PortalContext';
import { toPersianDigits } from '../../../lib/jalali';
import type { RoleInfo } from '../../../types';
import { inputClass, labelClass, Modal, primaryButtonClass, secondaryButtonClass } from '../../common/Modal';
import { Card, SettingNote } from './parts';
import { useCentre } from './store';

interface RoleValue {
  name: string;
  description: string;
  permissions: Permission[];
}

/** The name and description of an access level, and deleting one nobody holds. */
const LevelModal: React.FC<{ role: RoleInfo; onClose: () => void }> = ({ role, onClose }) => {
  const centre = useCentre();
  const { deleteRole } = usePortal();
  const key = `role.${role.id}`;
  const value = centre.value<RoleValue>(key);
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      title={`سطح «${role.name}»`}
      subtitle={`${toPersianDigits(role.memberCount)} همکار این سطح را دارند`}
      icon={<Pencil className="w-5 h-5" />}
      size="md"
      onClose={onClose}
      footer={
        <>
          {!role.isSystem && (
            <button
              type="button"
              disabled={busy || role.memberCount > 0}
              title={role.memberCount > 0 ? 'ابتدا سطح دسترسی همکاران این گروه را تغییر دهید' : undefined}
              onClick={async () => {
                if (!window.confirm(`سطح دسترسی «${role.name}» حذف شود؟`)) return;
                setBusy(true);
                await deleteRole(role.id);
                centre.revert(key);
                setBusy(false);
                onClose();
              }}
              className={`${secondaryButtonClass} text-danger-700 disabled:opacity-40 ml-auto`}
            >
              <Trash2 className="w-4 h-4" /> حذف سطح
            </button>
          )}
          <button type="button" onClick={onClose} className={primaryButtonClass}>تمام</button>
        </>
      }
    >
      <div className="space-y-3">
        <div>
          <label htmlFor="level-name" className={labelClass}>نام سطح دسترسی</label>
          <input id="level-name" value={value.name} maxLength={60} onChange={(e) => centre.set(key, { ...value, name: e.target.value })} className={inputClass} />
        </div>
        <div>
          <label htmlFor="level-description" className={labelClass}>توضیح</label>
          <input id="level-description" value={value.description} maxLength={300} onChange={(e) => centre.set(key, { ...value, description: e.target.value })} className={inputClass} />
        </div>
        <SettingNote settingKey={key} />
        <p className="text-xs text-muted">تغییر با دکمهٔ «ذخیره» پایین صفحه ثبت می‌شود.</p>
      </div>
    </Modal>
  );
};

/** «جدول دسترسی»: every permission in a row, every access level in a column. */
export const AccessTable: React.FC = () => {
  const { roles, saveRole } = usePortal();
  const centre = useCentre();
  const [editing, setEditing] = useState<string | null>(null);
  const [explained, setExplained] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const shown = roles.filter((r) => centre.has(`role.${r.id}`));
  const edited = shown.find((r) => r.id === editing);
  const changed = shown.filter((r) => centre.changed(`role.${r.id}`));

  return (
    <Card
      title="جدول دسترسی"
      hint="هر سطر یک اجازه و هر ستون یک سطح دسترسی است. هر همکار یک سطح دارد که در «مدیریت کارکنان» تعیین می‌شود؛ سمت و واحد او چیز دیگری است. تغییر، بعد از ذخیره بلافاصله برای همهٔ همکاران آن سطح اعمال می‌شود."
    >
      <div className="-mx-4 sm:mx-0 overflow-x-auto">
        <table className="w-full text-xs border-separate border-spacing-0">
          <thead>
            <tr>
              <th scope="col" className="sticky right-0 z-10 bg-white text-right font-bold text-muted p-2 pr-4 sm:pr-2 border-b border-line min-w-44">اجازه</th>
              {shown.map((r) => {
                const value = centre.value<RoleValue>(`role.${r.id}`);
                return (
                  <th key={r.id} scope="col" className="p-2 border-b border-line text-center align-bottom min-w-20">
                    <button type="button" onClick={() => setEditing(r.id)} aria-label={`ویرایش سطح ${value.name}`} title={value.description} className="font-black text-ink hover:text-brand-strong inline-flex flex-col items-center gap-0.5">
                      <span>{value.name}</span>
                      <span className="font-normal text-muted inline-flex items-center gap-1">{toPersianDigits(r.memberCount)} نفر <Pencil className="w-3 h-3" /></span>
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {PERMISSIONS.map((p) => (
              <tr key={p.key} id={`settings-permission.${p.key}`} className="group scroll-mt-28">
                <th scope="row" className="sticky right-0 z-10 bg-white group-hover:bg-surface text-right font-bold text-ink p-2 pr-4 sm:pr-2 border-b border-line/70">
                  <span className="flex items-start gap-1.5">
                    <span className="flex-1">{p.label}</span>
                    <button type="button" onClick={() => setExplained(explained === p.key ? null : p.key)} aria-expanded={explained === p.key} aria-label={`توضیح ${p.label}`} className="p-0.5 text-faint hover:text-ink">
                      <Info className="w-3.5 h-3.5" />
                    </button>
                  </span>
                  {explained === p.key && <span className="block font-normal text-muted leading-relaxed mt-1 max-w-md">{p.hint}</span>}
                </th>
                {shown.map((r) => {
                  const key = `role.${r.id}`;
                  const value = centre.value<RoleValue>(key);
                  const has = value.permissions.includes(p.key);
                  const differs = has !== centre.saved<RoleValue>(key).permissions.includes(p.key);
                  return (
                    <td key={r.id} className={`text-center border-b border-line/70 ${differs ? 'bg-amber-100' : 'group-hover:bg-surface'}`}>
                      {r.isAdmin ? (
                        <Lock className="w-3.5 h-3.5 mx-auto text-faint" aria-label="همیشه دارد" />
                      ) : (
                        <label className="flex justify-center p-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={has}
                            aria-label={`${p.label} برای ${value.name}`}
                            // Kept in the list's own order, so ticking and unticking leaves no change behind.
                            onChange={() => centre.set(key, { ...value, permissions: PERMISSIONS.map((x) => x.key).filter((x) => (x === p.key ? !has : value.permissions.includes(x))) })}
                            className="w-4 h-4 accent-red-700"
                          />
                        </label>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {changed.map((r) => (
        <div key={r.id} className="flex flex-wrap items-center gap-2 text-xs">
          <b className="text-ink">{centre.value<RoleValue>(`role.${r.id}`).name}:</b>
          <SettingNote settingKey={`role.${r.id}`} />
        </div>
      ))}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim()) return;
          setBusy(true);
          if (await saveRole({ name: name.trim(), description: '', permissions: [] })) setName('');
          setBusy(false);
        }}
        className="flex flex-wrap gap-2"
      >
        <input aria-label="نام سطح دسترسی جدید" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="سطح تازه، مثلاً «خوانندهٔ صندوق منابع انسانی»" className={`${inputClass} flex-1 min-w-52`} />
        <button type="submit" disabled={busy || !name.trim()} className={`${secondaryButtonClass} whitespace-nowrap disabled:opacity-50`}><Plus className="w-4 h-4" /> افزودن سطح دسترسی</button>
      </form>
      <p className="text-xs text-muted">ادمین همیشه همهٔ اجازه‌ها را دارد و تنها کسی است که این جدول را می‌بیند.</p>
      {edited && <LevelModal role={edited} onClose={() => setEditing(null)} />}
    </Card>
  );
};
