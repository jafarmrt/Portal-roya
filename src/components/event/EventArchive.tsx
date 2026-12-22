import React, { useEffect, useId, useState } from 'react';
import { Archive, CalendarPlus } from 'lucide-react';
import { Modal, primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { toPersianDigits } from '../../lib/jalali';
import type { Honor } from '../../../shared/eventHonors';
import type { EventPhase, EventStatus } from '../../../shared/specialEvents';
import { CompetitionBoard } from './Standings';
import { CreateEventForm } from './EventSettings';
import { TeamPhotosCard } from './TeamPhotos';
import { PersonAvatar, api, useEventAction } from './eventUi';
import type { EventView } from './types';

interface EventRow {
  id: string;
  title: string;
  status: EventStatus;
  programDate: string;
  phase: EventPhase;
}
interface ArchivedEvent {
  view: EventView;
  honors: Honor[];
}

const heading = 'text-sm font-black text-ink';

/** A past event to look at only: who won what, the brackets, the photos of the teams and the wishes. */
const ArchivedEventModal: React.FC<{ archived: ArchivedEvent; onClose: () => void }> = ({ archived: { view, honors }, onClose }) => {
  const played = view.competitions.filter((c) => c.bracketVisible && c.matches.length > 0);
  return (
    <Modal
      title={view.event.title}
      subtitle={`${toPersianDigits(view.event.programDate)}${view.event.programPlace ? ` · ${view.event.programPlace}` : ''} · فقط برای دیدن`}
      icon={<Archive className="w-5 h-5" />}
      onClose={onClose}
      size="lg"
      footer={
        <button type="button" onClick={onClose} className={secondaryButtonClass}>
          بستن
        </button>
      }
    >
      <div className="space-y-5">
        <section className="space-y-2">
          <h3 className={heading}>مقام‌ها و برنده‌ها</h3>
          {honors.length === 0 ? (
            <p className="text-xs text-muted">نتیجه‌ای ثبت نشده است.</p>
          ) : (
            <ul className="grid sm:grid-cols-2 gap-2">
              {honors.map((h) => (
                <li key={`${h.key}|${h.employeeId}`} className="flex items-center gap-2 p-2 rounded-xl border border-line">
                  <PersonAvatar person={view.people[h.employeeId]} className="w-8 h-8 rounded-full text-[11px]" />
                  <span className="min-w-0">
                    <span className="block text-xs font-bold text-ink">{view.people[h.employeeId]?.name ?? 'همکار'}</span>
                    <span className="block text-[11px] text-muted">
                      <span aria-hidden>{h.icon}</span> {h.label}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
        {played.map((c) => (
          <section key={c.id} className="space-y-2">
            <h3 className={heading}>
              <span aria-hidden>{c.icon}</span> {c.title}
            </h3>
            <CompetitionBoard competition={c} people={view.people} />
          </section>
        ))}
        <TeamPhotosCard view={view} />
        {view.wishes.wall.length > 0 && (
          <section className="space-y-2">
            <h3 className={heading}>دیوار آرزوها</h3>
            <ul className="grid sm:grid-cols-2 gap-2">
              {view.wishes.wall.map((w) => (
                <li key={w.id} className="p-2.5 rounded-xl bg-surface text-xs text-ink leading-relaxed">
                  «{w.text}»{w.byId && <span className="block text-[11px] text-muted">{view.people[w.byId]?.name}</span>}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </Modal>
  );
};

/** For those who manage events: start the next event once this one is over, and look at the past ones. */
export const EventArchive: React.FC<{ view: EventView }> = ({ view }) => {
  const run = useEventAction();
  const id = useId();
  const { event } = view;
  const [events, setEvents] = useState<EventRow[]>([]);
  const [creating, setCreating] = useState(false);
  const [archived, setArchived] = useState<ArchivedEvent | null>(null);
  const over = event.realPhase === 'ended';

  useEffect(() => {
    let alive = true;
    // A new event became the current one: its form is done.
    setCreating(false);
    api
      .get<EventRow[]>('/api/special_events')
      .then((rows) => alive && setEvents(rows))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [event.id, event.realPhase]);

  const past = events.filter((e) => e.phase === 'ended');
  const open = async (eventId: string) => {
    // Kept apart from the page's own event: `run` would put an answer with a `view` on the page.
    let loaded: ArchivedEvent | null = null;
    await run(async () => {
      loaded = await api.get<ArchivedEvent>(`/api/special_events/${eventId}/archive`);
    });
    if (loaded) setArchived(loaded);
  };

  return (
    <>
      <section className="bg-white border border-line rounded-3xl p-4 sm:p-5 space-y-3" aria-labelledby={`${id}-title`}>
        <div className="flex flex-wrap items-start gap-3">
          <div className="flex-1 min-w-[14rem]">
            <h2 id={`${id}-title`} className="text-sm font-black text-ink flex items-center gap-1.5">
              <Archive className="w-4 h-4 text-red-700" aria-hidden /> رویداد تازه و آرشیو
            </h2>
            <p className="text-xs text-muted mt-1 leading-relaxed">
              {over
                ? 'این رویداد تمام شده و در آرشیو است. برای برنامهٔ بعدی رویداد تازه بسازید و تاریخ این یکی را عوض نکنید، تا نتیجه‌هایش سر جایش بماند.'
                : `هر رویداد بعد از آخرین روز نمایش (${toPersianDigits(event.showUntil)}) خودش به آرشیو می‌رود و از همان موقع می‌شود رویداد بعدی را ساخت.`}
            </p>
          </div>
          {over && !creating && (
            <button type="button" onClick={() => setCreating(true)} className={primaryButtonClass}>
              <CalendarPlus className="w-4 h-4" /> رویداد تازه
            </button>
          )}
        </div>
        {past.length > 0 && (
          <ul className="divide-y divide-line border-t border-line" aria-label="رویدادهای قبلی">
            {past.map((e) => (
              <li key={e.id} className="flex items-center gap-2 py-2">
                <span className="flex-1 min-w-0 text-xs">
                  <b className="text-ink">{e.title}</b> <span className="text-muted">{toPersianDigits(e.programDate)}</span>
                </span>
                <button type="button" onClick={() => void open(e.id)} className={secondaryButtonClass} aria-label={`دیدن ${e.title}`}>
                  دیدن
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {creating && <CreateEventForm />}
      {archived && <ArchivedEventModal archived={archived} onClose={() => setArchived(null)} />}
    </>
  );
};
