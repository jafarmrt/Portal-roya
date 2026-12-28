import React, { useEffect, useId, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { ArrowLeftRight, ClipboardCheck, FileText, GraduationCap, HeartPulse, LogOut, Send, TrendingUp, UserPlus } from 'lucide-react';
import { usePortal } from '../../../context/PortalContext';
import { Modal, inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from '../../common/Modal';
import { SearchableSelect } from '../../common/SearchableSelect';
import { api, errorMessage } from '../../../lib/api';
import { showFieldErrors } from '../../../lib/fieldErrors';
import { toPersianDigits } from '../../../lib/jalali';
import { type CaseFormDef, type CaseFormId, type CaseValues, formFields, isCaseForm, startersOf, valueProblems } from '../../../../shared/hrCases';
import { hrChanged } from '../hrStore';
import type { CasePreview, CaseSummary, CaseView, StartableForm } from './caseStore';
import { CaseFieldsEditor } from './CaseFields';

const CASE_ICONS: Record<CaseFormId, (cls: string) => React.ReactNode> = {
  training: (cls) => <GraduationCap className={cls} />,
  transfer: (cls) => <ArrowLeftRight className={cls} />,
  salary: (cls) => <TrendingUp className={cls} />,
  exit: (cls) => <LogOut className={cls} />,
  handover: (cls) => <ClipboardCheck className={cls} />,
};
/** A form's icon; those made in the portal share one. */
export const caseIcon = (form: string, cls: string) => (isCaseForm(form) ? CASE_ICONS[form](cls) : form === 'insurance' ? <HeartPulse className={cls} /> : form === 'staffing' ? <UserPlus className={cls} /> : <FileText className={cls} />);

/** Before a form is sent: the steps it will go through, by name; units that sign in any order are listed together. */
export const PreviewList: React.FC<{ preview: CasePreview | null; /** Steps the answers do not call for are listed too, as not needed. */ showSkipped?: boolean }> = ({ preview, showSkipped }) => {
  if (!preview) return <p className="text-xs text-muted">در حال دریافت مسیر…</p>;
  let n = 0;
  return (
    <ol className="space-y-1.5" aria-label="مسیر تأیید">
      {preview.steps
        .filter((s) => s.passes !== 'skip' || showSkipped)
        .map((s) => {
          n++;
          if (s.passes === 'skip') {
            return (
              <li key={s.step} className="flex items-start gap-2 text-xs text-muted">
                <span className="w-5 h-5 rounded-full border border-line flex items-center justify-center shrink-0">{toPersianDigits(n)}</span>
                <span>
                  {s.label}: {s.applies ? 'کسی این نقش را ندارد و رد می‌شود' : 'لازم نیست'}
                </span>
              </li>
            );
          }
          const nobody = s.parts?.filter((p) => p.approvers.length === 0) ?? [];
          return (
            <li key={s.step} className="flex items-start gap-2 text-xs">
              <span className="w-5 h-5 rounded-full bg-surface-strong text-ink font-bold flex items-center justify-center shrink-0">{toPersianDigits(n)}</span>
              <span className="min-w-0">
                <span className="font-bold text-ink">{s.label}</span>
                {s.passes === 'self' ? (
                  <span className="block text-muted">با ارسال شما امضا می‌شود؛ مستقیم به مرحلهٔ بعد می‌رود.</span>
                ) : s.parts ? (
                  <span className="block text-muted">
                    به هر ترتیب: {s.parts.map((p) => `${p.label}${p.approvers.length ? ` (${p.approvers.map((a) => a.name).join('، ')})` : ''}`).join('؛ ')}
                  </span>
                ) : (
                  <span className={`block ${s.approvers.length ? 'text-muted' : 'text-danger-800 font-bold'}`}>
                    {s.approvers.length ? s.approvers.map((p) => p.name).join('، ') : 'کسی تعیین نشده است'}
                  </span>
                )}
                {nobody.length > 0 && <span className="block text-danger-800 font-bold">برای {nobody.map((p) => p.label).join('، ')} کسی تعیین نشده است</span>}
              </span>
            </li>
          );
        })}
    </ol>
  );
};

/** A managers' form, new or returned for correction, drawn from its description. */
export const CaseFormModal: React.FC<{
  def: CaseFormDef | StartableForm;
  summary: CaseSummary;
  existing?: CaseView;
  /** Whom a new form is about, already settled where it was opened from («پروندهٔ خروج»). */
  about?: { id: string; name: string; position: string; department: string };
  onClose: () => void;
  onSaved: (id: string) => void;
}> = ({ def, summary, existing, about, onClose, onSaved }) => {
  const { currentUser, employees, appSettings } = usePortal();
  const id = useId();
  const form = def.id;
  const mine = currentUser?.department;
  // The units it may be sent for; an open form being corrected carries only its description.
  const units = 'units' in def ? def.units : startersOf(def).who === 'managers' || !mine ? summary.units : [...new Set([mine, ...summary.units])];
  const [subjectId, setSubjectId] = useState(existing?.subject?.id ?? about?.id ?? '');
  const [values, setValues] = useState<CaseValues>(() => existing?.data ?? (about ? Object.fromEntries(formFields(def).filter((f) => f.prefill === 'position').map((f) => [f.key, about.position])) : def.subject === 'none' && units.length === 1 && formFields(def).some((f) => f.key === 'department') ? { department: units[0] } : {}));
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<CasePreview | null>(null);

  // Whom the form may be about: the colleagues of the sender's units (anyone for a transfer, which the
  // destination's manager may propose too); not the sender, except for their own handover.
  const colleagues = useMemo(
    () =>
      employees
        .filter((e) => e.isActive && (form === 'transfer' || summary.units.includes(e.department)) && (form === 'handover' || e.id !== currentUser?.id))
        .sort((a, b) => `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`, 'fa')),
    [employees, form, summary.units, currentUser?.id],
  );
  const subject = employees.find((e) => e.id === subjectId);

  const pickSubject = (next: string) => {
    setSubjectId(next);
    const person = employees.find((e) => e.id === next);
    if (!person) return;
    // Fields that start with the colleague's job title take it when they are still empty or untouched.
    const filled = { ...values };
    for (const f of formFields(def)) if (f.prefill === 'position') filled[f.key] = person.position;
    setValues(filled);
  };

  // What decides whom it goes to: the units and people in it, and the answers its steps depend on.
  const asked = new Set(def.steps.flatMap((s) => (s.when ? [s.when.field] : [])));
  const route = Object.fromEntries(
    formFields(def)
      .filter((f) => f.type === 'department' || f.type === 'person' || asked.has(f.key))
      .map((f) => [f.key, values[f.key]]),
  );
  const routeKey = `${subjectId}|${JSON.stringify(route)}`;
  useEffect(() => {
    let alive = true;
    const timer = window.setTimeout(() => {
      api
        .post<CasePreview>('/api/hr/cases/preview', {
          form,
          subjectId: subjectId || undefined,
          data: route,
        })
        .then((p) => alive && setPreview(p))
        .catch(() => alive && setPreview(null));
    }, 250);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form, routeKey]);

  const departments = appSettings?.departments ?? [];
  const send = async () => {
    // The same checks the server makes, so what is missing is pointed out at once, each under its field.
    const problems = valueProblems(formFields(def), values, { departments, hasPerson: (pid) => employees.some((e) => e.id === pid) });
    const wrong = showFieldErrors({
      [`${id}-subject`]: def.subject === 'colleague' && !subjectId && `${def.subjectLabel ?? 'همکار'} را انتخاب کنید.`,
      ...Object.fromEntries(problems.map((p) => [`${id}-f-${p.path}`, p.error])),
    });
    if (wrong) return;
    setBusy(true);
    try {
      const body = { form, subjectId: subjectId || undefined, data: values, comment: comment.trim() };
      const saved = existing ? await api.put<CaseView>(`/api/hr/cases/${existing.id}`, body) : await api.post<CaseView>('/api/hr/cases', body);
      toast.success(existing ? 'فرم اصلاح شد و دوباره رفت.' : `${def.label} شمارهٔ ${toPersianDigits(saved.number)} فرستاده شد.`);
      hrChanged();
      onSaved(saved.id);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={existing ? `اصلاح ${def.label}` : def.label}
      subtitle={[def.title === def.label ? '' : def.title, def.code].filter(Boolean).join(' · ') || undefined}
      icon={caseIcon(form, 'w-5 h-5')}
      onClose={onClose}
      size="lg"
      footer={
        <>
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            انصراف
          </button>
          <button type="button" onClick={send} disabled={busy} className={primaryButtonClass}>
            <Send className="w-4 h-4" /> {existing ? 'ارسال دوباره' : 'ارسال'}
          </button>
        </>
      }
    >
      <div className="space-y-6">
        {def.hint && <p className="text-sm text-ink-soft">{def.hint}</p>}
        {def.subject === 'colleague' && (
          <section className="space-y-2">
            {existing || about ? (
              <p className="text-sm">
                <b>{existing?.subject?.name ?? about?.name}</b> · {existing?.department ?? about?.department}
              </p>
            ) : (
              <div>
                <label htmlFor={`${id}-subject`} className={labelClass}>
                  {def.subjectLabel ?? 'همکار'} <span className="text-danger-700">*</span>
                </label>
                <SearchableSelect id={`${id}-subject`} value={subjectId} onChange={(e) => pickSubject(e.target.value)} className={inputClass}>
                  <option value="">انتخاب همکار…</option>
                  {colleagues.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.firstName} {e.lastName} ({e.department}{e.position ? ` · ${e.position}` : ''})
                    </option>
                  ))}
                </SearchableSelect>
              </div>
            )}
            {subject && !existing && !about && (
              <p className="text-xs text-muted">
                {subject.department}
                {subject.employeeCode ? ` · کد پرسنلی ${toPersianDigits(subject.employeeCode)}` : ''}
                {subject.position ? ` · ${subject.position}` : ''}
              </p>
            )}
          </section>
        )}

        <CaseFieldsEditor
          idPrefix={`${id}-f`}
          groups={def.fields}
          values={values}
          onChange={setValues}
          options={{ departments: (f) => (f.key === 'department' ? units : departments.filter((d) => f.key !== 'toDepartment' || d !== subject?.department)) }}
        />

        {existing && (
          <div>
            <label htmlFor={`${id}-comment`} className={labelClass}>
              چه چیزی را اصلاح کردید؟ (اختیاری)
            </label>
            <textarea id={`${id}-comment`} rows={2} value={comment} maxLength={1500} onChange={(e) => setComment(e.target.value)} className={inputClass} />
          </div>
        )}

        <section className="space-y-2 p-4 rounded-2xl bg-surface">
          <h4 className="text-sm font-black text-ink">مسیر این فرم</h4>
          <PreviewList preview={preview} />
        </section>
      </div>
    </Modal>
  );
};
