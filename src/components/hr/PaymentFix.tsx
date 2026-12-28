import React, { useId, useState } from 'react';
import toast from 'react-hot-toast';
import { Check, Pencil, Undo2 } from 'lucide-react';
import { inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { JalaliDateInput } from '../common/JalaliDateInput';
import { errorMessage } from '../../lib/api';
import { showFieldErrors } from '../../lib/fieldErrors';
import { COMMENT_MAX, REFERENCE_MAX } from '../../../shared/hrServices';
import { hrChanged } from './hrStore';

// Correcting a payment finance recorded: a wrong date or document number, or money that did not move. Shared
// by the advance lists and the missions; every correction carries its reason.

export const FixButtons: React.FC<{ onCorrect?: () => void; onUndo?: () => void }> = ({ onCorrect, onUndo }) => (
  <span className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
    {onCorrect && (
      <button type="button" onClick={onCorrect} className="flex items-center gap-1 font-bold text-ink hover:underline">
        <Pencil className="w-3.5 h-3.5" /> اصلاح تاریخ یا سند
      </button>
    )}
    {onUndo && (
      <button type="button" onClick={onUndo} className="flex items-center gap-1 font-bold text-danger-800 hover:underline">
        <Undo2 className="w-3.5 h-3.5" /> برگرداندن ثبت
      </button>
    )}
  </span>
);

/** Saves a correction, says so and closes; an error stays on the form. */
function useSave(done: string, onClose: () => void) {
  const [busy, setBusy] = useState(false);
  const run = async (save: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await save();
      toast.success(done);
      onClose();
      hrChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

const Reason: React.FC<{ id: string; value: string; onChange: (value: string) => void }> = ({ id, value, onChange }) => (
  <div>
    <label htmlFor={id} className={labelClass}>
      علت
    </label>
    <input id={id} value={value} maxLength={COMMENT_MAX} onChange={(e) => onChange(e.target.value)} className={inputClass} />
  </div>
);

/** A change that only needs its reason. */
export const ReasonForm: React.FC<{ title: string; hint: string; submit: string; done: string; onClose: () => void; save: (comment: string) => Promise<unknown> }> = ({
  title,
  hint,
  submit,
  done,
  onClose,
  save,
}) => {
  const id = useId();
  const [comment, setComment] = useState('');
  const { busy, run } = useSave(done, onClose);
  const send = () => {
    if (showFieldErrors({ [`${id}-why`]: !comment.trim() && 'علت را بنویسید.' })) return;
    void run(() => save(comment.trim()));
  };
  return (
    <div className="p-3 rounded-xl bg-surface space-y-2.5">
      <p className="text-sm font-bold text-ink">{title}</p>
      <p className="text-xs text-ink-soft">{hint}</p>
      <Reason id={`${id}-why`} value={comment} onChange={setComment} />
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={send} disabled={busy} className={primaryButtonClass}>
          <Check className="w-4 h-4" /> {submit}
        </button>
        <button type="button" onClick={onClose} className={secondaryButtonClass}>
          انصراف
        </button>
      </div>
    </div>
  );
};

/** The day and the document number of a recorded payment, corrected with a reason. */
export const CorrectPayment: React.FC<{
  date: string;
  reference: string;
  onClose: () => void;
  save: (input: { date: string; reference: string; comment: string }) => Promise<unknown>;
}> = ({ date: savedDate, reference: savedReference, onClose, save }) => {
  const id = useId();
  const [date, setDate] = useState(savedDate);
  const [reference, setReference] = useState(savedReference);
  const [comment, setComment] = useState('');
  const { busy, run } = useSave('ثبت پرداخت اصلاح شد.', onClose);
  const same = date === savedDate && reference.trim() === savedReference;
  const send = () => {
    if (showFieldErrors({ [`${id}-why`]: !comment.trim() && 'علت را بنویسید.' })) return;
    void run(() => save({ date, reference: reference.trim(), comment: comment.trim() }));
  };
  return (
    <div className="p-3 rounded-xl bg-surface space-y-2.5">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor={`${id}-date`} className={labelClass}>
            تاریخ درست
          </label>
          <JalaliDateInput id={`${id}-date`} value={date} onChange={setDate} />
        </div>
        <div>
          <label htmlFor={`${id}-ref`} className={labelClass}>
            شمارهٔ سند درست
          </label>
          <input id={`${id}-ref`} value={reference} maxLength={REFERENCE_MAX} onChange={(e) => setReference(e.target.value)} className={inputClass} dir="ltr" />
        </div>
      </div>
      <Reason id={`${id}-why`} value={comment} onChange={setComment} />
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={send} disabled={busy || same} className={primaryButtonClass}>
          <Check className="w-4 h-4" /> ثبت اصلاح
        </button>
        <button type="button" onClick={onClose} className={secondaryButtonClass}>
          انصراف
        </button>
      </div>
    </div>
  );
};
