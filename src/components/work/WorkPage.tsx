import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardPlus, ListChecks, Send, Settings2, UserRoundCheck } from 'lucide-react';
import { type GivenItem, INBOX_GROUPS, inboxGroup, type InboxItem, type RequestItem } from '../../../shared/inbox';
import { moduleInfo, type ModuleId } from '../../../shared/modules';
import { usePortal } from '../../context/PortalContext';
import { featureInPreview } from '../../lib/features';
import { reloadInbox, useInbox } from '../../lib/inboxStore';
import { toPersianDigits, todayJalali } from '../../lib/jalali';
import { useModules } from '../../lib/useModules';
import { primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { PageHeader } from '../common/PageHeader';
import { EmptyState, SkeletonRows } from '../common/Placeholder';
import { DesksModal } from './DesksModal';
import { DeskView } from './DeskView';
import { DuePill, InboxRow, RowFrame } from './InboxRow';
import { TONES } from './tones';
import { UnitView } from './UnitView';
import { WorkSettingsModal } from './WorkSettingsModal';

const VIEWS = [
  { id: 'desk', label: 'میز من' },
  { id: 'waiting', label: 'منتظر من' },
  { id: 'given', label: 'سپرده‌های من' },
  { id: 'requests', label: 'درخواست‌های من' },
  { id: 'unit', label: 'واحد من' },
] as const;
type View = (typeof VIEWS)[number]['id'];

const chip = (on: boolean) =>
  `shrink-0 inline-flex items-center gap-1.5 px-3 min-h-9 rounded-xl text-xs font-bold border transition-colors ${on ? 'bg-ink text-white border-ink' : 'bg-white text-ink-soft border-line hover:border-line-strong'}`;

/** What waits, under its headings: late, today, this week, later, without a date. */
const WaitingList: React.FC<{ items: InboxItem[]; busy: ReadonlySet<string> }> = ({ items, busy }) => {
  const today = todayJalali();
  return (
    <div className="space-y-5">
      {INBOX_GROUPS.map((g) => {
        const own = items.filter((i) => inboxGroup(i.due, today) === g.id);
        if (own.length === 0) return null;
        return (
          <section key={g.id} aria-labelledby={`work-${g.id}`} className="space-y-2">
            <h2 id={`work-${g.id}`} className={`text-xs font-black ${g.id === 'overdue' ? 'text-danger-700' : 'text-muted'}`}>
              {g.label} <span className="font-bold">({toPersianDigits(own.length)})</span>
            </h2>
            <ul className="space-y-2">
              {own.map((i) => (
                <InboxRow key={i.key} item={i} busy={busy.has(i.key)} />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
};

const GivenList: React.FC<{ items: GivenItem[] }> = ({ items }) => (
  <ul className="space-y-2">
    {items.map((i) => (
      <RowFrame key={i.key} item={i} about={i.to} pill={<DuePill due={i.due} since={i.since} />}>
        <span className={`px-2.5 py-1 rounded-lg text-xs font-bold ${TONES[i.tone]}`}>{i.status}</span>
      </RowFrame>
    ))}
  </ul>
);

const RequestList: React.FC<{ items: RequestItem[] }> = ({ items }) => (
  <ul className="space-y-2">
    {items.map((i) => (
      <RowFrame key={i.key} item={i} pill={<DuePill due={null} since={i.since} />}>
        <span className={`px-2.5 py-1 rounded-lg text-xs font-bold ${i.returned ? 'bg-amber-100 text-amber-900' : i.stuck ? 'bg-danger-100 text-danger-800' : 'bg-surface text-ink-soft'}`}>
          {i.stuck ? 'کسی برای این مرحله تعیین نشده است' : i.with ? `${i.step} · نزد ${i.with}` : i.step}
        </span>
      </RowFrame>
    ))}
  </ul>
);

/** «کار من»: with «میز من» on, the person's desk first; then everything that waits on this person, what they gave to others, and where their own requests are. */
export const WorkPage: React.FC = () => {
  const { focusId, setActiveTab, can, appSettings, featureOn } = usePortal();
  const inbox = useInbox();
  const offered = useModules();
  const [part, setPart] = useState<ModuleId | 'standing' | null>(null);
  // «واحد من» is only for whoever heads a unit; its address may name one of several: #work/unit:فروش.
  const views = VIEWS.filter((v) => (v.id === 'desk' ? featureOn('myDesk') : v.id !== 'unit' || (inbox?.units.length ?? 0) > 0));
  const asked = focusId?.split(':')[0];
  const view: View = views.some((v) => v.id === asked) ? (asked as View) : views[0].id;
  const waiting = useMemo(() => inbox?.waiting ?? [], [inbox]);
  const parts = useMemo(() => {
    const counts = new Map<ModuleId, number>();
    for (const i of waiting) counts.set(i.module, (counts.get(i.module) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [waiting]);
  if (!inbox) return null;

  const standing = waiting.filter((i) => i.standingFor).length;
  // A chosen part whose last row was answered falls back to the whole list.
  const chosen = part === 'standing' ? (standing ? part : null) : part && parts.some(([id]) => id === part) ? part : null;
  const shown = chosen === 'standing' ? waiting.filter((i) => i.standingFor) : chosen ? waiting.filter((i) => i.module === chosen) : waiting;
  const counts: Record<View, number> = { desk: 0, waiting: inbox.count, given: inbox.given.length, requests: inbox.requests.length, unit: 0 };
  const settings = can('settings.manage');

  return (
    <div className="space-y-5">
      <PageHeader icon={<ListChecks />} title="کار من" description={view === 'desk' ? 'کارهای شما، برنامهٔ امروز و فردا و ابزارهای نقشتان، یک‌جا.' : 'هر چیزی که منتظر پاسخ شماست، از همهٔ بخش‌های پرتال، در یک فهرست.'}>
        {(featureInPreview(appSettings, 'myWork') || featureInPreview(appSettings, 'myDesk')) && <span className="self-center px-2 py-0.5 text-xs font-bold bg-violet-100 text-violet-800 rounded-full">پیش‌نمایش</span>}
        {offered('tasks') && (
          <button type="button" onClick={() => setActiveTab('tasks')} className={secondaryButtonClass}>
            <Send className="w-4 h-4" /> سپردن کار
          </button>
        )}
        {offered('hr') && (
          <button type="button" onClick={() => setActiveTab('hr', 'new')} className={secondaryButtonClass}>
            <ClipboardPlus className="w-4 h-4" /> درخواست تازه
          </button>
        )}
        {settings && (
          <button type="button" onClick={() => setActiveTab('work', 'settings')} className={secondaryButtonClass} aria-label="تنظیم «کار من»" title="تنظیم «کار من»">
            <Settings2 className="w-4 h-4" />
          </button>
        )}
      </PageHeader>

      <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-1 px-1 py-0.5" role="tablist" aria-label="کار من">
        {views.map((v) => (
          <button
            key={v.id}
            type="button"
            role="tab"
            aria-selected={view === v.id}
            // On a narrow phone they do not all fit; the open one is brought into sight.
            ref={view === v.id ? (el) => el?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) : undefined}
            onClick={() => setActiveTab('work', v.id === views[0].id ? undefined : v.id)}
            className={`flex-1 sm:flex-none shrink-0 inline-flex items-center justify-center gap-1.5 sm:gap-2 px-2.5 sm:px-4 min-h-11 rounded-2xl text-xs sm:text-sm font-bold whitespace-nowrap border transition-colors ${
              view === v.id ? 'bg-action text-white border-action' : 'bg-white text-ink-soft border-line hover:border-line-strong'
            }`}
          >
            {v.label}
            {counts[v.id] > 0 && <span className={view === v.id ? '' : v.id === 'waiting' ? 'text-brand-strong' : 'text-muted'}>{toPersianDigits(counts[v.id])}</span>}
          </button>
        ))}
      </div>

      {(inbox.missing.length > 0 || inbox.error) && (
        <div role="alert" className="flex flex-wrap items-center gap-2 p-3 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span className="flex-1 min-w-48">
            {inbox.error ?? `فهرست ${inbox.missing.map((m) => `«${moduleInfo(m).label}»`).join('، ')} این بار خوانده نشد؛ شاید چیزی از آن کم باشد.`}
          </span>
          <button type="button" onClick={() => void reloadInbox()} className="tap-area font-bold underline">
            دوباره بخوان
          </button>
        </div>
      )}

      {view === 'desk' ? (
        <DeskView />
      ) : !inbox.loaded ? (
        <SkeletonRows rows={4} tall />
      ) : view === 'unit' ? (
        <UnitView units={inbox.units} asked={focusId?.slice('unit:'.length) ?? ''} />
      ) : view === 'waiting' ? (
        waiting.length === 0 ? (
          <div className="bg-white border border-line rounded-3xl p-6">
            <EmptyState icon={<CheckCircle2 />} title="کاری منتظر شما نیست ☕" hint="بخشنامه، کار ارجاعی، تأیید درخواست یا مصوبهٔ تازه همین‌جا می‌آید." />
          </div>
        ) : (
          <>
            {(parts.length > 1 || standing > 0) && waiting.length > 3 && (
              <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-1 px-1" role="group" aria-label="نمایش یک بخش">
                <button type="button" aria-pressed={!chosen} onClick={() => setPart(null)} className={chip(!chosen)}>
                  همه
                </button>
                {standing > 0 && (
                  <button type="button" aria-pressed={chosen === 'standing'} onClick={() => setPart('standing')} className={chip(chosen === 'standing')}>
                    <UserRoundCheck className="w-3.5 h-3.5" /> به جای دیگران {toPersianDigits(standing)}
                  </button>
                )}
                {parts.length > 1 &&
                  parts.map(([id, n]) => (
                    <button key={id} type="button" aria-pressed={chosen === id} onClick={() => setPart(id)} className={chip(chosen === id)}>
                      {moduleInfo(id).label} {toPersianDigits(n)}
                    </button>
                  ))}
              </div>
            )}
            <WaitingList items={shown} busy={inbox.busy} />
          </>
        )
      ) : view === 'given' ? (
        inbox.given.length === 0 ? (
          <div className="bg-white border border-line rounded-3xl p-6">
            <EmptyState
              icon={<Send />}
              title="کار بازی به کسی نسپرده‌اید"
              hint="کارهایی که به همکاران می‌سپارید و مصوبه‌های جلسه‌هایتان با وضعیت و مهلت این‌جا می‌آید."
              action={
                offered('tasks') && (
                  <button type="button" onClick={() => setActiveTab('tasks')} className={primaryButtonClass}>
                    سپردن کار
                  </button>
                )
              }
            />
          </div>
        ) : (
          <GivenList items={inbox.given} />
        )
      ) : inbox.requests.length === 0 ? (
        <div className="bg-white border border-line rounded-3xl p-6">
          <EmptyState
            icon={<ClipboardPlus />}
            title="درخواست در جریانی ندارید"
            hint="هر درخواستی که بفرستید، تا پایان کار این‌جا معلوم است نزد چه کسی است."
            action={
              offered('hr') && (
                <button type="button" onClick={() => setActiveTab('hr', 'new')} className={primaryButtonClass}>
                  درخواست تازه
                </button>
              )
            }
          />
        </div>
      ) : (
        <RequestList items={inbox.requests} />
      )}

      {focusId === 'settings' && settings && <WorkSettingsModal onClose={() => setActiveTab('work')} />}
      {focusId === 'desks' && settings && <DesksModal onClose={() => setActiveTab('work')} />}
    </div>
  );
};
