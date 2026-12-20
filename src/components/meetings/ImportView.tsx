import React, { useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { AlertTriangle, FileSpreadsheet, FileUp, Loader2, ScanLine, Undo2 } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { ApiError, api, errorMessage, uploadFile, type UploadedFile } from '../../lib/api';
import { formatDateTime, toPersianDigits } from '../../lib/jalali';
import { MEETING_FILES_ENDPOINT } from '../../../shared/meetings';
import { inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { SearchableSelect } from '../common/SearchableSelect';
import { card, pill } from './parts';
import { refreshMeetings, useMeetingsLive } from './meetingsStore';

interface Suggestion {
  kind: 'person' | 'unit' | 'external' | 'ignore';
  employeeId?: string | null;
  department?: string;
  label?: string;
  responderId?: string | null;
}
interface PreviewName {
  name: string;
  example: string;
  count: number;
  follower: boolean;
  suggestion: Suggestion | null;
  saved: boolean;
}
interface PreviewMeeting {
  key: string;
  file: string;
  sheet: string;
  location: string;
  kind: 'internal' | 'external';
  number: string;
  year: number;
  date: string | null;
  dateRaw: string;
  title: string;
  decisions: { row: number; text: string; followUp: boolean; ownerCell: string; due: string | null; dueRaw: string; done: boolean }[];
  issues: string[];
  duplicateOf: string | null;
}
interface Preview {
  id: string;
  sheets: { file: string; sheet: string; location: string; rows: number; meetings: number; skipped: string }[];
  meetings: PreviewMeeting[];
  names: PreviewName[];
}
interface PastImport {
  id: string;
  status: 'preview' | 'committed' | 'undone';
  fileNames: string[];
  meetingCount: number;
  actionCount: number;
  createdAt: string;
  committedAt: string | null;
  canUndo: boolean;
}

/** «ورود سوابق»: the old Excel files of every year and branch, checked before they are written; and scans of old minutes. */
export const ImportView: React.FC = () => {
  const { employees, appSettings } = usePortal();
  const fileRef = useRef<HTMLInputElement>(null);
  const scanRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [mappings, setMappings] = useState<Record<string, Suggestion>>({});
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [included, setIncluded] = useState<Set<string>>(new Set());
  const [mode, setMode] = useState<'archive' | 'open'>('archive');
  const [secretaryId, setSecretaryId] = useState('');
  const [confidential, setConfidential] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [scanYear, setScanYear] = useState('');
  const [scanResult, setScanResult] = useState<{ matched: { file: string; number: string }[]; unmatched: { file: string; reason: string }[] } | null>(null);
  const [scanProgress, setScanProgress] = useState('');
  const past = useMeetingsLive(true, () => api.get<{ undoDays: number; imports: PastImport[] }>('/api/meetings/imports'));
  const people = useMemo(() => employees.filter((e) => e.isActive).sort((a, b) => a.lastName.localeCompare(b.lastName, 'fa')), [employees]);
  const departments = appSettings?.departments ?? [];

  const upload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const form = new FormData();
    for (const f of Array.from(files)) form.append('files', f);
    setBusy(true);
    try {
      const p = await api.post<Preview>('/api/meetings/imports', form);
      setPreview(p);
      setMappings({});
      setExcluded(new Set());
      setIncluded(new Set());
      past.reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const chosen = (n: PreviewName): Suggestion | null => mappings[n.name] ?? n.suggestion;
  const setChoice = (name: string, s: Suggestion) => setMappings((m) => ({ ...m, [name]: s }));
  const unresolved = preview?.names.filter((n) => !chosen(n)).length ?? 0;
  const selected = preview?.meetings.filter((m) => !excluded.has(m.key) && (!m.duplicateOf || included.has(m.key))) ?? [];

  const commit = async () => {
    if (!preview) return;
    setBusy(true);
    try {
      // Every name with a choice is sent, so the next import remembers it too.
      const all: Record<string, Suggestion> = {};
      for (const n of preview.names) {
        const c = chosen(n);
        if (c) all[n.name] = c;
      }
      const res = await api.post<{ meetings: number; actions: number; openActions: number }>(`/api/meetings/imports/${preview.id}/commit`, {
        mappings: all,
        exclude: [...excluded],
        include: [...included],
        mode,
        secretaryId: secretaryId || null,
        confidential,
      });
      toast.success(`${toPersianDigits(res.meetings)} جلسه و ${toPersianDigits(res.actions)} اقدام وارد شد${res.openActions ? `؛ ${toPersianDigits(res.openActions)} اقدام باز پیگیری می‌شود` : ''}.`);
      setPreview(null);
      refreshMeetings();
      past.reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const undo = async (id: string) => {
    setBusy(true);
    try {
      let res: { removed: number };
      try {
        res = await api.post<{ removed: number }>(`/api/meetings/imports/${id}/undo`, {});
      } catch (err) {
        // Answers or corrections made after the import go with it: asked first.
        if (!(err instanceof ApiError && err.code === 'confirm_undo')) throw err;
        if (!window.confirm(`${err.message}\n\nباز هم برگردانده شود؟`)) return;
        res = await api.post<{ removed: number }>(`/api/meetings/imports/${id}/undo`, { confirm: true });
      }
      toast.success(`${toPersianDigits(res.removed)} جلسه برداشته شد.`);
      refreshMeetings();
      past.reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const uploadScans = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBusy(true);
    const uploaded: UploadedFile[] = [];
    try {
      const list = Array.from(files);
      for (const [i, f] of list.entries()) {
        setScanProgress(`${toPersianDigits(i + 1)} از ${toPersianDigits(list.length)}`);
        const u = await uploadFile(f, MEETING_FILES_ENDPOINT);
        uploaded.push({ ...u, name: f.name });
      }
      const res = await api.post<{ matched: { file: string; number: string }[]; unmatched: { file: string; reason: string }[] }>('/api/meetings/scans', {
        files: uploaded,
        ...(scanYear ? { year: Number(scanYear) } : {}),
      });
      setScanResult(res);
      refreshMeetings();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
      setScanProgress('');
      if (scanRef.current) scanRef.current.value = '';
    }
  };

  const nameRow = (n: PreviewName) => {
    const c = chosen(n);
    const kind = c?.kind ?? '';
    const select = 'p-2 border border-line-strong rounded-xl bg-white text-xs';
    return (
      <tr key={n.name} className={c ? '' : 'bg-amber-50'}>
        <td className="p-2 text-xs font-bold text-ink">
          {n.example}
          <div className="font-normal text-faint">
            {toPersianDigits(n.count)} بار{n.follower ? ' · پیگیر' : ''}
            {n.saved ? ' · از ورود قبلی' : ''}
          </div>
        </td>
        <td className="p-2">
          <select className={select} value={kind} aria-label="نوع" onChange={(e) => setChoice(n.name, { kind: e.target.value as Suggestion['kind'], label: e.target.value === 'external' ? n.example : undefined })}>
            <option value="">انتخاب کنید</option>
            <option value="person">همکار</option>
            <option value="unit">واحد</option>
            <option value="external">طرف بیرونی</option>
            <option value="ignore">نادیده بگیر</option>
          </select>
        </td>
        <td className="p-2 min-w-56">
          {kind === 'person' && (
            <SearchableSelect value={c?.employeeId ?? ''} onChange={(e) => setChoice(n.name, { kind: 'person', employeeId: e.target.value })} placeholder="همکار">
              {people.map((p) => <option key={p.id} value={p.id}>{`${p.firstName} ${p.lastName}`} — {p.department}</option>)}
            </SearchableSelect>
          )}
          {kind === 'unit' && (
            <div className="flex flex-col gap-1.5">
              <select className={select} value={c?.department ?? ''} aria-label="واحد" onChange={(e) => setChoice(n.name, { ...c!, department: e.target.value })}>
                <option value="">واحد</option>
                {departments.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
              <SearchableSelect value={c?.responderId ?? ''} onChange={(e) => setChoice(n.name, { ...c!, responderId: e.target.value })} placeholder="پاسخ‌گو: مدیر واحد">
                {people.map((p) => <option key={p.id} value={p.id}>{`${p.firstName} ${p.lastName}`}</option>)}
              </SearchableSelect>
            </div>
          )}
          {kind === 'external' && (
            <div className="flex flex-col gap-1.5">
              <input className={select} value={c?.label ?? ''} onChange={(e) => setChoice(n.name, { ...c!, label: e.target.value })} aria-label="نام" />
              <SearchableSelect value={c?.responderId ?? ''} onChange={(e) => setChoice(n.name, { ...c!, responderId: e.target.value })} placeholder="پیگیر داخلی (اگر در فایل نیامده)">
                {people.map((p) => <option key={p.id} value={p.id}>{`${p.firstName} ${p.lastName}`}</option>)}
              </SearchableSelect>
            </div>
          )}
        </td>
      </tr>
    );
  };

  return (
    <div className="space-y-5">
      <div className={`${card} p-4 space-y-3`}>
        <div className="flex items-start gap-3">
          <FileSpreadsheet className="w-6 h-6 text-emerald-700 shrink-0" />
          <div className="text-xs text-ink-soft leading-relaxed space-y-1">
            <p className="text-sm font-bold text-ink">فایل‌های اکسل صورت‌جلسات قبلی</p>
            <p>فایل‌های هر سال (مثل «صورتجلسات-۱۴۰۵ Master.xlsx») را با هم انتخاب کنید. هر برگهٔ شعبه (تهران، مشهد، شیراز…) جدا خوانده می‌شود و برگه‌های گزارش کنار می‌روند.</p>
            <p>پیش از ورود، نام‌های ستون «متولی» را با همکاران و واحدها جور می‌کنید؛ انتخاب‌ها برای ورود بعدی می‌مانند. تا {toPersianDigits(past.data?.undoDays ?? 7)} روز می‌توانید ورود را برگردانید.</p>
          </div>
        </div>
        <input ref={fileRef} type="file" accept=".xlsx,.csv" multiple className="hidden" id="meetings-import" onChange={(e) => upload(e.target.files)} />
        <label htmlFor="meetings-import" className={`${primaryButtonClass} cursor-pointer w-fit ${busy ? 'opacity-50 pointer-events-none' : ''}`}>
          {busy && !preview ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileUp className="w-4 h-4" />} انتخاب فایل‌ها
        </label>
      </div>

      {preview && (
        <div className="space-y-4">
          <div className={`${card} p-4 space-y-2`}>
            <h3 className="text-sm font-black text-ink">آنچه خوانده شد</h3>
            <ul className="text-xs space-y-1">
              {preview.sheets.map((s) => (
                <li key={`${s.file}|${s.sheet}`} className={s.skipped ? 'text-faint' : 'text-ink-soft'}>
                  {s.file} · برگهٔ «{s.sheet}»{s.location ? ` (${s.location})` : ''}: {s.skipped ? `کنار گذاشته شد؛ ${s.skipped}` : `${toPersianDigits(s.meetings)} جلسه از ${toPersianDigits(s.rows)} ردیف`}
                </li>
              ))}
            </ul>
          </div>

          <div className={`${card} p-4 space-y-3`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-black text-ink">نام‌های ستون «متولی»</h3>
              {unresolved > 0 ? (
                <span className={`${pill} bg-amber-100 text-amber-900`}>{toPersianDigits(unresolved)} نام هنوز انتخاب نشده؛ اگر انتخاب نکنید، طرف بیرونی به حساب می‌آید</span>
              ) : (
                <span className={`${pill} bg-emerald-100 text-emerald-900`}>همهٔ نام‌ها جور شد</span>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-right">
                <thead>
                  <tr className="text-xs text-muted">
                    <th className="p-2">در فایل</th>
                    <th className="p-2">چیست؟</th>
                    <th className="p-2">در پرتال</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">{preview.names.map(nameRow)}</tbody>
              </table>
            </div>
          </div>

          <div className={`${card} p-4 space-y-3`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-black text-ink">
                جلسه‌ها: {toPersianDigits(selected.length)} از {toPersianDigits(preview.meetings.length)} انتخاب شده
              </h3>
              <button type="button" className="text-xs font-bold text-sky-800 hover:underline" onClick={() => setShowAll((s) => !s)}>
                {showAll ? 'فقط جلسه‌های دارای ایراد' : 'نمایش همه'}
              </button>
            </div>
            <ul className="space-y-1.5 max-h-[28rem] overflow-y-auto">
              {preview.meetings
                .filter((m) => showAll || m.issues.length > 0 || m.duplicateOf)
                .map((m) => {
                  const on = !excluded.has(m.key) && (!m.duplicateOf || included.has(m.key));
                  return (
                    <li key={m.key} className={`rounded-xl border p-2.5 text-xs ${on ? 'border-line bg-white' : 'border-dashed border-line bg-surface text-muted'}`}>
                      <label className="flex items-start gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          className="accent-red-700 mt-0.5"
                          checked={on}
                          onChange={(e) => {
                            const set = (fn: React.Dispatch<React.SetStateAction<Set<string>>>, add: boolean) =>
                              fn((s) => {
                                const n = new Set(s);
                                if (add) n.add(m.key);
                                else n.delete(m.key);
                                return n;
                              });
                            if (m.duplicateOf) set(setIncluded, e.target.checked);
                            else set(setExcluded, !e.target.checked);
                          }}
                        />
                        <span className="flex-1 min-w-0 space-y-0.5">
                          <span className="font-bold text-ink">
                            {toPersianDigits(m.number || '—')} · {m.title}
                          </span>
                          <span className="block text-muted">
                            {m.kind === 'external' ? 'خارجی' : 'داخلی'} · {m.location} · {m.date ? toPersianDigits(m.date) : `تاریخ: ${m.dateRaw || '—'}`} · {toPersianDigits(m.decisions.length)} مصوبه
                          </span>
                          {m.issues.map((issue, i) => (
                            <span key={i} className="flex gap-1 text-amber-900">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {issue}
                            </span>
                          ))}
                        </span>
                      </label>
                    </li>
                  );
                })}
            </ul>
          </div>

          <div className={`${card} p-4 grid sm:grid-cols-2 gap-4`}>
            <div className="space-y-2">
              <span className={labelClass}>اقدام‌های انجام‌نشدهٔ این فایل‌ها</span>
              {[
                { id: 'archive' as const, label: 'فقط سابقه بمانند (یادآوری نشوند)' },
                { id: 'open' as const, label: 'از امروز پیگیری و یادآوری شوند' },
              ].map((o) => (
                <label key={o.id} className="flex items-center gap-2 text-xs cursor-pointer">
                  <input type="radio" name="import-mode" className="accent-red-700" checked={mode === o.id} onChange={() => setMode(o.id)} />
                  {o.label}
                </label>
              ))}
            </div>
            <div className="space-y-2">
              <label className={labelClass} htmlFor="import-secretary">دبیر این جلسه‌ها (کسی که فایل را نگه می‌داشت)</label>
              <SearchableSelect id="import-secretary" value={secretaryId} onChange={(e) => setSecretaryId(e.target.value)} placeholder="انتخاب کنید">
                {people.map((p) => <option key={p.id} value={p.id}>{`${p.firstName} ${p.lastName}`}</option>)}
              </SearchableSelect>
              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <input type="checkbox" className="accent-red-700" checked={confidential} onChange={(e) => setConfidential(e.target.checked)} />
                این جلسه‌ها محرمانه‌اند
              </label>
            </div>
            <div className="sm:col-span-2 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                className={secondaryButtonClass}
                onClick={async () => {
                  await api.delete(`/api/meetings/imports/${preview.id}`).catch(() => undefined);
                  setPreview(null);
                  past.reload();
                }}
              >
                کنار گذاشتن
              </button>
              <button type="button" className={primaryButtonClass} disabled={busy || selected.length === 0} onClick={commit}>
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null} ورود {toPersianDigits(selected.length)} جلسه
              </button>
            </div>
          </div>
        </div>
      )}

      <div className={`${card} p-4 space-y-3`}>
        <div className="flex items-start gap-3">
          <ScanLine className="w-6 h-6 text-sky-700 shrink-0" />
          <div className="text-xs text-ink-soft leading-relaxed">
            <p className="text-sm font-bold text-ink">اسکن صورت‌جلسه‌های امضاشده</p>
            <p>اسکن‌ها را با شمارهٔ جلسه در نامشان انتخاب کنید (مثل 5032.pdf یا 1405-01.jpg)؛ هر کدام به جلسهٔ هم‌شماره پیوست می‌شود.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div>
            <label className={labelClass} htmlFor="scan-year">سال (برای شماره‌های تکراری)</label>
            <input id="scan-year" className={`${inputClass} w-28`} value={scanYear} onChange={(e) => setScanYear(e.target.value.replace(/[^\d۰-۹]/g, ''))} placeholder="۱۴۰۵" inputMode="numeric" />
          </div>
          <input ref={scanRef} type="file" accept=".pdf,image/*" multiple className="hidden" id="meetings-scans" onChange={(e) => uploadScans(e.target.files)} />
          <label htmlFor="meetings-scans" className={`${secondaryButtonClass} cursor-pointer ${busy ? 'opacity-50 pointer-events-none' : ''}`}>
            {scanProgress ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileUp className="w-4 h-4" />} {scanProgress ? `بارگذاری ${scanProgress}` : 'انتخاب اسکن‌ها'}
          </label>
        </div>
        {scanResult && (
          <div className="text-xs space-y-1">
            <p className="text-emerald-800 font-bold">{toPersianDigits(scanResult.matched.length)} فایل پیوست شد.</p>
            {scanResult.unmatched.map((u) => (
              <p key={u.file} className="text-amber-900">
                {u.file}: {u.reason}
              </p>
            ))}
          </div>
        )}
      </div>

      {past.data && past.data.imports.filter((i) => i.status !== 'preview').length > 0 && (
        <div className={`${card} p-4 space-y-2`}>
          <h3 className="text-sm font-black text-ink">ورودهای قبلی</h3>
          <ul className="divide-y divide-line">
            {past.data.imports
              .filter((i) => i.status !== 'preview')
              .map((i) => (
                <li key={i.id} className="py-2 flex flex-wrap items-center gap-2 text-xs">
                  <span className="flex-1 min-w-0 truncate">{i.fileNames.join('، ')}</span>
                  <span className="text-muted">{formatDateTime(i.committedAt ?? i.createdAt)}</span>
                  <span>{toPersianDigits(i.meetingCount)} جلسه · {toPersianDigits(i.actionCount)} اقدام</span>
                  {i.status === 'undone' && <span className={`${pill} bg-stone-100 text-stone-700`}>برگردانده شد</span>}
                  {i.canUndo && (
                    <button type="button" className={secondaryButtonClass} disabled={busy} onClick={() => undo(i.id)}>
                      <Undo2 className="w-4 h-4" /> برگرداندن
                    </button>
                  )}
                </li>
              ))}
          </ul>
        </div>
      )}
    </div>
  );
};
