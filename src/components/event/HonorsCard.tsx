import React, { useCallback, useEffect, useId, useState } from 'react';
import { Award, Check, X } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { toPersianDigits } from '../../lib/jalali';
import { type Honor, type HonorStatus, medalOf } from '../../../shared/eventHonors';
import type { EventTheme } from '../../../shared/specialEvents';
import { PersonAvatar, api, useEventAction } from './eventUi';
import { EventMedal } from './EventMedal';
import type { EventPerson } from './types';
import { forgetEventBadges } from './useEventBadges';

type Item = Honor & { status: HonorStatus; outdated: boolean };
interface HonorsPage {
  events: { id: string; title: string; theme: EventTheme; items: Item[] }[];
  people: Record<string, EventPerson>;
}

const smallButton = `${secondaryButtonClass} !px-2.5 !py-1.5 !text-xs`;

const HonorRow: React.FC<{ item: Item; theme: EventTheme; person: EventPerson | undefined; busy: boolean; onDecide: (status: 'approved' | 'declined') => void }> = ({ item, theme, person, busy, onDecide }) => {
  const name = person?.name ?? 'همکار';
  return (
    <li className="flex flex-wrap items-center gap-2 py-2">
      <EventMedal {...medalOf(item.key)} theme={theme} size={36} />
      <PersonAvatar person={person} className="w-8 h-8 rounded-full text-[11px]" />
      <span className="flex-1 min-w-[9rem]">
        <span className="block text-xs font-bold text-ink">{name}</span>
        <span className="block text-[11px] text-muted">{item.label}</span>
        {item.outdated && <span className="block text-[11px] text-amber-800">نتیجه بعد از تأیید عوض شده و این نشان دیگر با آن نمی‌خواند.</span>}
      </span>
      {item.status === 'approved' && <span className="text-[11px] font-bold text-emerald-800">در پروفایل</span>}
      {item.status === 'declined' && <span className="text-[11px] font-bold text-muted">رد شده</span>}
      {item.status !== 'approved' && (
        <button type="button" disabled={busy} onClick={() => onDecide('approved')} className={smallButton} aria-label={`تأیید ${item.label} برای ${name}`}>
          <Check className="w-3.5 h-3.5" /> تأیید
        </button>
      )}
      {item.status !== 'declined' && (
        <button type="button" disabled={busy} onClick={() => onDecide('declined')} className={smallButton} aria-label={`${item.status === 'approved' ? 'برداشتن' : 'رد'} ${item.label} برای ${name}`}>
          <X className="w-3.5 h-3.5" /> {item.status === 'approved' ? 'برداشتن' : 'رد'}
        </button>
      )}
    </li>
  );
};

/**
 * «نشان‌های پروفایل»: from the day after the program, the portal's administrator approves which places and
 * titles become badges in the winners' profiles. Nobody else sees this card.
 */
export const HonorsCard: React.FC = () => {
  const { currentUser } = usePortal();
  const run = useEventAction();
  const id = useId();
  const isAdmin = currentUser?.role === 'admin';
  const [page, setPage] = useState<HonorsPage | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const result = await run(() => api.get<HonorsPage>('/api/event_honors'));
    if (result) setPage(result);
  }, [run]);
  useEffect(() => {
    if (isAdmin) void load();
  }, [isAdmin, load]);

  if (!isAdmin || !page || page.events.length === 0) return null;

  const decide = async (eventId: string, items: Item[], status: 'approved' | 'declined') => {
    setBusy(true);
    const result = await run(
      () => api.post<HonorsPage>(`/api/event_honors/${eventId}/decide`, { status, items: items.map(({ key, employeeId }) => ({ key, employeeId })) }),
      status === 'approved' ? 'تأیید شد و در پروفایل دیده می‌شود.' : 'این نشان در پروفایل دیده نمی‌شود.',
    );
    if (result) {
      setPage(result);
      forgetEventBadges();
    } else await load();
    setBusy(false);
  };

  return (
    <section id="event-honors" className="bg-white border border-amber-200 rounded-3xl p-4 sm:p-5 space-y-3" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="text-sm font-black text-ink flex items-center gap-1.5">
        <Award className="w-4 h-4 text-amber-600" aria-hidden /> نشان‌های پروفایل
      </h2>
      <p className="text-xs text-ink-soft leading-relaxed">هر مقامی که تأیید کنید، به شکل نشان در پروفایل همان همکار دیده می‌شود و خبرش به او می‌رسد. تا تأیید نکنید، کسی آن را نمی‌بیند.</p>
      {page.events.map((ev, i) => {
        const waiting = ev.items.filter((x) => x.status === 'waiting');
        return (
          <details key={ev.id} open={i === 0 || waiting.length > 0} className="border-t border-line pt-2">
            <summary className="cursor-pointer text-xs font-black text-ink">
              {ev.title}{' '}
              <span className="font-normal text-muted">{waiting.length > 0 ? `${toPersianDigits(waiting.length)} نشان منتظر تأیید` : 'همه بررسی شده'}</span>
            </summary>
            {waiting.length > 1 && (
              <button type="button" disabled={busy} onClick={() => void decide(ev.id, waiting, 'approved')} className={`${primaryButtonClass} mt-2`}>
                <Check className="w-4 h-4" /> تأیید همهٔ {toPersianDigits(waiting.length)} نشان
              </button>
            )}
            <ul className="divide-y divide-line mt-1">
              {ev.items.map((item) => (
                <HonorRow key={`${item.key}|${item.employeeId}`} item={item} theme={ev.theme} person={page.people[item.employeeId]} busy={busy} onDecide={(status) => void decide(ev.id, [item], status)} />
              ))}
            </ul>
          </details>
        );
      })}
    </section>
  );
};
