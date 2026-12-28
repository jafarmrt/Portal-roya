import React, { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { usePortal } from '../../../context/PortalContext';
import { toPersianDigits } from '../../../lib/jalali';
import { startersOf } from '../../../../shared/hrCases';
import { type CaseView, useCases, useCaseSummary } from './caseStore';
import { CaseProgress, CaseStatusPill, caseTitle, caseWhere } from './CaseModal';

/** What the section's page needs of the managers' forms: what this person may start, and the cases they read. */
export function useManagerCases(enabled: boolean) {
  const { data: summary } = useCaseSummary(enabled);
  const { cases } = useCases(enabled);
  return { summary, cases };
}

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
          <CaseStatusPill status={c.status} executing={c.executing} />
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <CaseProgress c={c} compact />
          <span className={`text-xs ${where.mine ? 'font-bold text-amber-800' : 'text-muted'}`}>{where.text}</span>
          {c.stuck && (
            <span className="flex items-center gap-1 text-xs text-danger-800 font-bold">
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
          {list.every((c) => startersOf(c.def).who === 'managers') ? 'فرم‌های مدیران' : 'فرم‌ها'}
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
