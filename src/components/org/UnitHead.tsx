import React from 'react';
import { UserCog } from 'lucide-react';
import { headRoleOf, type OrgUnit } from '../../../shared/org';
import { usePortal } from '../../context/PortalContext';
import { askForRole } from '../../lib/askedRole';
import { usePersonName } from './parts';

/** Opens «نقش‌ها», the one place where heads and deputies are chosen, at the role of this unit. */
export function useAskForHead() {
  const { org, setActiveTab } = usePortal();
  if (!org.canManage.assign) return null;
  return (unit: Pick<OrgUnit, 'id' | 'kind'>, roleId: string = headRoleOf(unit)) => {
    askForRole({ roleId, unitId: unit.id });
    setActiveTab('admin', 'roles');
  };
}

interface Props {
  department: string;
  /** Closes the form this stands in. */
  onLeave: () => void;
  /** Whether that form has changes that would be lost. */
  unsaved: () => boolean;
}

/** Who heads a unit, as the forms outside «نقش‌ها» show it: the name, and the way to change it. */
export const UnitHead: React.FC<Props> = ({ department, onLeave, unsaved }) => {
  const { org, departmentPages } = usePortal();
  const nameOf = usePersonName();
  const ask = useAskForHead();
  const unit = org.units.find((u) => u.name === department);
  const role = unit && org.roles.find((r) => r.id === headRoleOf(unit));
  const headId = departmentPages.find((p) => p.department === department)?.headId;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
      <span className="text-muted">
        {role?.name ?? 'مدیر واحد'}: {headId ? <strong className="text-ink">{nameOf(headId)}</strong> : <strong className="text-amber-800">تعیین نشده</strong>}
      </span>
      {ask && unit ? (
        <button
          type="button"
          onClick={() => {
            if (unsaved() && !window.confirm('تغییرهای این فرم هنوز ذخیره نشده است و با رفتن به «نقش‌ها» از بین می‌رود. می‌روید؟')) return;
            onLeave();
            ask(unit);
          }}
          className="flex items-center gap-1 font-bold text-brand hover:underline"
        >
          <UserCog className="w-3.5 h-3.5" /> تعیین در «نقش‌ها»
        </button>
      ) : (
        <span className="text-faint">در «نقش‌ها» تعیین می‌شود.</span>
      )}
    </div>
  );
};
