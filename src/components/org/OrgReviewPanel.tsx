import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Users } from 'lucide-react';
import toast from 'react-hot-toast';
import { needsAccount } from '../../../shared/org';
import { usePortal } from '../../context/PortalContext';
import { api, errorMessage } from '../../lib/api';
import { toPersianDigits } from '../../lib/jalali';
import { inputClass, primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { SkeletonRows } from '../common/Placeholder';
import { SearchableSelect } from '../common/SearchableSelect';
import { cardClass, peopleCount, useOrgChange } from './parts';

/** What still needs a person's eye (GET /api/org/review). */
interface Review {
  names: { name: string; count: number }[];
  people: { id: string; name: string; position: string; department: string; suggestion: string | null }[];
  vacant: { key: string; roleId: string; role: string; unit: string; forms: string[] }[];
  missing: { role: string; unit: string }[];
}

/** One line for each role, with every unit that has nobody in it. */
function emptyRoles(vacant: Review['vacant']) {
  const out = new Map<string, { roleId: string; role: string; units: string[]; forms: string[] }>();
  for (const v of vacant) {
    const row = out.get(v.roleId) ?? { roleId: v.roleId, role: v.role, units: [], forms: [] };
    if (v.unit) row.units.push(v.unit);
    row.forms = [...new Set([...row.forms, ...v.forms])];
    out.set(v.roleId, row);
  }
  return [...out.values()];
}

const Part: React.FC<{ title: string; count: number; hint: string; children: React.ReactNode }> = ({ title, count, hint, children }) => (
  <div className="p-4 rounded-2xl border border-line space-y-3">
    <div>
      <h4 className="text-xs font-black text-ink">{title} ({toPersianDigits(count)})</h4>
      <p className="text-xs text-muted leading-relaxed">{hint}</p>
    </div>
    {children}
  </div>
);

/** «فهرست بررسی»: empty roles in a path, colleagues without a job, unit names nobody knows. */
export const OrgReviewPanel: React.FC<{ onOpenRole?: (roleId: string) => void }> = ({ onOpenRole }) => {
  const { org, appSettings } = usePortal();
  const { busy, run } = useOrgChange();
  const [review, setReview] = useState<Review | null>(null);
  /** The job chosen for someone; '' leaves them for later. */
  const [jobs, setJobs] = useState<Record<string, string>>({});
  const [units, setUnits] = useState<Record<string, string>>({});
  const allowed = org.canManage.assign;

  const load = useCallback(() => {
    if (allowed) api.get<Review>('/api/org/review').then(setReview, (err) => toast.error(errorMessage(err)));
  }, [allowed]);
  // `org` changes with every change of units, roles and holders, here or by someone else.
  useEffect(load, [load, org]);

  if (!allowed) return null;
  const jobOf = (p: Review['people'][number]) => jobs[p.id] ?? p.suggestion ?? '';
  const choices = org.roles.filter((r) => r.kind === 'job' && r.scope === 'company' && !needsAccount(r));
  const ready = review?.people.filter((p) => jobOf(p)) ?? [];
  const confirm = () =>
    run(async () => {
      const byRole = new Map<string, string[]>();
      for (const p of ready) byRole.set(jobOf(p), [...(byRole.get(jobOf(p)) ?? []), p.id]);
      for (const [roleId, personIds] of byRole) await api.post('/api/org/assignments', { personIds, roleId });
      setJobs({});
    }, `نقش ${peopleCount(ready.length)} ثبت شد.`);
  const nothing = review && review.names.length + review.people.length + review.vacant.length + review.missing.length === 0;

  return (
    <section className={cardClass} aria-labelledby="org-review-title">
      <div>
        <h3 id="org-review-title" className="text-sm font-black text-ink">فهرست بررسی</h3>
        <p className="text-xs text-muted">چیزهایی که پرتال خودش نمی‌تواند تعیین کند و منتظر تأیید شماست.</p>
      </div>
      {!review && <SkeletonRows />}
      {nothing && (
        <p className="flex items-center gap-2 p-3 rounded-xl bg-emerald-50 text-emerald-900 text-xs font-bold"><CheckCircle2 className="w-4 h-4" /> همه‌چیز مشخص است؛ موردی برای بررسی نیست.</p>
      )}

      {review && review.vacant.length > 0 && (
        <Part title="نقش‌های بدون دارنده در مسیر تأیید" count={review.vacant.length} hint="درخواستی که به این نقش‌ها برسد منتظر می‌ماند. به ادمین پرتال هم همان روز خبر داده می‌شود.">
          <ul className="space-y-1.5">
            {emptyRoles(review.vacant).map((v) => (
              <li key={v.roleId} className="flex flex-wrap items-center gap-2 p-2.5 rounded-xl bg-amber-50 text-amber-900 text-xs">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span className="flex-1 min-w-40">
                  <span className="font-bold">{v.role}{v.units.length > 0 && `: ${v.units.join('، ')}`}</span>
                  <span className="block">در مسیر: {v.forms.slice(0, 3).join('، ')}{v.forms.length > 3 && ` و ${toPersianDigits(v.forms.length - 3)} فرم دیگر`}</span>
                </span>
                {onOpenRole && <button type="button" onClick={() => onOpenRole(v.roleId)} aria-label={`تعیین همکار برای ${v.role}`} className={secondaryButtonClass}>تعیین همکار</button>}
              </li>
            ))}
          </ul>
        </Part>
      )}

      {review && review.people.length > 0 && (
        <Part title="همکاران بدون نقش کاری" count={review.people.length} hint="پیشنهاد از روی سمت و واحد همکار است. درست‌ها را بگذارید بماند، بقیه را عوض یا خالی کنید و یک‌جا تأیید کنید.">
          <ul className="divide-y divide-line max-h-[28rem] overflow-y-auto">
            {review.people.map((p) => (
              <li key={p.id} className="grid grid-cols-1 sm:grid-cols-2 gap-2 py-2 items-center">
                <span className="text-xs min-w-0">
                  <span className="block font-bold text-ink">{p.name}</span>
                  <span className="block text-muted">{[p.position, p.department].filter(Boolean).join(' · ')}</span>
                </span>
                <SearchableSelect aria-label={`نقش ${p.name}`} value={jobOf(p)} onChange={(e) => setJobs({ ...jobs, [p.id]: e.target.value })} className={inputClass}>
                  <option value="">بعداً</option>
                  {choices.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                </SearchableSelect>
              </li>
            ))}
          </ul>
          <button type="button" disabled={busy || ready.length === 0} onClick={() => void confirm()} className={primaryButtonClass}>
            <Users className="w-4 h-4" /> تأیید نقش {peopleCount(ready.length)}
          </button>
        </Part>
      )}

      {review && review.names.length > 0 && (
        <Part title="نام واحدهای ناشناخته" count={review.names.length} hint="این نام‌ها در پرونده‌ها هست ولی در فهرست واحدها نیست. بگویید همان کدام واحد است.">
          <ul className="space-y-2">
            {review.names.map((n) => (
              <li key={n.name} className="flex flex-wrap items-center gap-2 text-xs">
                <span className="flex-1 min-w-40"><span className="font-bold">{n.name}</span> <span className="text-muted">({toPersianDigits(n.count)} مورد)</span></span>
                <div className="flex-1 min-w-44">
                  <SearchableSelect aria-label={`واحد «${n.name}»`} value={units[n.name] ?? ''} disabled={!org.canManage.units} onChange={(e) => setUnits({ ...units, [n.name]: e.target.value })} className={inputClass}>
                    <option value="">همان کدام واحد است؟</option>
                    {(appSettings?.departments ?? []).map((d) => <option key={d} value={d}>{d}</option>)}
                  </SearchableSelect>
                </div>
                {org.canManage.units && (
                  <>
                    <button type="button" disabled={busy || !units[n.name]} onClick={() => void run(() => api.post('/api/org/review/names', { name: n.name, unit: units[n.name] }), 'ثبت شد.')} className={primaryButtonClass}>تأیید</button>
                    <button type="button" disabled={busy} onClick={() => void run(() => api.post('/api/org/review/names', { name: n.name, unit: null }), `«${n.name}» به فهرست واحدها اضافه شد.`)} className={secondaryButtonClass}>واحد تازه است</button>
                  </>
                )}
              </li>
            ))}
          </ul>
        </Part>
      )}

      {review && review.missing.length > 0 && (
        <Part title="تأییدکننده‌هایی که دیگر در پرتال نیستند" count={review.missing.length} hint="هنگام انتقال به ساختار تازه، حساب این افراد پیدا نشد. اگر جایگزینشان را تعیین کرده‌اید، این فهرست را ببندید.">
          <ul className="list-disc pr-5 text-xs text-ink-soft">
            {review.missing.map((m, i) => <li key={i}>{m.role}{m.unit && ` · ${m.unit}`}</li>)}
          </ul>
          <button type="button" disabled={busy} onClick={() => void run(() => api.post('/api/org/review/missing', {}))} className={secondaryButtonClass}>دیدم</button>
        </Part>
      )}
    </section>
  );
};
