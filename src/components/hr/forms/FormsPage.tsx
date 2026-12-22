import React, { useId, useState } from 'react';
import toast from 'react-hot-toast';
import { ArrowRight, FilePlus2, Plus, Power, UserCog, Workflow } from 'lucide-react';
import { usePortal } from '../../../context/PortalContext';
import { inputClass, Modal, primaryButtonClass, secondaryButtonClass } from '../../common/Modal';
import { PageHeader } from '../../common/PageHeader';
import { isCodedForm } from '../../../../shared/codedForms';
import { api, errorMessage } from '../../../lib/api';
import { showFieldErrors } from '../../../lib/fieldErrors';
import { toPersianDigits } from '../../../lib/jalali';
import { caseIcon } from '../cases/CaseFormModal';
import { hrChanged } from '../hrStore';
import { Labeled } from './bits';
import { FormBuilder, FormState } from './FormBuilder';
import { type FormSummary, useForms } from './formsStore';
import { RolesModal } from './RolesModal';

const NewFormModal: React.FC<{ forms: FormSummary[]; onClose: () => void; onMade: (id: string) => void }> = ({ forms, onClose, onMade }) => {
  const id = useId();
  const [label, setLabel] = useState('');
  const [copyOf, setCopyOf] = useState('');
  const [busy, setBusy] = useState(false);
  const make = async () => {
    if (showFieldErrors({ [`${id}-label`]: !label.trim() && 'نام فرم را بنویسید.' })) return;
    setBusy(true);
    try {
      const made = await api.post<{ id: string }>('/api/hr/forms', { label: label.trim(), copyOf: copyOf || undefined });
      hrChanged();
      onMade(made.id);
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(false);
    }
  };
  return (
    <Modal
      title="فرم تازه"
      icon={<FilePlus2 className="w-5 h-5" />}
      onClose={onClose}
      size="md"
      footer={
        <>
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            انصراف
          </button>
          <button type="button" onClick={make} disabled={busy} className={primaryButtonClass}>
            <Plus className="w-4 h-4" /> ساختن
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <Labeled label="نام فرم" htmlFor={`${id}-label`}>
          <input id={`${id}-label`} value={label} maxLength={100} placeholder="مثلاً درخواست کارت پارکینگ" onChange={(e) => setLabel(e.target.value)} className={inputClass} />
        </Labeled>
        <Labeled label="از کجا شروع شود؟" htmlFor={`${id}-copy`}>
          <select id={`${id}-copy`} value={copyOf} onChange={(e) => setCopyOf(e.target.value)} className={inputClass}>
            <option value="">فرم خالی</option>
            {forms
              .filter((f) => !isCodedForm(f.id))
              .map((f) => (
              <option key={f.id} value={f.id}>
                کپی از «{f.label}»
              </option>
            ))}
          </select>
        </Labeled>
      </div>
    </Modal>
  );
};

/** «فرم‌ساز»: every form of the process engine, the ones the portal ships with and the ones made here. */
export const FormsPage: React.FC<{ formId: string | null }> = ({ formId }) => {
  const { setActiveTab } = usePortal();
  const { data, error } = useForms(true);
  const [dialog, setDialog] = useState<'new' | 'roles' | null>(null);
  if (formId) return <FormBuilder id={formId} onClose={() => setActiveTab('hr', 'forms')} />;
  const open = (id: string) => setActiveTab('hr', `forms-${id}`);
  const toggle = async (f: FormSummary) => {
    try {
      await api.put(`/api/hr/forms/${encodeURIComponent(f.id)}/state`, { state: f.state === 'on' ? 'off' : 'on' });
      toast.success(f.state === 'on' ? `«${f.label}» خاموش شد. درخواست‌های در جریان ادامه دارند.` : `«${f.label}» روشن شد.`);
      hrChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  return (
    <div className="space-y-5">
      <PageHeader icon={<Workflow />} title="فرم‌ساز" description="فرم‌ها و مسیر تأییدشان را اینجا بسازید و عوض کنید. درخواست‌های در جریان با نسخهٔ خودشان تمام می‌شوند.">
        <button type="button" onClick={() => setActiveTab('hr')} className={secondaryButtonClass}>
          <ArrowRight className="w-4 h-4" /> اداری و منابع انسانی
        </button>
        <button type="button" onClick={() => setDialog('roles')} disabled={!data} className={secondaryButtonClass}>
          <UserCog className="w-4 h-4" /> نقش‌ها
        </button>
        <button type="button" onClick={() => setDialog('new')} disabled={!data} className={primaryButtonClass}>
          <Plus className="w-4 h-4" /> فرم تازه
        </button>
      </PageHeader>
      {!data ? (
        <p className="text-sm text-muted text-center py-10" role="status">
          {error ? 'فهرست فرم‌ها دریافت نشد.' : 'در حال دریافت…'}
        </p>
      ) : (
        <ul className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {data.forms.map((f) => (
            <li key={f.id} className="flex items-start gap-2 p-4 rounded-2xl border border-line bg-white hover:border-red-300">
              <button type="button" onClick={() => open(f.id)} className="flex-1 min-w-0 flex items-start gap-3 text-right">
                <span className="w-10 h-10 rounded-xl bg-surface text-ink-soft grid place-items-center shrink-0" aria-hidden="true">
                  {caseIcon(f.id, 'w-5 h-5')}
                </span>
                <span className="min-w-0 space-y-1.5">
                  <span className="block text-sm font-black text-ink">{f.label}</span>
                  <span className="block text-xs text-muted">
                    {f.code && (
                      <>
                        <bdi>{f.code}</bdi> ·{' '}
                      </>
                    )}
                    {!isCodedForm(f.id) && `${toPersianDigits(f.fields)} فیلد · `}
                    {toPersianDigits(f.steps)} مرحله
                    {f.open ? ` · ${toPersianDigits(f.open)} درخواست در جریان` : ''}
                  </span>
                  <FormState form={f} />
                </span>
              </button>
              {(f.published || f.pilot) && (
                <button
                  type="button"
                  onClick={() => void toggle(f)}
                  aria-label={f.state === 'on' ? `خاموش کردن «${f.label}»` : `روشن کردن «${f.label}»`}
                  title={f.state === 'on' ? 'درخواست تازه نگیرد' : 'دوباره درخواست بگیرد'}
                  className={`p-2 rounded-xl border border-line-strong hover:bg-surface ${f.state === 'on' ? 'text-emerald-700' : 'text-faint'}`}
                >
                  <Power className="w-4 h-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {dialog === 'new' && data && <NewFormModal forms={data.forms} onClose={() => setDialog(null)} onMade={open} />}
      {dialog === 'roles' && data && <RolesModal roles={data.roles} onClose={() => setDialog(null)} />}
    </div>
  );
};
