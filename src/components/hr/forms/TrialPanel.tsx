import React, { useEffect, useId, useState } from 'react';
import { usePortal } from '../../../context/PortalContext';
import { inputClass } from '../../common/Modal';
import { SearchableSelect } from '../../common/SearchableSelect';
import { api, errorMessage } from '../../../lib/api';
import { type CaseFieldGroup, type CaseFormDef, type CaseValues, formFields } from '../../../../shared/hrCases';
import type { CasePreview } from '../cases/caseStore';
import { CaseFieldsEditor } from '../cases/CaseFields';
import { PreviewList } from '../cases/CaseFormModal';
import { Labeled } from './bits';

/**
 * «این درخواست پیش چه کسانی می‌رود؟»: a sender, the answers the path depends on (or the whole form), and the
 * real people each step would go to. Nothing is sent and nobody is told.
 */
export const TrialPanel: React.FC<{ def: CaseFormDef; whole?: boolean }> = ({ def, whole }) => {
  const id = useId();
  const { employees, currentUser, appSettings } = usePortal();
  const [requesterId, setRequesterId] = useState(currentUser?.id ?? '');
  const [subjectId, setSubjectId] = useState('');
  const [values, setValues] = useState<CaseValues>({});
  const [preview, setPreview] = useState<CasePreview | null>(null);
  const [error, setError] = useState('');
  const people = employees.filter((e) => e.isActive).sort((a, b) => `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`, 'fa'));

  const asked = new Set(def.steps.flatMap((s) => (s.when ? [s.when.field] : [])));
  const deciding: CaseFieldGroup[] = [{ fields: formFields(def).filter((f) => f.type === 'department' || f.type === 'person' || asked.has(f.key)).map((f) => ({ ...f, showIf: undefined })) }];
  const groups = whole ? def.fields : deciding;
  const key = JSON.stringify([def.steps, def.fields, def.subject, def.substitutes, requesterId, subjectId, values]);
  useEffect(() => {
    let alive = true;
    const timer = window.setTimeout(() => {
      api
        .post<CasePreview>('/api/hr/forms/trial', { def, form: def.id, requesterId, subjectId: subjectId || undefined, data: values })
        .then((p) => {
          if (!alive) return;
          setPreview(p);
          setError('');
        })
        .catch((err) => alive && setError(errorMessage(err)));
    }, 350);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const personSelect = (field: string, label: string, value: string, onChange: (v: string) => void) => (
    <Labeled label={label} htmlFor={`${id}-${field}`}>
      <SearchableSelect id={`${id}-${field}`} value={value} onChange={(e) => onChange(e.target.value)} className={inputClass}>
        <option value="">انتخاب همکار…</option>
        {people.map((e) => (
          <option key={e.id} value={e.id}>
            {e.firstName} {e.lastName} ({e.department})
          </option>
        ))}
      </SearchableSelect>
    </Labeled>
  );
  return (
    <div className="space-y-4">
      {personSelect('from', 'فرض کنید فرستنده این همکار است', requesterId, setRequesterId)}
      {def.subject === 'colleague' && personSelect('about', def.subjectLabel ?? 'همکار موضوع فرم', subjectId, setSubjectId)}
      {groups.some((g) => g.fields.length > 0) && (
        <CaseFieldsEditor idPrefix={`${id}-v`} groups={groups} values={values} onChange={setValues} options={{ departments: () => appSettings?.departments ?? [], preview: true }} />
      )}
      <div className="p-3 rounded-2xl bg-surface">{error ? <p className="text-xs font-bold text-amber-800">{error}</p> : <PreviewList preview={preview} showSkipped />}</div>
      <p className="text-xs text-muted">چیزی فرستاده نمی‌شود و به کسی خبر نمی‌رود.</p>
    </div>
  );
};
