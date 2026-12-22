import React, { useId, useState } from 'react';
import toast from 'react-hot-toast';
import { CalendarOff, Plus, UserRoundCheck, X } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { Modal, inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { JalaliDateInput } from '../common/JalaliDateInput';
import { api, errorMessage } from '../../lib/api';
import { showFieldErrors } from '../../lib/fieldErrors';
import { toJalali, toPersianDigits } from '../../lib/jalali';
import { DELEGATION_DAYS_MAX, SHORT_MAX } from '../../../shared/hrServices';
import { PeoplePicker } from '../recruitment/parts';
import { type DelegationView, hrChanged, useHrDelegations } from './hrStore';

const days = (d: Pick<DelegationView, 'from' | 'to'>) => (d.from === d.to ? `روز ${toPersianDigits(d.from)}` : `از ${toPersianDigits(d.from)} تا ${toPersianDigits(d.to)}`);

async function cancelDelegation(d: DelegationView) {
  try {
    await api.delete(`/api/hr/delegations/${d.id}`);
    toast.success('جانشینی لغو شد.');
    hrChanged();
  } catch (err) {
    toast.error(errorMessage(err));
  }
}

/** Names a substitute for some days: one's own, or (for HR) a colleague's. */
export const DelegationModal: React.FC<{ forOthers: boolean; onClose: () => void }> = ({ forOthers, onClose }) => {
  const id = useId();
  const today = toJalali(new Date());
  const [personIds, setPersonIds] = useState<string[]>([]);
  const [substituteIds, setSubstituteIds] = useState<string[]>([]);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const wrong = showFieldErrors({
      [`${id}-person`]: forOthers && personIds.length === 0 && 'همکاری را که در مرخصی است انتخاب کنید.',
      [`${id}-substitute`]: substituteIds.length === 0 && 'جانشین را انتخاب کنید.',
    });
    if (wrong) return;
    setBusy(true);
    try {
      await api.post('/api/hr/delegations', { ...(forOthers ? { personId: personIds[0] } : {}), substituteId: substituteIds[0], from, to, note: note.trim() });
      toast.success('جانشین ثبت شد و به او خبر داده شد.');
      hrChanged();
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title={forOthers ? 'جانشین برای یک همکار' : 'جانشین من در مرخصی'}
      subtitle="در این روزها هر چه منتظر تأیید است به جانشین هم می‌رسد، در همین کارتابل و در «جذب و استخدام»؛ هر دو می‌توانند اقدام کنند."
      icon={<UserRoundCheck className="w-5 h-5" />}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={save} disabled={busy} className={primaryButtonClass}>
            <UserRoundCheck className="w-4 h-4" /> ثبت جانشین
          </button>
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            انصراف
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {forOthers && (
          <div className="space-y-1.5">
            <span className={labelClass}>همکاری که در مرخصی است</span>
            <PeoplePicker id={`${id}-person`} value={personIds} onChange={setPersonIds} max={1} label="همکاری که در مرخصی است" />
          </div>
        )}
        <div className="space-y-1.5">
          <span className={labelClass}>جانشین</span>
          <PeoplePicker id={`${id}-substitute`} value={substituteIds} onChange={setSubstituteIds} max={1} label="جانشین" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor={`${id}-from`} className={labelClass}>
              از
            </label>
            <JalaliDateInput id={`${id}-from`} value={from} onChange={setFrom} />
          </div>
          <div>
            <label htmlFor={`${id}-to`} className={labelClass}>
              تا (همان روز هم حساب است)
            </label>
            <JalaliDateInput id={`${id}-to`} value={to} onChange={setTo} />
          </div>
        </div>
        <p className="text-xs text-muted">حداکثر {toPersianDigits(DELEGATION_DAYS_MAX)} روز. جانشینی تازه برای همان روزها جای قبلی را می‌گیرد.</p>
        <div>
          <label htmlFor={`${id}-note`} className={labelClass}>
            توضیح برای جانشین (اختیاری)
          </label>
          <input id={`${id}-note`} value={note} maxLength={SHORT_MAX} onChange={(e) => setNote(e.target.value)} className={inputClass} />
        </div>
      </div>
    </Modal>
  );
};

/**
 * Above the inbox: whose place the viewer takes today, their own substitute while they are away, and a
 * button to name one.
 */
export const DelegationBar: React.FC = () => {
  const { data } = useHrDelegations(true);
  const [open, setOpen] = useState(false);
  if (!data) return null;
  const standing = data.delegations.filter((d) => d.standing && d.active);
  const mine = data.delegations.filter((d) => d.mine);
  return (
    <div className="space-y-2">
      {standing.map((d) => (
        <p key={d.id} className="flex items-start gap-2 p-3 rounded-xl bg-sky-50 text-sky-950 text-sm">
          <UserRoundCheck className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            جانشین <b>{d.person.name}</b> هستید ({days(d)}). کارهای او هم در همین کارتابل و در «جذب و استخدام» است و تأیید شما «به جانشینی از {d.person.name}» ثبت می‌شود.
            {d.note && <span className="block text-xs text-sky-900">«{d.note}»</span>}
          </span>
        </p>
      ))}
      {mine.map((d) => (
        <div key={d.id} className="flex flex-wrap items-center gap-2 p-3 rounded-xl bg-surface text-sm">
          <CalendarOff className="w-4 h-4 shrink-0 text-muted" />
          <span className="flex-1 min-w-48">
            جانشین شما: <b>{d.substitute.name}</b>، {days(d)}
            {d.active && <span className="mr-1.5 px-1.5 rounded-full bg-emerald-100 text-emerald-900 text-xs font-bold">امروز</span>}
          </span>
          {d.canCancel && (
            <button type="button" onClick={() => void cancelDelegation(d)} className={`${secondaryButtonClass} text-danger-800`}>
              <X className="w-4 h-4" /> لغو
            </button>
          )}
        </div>
      ))}
      {mine.length === 0 && (
        <button type="button" onClick={() => setOpen(true)} className="flex items-center gap-1.5 text-xs font-bold text-brand-strong hover:underline">
          <CalendarOff className="w-3.5 h-3.5" /> در مرخصی هستید؟ جانشین بگذارید
        </button>
      )}
      {open && <DelegationModal forOthers={false} onClose={() => setOpen(false)} />}
    </div>
  );
};

/** In the settings: every delegation now and ahead, and naming one for a colleague. */
export const DelegationsAdmin: React.FC = () => {
  const { isGuest } = usePortal();
  const { data } = useHrDelegations(!isGuest);
  const [open, setOpen] = useState(false);
  if (!data) return <p className="text-sm text-muted">در حال دریافت…</p>;
  return (
    <div className="space-y-3">
      {data.delegations.length === 0 ? (
        <p className="text-sm text-muted">الان کسی جانشین ندارد.</p>
      ) : (
        <ul className="space-y-2">
          {data.delegations.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-2 p-3 rounded-xl border border-line text-sm">
              <span className="flex-1 min-w-48">
                <b>{d.substitute.name}</b> به جانشینی از <b>{d.person.name}</b>، {days(d)}
                {d.active && <span className="mr-1.5 px-1.5 rounded-full bg-emerald-100 text-emerald-900 text-xs font-bold">امروز</span>}
                {d.note && <span className="block text-xs text-muted">«{d.note}»</span>}
              </span>
              {d.canCancel && (
                <button type="button" onClick={() => void cancelDelegation(d)} className={`${secondaryButtonClass} text-danger-800`}>
                  <X className="w-4 h-4" /> لغو
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {data.canSetForOthers && (
        <button type="button" onClick={() => setOpen(true)} className={secondaryButtonClass}>
          <Plus className="w-4 h-4" /> جانشین برای یک همکار
        </button>
      )}
      {open && <DelegationModal forOthers onClose={() => setOpen(false)} />}
    </div>
  );
};
