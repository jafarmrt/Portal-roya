import React, { useState } from 'react';
import { CheckCircle2, ChevronLeft, ListChecks } from 'lucide-react';
import type { InboxItem } from '../../../../shared/inbox';
import { usePortal } from '../../../context/PortalContext';
import { tabOn } from '../../../lib/features';
import { useInbox } from '../../../lib/inboxStore';
import { toPersianDigits } from '../../../lib/jalali';
import { ModuleIcon } from '../../../moduleIcons';
import { SkeletonRows } from '../../common/Placeholder';
import { DuePill, FirstAnswer } from '../../work/InboxRow';
import { MyTasksCard } from '../MyTasksCard';
import { HomeCard, type HomeStatus } from './HomeCard';

/** Rows on the home page; the rest are in «کار من». */
const SHOWN = 4;

export function useWaitingStatus(): HomeStatus {
  const inbox = useInbox('waitingCard');
  if (!inbox) return 'filled';
  if (!inbox.loaded) return 'loading';
  return inbox.count > 0 || inbox.error ? 'filled' : 'empty';
}

/** One thing that waits, answered with its first button; other answers are on its own page. */
const WaitingRow: React.FC<{ item: InboxItem; busy: boolean }> = ({ item, busy }) => {
  const { setActiveTab } = usePortal();
  const open = () => setActiveTab(item.link.tab, item.link.id);
  const about = [item.standingFor ? `به جای ${item.standingFor}` : '', item.kind, item.from ? `از ${item.from}` : ''].filter(Boolean).join(' · ');
  return (
    <li className="flex items-center gap-3 py-2">
      <span className="hidden sm:flex shrink-0 w-9 h-9 items-center justify-center rounded-xl bg-brand-soft text-brand-strong" aria-hidden="true">
        <ModuleIcon id={item.module} />
      </span>
      <button type="button" onClick={open} title={item.title} className="group flex-1 min-w-0 text-right">
        <span className="block text-sm font-bold text-ink truncate group-hover:text-brand-strong">{item.title}</span>
        <span className="block text-xs text-muted truncate">{about}</span>
      </button>
      <DuePill due={item.due} since={item.since} />
      <FirstAnswer item={item} busy={busy} />
    </li>
  );
};

/** «منتظر من» at the head of every role's home page: the top of «کار من», most of it answered right here. */
export const WaitingCard: React.FC = () => {
  const { setActiveTab, appSettings, featureOn } = usePortal();
  const inbox = useInbox('waitingCard');
  // Without the page «کار من» the whole list is here.
  const [all, setAll] = useState(false);
  const page = tabOn(appSettings, 'work');
  // With «میز من», where this card then stands, the whole list is the page's second tab.
  const openAll = () => setActiveTab('work', featureOn('myDesk') ? 'waiting' : undefined);
  // Without «کار من» for this person, the older list of the same things.
  if (!inbox) return <MyTasksCard />;
  const shown = all ? inbox.count : SHOWN;
  const more = inbox.count - shown;
  return (
    <HomeCard icon={<ListChecks />} title="منتظر من" count={inbox.count} action={page ? { label: 'همهٔ کارهای من', onClick: openAll } : undefined}>
      {!inbox.loaded ? (
        <SkeletonRows rows={SHOWN} />
      ) : inbox.count === 0 ? (
        <p className="flex items-center gap-2 py-2 text-sm font-bold text-ink-soft">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" /> {inbox.error ? 'فهرست این بار خوانده نشد.' : 'کاری منتظر شما نیست ☕'}
        </p>
      ) : (
        <ul className="divide-y divide-line">
          {inbox.waiting.slice(0, shown).map((i) => (
            <WaitingRow key={i.key} item={i} busy={inbox.busy.has(i.key)} />
          ))}
        </ul>
      )}
      {more > 0 && (
        <button type="button" onClick={() => (page ? openAll() : setAll(true))} className="tap-area mt-auto self-start flex items-center gap-1 text-xs font-bold text-muted hover:text-brand">
          {toPersianDigits(more)} مورد دیگر <ChevronLeft className="w-3.5 h-3.5" />
        </button>
      )}
    </HomeCard>
  );
};
