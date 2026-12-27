import React, { useState } from 'react';
import { AlertTriangle, Save } from 'lucide-react';
import toast from 'react-hot-toast';
import { settingField } from '../../../../shared/settingsCentre';
import { errorMessage } from '../../../lib/api';
import { toPersianDigits } from '../../../lib/jalali';
import { Modal, primaryButtonClass, secondaryButtonClass } from '../../common/Modal';
import { useCentre } from './store';

/** The one bar that saves everything changed, on whichever page it was; what a change touches is shown first. */
export const SaveBar: React.FC<{ onOpen: (key: string) => void }> = ({ onOpen }) => {
  const centre = useCentre();
  const [busy, setBusy] = useState(false);
  const [lines, setLines] = useState<string[] | null>(null);
  const { changes } = centre;
  if (changes.length === 0) return null;
  const nameOf = (key: string) => settingField(key)?.label ?? (/^(role|orgRole)\./.test(key) ? `${key.startsWith('role.') ? 'سطح' : 'نقش'} «${centre.value<{ name: string }>(key).name}»` : 'تنظیم');
  // A menu is published, not just saved: everyone has it from then on.
  const publishes = changes.length === 1 && changes[0] === 'portal.menu';
  const wrong = changes.filter((key) => centre.problem(key));

  const finish = async () => {
    setLines(null);
    await centre.save();
  };
  const start = async () => {
    if (wrong.length > 0) return onOpen(wrong[0]);
    setBusy(true);
    try {
      const found = await centre.impact();
      if (found.length > 0) setLines(found);
      else await finish();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div role="region" aria-label="تغییرهای ذخیره‌نشده" className="sticky bottom-20 lg:bottom-4 z-30 flex flex-wrap items-center gap-2 p-3 rounded-2xl bg-white border border-line-strong shadow-xl">
        <div className="flex-1 min-w-40 text-xs">
          <p className="font-black text-ink">{toPersianDigits(changes.length)} تغییر {publishes ? 'منتشر' : 'ذخیره'} نشده</p>
          {wrong.length > 0 ? (
            <button type="button" onClick={() => onOpen(wrong[0])} className="font-bold text-danger-700 hover:underline text-right">
              «{nameOf(wrong[0])}» را درست کنید
            </button>
          ) : (
            <p className="text-muted truncate">{changes.slice(0, 3).map(nameOf).join('، ')}{changes.length > 3 ? ` و ${toPersianDigits(changes.length - 3)} مورد دیگر` : ''}</p>
          )}
        </div>
        <button type="button" onClick={centre.revertAll} disabled={busy} className={secondaryButtonClass}>انصراف</button>
        <button type="button" onClick={() => void start()} disabled={busy} className={primaryButtonClass}>
          <Save className="w-4 h-4" /> {busy ? 'در حال ذخیره...' : publishes ? 'انتشار منو' : 'ذخیره'}
        </button>
      </div>
      {lines && (
        <Modal
          title={publishes ? 'پیش از انتشار' : 'پیش از ذخیره'}
          subtitle="این تغییرها روی همکاران یا کارهای جاری اثر دارند"
          icon={<AlertTriangle className="w-5 h-5" />}
          size="md"
          onClose={() => setLines(null)}
          footer={
            <>
              <button type="button" onClick={() => setLines(null)} className={secondaryButtonClass}>انصراف</button>
              <button type="button" onClick={() => void finish()} className={primaryButtonClass}>{publishes ? 'منتشر شود' : 'ذخیره شود'}</button>
            </>
          }
        >
          <ul className="space-y-2">
            {lines.map((line) => (
              <li key={line} className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 leading-relaxed">{line}</li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-muted">هر تغییر در «سابقهٔ تغییرها» ثبت می‌شود و از همان‌جا برمی‌گردد.</p>
        </Modal>
      )}
    </>
  );
};
