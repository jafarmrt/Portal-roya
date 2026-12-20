import React, { useId, useMemo, useState } from 'react';
import { Users } from 'lucide-react';
import toast from 'react-hot-toast';
import { usePortal } from '../../context/PortalContext';
import { Modal, inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { FileUpload, IMAGE_ACCEPT } from '../common/FileUpload';
import { PeoplePicker } from './PeoplePicker';
import { api, entryName, useEventAction } from './eventUi';
import { BADGE_PREFIX, TEAM_BADGES, TEAM_NAME_MAX, competitionsOf, isBadge } from '../../../shared/specialEvents';
import { toPersianDigits } from '../../lib/jalali';
import type { EventCompetition, EventEntry, EventView } from './types';

interface TeamModalProps {
  view: EventView;
  competition: EventCompetition;
  /** A team being changed; without it a new one is signed up. */
  entry?: EventEntry;
  /** An organizer signing up others (a team they are not in, or a colleague alone). */
  forOthers?: boolean;
  /**
   * An organizer changing any entry, at any stage: the whole team (or the one player) can change, and the
   * entry keeps its place in the bracket and its results.
   */
  asOrganizer?: boolean;
  onClose: () => void;
}

/** Signs up a team (name, picture, teammates), changes one, or lets an organizer sign up someone else. */
export const TeamModal: React.FC<TeamModalProps> = ({ view, competition, entry, forOthers = false, asOrganizer = false, onClose }) => {
  const { currentUser, employees } = usePortal();
  const run = useEventAction();
  const formId = useId();
  const team = competition.kind === 'team';
  // An organizer editing an entry has nobody fixed: the first person listed leads the team.
  const organizerEdit = Boolean(entry && asOrganizer);
  const organizerMode = organizerEdit || forOthers;
  const captain = organizerEdit ? null : (entry?.captainId ?? (forOthers ? null : (currentUser?.id ?? null)));
  const [name, setName] = useState(entry?.name ?? '');
  const [image, setImage] = useState(entry?.image || `${BADGE_PREFIX}${TEAM_BADGES[0]}`);
  const [memberIds, setMemberIds] = useState<string[]>(() => {
    if (!entry) return [];
    if (organizerEdit) return [entry.captainId, ...entry.members.filter((id) => id !== entry.captainId)];
    return entry.members.filter((id) => id !== captain);
  });
  const [saving, setSaving] = useState(false);

  // Jurors take part in nothing; nobody is in two entries of one competition, or in more competitions
  // than the event allows (those already in this team stay).
  // An organizer may still pick those over «مسابقهٔ هر نفر», after a warning (an exception on the day).
  const { unavailable, overLimit } = useMemo(() => {
    const map = new Map<string, string>();
    const over = new Map<string, string>();
    const limit = view.event.limits.competitionsPerPerson;
    const others = view.competitions.filter((c) => c.id !== competition.id);
    for (const id of new Set(others.flatMap((c) => c.entries.flatMap((e) => e.members)))) {
      if (entry?.members.includes(id)) continue;
      const joined = competitionsOf(others, id);
      if (joined.length >= limit) (organizerMode ? over : map).set(id, `در «${joined[0].title}» ثبت‌نام کرده`);
    }
    for (const id of view.event.juryIds) map.set(id, 'داور رویداد است');
    for (const e of competition.entries) {
      if (e.id === entry?.id) continue;
      for (const id of e.members) map.set(id, `در ${team ? `تیم «${entryName(e, view.people)}»` : 'این مسابقه'} ${e.status === 'waitlist' ? 'در فهرست انتظار است' : 'ثبت‌نام کرده'}`);
    }
    for (const id of map.keys()) over.delete(id);
    return { unavailable: map, overLimit: over };
  }, [view, competition, entry, team, organizerMode]);

  // A group that already plays another competition of this event signs up again with one tap.
  const myTeams = useMemo(() => {
    if (!team || entry || forOthers || !captain) return [];
    return view.competitions
      .filter((c) => c.id !== competition.id && c.kind === 'team')
      .flatMap((c) => c.entries.filter((e) => e.members.includes(captain)).map((e) => ({ entry: e, title: c.title })));
  }, [view, competition, entry, forOthers, team, captain]);
  const copyTeam = (from: EventEntry) => {
    setName(from.name);
    if (from.image) setImage(from.image);
    setMemberIds(from.members.filter((id) => id !== captain && !unavailable.has(id)).slice(0, Math.max(0, competition.teamMax - 1)));
  };

  const fixed = captain ? [captain] : [];
  const total = memberIds.length + fixed.length;
  const short = team && total < competition.teamMin;
  const ready = team ? name.trim().length > 0 && total >= 1 : memberIds.length === 1;
  const drawn = Boolean(competition.drawnAt && entry);
  const leader = organizerEdit && team ? memberIds[0] : null;
  const nameOf = (id: string) => {
    const p = employees.find((x) => x.id === id);
    return p ? `${p.firstName} ${p.lastName}` : (view.people[id]?.name ?? 'همکار');
  };
  const makeLeader = (id: string) => setMemberIds((ids) => [id, ...ids.filter((x) => x !== id)]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready || saving) return;
    const exceptions = memberIds.filter((id) => overLimit.has(id));
    if (exceptions.length > 0) {
      const names = exceptions.map((id) => `${nameOf(id)} (${overLimit.get(id)})`).join('، ');
      if (!window.confirm(`${names}. هر نفر ${toPersianDigits(view.event.limits.competitionsPerPerson)} مسابقه می‌تواند بیاید؛ با این حال، به‌عنوان استثنا اضافه شود؟`)) return;
    }
    setSaving(true);
    const extra = { ...(organizerMode && team ? { forOthers: true } : {}), ...(exceptions.length > 0 ? { overLimit: true } : {}) };
    const body = team ? { name: name.trim(), image, memberIds, ...extra } : { memberIds, ...extra };
    let result: unknown;
    if (entry) {
      result = await run(() => api.patch(`/api/event_entries/${entry.id}`, body), team ? 'تیم به‌روز شد.' : 'شرکت‌کننده جایگزین شد.');
    } else {
      const answer = await run(() => api.post<{ status: string }>(`/api/event_competitions/${competition.id}/entries`, body));
      if (answer) toast.success(answer.status === 'waitlist' ? 'ظرفیت پر بود؛ در فهرست انتظار ثبت شد.' : team ? 'تیم ثبت‌نام شد.' : 'ثبت‌نام انجام شد.');
      result = answer;
    }
    setSaving(false);
    if (result) onClose();
  };

  return (
    <Modal
      title={entry ? (team ? `تیم «${entry.name}»` : `جایگزینی شرکت‌کننده در «${competition.title}»`) : team ? `ساختن تیم برای «${competition.title}»` : `ثبت‌نام همکار در «${competition.title}»`}
      subtitle={team ? `هر تیم ${toPersianDigits(competition.teamMin)} تا ${toPersianDigits(competition.teamMax)} نفر` : undefined}
      icon={<Users className="w-5 h-5" />}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            انصراف
          </button>
          <button type="submit" form={formId} disabled={!ready || saving} className={primaryButtonClass}>
            {entry ? 'ذخیره' : 'ثبت‌نام'}
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="space-y-4">
        {team && (
          <>
            {myTeams.length > 0 && (
              <div className="p-3 rounded-2xl bg-surface space-y-2">
                <p className="text-xs text-ink-soft leading-relaxed">همان گروه در این مسابقه هم بازی می‌کند؟ با یک لمس نام، نشان و اعضا می‌آید و عکس گروه هم مشترک می‌ماند.</p>
                <div className="flex flex-wrap gap-1.5">
                  {myTeams.map(({ entry: from, title }) => (
                    <button key={from.id} type="button" onClick={() => copyTeam(from)} className={secondaryButtonClass}>
                      مثل «{from.name}» در {title}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div>
              <label htmlFor={`${formId}-name`} className={labelClass}>
                نام تیم
              </label>
              <input
                id={`${formId}-name`}
                value={name}
                maxLength={TEAM_NAME_MAX}
                onChange={(e) => setName(e.target.value)}
                placeholder="مثلاً هندوانه‌های شب‌زنده‌دار"
                className={inputClass}
              />
            </div>
            <fieldset>
              <legend className={labelClass}>تصویر تیم</legend>
              <div className="flex flex-wrap gap-1.5">
                {TEAM_BADGES.map((b) => {
                  const value = `${BADGE_PREFIX}${b}`;
                  return (
                    <button
                      key={b}
                      type="button"
                      onClick={() => setImage(value)}
                      aria-pressed={image === value}
                      className={`w-11 h-11 rounded-xl text-2xl border-2 ${image === value ? 'border-red-600 bg-red-50' : 'border-line bg-white hover:bg-surface'}`}
                    >
                      {b}
                    </button>
                  );
                })}
                {image && !isBadge(image) && (
                  <img src={image} alt="تصویر بارگذاری‌شده" className="w-11 h-11 rounded-xl object-cover border-2 border-red-600" />
                )}
              </div>
              <FileUpload className="mt-2" accept={IMAGE_ACCEPT} label="بارگذاری عکس تیم" onUploaded={(f) => setImage(f.url)} />
            </fieldset>
          </>
        )}
        {drawn && (
          <p className="text-xs text-ink-soft bg-surface rounded-xl p-2.5 leading-relaxed">
            قرعهٔ این مسابقه کشیده شده. {team ? 'تیم' : 'شرکت‌کننده'} جای خودش را در جدول نگه می‌دارد و بازی‌ها و نتیجه‌هایش می‌ماند؛ هر کس می‌آید یا می‌رود اعلان می‌گیرد.
          </p>
        )}
        <PeoplePicker
          label={team ? (captain ? 'هم‌تیمی‌ها (شما سرپرست تیم هستید)' : 'اعضای تیم (نفر اول سرپرست است)') : organizerEdit ? 'شرکت‌کننده (برای جایگزینی، نفر فعلی را بردارید و همکار دیگری را انتخاب کنید)' : 'همکار'}
          value={memberIds}
          onChange={setMemberIds}
          max={team ? competition.teamMax : 1}
          fixed={fixed}
          unavailable={unavailable}
          cautions={overLimit}
          hint={team ? 'همکارانی که حساب پرتال ندارند (فقط در دفترچه تلفن) هم قابل افزودن هستند. هر عضو اعلان می‌گیرد و اگر نخواهد می‌تواند خارج شود.' : undefined}
        />
        {leader && memberIds.length > 1 && (
          <div>
            <label htmlFor={`${formId}-leader`} className={labelClass}>
              سرپرست تیم
            </label>
            <select id={`${formId}-leader`} value={leader} onChange={(e) => makeLeader(e.target.value)} className={inputClass}>
              {memberIds.map((id) => (
                <option key={id} value={id}>
                  {nameOf(id)}
                </option>
              ))}
            </select>
          </div>
        )}
        {short && (
          <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-2.5">
            تیم هنوز {toPersianDigits(competition.teamMin - total)} نفر کم دارد. می‌توانید الان ثبت‌نام کنید و تا پایان ثبت‌نام کاملش کنید.
          </p>
        )}
      </form>
    </Modal>
  );
};
