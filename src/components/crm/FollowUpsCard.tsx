import React from 'react';
import { PhoneCall } from 'lucide-react';
import { FOLLOW_UP_GROUPS, type FollowUpGroup, type FollowUpSummary, NO_COUNTS } from '../../../shared/crm';
import { usePortal } from '../../context/PortalContext';
import { toPersianDigits } from '../../lib/jalali';
import { HomeCard, type HomeStatus } from '../dashboard/home/HomeCard';
import { useFollowUps } from './followUpsStore';
import { CrmFreshness, FollowUpRow, GroupChip } from './parts';

const SHOWN = 4;
/** What a day starts with: the days ahead are on the page. */
const NOW: readonly FollowUpGroup[] = ['overdue', 'today', 'lead'];
const waiting = (data: FollowUpSummary) => data.items.filter((i) => NOW.includes(i.group));

export function useFollowUpsStatus(): HomeStatus {
  const { data, loaded } = useFollowUps();
  if (!loaded) return 'loading';
  if (!data || (!data.linked && data.team.length === 0)) return 'none';
  return waiting(data).length > 0 || data.team.length > 0 ? 'filled' : 'empty';
}

/** «پیگیری مشتریان» for today, and for a manager their people's numbers together. */
export const FollowUpsCard: React.FC = () => {
  const { setActiveTab } = usePortal();
  const { data } = useFollowUps();
  if (!data) return null;
  const items = waiting(data);
  const team = data.team.reduce((sum, p) => ({ overdue: sum.overdue + p.counts.overdue, today: sum.today + p.counts.today, ahead: sum.ahead + p.counts.ahead, lead: sum.lead + p.counts.lead }), NO_COUNTS);
  return (
    <HomeCard
      icon={<PhoneCall />}
      title="پیگیری مشتریان"
      count={items.length}
      mark={data.source === 'sample' ? <span className="shrink-0 px-2 py-0.5 rounded-full text-xs font-bold bg-violet-100 text-violet-800">نمونه</span> : undefined}
      action={{ label: 'همه', onClick: () => setActiveTab('followups') }}
    >
      {data.linked && (items.length > 0 ? <ul className="-mx-2">{items.slice(0, SHOWN).map((i) => <FollowUpRow key={i.id} item={i} />)}</ul> : <p className="text-xs text-muted">برای امروز پیگیری بازی ندارید.</p>)}
      {items.length > SHOWN && <p className="text-xs text-muted">و {toPersianDigits(items.length - SHOWN)} مورد دیگر</p>}
      {data.team.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-line/70 pt-2">
          <span className="text-xs font-bold text-ink">همکاران من:</span>
          {FOLLOW_UP_GROUPS.filter((g) => team[g] > 0).map((g) => <GroupChip key={g} group={g} count={team[g]} />)}
        </div>
      )}
      <CrmFreshness data={data} />
    </HomeCard>
  );
};
