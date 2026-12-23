import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, HardDrive, RefreshCw, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { api, errorMessage } from '../../../lib/api';
import { formatDateTime, formatFileSize, toPersianDigits } from '../../../lib/jalali';
import type { BackupFile, ServerStatus } from '../../../types';
import { SkeletonRows } from '../../common/Placeholder';
import { secondaryButtonClass } from '../../common/Modal';
import { buildNumber, WhatsNewModal } from '../../common/VersionInfo';
import { Card } from './parts';

const StatusRow: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="p-3 rounded-xl bg-surface space-y-1">
    <dt className="text-xs font-bold text-muted">{label}</dt>
    <dd className="text-xs text-ink leading-relaxed">{children}</dd>
  </div>
);

const describeBackup = (file: BackupFile | null, keep: string, when: string) =>
  file ? (
    <>
      <span className="font-bold">{formatDateTime(file.at)}</span> | {formatFileSize(file.size)}
      <span className="block text-xs text-muted">{toPersianDigits(file.count)} نسخه روی سرور ({keep}).</span>
    </>
  ) : (
    <span className="text-muted">هنوز گرفته نشده است؛ {when}.</span>
  );

/** Disk space, backups and housekeeping on the server, so problems show up before they hurt. */
export const ServerStatusCard: React.FC = () => {
  const [status, setStatus] = useState<ServerStatus | null>(null);
  const [showWhatsNew, setShowWhatsNew] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    api
      .get<ServerStatus>('/api/settings/server-status')
      .then((s) => {
        setStatus(s);
        setError('');
      })
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setLoading(false));
  }, []);
  useEffect(load, [load]);

  const disk = status?.disk;
  const lowDisk = Boolean(disk && status && disk.free < status.lowDiskBytes);
  const usedPercent = disk && disk.total > 0 ? Math.round(((disk.total - disk.free) / disk.total) * 100) : 0;

  return (
    <section className="bg-white p-5 rounded-3xl border border-line/70 shadow-card space-y-3" aria-labelledby="server-status-title">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <HardDrive className="w-4 h-4 text-red-700" />
          <h3 id="server-status-title" className="text-sm font-black text-ink">وضعیت سرور و پشتیبان‌ها</h3>
          {status && (
            <span className="text-xs text-muted">
              نسخهٔ {toPersianDigits(status.version)}
              {status.build && ` · بیلد ${buildNumber(status.build)}`}
            </span>
          )}
        </div>
        <button type="button" onClick={load} disabled={loading} aria-label="به‌روزرسانی وضعیت سرور" className="p-1.5 rounded-lg hover:bg-surface disabled:opacity-40">
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>
      {error && <p role="alert" className="text-xs text-danger-700 font-bold">{error}</p>}
      {status && (
        <>
          {status.backups.lastError && (
            <div role="alert" className="flex items-start gap-2 p-3 rounded-xl bg-danger-50 border border-danger-200 text-danger-900 text-xs leading-relaxed">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                <span className="font-bold">آخرین پشتیبان‌گیری ({formatDateTime(status.backups.lastError.at)}) انجام نشد:</span> {status.backups.lastError.message}
                <span className="block text-xs mt-0.5">ساعت بعد دوباره امتحان می‌شود.</span>
              </span>
            </div>
          )}
          <dl className="grid grid-cols-1 md:grid-cols-2 gap-2">
            <StatusRow label="نسخهٔ در حال اجرا">
              <span className="font-bold">{toPersianDigits(status.version)}</span>
              {status.build ? ` · بیلد ${buildNumber(status.build)}` : ' · اجرا از کد منبع'}
              {status.commit && <span className="text-xs text-muted" dir="ltr"> ({status.commit})</span>}
              <span className="block text-xs text-muted">
                {status.builtAt && <>ساخته‌شده {formatDateTime(status.builtAt)} · </>}
                راه‌اندازی {formatDateTime(status.startedAt)}
              </span>
              <button type="button" onClick={() => setShowWhatsNew(true)} className="mt-1 text-xs font-bold text-red-700 hover:underline">
                تازه‌های این نسخه
              </button>
              {showWhatsNew && <WhatsNewModal info={status} onClose={() => setShowWhatsNew(false)} />}
            </StatusRow>
            <StatusRow label="فضای دیسک">
              {disk ? (
                <>
                  <span className={lowDisk ? 'font-bold text-danger-700' : 'font-bold'}>{formatFileSize(disk.free)} خالی</span> از {formatFileSize(disk.total)}
                  <span className="block h-1.5 mt-1.5 rounded-full bg-line overflow-hidden" aria-hidden="true">
                    <span className={`block h-full ${lowDisk ? 'bg-danger-600' : 'bg-emerald-600'}`} style={{ width: `${usedPercent}%` }} />
                  </span>
                  {lowDisk && <span className="block text-xs text-danger-700 mt-1">فضای خالی کم است؛ پشتیبان‌های قدیمی یا فایل‌های بزرگ را از سرور بردارید.</span>}
                </>
              ) : (
                'نامشخص'
              )}
            </StatusRow>
            <StatusRow label="فایل‌های بارگذاری‌شده">
              <span className="font-bold">{toPersianDigits(status.uploads.count)} فایل</span> | {status.uploads.count ? formatFileSize(status.uploads.bytes) : 'خالی'}
              <span className="block text-xs text-muted">
                {status.cleanup
                  ? `آخرین پاک‌سازی (${formatDateTime(status.cleanup.at)}): ${status.cleanup.removed ? `${toPersianDigits(status.cleanup.removed)} فایل بی‌استفاده حذف شد (${formatFileSize(status.cleanup.freedBytes)})` : 'فایل بی‌استفاده‌ای نبود'}.`
                  : 'فایل‌هایی که هیچ خبر، سند یا پروفایلی از آن‌ها استفاده نمی‌کند پس از یک هفته، هر شب پاک می‌شوند.'}
              </span>
            </StatusRow>
            <StatusRow label="پشتیبان پایگاه داده (هر شب ساعت ۲)">
              {describeBackup(status.backups.database, 'هفت شب آخر نگه داشته می‌شود', 'اولین پشتیبان امشب ساعت ۲ گرفته می‌شود')}
            </StatusRow>
            <StatusRow label="پشتیبان فایل‌ها (شب‌های جمعه)">
              {describeBackup(status.backups.uploads, 'دو هفتهٔ آخر نگه داشته می‌شود', 'اولین پشتیبان شب جمعه گرفته می‌شود')}
            </StatusRow>
          </dl>
          <p className="text-xs text-muted leading-relaxed">
            پشتیبان‌ها در پوشهٔ <code dir="ltr" className="px-1 bg-surface rounded">{status.backups.dir}</code> روی همین سرور ذخیره می‌شوند. اگر دیسک سرور خراب شود پشتیبان‌ها هم از دست می‌روند؛ هر چند وقت یک بار این پوشه را روی کامپیوتر یا دیسک دیگری کپی کنید.
          </p>
        </>
      )}
    </section>
  );
};

interface JobStatus {
  id: string;
  label: string;
  when: string;
  lastRunAt: string | null;
  lastError: { at: string; message: string } | null;
  failing: boolean;
}

/** «کارهای زمان‌بندی‌شده»: what the portal does by itself, and how its last run went. */
export const JobsPage: React.FC = () => {
  const [jobs, setJobs] = useState<JobStatus[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api.get<JobStatus[]>('/api/settings/jobs').then(setJobs).catch((err) => setError(errorMessage(err)));
  }, []);
  const sorted = jobs && [...jobs].sort((a, b) => Number(b.failing) - Number(a.failing));
  return (
    <Card title="کارهای زمان‌بندی‌شده" hint="پرتال هر دقیقه سر می‌زند و هر کار را در وقت خودش انجام می‌دهد. کاری که خطا بدهد دقیقهٔ بعد دوباره امتحان می‌شود. سابقه از آخرین روشن شدن سرور است.">
      {error && <p role="alert" className="text-xs font-bold text-danger-700">{error}</p>}
      {!sorted && !error && <SkeletonRows rows={6} />}
      {sorted && (
        <ul className="grid grid-cols-1 md:grid-cols-2 gap-x-6">
          {sorted.map((job) => (
            <li key={job.id} className="flex items-start gap-2 py-2.5 border-b border-line/70 text-xs">
              {job.failing ? <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-danger-700" /> : <CheckCircle2 className={`w-4 h-4 mt-0.5 shrink-0 ${job.lastRunAt ? 'text-emerald-600' : 'text-faint'}`} />}
              <span className="min-w-0">
                <span className="font-bold text-ink">{job.label}</span> <span className="text-muted">· {job.when}</span>
                {job.failing && <span className="block font-bold text-danger-700">آخرین اجرا خطا داد:</span>}
                {job.lastError && (
                  <span className="block text-muted break-words">
                    {!job.failing && 'خطای قبلی، '}{formatDateTime(job.lastError.at)}: <bdi>{job.lastError.message}</bdi>
                  </span>
                )}
                {!job.lastRunAt && <span className="block text-muted">هنوز اجرا نشده است.</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
};

interface LoggedError {
  message: string;
  at: string;
  firstAt: string;
  count: number;
}

/** «خطاها»: the server's errors since it was started, one line each. */
export const ErrorsPage: React.FC = () => {
  const [errors, setErrors] = useState<LoggedError[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api.get<LoggedError[]>('/api/settings/errors').then(setErrors).catch((err) => setError(errorMessage(err)));
  }, []);
  return (
    <Card
      title="خطاهای سرور"
      hint="آخرین خطاها از زمانی که سرور روشن شده است، بدون رمزها و اطلاعات همکاران. متن کامل در لاگ PM2 روی سرور است."
      action={
        errors && errors.length > 0 && (
          <button
            type="button"
            className={secondaryButtonClass}
            onClick={async () => {
              try {
                setErrors(await api.delete<LoggedError[]>('/api/settings/errors'));
              } catch (err) {
                toast.error(errorMessage(err));
              }
            }}
          >
            <Trash2 className="w-4 h-4" /> پاک کردن فهرست
          </button>
        )
      }
    >
      {error && <p role="alert" className="text-xs font-bold text-danger-700">{error}</p>}
      {!errors && !error && <SkeletonRows rows={3} />}
      {errors?.length === 0 && (
        <p className="flex items-center gap-1.5 text-xs font-bold text-emerald-800"><CheckCircle2 className="w-4 h-4" /> خطایی ثبت نشده است.</p>
      )}
      {errors && errors.length > 0 && (
        <ul className="divide-y divide-line/70">
          {errors.map((e) => (
            <li key={`${e.firstAt}-${e.message}`} className="py-2.5 text-xs space-y-0.5">
              <p dir="ltr" className="text-left text-ink break-words font-mono">{e.message}</p>
              <p className="text-muted">{formatDateTime(e.at)}{e.count > 1 && ` · ${toPersianDigits(e.count)} بار از ${formatDateTime(e.firstAt)}`}</p>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
};
