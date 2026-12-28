import type { CaseRow, CaseValues } from '../../../shared/hrCases';
import type { TrainingInput } from '../../types';

// A course made from an approved unit training (F-HR-018): the link opens the new course form with what the
// request says; the rest (teacher, day, place) is still to be filled in.

const PREFIX = 'from-';

/** «#training/from-<request>.<row>» */
export const courseLink = (caseId: string, row: number) => `${PREFIX}${caseId}.${row}`;

export function readCourseLink(focusId: string | null | undefined): { caseId: string; row: number } | null {
  const m = focusId?.startsWith(PREFIX) ? /^(.+)\.(\d+)$/.exec(focusId.slice(PREFIX.length)) : null;
  return m ? { caseId: m[1], row: Number(m[2]) } : null;
}

export function courseFrom(data: CaseValues, index: number): Pick<TrainingInput, 'title' | 'description'> | null {
  const row = (Array.isArray(data.items) ? (data.items as CaseRow[]) : [])[index];
  if (!row) return null;
  const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const about = [text(row.reason), text(row.people) && `مشمولان: ${text(row.people)}`, text(data.department) && `درخواست واحد ${text(data.department)}`];
  return { title: text(row.title), description: about.filter(Boolean).join('\n') };
}
