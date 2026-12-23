import React from 'react';
import { CheckCircle2, ChevronLeft, ListChecks } from 'lucide-react';
import type { InboxItem } from '../../../../shared/inbox';
import { usePortal } from '../../../context/PortalContext';
import { answerInbox, useInbox } from '../../../lib/inboxStore';
import { toPersianDigits } from '../../../lib/jalali';
import { ModuleIcon } from '../../../moduleIcons';
import { SkeletonRows } from '../../common/Placeholder';
import { DuePill } from '../../work/InboxRow';
import { MyTasksCard } from '../MyTasksCard';
import { HomeCard, type HomeStatus } from './HomeCard';

/** Rows on the home page; the rest are in «کار من». */
const SHOWN = 4;

const button = 'shrink-0 inline-flex items-center justify-center min-h-9 min-w-16 px-3 rounded-xl text-xs font-bold transition-colors disabled:opacity-60';
const loud = `${button} bg-action hover:bg-action-hover text-white`;
const quiet = `${button} bg-white border border-line-strong hover:border-brand hover:text-brand-strong text-ink-soft`;

export function useWaitingStatus(): HomeStatus {
  const inbox = useInbox();
  if (!inbox) return 'filled';
  if (!inbox.loaded) return 'loading';
  return inbox.count > 0 || inbox.error ? 'filled' : 'empty';
}

/** One thing that waits, answered with its first button; other answers are on its own page. */
const WaitingRow: React.FC<{ item: InboxItem; busy: boolean }> = ({ item, busy }) => {
  const { setActiveTab } = usePortal();
  const open = () => setActiveTab(item.link.tab, item.link.id);
  const answer = item.actions.find((a) => a.primary) ?? (item.open ? undefined : item.actions[0]);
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
      {answer ? (
        <button type="button" disabled={busy} onClick={() => answerInbox(item, answer)} aria-label={`${answer.label}: ${item.title}`} className={answer.primary ? loud : quiet}>
          {answer.label}
        </button>
      ) : (
        <button type="button" onClick={open} aria-label={`${item.open ?? 'باز کردن'}: ${item.title}`} className={quiet}>
          {item.open ?? 'باز کردن'}
        </button>
      )}
    </li>
  );
};

/** «منتظر من» at the head of every home page: the top of «کار من», most of it answered right here. */
export const WaitingCard: React.FC = () => {
  const { setActiveTab } = usePortal();
  const inbox = useInbox();
  // Without «کار من» for this person, the older list of the same things.
  if (!inbox) return <MyTasksCard />;
  const more = inbox.count - SHOWN;
  return (
    <HomeCard icon={<ListChecks />} title="منتظر من" count={inbox.count} action={{ label: 'همهٔ کارهای من', onClick: () => setActiveTab('work') }}>
      {!inbox.loaded ? (
        <SkeletonRows rows={SHOWN} />
      ) : inbox.count === 0 ? (
        <p className="flex items-center gap-2 py-2 text-sm font-bold text-ink-soft">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" /> {inbox.error ? 'فهرست این بار خوانده نشد.' : 'کاری منتظر شما نیست ☕'}
        </p>
      ) : (
        <ul className="divide-y divide-line">
          {inbox.waiting.slice(0, SHOWN).map((i) => (
            <WaitingRow key={i.key} item={i} busy={inbox.busy.has(i.key)} />
          ))}
        </ul>
      )}
      {more > 0 && (
        <button type="button" onClick={() => setActiveTab('work')} className="tap-area mt-auto self-start flex items-center gap-1 text-xs font-bold text-muted hover:text-brand">
          {toPersianDigits(more)} مورد دیگر <ChevronLeft className="w-3.5 h-3.5" />
        </button>
      )}
    </HomeCard>
  );
};
