import React, { useMemo, useState } from 'react';
import { AlertTriangle, Plus } from 'lucide-react';
import { usePortal } from '../../../context/PortalContext';
import { primaryButtonClass } from '../../common/Modal';
import { toPersianDigits } from '../../../lib/jalali';
import { CASE_FORM_IDS, CASE_FORMS, type CaseFormId } from '../../../../shared/hrCases';
import { type CaseSummary, type CaseView, useCases, useCaseSummary } from './caseStore';
import { CASE_ICONS } from './CaseFormModal';
import { CaseProgress, CaseStatusPill, caseTitle, caseWhere } from './CaseModal';

/** What the section's page needs of the managers' forms: what this person may start, and the cases they read. */
export function useManagerCases(enabled: boolean) {
  const { data: summary } = useCaseSummary(enabled);
  const { data } = useCases(enabled);
  const cases = useMemo(() => data?.cases ?? [], [data]);
  return { summary, cases };
}

/** A form of the «ویژهٔ مدیران» group of the catalog. */
const CaseCard: React.FC<{ form: CaseFormId; onStart: () => void }> = ({ form, onStart }) => {
  const def = CASE_FORMS[form];
  return (
    <li className="flex flex-col gap-3 p-5 rounded-3xl border border-line bg-white">
      <div className="flex items-start gap-3">
        <span className="p-2.5 rounded-2xl bg-surface-strong text-ink shrink-0">{CASE_ICONS[form]('w-6 h-6')}</span>
        <div className="min-w-0">
          <h3 className="text-base font-black text-ink">{def.label}</h3>
          <p className="text-xs text-muted">
            {def.code} · حدود {toPersianDigits(def.minutes)} دقیقه
          </p>
        </div>
      </div>
      <p className="text-sm text-ink-soft leading-relaxed flex-1">{def.hint}</p>
      <button type="button" onClick={onStart} className={`${primaryButtonClass} self-start`}>
        <Plus className="w-4 h-4" /> {def.label}
      </button>
    </li>
  );
};

/**
 * «ویژهٔ مدیران»: the forms unit heads, deputies and HR start about their unit or a colleague. Other parts
 * add their own cards to the group as children.
 */
export const ManagerFormsGroup: React.FC<{ summary: CaseSummary | null; onStart: (form: CaseFormId) => void; children?: React.ReactNode }> = ({ summary, onStart, children }) => {
  if (!summary?.canStart && !children) return null;
  return (
    <section className="space-y-3" aria-labelledby="hr-managers-group">
      <div>
        <h3 id="hr-managers-group" className="text-sm font-black text-ink">
          ویژهٔ مدیران
        </h3>
        <p className="text-xs text-muted">مدیران واحدها، معاونت‌ها و منابع انسانی این فرم‌ها را برای واحد خود یا همکارانشان می‌فرستند.</p>
      </div>
      <ul className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {children}
        {summary?.canStart && CASE_FORM_IDS.map((form) => <CaseCard key={form} form={form} onStart={() => onStart(form)} />)}
      </ul>
    </section>
  );
};

const CaseRowCard: React.FC<{ c: CaseView; onOpen: () => void }> = ({ c, onOpen }) => {
  const where = caseWhere(c);
  return (
    <li className={`rounded-2xl border bg-white transition-colors hover:border-red-300 ${where.mine ? 'border-amber-300' : 'border-line'}`}>
      <button type="button" onClick={onOpen} className="w-full text-right p-4 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-faint" dir="ltr">
            {toPersianDigits(c.number)}
          </span>
          <span className="text-sm font-black text-ink">{caseTitle(c)}</span>
          {c.subject && <span className="text-xs text-muted">· {c.department}</span>}
          <span className="flex-1" />
          <CaseStatusPill status={c.status} />
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <CaseProgress c={c} compact />
          <span className={`text-xs ${where.mine ? 'font-bold text-amber-800' : 'text-muted'}`}>{where.text}</span>
          {c.stuck && (
            <span className="flex items-center gap-1 text-xs text-red-800 font-bold">
              <AlertTriangle className="w-3.5 h-3.5" /> نیاز به تنظیم
            </span>
          )}
        </div>
      </button>
    </li>
  );
};

const order = (a: CaseView, b: CaseView) => Number(b.waitingOnMe) - Number(a.waitingOnMe) || b.createdAt.localeCompare(a.createdAt);

/**
 * The managers' forms in «کارتابل» (what waits on this person first, then the open ones they read, and the
 * finished ones on demand) or in «درخواست‌های من» (the ones they sent).
 */
export const CaseList: React.FC<{ cases: CaseView[]; mode: 'inbox' | 'mine' }> = ({ cases, mode }) => {
  const { setActiveTab } = usePortal();
  const [all, setAll] = useState(false);
  const list = (mode === 'mine' ? cases.filter((c) => c.mine) : cases.filter((c) => !c.mine || c.waitingOnMe)).sort(order);
  const open = list.filter((c) => c.waitingOnMe || c.status === 'pending' || c.status === 'returned');
  const shown = all ? list : open;
  if (list.length === 0) return null;
  return (
    <section className="space-y-2" aria-labelledby={`hr-cases-${mode}`}>
      <div className="flex items-center gap-2">
        <h3 id={`hr-cases-${mode}`} className="text-sm font-black text-ink">
          فرم‌های مدیران
        </h3>
        <span className="flex-1" />
        {list.length > open.length && (
          <button type="button" onClick={() => setAll(!all)} className="text-xs font-bold text-red-800 hover:underline">
            {all ? 'فقط در جریان' : `همه (${toPersianDigits(list.length)})`}
          </button>
        )}
      </div>
      {shown.length === 0 ? (
        <p className="text-xs text-muted">فرمی در جریان نیست.</p>
      ) : (
        <ul className="space-y-3">
          {shown.map((c) => (
            <CaseRowCard key={c.id} c={c} onOpen={() => setActiveTab('hr', `case-${c.id}`)} />
          ))}
        </ul>
      )}
    </section>
  );
};
