import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { CloudUpload, RotateCcw } from 'lucide-react';
import { api, errorMessage } from '../../../lib/api';
import { formatDateTime, formatFileSize, toPersianDigits } from '../../../lib/jalali';
import type { ServerStatus } from '../../../types';
import { secondaryButtonClass } from '../../common/Modal';

const POLL_MS = 5000;

/** The encrypted copy outside the server: where it goes, the last copy and the last restore test. */
export const OffsiteBackup: React.FC<{ status: ServerStatus; onChange: (status: ServerStatus) => void }> = ({ status, onChange }) => {
  const o = status.backups.offsite;
  const [busy, setBusy] = useState(false);
  const running = o.running !== null;

  // A copy may take minutes, so the card follows it until it is over.
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      api.get<ServerStatus>('/api/settings/server-status').then(onChange, () => undefined);
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [running, onChange]);

  const start = async (what: 'copy' | 'test') => {
    setBusy(true);
    try {
      onChange(await api.post<ServerStatus>('/api/settings/server-status/offsite', { what }));
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (!o.configured) {
    return (
      <div role="note" aria-label="پشتیبان بیرون از سرور" className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs leading-relaxed">
        <span className="font-bold">پشتیبان بیرون از سرور هنوز تنظیم نشده است.</span> تا آن وقت، اگر دیسک سرور خراب شود پشتیبان‌ها هم از دست می‌روند. مقصد و کلید رمز را در فایل{' '}
        <code dir="ltr">.env</code> سرور بگذارید؛ راهنما: <code dir="ltr">deploy/BACKUP.md</code>
      </div>
    );
  }
  const failed = o.problem ?? (o.lastError && `${o.lastError.message} (${formatDateTime(o.lastError.at)})`);
  return (
    <section aria-label="پشتیبان بیرون از سرور" className="p-3 rounded-xl bg-surface space-y-2 text-xs leading-relaxed">
      <h4 className="font-bold text-muted">پشتیبان رمزشده بیرون از سرور (هر شب)</h4>
      <p>
        مقصد: <code dir="ltr" className="break-all">{o.place}</code>
        <span className="block text-muted">{toPersianDigits(o.keepDb)} نسخهٔ پایگاه داده و {toPersianDigits(o.keepFiles)} نسخهٔ فایل‌ها نگه داشته می‌شود.</span>
      </p>
      {failed && <p role="alert" className="font-bold text-danger-700">کپی انجام نشد: {failed}</p>}
      <p>
        آخرین کپی:{' '}
        {o.lastCopy ? (
          <>
            <span className="font-bold">{formatDateTime(o.lastCopy.at)}</span> | پایگاه داده {formatFileSize(o.lastCopy.dbBytes)}، فایل‌ها {formatFileSize(o.lastCopy.filesBytes)}
          </>
        ) : (
          'هنوز انجام نشده'
        )}
      </p>
      <p>
        آزمون بازیابی (هر {toPersianDigits(o.testDays)} روز):{' '}
        {o.lastTest ? (
          <span className={o.lastTest.ok ? '' : 'font-bold text-danger-700'}>
            {formatDateTime(o.lastTest.at)} | {o.lastTest.ok ? '' : 'ناموفق: '}
            {o.lastTest.message}
          </span>
        ) : (
          'بعد از اولین کپی انجام می‌شود'
        )}
      </p>
      {running ? (
        <p role="status" className="font-bold">{o.running === 'copy' ? 'در حال کپی به بیرون از سرور…' : 'در حال آزمون بازیابی…'}</p>
      ) : (
        !o.problem && (
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => start('copy')} className={secondaryButtonClass}>
              <CloudUpload className="w-4 h-4" /> همین حالا کپی کن
            </button>
            <button type="button" disabled={busy || !o.lastCopy} onClick={() => start('test')} className={secondaryButtonClass}>
              <RotateCcw className="w-4 h-4" /> آزمون بازیابی
            </button>
          </div>
        )
      )}
      <p className="text-muted">کلید رمز فقط در فایل <code dir="ltr">.env</code> سرور است. یک نسخه از آن را جای امنی بیرون از سرور نگه دارید؛ بدون آن پشتیبان باز نمی‌شود.</p>
    </section>
  );
};
