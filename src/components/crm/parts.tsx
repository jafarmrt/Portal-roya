import React from 'react';
import { CheckSquare, ExternalLink, Phone, Sparkles, Users } from 'lucide-react';
import { CRM_MODULE_LABELS, type CrmModule, type FollowUp, type FollowUpGroup, type FollowUpSummary, GROUP_LABELS } from '../../../shared/crm';
import { formatDateTime, toPersianDigits } from '../../lib/jalali';

const fa = toPersianDigits;

const ICONS: Record<CrmModule, React.ReactNode> = {
  Tasks: <CheckSquare className="w-4 h-4" />,
  Calls: <Phone className="w-4 h-4" />,
  Meetings: <Users className="w-4 h-4" />,
  Leads: <Sparkles className="w-4 h-4" />,
};
// Late is a nudge, not an alarm: amber, as everywhere in «میز من».
const TONES: Record<FollowUpGroup, string> = {
  overdue: 'bg-amber-100 text-amber-900',
  today: 'bg-sky-100 text-sky-900',
  lead: 'bg-emerald-100 text-emerald-900',
  ahead: 'bg-surface-strong text-ink-soft',
};

export const GroupChip: React.FC<{ group: FollowUpGroup; count: number }> = ({ group, count }) => (
  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold whitespace-nowrap ${TONES[group]}`}>
    {GROUP_LABELS[group]} {fa(count)}
  </span>
);

export const FollowUpRow: React.FC<{ item: FollowUp }> = ({ item }) => {
  // The day matters except for today's, which stand under their own heading.
  const when = [item.group === 'today' ? '' : fa(item.day.slice(5)), item.time ? fa(item.time) : ''].filter(Boolean).join('، ساعت ');
  const body = (
    <>
      <span className="mt-0.5 shrink-0 text-muted" title={CRM_MODULE_LABELS[item.module].one}>
        {ICONS[item.module]}
        <span className="sr-only">{CRM_MODULE_LABELS[item.module].one}</span>
      </span>
      <span className="flex-1 min-w-0">
        <span className="block text-xs font-bold text-ink break-words">{item.subject}</span>
        {(item.customer || when) && <span className="block text-xs text-muted">{[item.customer, item.group === 'today' && when ? `ساعت ${when}` : when].filter(Boolean).join(' · ')}</span>}
      </span>
      {item.url && <ExternalLink className="w-3.5 h-3.5 mt-0.5 shrink-0 text-faint" aria-label="باز کردن در CRM" />}
    </>
  );
  const box = 'flex items-start gap-2.5 px-3 py-2.5 rounded-xl';
  return <li>{item.url ? <a href={item.url} target="_blank" rel="noreferrer" className={`${box} hover:bg-surface`}>{body}</a> : <div className={box}>{body}</div>}</li>;
};

export const CrmFreshness: React.FC<{ data: Pick<FollowUpSummary, 'source' | 'updatedAt'> }> = ({ data }) => (
  <p className="text-xs text-faint">{data.source === 'sample' ? 'ردیف‌ها ساختگی‌اند، تا وصل شدن CRM' : `از CRM، ${formatDateTime(data.updatedAt)}. ثبت و بستن پیگیری در خود CRM است.`}</p>
);
