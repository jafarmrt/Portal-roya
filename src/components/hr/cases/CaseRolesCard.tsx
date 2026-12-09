import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Save } from 'lucide-react';
import { labelClass, primaryButtonClass } from '../../common/Modal';
import { api, errorMessage } from '../../../lib/api';
import { CASE_ROLE_MAX, CASE_ROLES, type CaseRoles } from '../../../../shared/hrCases';
import { PeoplePicker } from '../../recruitment/parts';
import { hrChanged } from '../hrStore';
import { useCaseRoles } from './caseStore';

/** The roles only the managers' forms need (the clearance units, the committee, the psychologist), saved on their own. */
export const CaseRolesCard: React.FC = () => {
  const { data } = useCaseRoles(true);
  const [roles, setRoles] = useState<CaseRoles | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (data) setRoles(data.roles);
  }, [data]);
  if (!data || !roles) return null;
  const readOnly = !data.canManage;
  const save = async () => {
    setSaving(true);
    try {
      const saved = await api.put<{ roles: CaseRoles }>('/api/hr/cases/settings', roles);
      setRoles(saved.roles);
      toast.success('نقش‌های فرم‌های مدیران ذخیره شد.');
      hrChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };
  return (
    <section className="bg-white rounded-3xl border border-line p-5 space-y-3" aria-labelledby="hr-case-roles">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-0">
          <h2 id="hr-case-roles" className="text-base font-black text-ink">
            نقش‌های فرم‌های مدیران
          </h2>
          <p className="text-xs text-muted">جابه‌جایی، تغییر حقوق و تسویه‌حساب از این افراد هم می‌گذرد. این بخش جدا ذخیره می‌شود.</p>
        </div>
        {!readOnly && (
          <button type="button" onClick={save} disabled={saving} className={primaryButtonClass}>
            <Save className="w-4 h-4" /> ذخیرهٔ این نقش‌ها
          </button>
        )}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {CASE_ROLES.map((role) => (
          <div key={role.key} className="space-y-1.5">
            <span className={labelClass}>{role.label}</span>
            <p className="text-xs text-muted">{role.hint}</p>
            <PeoplePicker value={roles[role.key]} onChange={(ids) => setRoles({ ...roles, [role.key]: ids })} max={CASE_ROLE_MAX} label={role.label} disabled={readOnly} />
          </div>
        ))}
      </div>
    </section>
  );
};
