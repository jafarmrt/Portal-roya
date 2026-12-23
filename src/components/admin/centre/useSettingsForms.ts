import { useEffect, useState } from 'react';
import { HR_EVENT, usePortal } from '../../../context/PortalContext';
import { api } from '../../../lib/api';

/** A form with who signs it (GET /api/settings/forms). */
export interface SettingsForm {
  id: string;
  label: string;
  code: string;
  on: boolean;
  published: boolean;
  remindAfter: number | null;
  steps: { label: string; signer: string }[];
  /** The settings that name its signers, e.g. «org.financeManagerIds». */
  roles: string[];
}

export function useSettingsForms() {
  const { can } = usePortal();
  const allowed = can('forms.manage') || can('hr.manage') || can('recruitment.manage');
  const [forms, setForms] = useState<SettingsForm[] | null>(null);
  useEffect(() => {
    if (!allowed) return;
    let live = true;
    const load = () => void api.get<SettingsForm[]>('/api/settings/forms').then((f) => live && setForms(f)).catch(() => undefined);
    load();
    window.addEventListener(HR_EVENT, load);
    return () => {
      live = false;
      window.removeEventListener(HR_EVENT, load);
    };
  }, [allowed]);
  return { forms: forms ?? [], loaded: forms !== null };
}
