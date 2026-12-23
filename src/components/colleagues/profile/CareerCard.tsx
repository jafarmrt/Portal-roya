import React, { useId, useState } from 'react';
import { Pencil, Plus, Route, Trash2 } from 'lucide-react';
import { usePortal } from '../../../context/PortalContext';
import { jalaliMonthLabel, toLatinDigits, toPersianDigits } from '../../../../shared/jalali';
import type { UserProfile, WorkExperience } from '../../../types';
import { inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from '../../common/Modal';
import { addButtonClass, Card, iconButtonClass } from './parts';

type Draft = Omit<WorkExperience, 'id'>;
const EMPTY: Draft = { company: '', role: '', startYear: '', endYear: 'تاکنون', description: '' };

const ExperienceForm: React.FC<{ initial: Draft; onSave: (draft: Draft) => Promise<boolean>; onClose: () => void }> = ({ initial, onSave, onClose }) => {
  const id = useId();
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);
  const field = (key: keyof Draft, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div>
      <label htmlFor={`${id}-${key}`} className={labelClass}>{label}</label>
      <input id={`${id}-${key}`} value={draft[key]} onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))} className={inputClass} {...props} />
    </div>
  );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        // The form closes only once it is saved, so nothing written is lost.
        void onSave(draft).then((saved) => (saved ? onClose() : setBusy(false)));
      }}
      className="p-3 bg-surface-soft rounded-2xl border border-line space-y-3"
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {field('role', 'سمت', { required: true, maxLength: 200, autoFocus: true })}
        {field('company', 'شرکت یا سازمان', { required: true, maxLength: 200 })}
        {field('startYear', 'سال شروع', { maxLength: 20, placeholder: 'مثلاً ۱۳۹۸' })}
        {field('endYear', 'سال پایان', { maxLength: 20 })}
      </div>
      <div>
        <label htmlFor={`${id}-description`} className={labelClass}>توضیح کوتاه (اختیاری)</label>
        <textarea id={`${id}-description`} rows={2} maxLength={1000} value={draft.description} onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))} className={inputClass} />
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className={secondaryButtonClass}>انصراف</button>
        <button type="submit" disabled={busy} className={primaryButtonClass}>ذخیره</button>
      </div>
    </form>
  );
};

/** The first four-digit year in what was typed; what has none goes last. */
const yearOf = (text: string) => Number(/\d{4}/.exec(toLatinDigits(text))?.[0] ?? 0);
const periodOf = ({ startYear, endYear }: WorkExperience) => {
  const [from, to] = [startYear.trim(), endYear.trim()].map(toPersianDigits);
  if (from && to === 'تاکنون') return `از ${from} تاکنون`;
  return [from, to].filter(Boolean).join(' تا ');
};

/** «مسیر کاری»: the jobs, newest first, with the day the colleague joined Roya among them. */
export const CareerCard: React.FC<{ user: UserProfile; own: boolean; canEdit: boolean; joined: string; className?: string }> = ({ user, own, canEdit, joined, className }) => {
  const { addWorkExperience, updateWorkExperience, removeWorkExperience } = usePortal();
  /** '' = the form of a new one; an id = that one is being edited. */
  const [editing, setEditing] = useState<string | null>(null);
  const jobs = user.workExperiences;
  if (jobs.length === 0 && !canEdit) return null;

  const steps: { year: number; job: WorkExperience | null }[] = jobs.map((job) => ({ year: yearOf(job.startYear), job }));
  if (joined && jobs.length > 0) steps.push({ year: yearOf(joined), job: null });
  // The sort keeps the order of equal years; joining comes under the job that began that year.
  steps.sort((a, b) => b.year - a.year);

  return (
    <Card
      title="مسیر کاری"
      icon={<Route />}
      className={className}
      action={
        canEdit &&
        editing === null && (
          <button type="button" onClick={() => setEditing('')} className={addButtonClass}>
            <Plus className="w-3.5 h-3.5" /> افزودن سابقه
          </button>
        )
      }
    >
      <div className="space-y-3">
        {editing === '' && <ExperienceForm initial={EMPTY} onSave={(d) => addWorkExperience(user.id, d)} onClose={() => setEditing(null)} />}
        {steps.length > 0 ? (
          <ol className="relative space-y-4 before:absolute before:content-[''] before:start-[5px] before:top-2 before:bottom-2 before:w-0.5 before:bg-line">
            {steps.map(({ job }) =>
              job && editing === job.id ? (
                <li key={job.id} className="relative">
                  <ExperienceForm initial={job} onSave={({ company, role, startYear, endYear, description }) => updateWorkExperience(user.id, job.id, { company, role, startYear, endYear, description })} onClose={() => setEditing(null)} />
                </li>
              ) : (
                <li key={job?.id ?? 'joined'} className="relative ps-6 before:absolute before:content-[''] before:start-0 before:top-1.5 before:w-3 before:h-3 before:rounded-full before:bg-white before:border-[3px] before:border-brand">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-ink break-words">{job ? `${job.role}، ${job.company}` : 'شروع همکاری با رویا'}</p>
                      <p className="text-xs text-muted">{job ? periodOf(job) : jalaliMonthLabel(joined.slice(0, 7))}</p>
                    </div>
                    {job && canEdit && (
                      <span className="flex shrink-0">
                        <button type="button" onClick={() => setEditing(job.id)} aria-label={`ویرایش سابقهٔ ${job.company}`} className={`${iconButtonClass} hover:text-ink`}>
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => window.confirm(`سابقهٔ «${job.role}، ${job.company}» حذف شود؟`) && void removeWorkExperience(user.id, job.id)}
                          aria-label={`حذف سابقهٔ ${job.company}`}
                          className={`${iconButtonClass} hover:text-danger-700`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </span>
                    )}
                  </div>
                  {job?.description && <p className="mt-1 text-xs text-ink-soft leading-relaxed whitespace-pre-line break-words">{job.description}</p>}
                </li>
              ),
            )}
          </ol>
        ) : (
          editing === null && <p className="text-xs text-muted leading-relaxed">{own ? 'سوابق کاری‌تان را اضافه کنید؛ به ترتیب سال چیده می‌شوند.' : 'سابقه‌ای ثبت نشده است.'}</p>
        )}
      </div>
    </Card>
  );
};
