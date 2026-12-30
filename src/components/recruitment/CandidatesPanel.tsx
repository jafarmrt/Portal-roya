import React, { useId, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Download, FileUp, Paperclip, Send, UserPlus, Users } from 'lucide-react';
import { api, errorMessage } from '../../lib/api';
import { toPersianDigits } from '../../lib/jalali';
import { usePortal } from '../../context/PortalContext';
import { inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { CANDIDATE_FILE_ACCEPT, EMAIL_MAX, FILES_PER_BATCH, MOBILE_MAX, NAME_MAX } from '../../../shared/candidates';
import { recruitmentChanged } from './recruitmentStore';
import { type ApplicationView, useRequestApplications } from './candidatesStore';
import { ApplicationStatusPill, ReviewPill, ScreeningPill } from './candidateParts';
import { ApplicationModal } from './ApplicationModal';

const SourceSelect: React.FC<{ id: string; value: string; onChange: (v: string) => void; sources: string[] }> = ({ id, value, onChange, sources }) => (
  <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={inputClass}>
    <option value="">نامشخص</option>
    {sources.map((s) => (
      <option key={s} value={s}>
        {s}
      </option>
    ))}
  </select>
);

/** One candidate typed in by HR: name, mobile, e-mail and where the resume came from. */
const AddCandidate: React.FC<{ requestId: string; sources: string[]; onDone: () => void }> = ({ requestId, sources, onDone }) => {
  const id = useId();
  const [form, setForm] = useState({ fullName: '', mobile: '', email: '', source: '' });
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await api.post<{ existing: boolean }>(`/api/recruitment/requests/${requestId}/applications`, form);
      toast.success(res.existing ? 'این متقاضی قبلاً هم رزومه فرستاده بود؛ به همان پرونده اضافه شد.' : 'متقاضی ثبت شد.');
      recruitmentChanged();
      onDone();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="p-4 rounded-2xl border border-line bg-surface/60 grid grid-cols-1 sm:grid-cols-2 gap-3" aria-label="افزودن متقاضی">
      <div>
        <label htmlFor={`${id}-name`} className={labelClass}>نام و نام خانوادگی</label>
        <input id={`${id}-name`} required minLength={2} maxLength={NAME_MAX} value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className={inputClass} />
      </div>
      <div>
        <label htmlFor={`${id}-source`} className={labelClass}>منبع رزومه</label>
        <SourceSelect id={`${id}-source`} value={form.source} onChange={(source) => setForm({ ...form, source })} sources={sources} />
      </div>
      <div>
        <label htmlFor={`${id}-mobile`} className={labelClass}>موبایل</label>
        <input id={`${id}-mobile`} dir="ltr" inputMode="tel" maxLength={MOBILE_MAX} value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} className={inputClass} placeholder="09121234567" />
      </div>
      <div>
        <label htmlFor={`${id}-email`} className={labelClass}>ایمیل</label>
        <input id={`${id}-email`} dir="ltr" type="email" maxLength={EMAIL_MAX} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={inputClass} />
      </div>
      <div className="sm:col-span-2 flex gap-2">
        <button type="submit" disabled={busy} className={primaryButtonClass}>
          <UserPlus className="w-4 h-4" /> ثبت متقاضی
        </button>
        <button type="button" onClick={onDone} className={secondaryButtonClass}>انصراف</button>
      </div>
    </form>
  );
};

interface UploadResult {
  added: ApplicationView[];
  existing: number;
  skipped: { name: string; reason: string }[];
}

/** Received resumes, many at once: each file becomes one candidate, named after the file. */
const UploadResumes: React.FC<{ requestId: string; sources: string[]; onDone: () => void }> = ({ requestId, sources, onDone }) => {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [source, setSource] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<UploadResult | null>(null);
  const submit = async () => {
    if (files.length === 0) return;
    setBusy(true);
    try {
      const form = new FormData();
      form.append('source', source);
      files.forEach((f) => form.append('files', f));
      const res = await api.post<UploadResult>(`/api/recruitment/requests/${requestId}/applications/upload`, form);
      setResult(res);
      setFiles([]);
      if (input.current) input.current.value = '';
      if (res.added.length > 0) toast.success(`${toPersianDigits(res.added.length)} متقاضی ثبت شد. نام هر کدام را از روی رزومه بررسی کنید.`);
      recruitmentChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="p-4 rounded-2xl border border-line bg-surface/60 space-y-3" aria-label="بارگذاری رزومه‌ها">
      <p className="text-xs text-muted">
        هر فایل یک متقاضی می‌شود (PDF، Word یا عکس؛ هر بار تا {toPersianDigits(FILES_PER_BATCH)} فایل). نام از روی نام فایل برداشته می‌شود و موبایل و ایمیل، اگر در متن
        رزومه باشد، خودکار پیدا می‌شود. کسی که قبلاً با همان موبایل یا ایمیل رزومه فرستاده، پروندهٔ قبلی‌اش را نگه می‌دارد.
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor={`${id}-files`} className={labelClass}>فایل‌های رزومه</label>
          <input
            id={`${id}-files`}
            ref={input}
            type="file"
            multiple
            accept={CANDIDATE_FILE_ACCEPT}
            onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, FILES_PER_BATCH))}
            className="block w-full text-sm"
          />
        </div>
        <div>
          <label htmlFor={`${id}-source`} className={labelClass}>منبع همهٔ این رزومه‌ها</label>
          <SourceSelect id={`${id}-source`} value={source} onChange={setSource} sources={sources} />
        </div>
      </div>
      {result && result.skipped.length > 0 && (
        <ul className="text-xs text-red-800 space-y-1" aria-label="فایل‌های ثبت‌نشده">
          {result.skipped.map((s) => (
            <li key={s.name}>
              <span className="font-bold">{s.name}</span>: {s.reason}
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <button type="button" onClick={submit} disabled={busy || files.length === 0} className={primaryButtonClass}>
          <FileUp className="w-4 h-4" /> {busy ? 'در حال بارگذاری…' : files.length > 0 ? `بارگذاری ${toPersianDigits(files.length)} فایل` : 'بارگذاری'}
        </button>
        <button type="button" onClick={onDone} className={secondaryButtonClass}>بستن</button>
      </div>
    </div>
  );
};

/** How HR gets the browser extension that brings the résumés of a Jobinja ad here; it is made for this portal's address. */
const FromJobinja: React.FC<{ onDone: () => void }> = ({ onDone }) => (
  <div className="p-4 rounded-2xl border border-line bg-surface/60 space-y-3" role="region" aria-label="رزومه از جابینجا">
    <p className="text-sm text-ink-soft">
      با افزونهٔ پرتال برای کروم (یا Edge)، رزومه‌های تازهٔ هر آگهی جابینجا با نام، موبایل، ایمیل و فایل رزومه به همین درخواست نیرو می‌آیند. یک بار نصبش کنید؛ بعد از آن همیشه در پنل
      جابینجا هست.
    </p>
    <ol className="list-decimal ps-5 text-sm text-ink-soft space-y-1">
      <li>فایل افزونه را بگیرید و آن را باز کنید (Extract). پوشهٔ roya-jobinja را جایی بگذارید که پاک نشود.</li>
      <li>
        در کروم آدرس <bdi dir="ltr" className="font-mono">chrome://extensions</bdi> را باز کنید و Developer mode را بالای صفحه روشن کنید.
      </li>
      <li>«Load unpacked» را بزنید و پوشهٔ roya-jobinja را انتخاب کنید.</li>
      <li>در پنل کارفرمایی جابینجا صفحهٔ متقاضیان آگهی را باز کنید. در کادر «ارسال به پرتال رویا» این درخواست نیرو را انتخاب کنید و دکمه را بزنید.</li>
    </ol>
    <p className="text-xs text-muted">باید در همان مرورگر وارد پرتال باشید. رمز جابینجا به پرتال داده نمی‌شود. رزومه‌ای که فرستاده شود در جابینجا «دیده‌شده» می‌خورد.</p>
    <div className="flex flex-wrap gap-2">
      <a href={`/api/recruitment/jobinja/extension.zip${window.location.protocol === 'https:' ? '?https=1' : ''}`} download className={primaryButtonClass}>
        <Download className="w-4 h-4" /> گرفتن افزونه
      </a>
      <button type="button" onClick={onDone} className={secondaryButtonClass}>بستن</button>
    </div>
  </div>
);

const order = (a: ApplicationView) => (a.waitingOnMe ? 0 : a.status === 'active' ? 1 : a.status === 'waitlist' ? 2 : 3);

/** The candidates of one post: HR adds and screens them, the unit's head reviews the accepted resumes. */
export const CandidatesPanel: React.FC<{ requestId: string }> = ({ requestId }) => {
  const { data, error } = useRequestApplications(requestId);
  const [adding, setAdding] = useState<'one' | 'files' | 'jobinja' | null>(null);
  const { featureOn } = usePortal();
  const [open, setOpen] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  if (!data) return <p className="py-6 text-center text-sm text-muted" role="status">{error ? 'فهرست متقاضیان دریافت نشد.' : 'در حال دریافت…'}</p>;

  const list = [...data.applications].sort((a, b) => order(a) - order(b) || b.createdAt.localeCompare(a.createdAt));
  const readyToSend = data.applications.filter((a) => a.status === 'active' && a.screening === 'accepted' && a.managerReview === 'none').length;
  const send = async () => {
    setSending(true);
    try {
      const res = await api.post<{ sent: number }>(`/api/recruitment/requests/${requestId}/send`);
      toast.success(`${toPersianDigits(res.sent)} رزومه برای مسئول واحد فرستاده شد.`);
      recruitmentChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-4">
      {data.can.add && (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setAdding(adding === 'files' ? null : 'files')} className={adding === 'files' ? primaryButtonClass : secondaryButtonClass}>
            <Paperclip className="w-4 h-4" /> بارگذاری رزومه‌ها
          </button>
          <button type="button" onClick={() => setAdding(adding === 'one' ? null : 'one')} className={adding === 'one' ? primaryButtonClass : secondaryButtonClass}>
            <UserPlus className="w-4 h-4" /> افزودن دستی
          </button>
          {featureOn('jobinjaImport') && (
            <button type="button" onClick={() => setAdding(adding === 'jobinja' ? null : 'jobinja')} className={adding === 'jobinja' ? primaryButtonClass : secondaryButtonClass}>
              <Download className="w-4 h-4" /> از جابینجا
            </button>
          )}
          {readyToSend > 0 && (
            <button type="button" onClick={send} disabled={sending} className={secondaryButtonClass}>
              <Send className="w-4 h-4" /> ارسال {toPersianDigits(readyToSend)} رزومهٔ قبول‌شده برای مسئول واحد
            </button>
          )}
        </div>
      )}
      {adding === 'one' && <AddCandidate requestId={requestId} sources={data.sources} onDone={() => setAdding(null)} />}
      {adding === 'jobinja' && <FromJobinja onDone={() => setAdding(null)} />}
      {adding === 'files' && <UploadResumes requestId={requestId} sources={data.sources} onDone={() => setAdding(null)} />}

      {list.length === 0 ? (
        <div className="py-8 text-center text-sm text-muted">
          <Users className="w-8 h-8 mx-auto mb-2 text-faint" />
          هنوز متقاضی‌ای برای این پست ثبت نشده است.
        </div>
      ) : (
        <ul className="divide-y divide-line border border-line rounded-2xl overflow-hidden" aria-label="متقاضیان">
          {list.map((a) => (
            <li key={a.id}>
              <button type="button" onClick={() => setOpen(a.id)} className={`w-full text-right px-4 py-3 hover:bg-surface flex flex-wrap items-center gap-2 ${a.waitingOnMe ? 'bg-amber-50' : 'bg-white'}`}>
                <span className="text-sm font-bold text-ink">{a.candidate.fullName}</span>
                {a.candidate.mobile && <span className="text-xs text-muted" dir="ltr">{toPersianDigits(a.candidate.mobile)}</span>}
                {a.source && <span className="text-xs text-faint">· {a.source}</span>}
                {a.otherApplications > 0 && <span className="text-xs text-violet-800">· {toPersianDigits(a.otherApplications)} پست دیگر</span>}
                <span className="flex-1" />
                {a.waitingOnMe && <span className="text-xs font-bold text-amber-800">منتظر نظر شما</span>}
                <ScreeningPill screening={a.screening} grade={a.resumeGrade} />
                <ReviewPill review={a.managerReview} />
                <ApplicationStatusPill application={a} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && <ApplicationModal id={open} onClose={() => setOpen(null)} />}
    </div>
  );
};
