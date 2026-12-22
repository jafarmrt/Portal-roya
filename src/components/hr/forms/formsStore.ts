import { api } from '../../../lib/api';
import type { CaseFormDef } from '../../../../shared/hrCases';
import type { FormRole } from '../../../../shared/processForms';
import { useHrLive } from '../hrStore';

/** A form in the builder's list: what is published, for whom, and whether a draft is being written. */
export interface FormSummary {
  id: string;
  state: 'on' | 'off';
  label: string;
  code: string;
  fields: number;
  steps: number;
  published: number | null;
  pilot: number | null;
  draft: number | null;
  versions: { version: number; status: 'pilot' | 'published'; publishedAt: string | null }[];
  /** Requests on their way now (in the list only). */
  open?: number;
}

export interface FormDetail extends FormSummary {
  def: CaseFormDef;
  draftAt: string | null;
  roles: FormRole[];
}

export function useForms(enabled: boolean) {
  return useHrLive(enabled, () => api.get<{ forms: FormSummary[]; roles: FormRole[] }>('/api/hr/forms'));
}
