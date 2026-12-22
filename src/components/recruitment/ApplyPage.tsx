import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, FileText, Loader2, Paperclip, Send, Trash2 } from 'lucide-react';
import { primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { formatDateTime, toPersianDigits } from '../../lib/jalali';
import type { ResumeGeneral, ResumePrivate } from '../../../shared/orgResume';
import { ResumeForm, type ResumeValue } from './ResumeForm';

// The candidate's page, opened from the personal link HR sent (#apply/<token>). No account and no portal
// around it: only their organizational resume, the files they attach, and the send button. What they type
// is saved as they go, so they can close the page and come back while the link lasts.

interface FormResponse {
  status: 'active';
  name: string;
  jobTitle: string;
  expiresAt: string;
  general: ResumeGeneral;
  private: ResumePrivate;
  files: { id: string; name: string; size: number }[];
  filesMax: number;
  maxUploadMb: number;
  consentText: string;
  form: { code: string; revision: string; title: string };
}

type State = { kind: 'loading' } | { kind: 'gone'; message: string } | { kind: 'submitted'; at: string | null } | { kind: 'open'; form: FormResponse };

const token = () => decodeURIComponent(window.location.hash.replace(/^#apply\//, '')).trim();

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      credentials: 'omit',
      headers: { 'x-apply-token': token(), ...(body instanceof FormData || body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw Object.assign(new Error('ارتباط برقرار نشد. اینترنت خود را بررسی کنید و دوباره امتحان کنید.'), { status: 0 });
  }
  const data = res.headers.get('content-type')?.includes('application/json') ? await res.json() : null;
  if (!res.ok) throw Object.assign(new Error(data?.error || 'خطایی پیش آمد. کمی بعد دوباره امتحان کنید.'), { status: res.status });
  return data as T;
}

const statusOf = (err: unknown) => (err as { status?: number }).status ?? 0;
const messageOf = (err: unknown) => (err instanceof Error ? err.message : 'خطایی پیش آمد.');

const Shell: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div dir="rtl" className="min-h-screen bg-surface-soft text-ink">
    <main className="max-w-3xl mx-auto p-4 sm:p-6 space-y-4">{children}</main>
  </div>
);

export const ApplyPage: React.FC = () => {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [value, setValue] = useState<ResumeValue | null>(null);
  const [saved, setSaved] = useState<'saved' | 'saving' | 'dirty' | 'error'>('saved');
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [files, setFiles] = useState<FormResponse['files']>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const latest = useRef<ResumeValue | null>(null);

  useEffect(() => {
    document.title = 'فرم رزومهٔ سازمانی';
    call<FormResponse | { status: 'submitted'; submittedAt: string | null }>('GET', '/api/apply/form')
      .then((data) => {
        if (data.status === 'submitted') setState({ kind: 'submitted', at: data.submittedAt });
        else {
          setState({ kind: 'open', form: data });
          setValue({ general: data.general, private: data.private });
          setFiles(data.files);
        }
      })
      .catch((err) => setState({ kind: 'gone', message: messageOf(err) }));
  }, []);

  const save = useCallback(async () => {
    const v = latest.current;
    if (!v) return;
    setSaved('saving');
    try {
      await call('PUT', '/api/apply/form', v);
      if (latest.current === v) setSaved('saved');
    } catch (err) {
      setSaved('error');
      if (statusOf(err) === 404 || statusOf(err) === 409) setState({ kind: 'gone', message: messageOf(err) });
    }
  }, []);

  // Saved a couple of seconds after the last keystroke.
  useEffect(() => {
    if (saved !== 'dirty') return;
    const timer = window.setTimeout(save, 2000);
    return () => window.clearTimeout(timer);
  }, [saved, value, save]);

  const change = (v: ResumeValue) => {
    latest.current = v;
    setValue(v);
    setSaved('dirty');
  };

  const upload = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    const form = new FormData();
    for (const f of Array.from(list)) form.append('files', f);
    setBusy(true);
    setError('');
    try {
      const res = await call<{ files: FormResponse['files']; skipped: string[] }>('POST', '/api/apply/files', form);
      setFiles(res.files);
      if (res.skipped.length > 0) setError(`این فایل‌ها پذیرفته نشد (فقط PDF، JPG یا PNG): ${res.skipped.join('، ')}`);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const remove = async (id: string) => {
    setBusy(true);
    try {
      const res = await call<{ files: FormResponse['files'] }>('DELETE', `/api/apply/files/${encodeURIComponent(id)}`);
      setFiles(res.files);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    if (!value?.private) return;
    setError('');
    if (!value.private.phone.trim()) {
      setError('شمارهٔ تماس خود را در بخش «مشخصات فردی» بنویسید.');
      return;
    }
    setBusy(true);
    try {
      const res = await call<{ submittedAt: string }>('POST', '/api/apply/submit', { ...value, consent: true });
      setState({ kind: 'submitted', at: res.submittedAt });
      window.scrollTo(0, 0);
    } catch (err) {
      setError(messageOf(err));
      if (statusOf(err) === 404) setState({ kind: 'gone', message: messageOf(err) });
    } finally {
      setBusy(false);
    }
  };

  if (state.kind === 'loading') {
    return (
      <Shell>
        <p className="flex items-center gap-2 text-ink-soft py-20 justify-center">
          <Loader2 className="w-5 h-5 animate-spin" /> در حال باز کردن فرم…
        </p>
      </Shell>
    );
  }
  if (state.kind === 'gone') {
    return (
      <Shell>
        <div className="rounded-2xl bg-surface border border-line p-6 text-center space-y-2 mt-10">
          <h1 className="text-lg font-extrabold">فرم رزومهٔ سازمانی</h1>
          <p className="text-ink-soft">{state.message}</p>
        </div>
      </Shell>
    );
  }
  if (state.kind === 'submitted') {
    return (
      <Shell>
        <div className="rounded-2xl bg-surface border border-line p-6 text-center space-y-3 mt-10">
          <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
          <h1 className="text-lg font-extrabold">فرم شما فرستاده شد</h1>
          <p className="text-ink-soft">سپاس. منابع انسانی فرم شما را بررسی می‌کند و برای مرحلهٔ بعد با شما تماس می‌گیرد.</p>
          {state.at && <p className="text-xs text-ink-soft">{formatDateTime(state.at)}</p>}
        </div>
      </Shell>
    );
  }

  const { form } = state;
  return (
    <Shell>
      <header className="rounded-2xl bg-surface border border-line p-4 space-y-1">
        <p className="text-xs text-ink-soft">
          {form.form.code} · ویرایش {toPersianDigits(form.form.revision)}
        </p>
        <h1 className="text-xl font-extrabold">{form.form.title}</h1>
        <p className="text-sm">
          {form.name} عزیز، سلام. این فرم برای بررسی درخواست شما{form.jobTitle ? <> برای «{form.jobTitle}»</> : null} است. آنچه می‌نویسید خودکار ذخیره می‌شود و تا{' '}
          {formatDateTime(form.expiresAt)} می‌توانید برگردید و کاملش کنید.
        </p>
        <p className="text-xs text-ink-soft" aria-live="polite">
          {saved === 'saving' ? 'در حال ذخیره…' : saved === 'dirty' ? 'تغییرات ذخیره نشده' : saved === 'error' ? 'ذخیره نشد؛ اتصال اینترنت را بررسی کنید.' : 'ذخیره شده'}
        </p>
      </header>

      {value && <ResumeForm value={value} onChange={change} />}

      <section className="rounded-2xl border border-line bg-surface p-4 space-y-3">
        <h3 className="font-extrabold">پیوست‌ها</h3>
        <p className="text-xs text-ink-soft">
          رزومه، عکس یا مدرک‌های خود را، اگر دارید، پیوست کنید: PDF، JPG یا PNG، هر فایل تا {toPersianDigits(form.maxUploadMb)} مگابایت و حداکثر {toPersianDigits(form.filesMax)} فایل.
        </p>
        {files.length > 0 && (
          <ul className="space-y-1.5">
            {files.map((f) => (
              <li key={f.id} className="flex items-center gap-2 text-sm">
                <FileText className="w-4 h-4 text-ink-soft shrink-0" />
                <span className="truncate flex-1">{f.name}</span>
                <button type="button" onClick={() => remove(f.id)} disabled={busy} aria-label={`حذف ${f.name}`} className="p-1 rounded-lg text-danger-700 hover:bg-danger-50">
                  <Trash2 className="w-4 h-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
        {files.length < form.filesMax && (
          <>
            <input ref={fileInput} type="file" multiple accept="application/pdf,image/jpeg,image/png" className="sr-only" id="apply-files" onChange={(e) => upload(e.target.files)} />
            <label htmlFor="apply-files" className={`${secondaryButtonClass} inline-flex items-center gap-1.5 cursor-pointer`}>
              <Paperclip className="w-4 h-4" /> افزودن فایل
            </label>
          </>
        )}
      </section>

      <section className="rounded-2xl border border-line bg-surface p-4 space-y-3">
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1" />
          <span>{form.consentText}</span>
        </label>
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
        <button type="button" onClick={submit} disabled={!consent || busy} className={`${primaryButtonClass} inline-flex items-center gap-1.5`}>
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} فرستادن فرم
        </button>
        <p className="text-xs text-ink-soft">بعد از فرستادن، فرم دیگر از این لینک تغییر نمی‌کند.</p>
      </section>
    </Shell>
  );
};
