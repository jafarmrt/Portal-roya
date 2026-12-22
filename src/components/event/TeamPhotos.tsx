import React, { useId, useState } from 'react';
import { Camera, Crown, Trash2 } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { ModalCloseButton, ModalShell } from '../common/Modal';
import { FileUpload, IMAGE_ACCEPT } from '../common/FileUpload';
import { api, useEventAction } from './eventUi';
import { teamKey, teamPhotoOpen, teamPhotos, type TeamPhoto } from '../../../shared/specialEvents';
import { toPersianDigits } from '../../lib/jalali';
import type { EventCompetition, EventEntry, EventView } from './types';

// «عکس گروه»: every team has a photo of itself besides its badge. Any member puts it up from their
// phone (an organizer too, for any team); it shows on the team's card, in the gallery of the page and
// on the big screen.

const card = 'bg-white border border-line rounded-3xl p-4 sm:p-5 space-y-3';

/** Puts up, changes or takes down a team's photo. */
export function useTeamPhoto() {
  const run = useEventAction();
  return {
    put: (entry: Pick<EventEntry, 'id' | 'photo'>, url: string) =>
      run(() => api.put(`/api/event_entries/${entry.id}/photo`, { url }), entry.photo ? 'عکس گروه عوض شد.' : 'عکس گروه رسید؛ همه در صفحهٔ رویداد می‌بینند.'),
    remove: (entry: Pick<EventEntry, 'id' | 'name'>) => {
      if (!window.confirm(`عکس گروه «${entry.name}» برداشته شود؟`)) return;
      void run(() => api.delete(`/api/event_entries/${entry.id}/photo`), 'عکس گروه برداشته شد.');
    },
  };
}

/** The people of a team, as a line under its photo. */
const memberLine = (view: EventView, members: string[]) => members.map((id) => view.people[id]?.name ?? 'همکار').join('، ');

/** The one photo of the gallery an entry belongs to. */
export const photoOfEntry = (view: EventView, entryId: string) => teamPhotos(view.competitions).find((p) => p.entryIds.includes(entryId)) ?? null;

/** A team photo large, with the team's name and people under it. */
export const TeamPhotoViewer: React.FC<{ view: EventView; item: TeamPhoto; onClose: () => void }> = ({ view, item, onClose }) => {
  const titleId = useId();
  const competitions = view.competitions.filter((c) => item.competitionIds.includes(c.id));
  return (
    <ModalShell onClose={onClose} size="xl" labelledBy={titleId}>
      <div className="flex items-center justify-between gap-3 px-5 py-3 bg-surface border-b border-line shrink-0">
        <div className="min-w-0">
          <h3 id={titleId} className="text-base font-black text-ink truncate">
            {item.name}
          </h3>
          <p className="text-[11px] text-muted truncate">{competitions.map((c) => `${c.icon} ${c.title}`).join('، ')}</p>
        </div>
        <ModalCloseButton onClose={onClose} />
      </div>
      <div className="overflow-y-auto overscroll-contain flex-1 min-h-0">
        <img src={item.photo} alt={`عکس گروه ${item.name}`} className="w-full max-h-[70dvh] object-contain bg-ink-strong" />
        <p className="px-5 py-3 text-xs text-ink-soft leading-relaxed">{memberLine(view, item.members)}</p>
      </div>
    </ModalShell>
  );
};

/**
 * Inside a competition's card, for a member of the team: the team's photo with «عوض کردن» and
 * «برداشتن», or the invitation to put one up.
 */
export const MyTeamPhoto: React.FC<{ view: EventView; competition: EventCompetition; entry: EventEntry }> = ({ view, competition, entry }) => {
  const { put, remove } = useTeamPhoto();
  const [open, setOpen] = useState(false);
  if (competition.kind !== 'team' || !teamPhotoOpen(view.event.phase)) return null;
  // The same group in the event's other competitions shares the photo.
  const elsewhere = view.competitions.filter(
    (c) => c.id !== competition.id && c.kind === 'team' && c.entries.some((e) => teamKey(e.name) === teamKey(entry.name) && e.members.some((m) => entry.members.includes(m))),
  );
  const item = entry.photo ? photoOfEntry(view, entry.id) : null;
  return (
    <div className="p-3 rounded-2xl border border-dashed border-line-strong space-y-2">
      <p className="text-xs font-black text-ink flex items-center gap-1.5">
        <Camera className="w-4 h-4 text-red-700" aria-hidden /> عکس گروه
      </p>
      {entry.photo ? (
        <>
          <button type="button" onClick={() => setOpen(true)} className="block w-full" aria-label={`بزرگ دیدن عکس گروه ${entry.name}`}>
            <img src={entry.photo} alt={`عکس گروه ${entry.name}`} className="w-full max-h-56 rounded-2xl object-cover border border-line" />
          </button>
          <div className="flex flex-wrap items-center gap-2">
            <FileUpload accept={IMAGE_ACCEPT} label="عوض کردن عکس گروه" onUploaded={(f) => void put(entry, f.url)} />
            <button type="button" onClick={() => remove(entry)} className="text-xs text-muted hover:text-danger-700 underline">
              برداشتن
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="text-xs text-ink-soft leading-relaxed">
            یک عکس دسته‌جمعی از تیم بگیرید و همین‌جا بگذارید. هر عضو تیم می‌تواند عکس را بگذارد یا عوض کند. عکس در صفحهٔ رویداد و روی صفحهٔ بزرگ سالن دیده می‌شود.
          </p>
          <FileUpload accept={IMAGE_ACCEPT} label="بارگذاری عکس گروه" onUploaded={(f) => void put(entry, f.url)} />
        </>
      )}
      {elsewhere.length > 0 && (
        <p className="text-[11px] text-muted">
          همین عکس برای «{entry.name}» در {elsewhere.map((c) => `«${c.title}»`).join(' و ')} هم می‌آید.
        </p>
      )}
      {open && item && <TeamPhotoViewer view={view} item={item} onClose={() => setOpen(false)} />}
    </div>
  );
};

/** «عکس گروه‌ها»: every team photo of the event, each once. Organizers take down one that does not suit the page. */
export const TeamPhotosCard: React.FC<{ view: EventView }> = ({ view }) => {
  const { isGuest } = usePortal();
  const { remove } = useTeamPhoto();
  const id = useId();
  const [open, setOpen] = useState<string | null>(null);
  const photos = teamPhotos(view.competitions);
  const teams = view.competitions.filter((c) => c.kind === 'team').flatMap((c) => c.entries);
  // Before any photo is up, the card only invites those who can put one up.
  if (photos.length === 0 && (isGuest || teams.length === 0 || !teamPhotoOpen(view.event.phase))) return null;
  const shown = photos.find((p) => p.photo === open) ?? null;
  const canRemove = view.me.isOrganizer && teamPhotoOpen(view.event.phase);
  return (
    <section id="event-team-photos" className={card} aria-labelledby={`${id}-title`}>
      <div className="flex flex-wrap items-center gap-2">
        <Camera className="w-4 h-4 text-red-700" aria-hidden />
        <h2 id={`${id}-title`} className="text-sm font-black text-ink">
          عکس گروه‌ها
        </h2>
        {photos.length > 0 && <span className="text-[11px] text-muted">{toPersianDigits(photos.length)} گروه عکس گذاشته‌اند.</span>}
      </div>
      {photos.length === 0 ? (
        <p className="text-xs text-ink-soft leading-relaxed">
          هنوز گروهی عکس نگذاشته است. هر عضو تیم می‌تواند در کارت مسابقهٔ خودش، بخش «عکس گروه»، یک عکس دسته‌جمعی از تیم بگذارد.
        </p>
      ) : (
        <ul className="grid grid-cols-2 lg:grid-cols-3 gap-3">
          {photos.map((p) => {
            const competitions = view.competitions.filter((c) => p.competitionIds.includes(c.id));
            return (
              <li key={p.photo} className="space-y-1.5 min-w-0">
                <button type="button" onClick={() => setOpen(p.photo)} className="block w-full" aria-label={`بزرگ دیدن عکس گروه ${p.name}`}>
                  <img src={p.photo} alt={`عکس گروه ${p.name}`} loading="lazy" className="w-full aspect-[4/3] rounded-2xl object-cover border border-line" />
                </button>
                <p className="text-xs font-black text-ink truncate flex items-center gap-1">
                  {p.championOf.length > 0 && <Crown className="w-3.5 h-3.5 text-amber-500 shrink-0" aria-label="قهرمان" />}
                  <span className="truncate">{p.name}</span>
                </p>
                <p className="text-[11px] text-muted leading-relaxed">
                  {competitions.map((c) => `${c.icon} ${c.title}`).join('، ')} | {toPersianDigits(p.members.length)} نفر
                </p>
                {canRemove && (
                  <button type="button" onClick={() => remove({ id: p.entryIds[0], name: p.name })} className="text-[11px] text-danger-700 hover:underline flex items-center gap-1">
                    <Trash2 className="w-3 h-3" aria-hidden /> برداشتن عکس
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {shown && <TeamPhotoViewer view={view} item={shown} onClose={() => setOpen(null)} />}
    </section>
  );
};
