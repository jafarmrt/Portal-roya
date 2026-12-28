import React, { useEffect, useState } from 'react';
import { CheckCircle2, UsersRound } from 'lucide-react';
import { UNIT_PARTS, type UnitWork } from '../../../../shared/inbox';
import { LIVE_EVENT, usePortal } from '../../../context/PortalContext';
import { api } from '../../../lib/api';
import { tabOn } from '../../../lib/features';
import { useInbox } from '../../../lib/inboxStore';
import { toPersianDigits } from '../../../lib/jalali';
import { sharedRequest } from '../../../lib/sharedRequest';
import { SkeletonRows } from '../../common/Placeholder';
import { DuePill } from '../../work/InboxRow';
import { HomeCard, homeRow, type HomeStatus } from './HomeCard';

const LATE_SHOWN = 2;
const PARTS = new Set(['tasks', 'meetings', 'hr', 'trainings']);
const load = sharedRequest((unit: string) => api.get<UnitWork>(`/api/inbox/unit?unit=${encodeURIComponent(unit)}`));

export function useUnitStatus(): HomeStatus {
  const inbox = useInbox('unitCard');
  if (inbox && !inbox.loaded) return 'loading';
  return inbox && inbox.units.length > 0 ? 'filled' : 'none';
}

/** «واحد من» in short, for the head of a unit: how many things are open in each part, and the late ones by name. */
export const UnitCard: React.FC = () => {
  const { setActiveTab, appSettings } = usePortal();
  const unit = useInbox('unitCard')?.units[0];
  // The names behind the numbers are on «کار من», where that page is switched on.
  const page = tabOn(appSettings, 'work');
  const [work, setWork] = useState<UnitWork | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!unit) return;
    let gone = false;
    let timer = 0;
    const read = () =>
      load(unit)
        .then((w) => !gone && (setWork(w), setFailed(false)))
        .catch(() => !gone && setFailed(true));
    void read();
    const onLive = (e: Event) => {
      if (!PARTS.has(String((e as CustomEvent).detail))) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void read(), 1500);
    };
    window.addEventListener(LIVE_EVENT, onLive);
    return () => {
      gone = true;
      window.clearTimeout(timer);
      window.removeEventListener(LIVE_EVENT, onLive);
    };
  }, [unit]);
  if (!unit) return null;

  const parts = UNIT_PARTS.flatMap((p) => (work?.parts[p.id] ? [{ ...p, rows: work.parts[p.id]! }] : []));
  const late = parts.filter((p) => p.id !== 'training').flatMap((p) => p.rows.filter((r) => r.tone === 'late'));
  return (
    <HomeCard icon={<UsersRound />} title="واحد من" action={page ? { label: unit, onClick: () => setActiveTab('work', 'unit') } : undefined}>
      {!work ? (
        failed ? <p className="py-2 text-sm text-muted">وضعیت واحد این بار خوانده نشد.</p> : <SkeletonRows rows={3} />
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-2">
            {parts.map((p) => (
              <div key={p.id} className="flex items-center gap-2 px-3 py-2 rounded-xl bg-surface">
                <dt className="flex-1 min-w-0 text-xs text-muted leading-snug">{p.label}</dt>
                <dd className={`text-base font-black ${p.rows.length > 0 ? 'text-ink' : 'text-faint'}`}>{toPersianDigits(p.rows.length)}</dd>
              </div>
            ))}
          </dl>
          {late.length === 0 ? (
            <p className="flex items-center gap-1.5 text-xs text-muted">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> چیزی عقب نیفتاده است.
            </p>
          ) : (
            <ul className="-mx-2" aria-label="عقب‌افتاده‌های واحد">
              {late.slice(0, LATE_SHOWN).map((r) => (
                <li key={r.key}>
                  <button type="button" disabled={!page} onClick={() => setActiveTab('work', 'unit')} className={homeRow}>
                    <span className="flex-1 min-w-0">
                      <span className="block text-xs font-bold text-ink truncate">{r.title}</span>
                      <span className="block text-xs text-muted truncate">{r.who}</span>
                    </span>
                    <DuePill due={r.due} since={r.since} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </HomeCard>
  );
};
