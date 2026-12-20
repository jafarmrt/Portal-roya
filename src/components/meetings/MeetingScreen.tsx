import React, { useEffect, useRef, useState } from 'react';
import { CalendarClock, CheckCircle2, Clock3, ListChecks, MapPin, RefreshCcw, UserRound } from 'lucide-react';
import { toPersianDigits } from '../../lib/jalali';
import { actionOpen, actionStatus, meetingKindLabel, screenPage, type MeetingScreenScene, type MeetingScreenState } from '../../../shared/meetings';

// The TV of the meeting room once the secretary paired it with a meeting (see EventScreen for the code
// and the polling). Calm and readable from the far end of the table: big type, high contrast, one thing
// at a time. It only reads; the secretary's remote picks the scene and the topic.

interface OwnerLine {
  id: string;
  label: string;
  dueDate: string | null;
  status: string;
  extensions: number;
  lateDays: number;
}

export interface MeetingScreenAnswer {
  paired: true;
  kind: 'meeting';
  serverNow: string;
  today: string;
  screen: MeetingScreenState;
  settings: { rotateSeconds: number; rowsPerPage: number; showOwners: boolean; followUp: string };
  meeting: {
    id: string;
    kind: string;
    number: string;
    title: string;
    date: string | null;
    startTime: string | null;
    endTime: string | null;
    location: string;
    place: string;
    hostDepartment: string;
    party: string;
    agenda: string;
    status: string;
    secretary: string;
    chair: string;
  };
  attendees: { name: string; attendance: string }[];
  items: { id: string; no: number; title: string; discussion: string; decisions: { id: string; text: string; followUp: boolean; owners: OwnerLine[] }[] }[];
  followUps: (OwnerLine & { decision: string; meeting: { number: string; title: string; date: string | null } })[];
}

export const isMeetingAnswer = (answer: unknown): answer is MeetingScreenAnswer =>
  Boolean(answer && typeof answer === 'object' && (answer as { kind?: unknown }).kind === 'meeting' && (answer as { paired?: unknown }).paired === true);

const C = {
  bg: '#0b1220',
  panel: 'rgba(255,255,255,0.05)',
  line: 'rgba(255,255,255,0.12)',
  accent: '#e11d48',
  soft: 'rgba(255,255,255,0.7)',
  faint: 'rgba(255,255,255,0.45)',
  late: '#fb7185',
  ok: '#34d399',
  warn: '#fbbf24',
};

const fa = (v: string | number | null | undefined) => toPersianDigits(String(v ?? ''));

/** Seconds since the component mounted, ticking once a second. */
function useSeconds() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  return now;
}

const Due: React.FC<{ o: OwnerLine }> = ({ o }) => {
  if (!actionOpen(o.status)) {
    return (
      <span className="inline-flex items-center gap-[0.4vw]" style={{ color: o.status === 'done' ? C.ok : C.faint }}>
        {o.status === 'done' && <CheckCircle2 className="w-[1.6vw] h-[1.6vw]" />}
        {actionStatus(o.status).label}
      </span>
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-x-[0.6vw]">
      <span className="tabular-nums">{o.dueDate ? fa(o.dueDate) : '—'}</span>
      {o.lateDays > 0 && (
        <span className="font-black" style={{ color: C.late }}>
          {fa(o.lateDays)} روز دیر
        </span>
      )}
      {o.status === 'extension' && <span style={{ color: C.warn }}>منتظر تأیید تمدید</span>}
      {o.extensions > 0 && o.status !== 'extension' && <span style={{ color: C.faint }}>({fa(o.extensions)} بار تمدید)</span>}
    </span>
  );
};

const Title: React.FC<{ icon: React.ReactNode; children: React.ReactNode; page?: { page: number; pages: number } }> = ({ icon, children, page }) => (
  <div className="flex items-center gap-[1vw] mb-[1.6vw]">
    <span style={{ color: C.accent }}>{icon}</span>
    <h2 className="text-[2.6vw] font-black">{children}</h2>
    {page && page.pages > 1 && (
      <span className="mr-auto flex gap-[0.5vw]" aria-label={`صفحهٔ ${fa(page.page + 1)} از ${fa(page.pages)}`}>
        {Array.from({ length: page.pages }, (_, i) => (
          <span key={i} className="w-[0.9vw] h-[0.9vw] rounded-full" style={{ background: i === page.page ? C.accent : C.line }} />
        ))}
      </span>
    )}
  </div>
);

const Empty: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="text-[2.2vw] font-bold py-[4vw] text-center" style={{ color: C.faint }}>
    {children}
  </p>
);

type Row = OwnerLine & { decision: string; source?: string };

/** One page of a table of actions. */
const ActionsTable: React.FC<{ rows: Row[]; showOwners: boolean; withSource?: boolean }> = ({ rows, showOwners, withSource }) => (
  <div className="rounded-[1.2vw] overflow-hidden" style={{ border: `1px solid ${C.line}` }}>
    <div className="grid gap-[1.5vw] px-[1.6vw] py-[0.9vw] text-[1.4vw] font-bold" style={{ gridTemplateColumns: cols(showOwners, withSource), background: C.panel, color: C.faint }}>
      {withSource && <span>جلسه</span>}
      <span>مصوبه</span>
      {showOwners && <span>مسئول</span>}
      <span>موعد</span>
    </div>
    {rows.map((r) => (
      <div
        key={r.id}
        className="grid gap-[1.5vw] px-[1.6vw] py-[1.1vw] text-[1.8vw] items-start"
        style={{ gridTemplateColumns: cols(showOwners, withSource), borderTop: `1px solid ${C.line}`, background: r.lateDays > 0 ? 'rgba(225,29,72,0.12)' : undefined }}
      >
        {withSource && <span className="text-[1.5vw] tabular-nums" style={{ color: C.soft }}>{r.source}</span>}
        <span className="font-bold leading-snug line-clamp-2">{r.decision}</span>
        {showOwners && <span style={{ color: C.soft }} className="line-clamp-2">{r.label || '—'}</span>}
        <span className="text-[1.6vw]">
          <Due o={r} />
        </span>
      </div>
    ))}
  </div>
);
const cols = (owners: boolean, source?: boolean) => [source ? '13vw' : '', 'minmax(0,1fr)', owners ? '20vw' : '', '19vw'].filter(Boolean).join(' ');

/** «دستور جلسه»: the topics, the one being discussed lit; the agenda text beside them. */
const AgendaScene: React.FC<{ a: MeetingScreenAnswer }> = ({ a }) => {
  const actions = a.items.flatMap((i) => i.decisions.filter((d) => d.followUp)).length;
  const late = a.followUps.filter((f) => f.lateDays > 0).length;
  const topics = a.items.filter((i) => i.title || i.decisions.length > 0);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_28vw] gap-[2.4vw] h-full">
      <div className="min-h-0 overflow-hidden">
        <Title icon={<ListChecks className="w-[2.6vw] h-[2.6vw]" />}>دستور جلسه</Title>
        {topics.length === 0 && !a.meeting.agenda && <Empty>دستور جلسه هنوز نوشته نشده است.</Empty>}
        {topics.length === 0 && a.meeting.agenda && <p className="text-[2.2vw] leading-relaxed whitespace-pre-line">{a.meeting.agenda}</p>}
        <ol className="space-y-[1vw]">
          {topics.map((item) => {
            const now = item.id === a.screen.itemId;
            return (
              <li
                key={item.id}
                className="flex items-center gap-[1.4vw] rounded-[1.2vw] px-[1.6vw] py-[1.1vw] transition-colors"
                style={{ background: now ? C.accent : C.panel, boxShadow: now ? '0 0 0 0.3vw rgba(225,29,72,0.35)' : undefined }}
              >
                <span className="w-[3.4vw] h-[3.4vw] shrink-0 rounded-full grid place-items-center text-[1.8vw] font-black" style={{ background: now ? 'rgba(0,0,0,0.25)' : C.line }}>
                  {fa(item.no)}
                </span>
                <span className="text-[2.3vw] font-bold leading-snug flex-1 min-w-0 line-clamp-2">{item.title || `بند ${fa(item.no)}`}</span>
                {now && <span className="text-[1.4vw] font-black shrink-0">در حال بحث</span>}
              </li>
            );
          })}
        </ol>
      </div>
      <aside className="space-y-[1.4vw] min-h-0 overflow-hidden">
        {topics.length > 0 && a.meeting.agenda && (
          <div className="rounded-[1.2vw] p-[1.6vw]" style={{ background: C.panel }}>
            <p className="text-[1.4vw] font-bold mb-[0.6vw]" style={{ color: C.faint }}>توضیح دستور جلسه</p>
            <p className="text-[1.7vw] leading-relaxed whitespace-pre-line line-clamp-6">{a.meeting.agenda}</p>
          </div>
        )}
        <Stat label="اقدام‌های این جلسه" value={actions} />
        {a.settings.followUp !== 'none' && <Stat label="پیگیری‌های باز از قبل" value={a.followUps.length} sub={late ? `${fa(late)} مورد دیرکرد` : undefined} />}
        {a.attendees.length > 0 && (
          <div className="rounded-[1.2vw] p-[1.6vw]" style={{ background: C.panel }}>
            <p className="text-[1.4vw] font-bold mb-[0.6vw]" style={{ color: C.faint }}>حاضران</p>
            <p className="text-[1.5vw] leading-relaxed line-clamp-4">
              {a.attendees
                .filter((p) => p.attendance === 'present')
                .map((p) => p.name)
                .join('، ')}
            </p>
          </div>
        )}
      </aside>
    </div>
  );
};

const Stat: React.FC<{ label: string; value: number; sub?: string }> = ({ label, value, sub }) => (
  <div className="rounded-[1.2vw] p-[1.6vw] flex items-center gap-[1.4vw]" style={{ background: C.panel }}>
    <span className="text-[4vw] font-black tabular-nums leading-none">{fa(value)}</span>
    <span>
      <span className="block text-[1.6vw] font-bold">{label}</span>
      {sub && <span className="block text-[1.4vw] font-bold" style={{ color: C.late }}>{sub}</span>}
    </span>
  </div>
);

/** «موضوع در حال بحث»: one topic, large, with what was decided so far. */
const TopicScene: React.FC<{ a: MeetingScreenAnswer }> = ({ a }) => {
  const item = a.items.find((i) => i.id === a.screen.itemId);
  if (!item) return <AgendaScene a={a} />;
  return (
    <div className="h-full flex flex-col min-h-0">
      <p className="text-[1.8vw] font-bold" style={{ color: C.accent }}>
        موضوع {fa(item.no)} از {fa(a.items.length)}
      </p>
      <h2 className="text-[4vw] font-black leading-tight mt-[0.6vw] mb-[1.6vw] line-clamp-2">{item.title || `بند ${fa(item.no)}`}</h2>
      {item.discussion && <p className="text-[2vw] leading-relaxed whitespace-pre-line line-clamp-4 mb-[1.6vw]" style={{ color: C.soft }}>{item.discussion}</p>}
      <ol className="space-y-[1vw] min-h-0 overflow-hidden">
        {item.decisions.map((d, i) => (
          <li key={d.id} className="rounded-[1.2vw] px-[1.6vw] py-[1.1vw]" style={{ background: C.panel }}>
            <p className="text-[2.1vw] font-bold leading-snug line-clamp-2">
              <span style={{ color: C.faint }}>{fa(i + 1)}. </span>
              {d.text}
            </p>
            {d.owners.length > 0 && (
              <div className="flex flex-wrap gap-x-[2.4vw] gap-y-[0.4vw] mt-[0.5vw] text-[1.6vw]" style={{ color: C.soft }}>
                {d.owners.map((o) => (
                  <span key={o.id} className="inline-flex items-center gap-[0.6vw]">
                    {a.settings.showOwners && o.label && (
                      <>
                        <UserRound className="w-[1.6vw] h-[1.6vw]" /> {o.label} ·
                      </>
                    )}
                    <Due o={o} />
                  </span>
                ))}
              </div>
            )}
          </li>
        ))}
        {item.decisions.length === 0 && <Empty>برای این موضوع هنوز مصوبه‌ای ثبت نشده است.</Empty>}
      </ol>
    </div>
  );
};

const actionRows = (a: MeetingScreenAnswer): Row[] =>
  a.items.flatMap((i) => i.decisions.filter((d) => d.followUp).flatMap((d) => (d.owners.length ? d.owners.map((o) => ({ ...o, decision: d.text })) : [{ id: d.id, label: '', dueDate: null, status: 'open', extensions: 0, lateDays: 0, decision: d.text }])));
const followRows = (a: MeetingScreenAnswer): Row[] =>
  a.followUps.map((f) => ({ ...f, source: `${fa(f.meeting.number)}${f.meeting.date ? ` · ${fa(f.meeting.date.slice(5))}` : ''}` }));

const pageOf = <T,>(rows: T[], perPage: number, page: number) => rows.slice(page * perPage, page * perPage + perPage);

/** «۱۰:۴۵» in Tehran, whatever the TV's own time zone is (older TV browsers may not know the zone). */
function clockText(at: number) {
  try {
    return fa(new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Tehran' }));
  } catch {
    const d = new Date(at);
    return fa(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
  }
}

/** Which scene «خودکار» shows now, and how long it has shown it. */
function autoScene(a: MeetingScreenAnswer, elapsed: number): { scene: Exclude<MeetingScreenScene, 'auto' | 'topic'>; elapsed: number } {
  const rotate = a.settings.rotateSeconds;
  const per = a.settings.rowsPerPage;
  const pages = (n: number) => Math.max(1, Math.ceil(n / per));
  const plan: { scene: 'agenda' | 'actions' | 'followup'; sec: number }[] = [{ scene: 'agenda', sec: rotate }];
  const acts = actionRows(a).length;
  if (acts) plan.push({ scene: 'actions', sec: rotate * pages(acts) });
  if (a.followUps.length) plan.push({ scene: 'followup', sec: rotate * pages(a.followUps.length) });
  const total = plan.reduce((s, p) => s + p.sec, 0);
  let t = elapsed % total;
  for (const p of plan) {
    if (t < p.sec) return { scene: p.scene, elapsed: t };
    t -= p.sec;
  }
  return { scene: 'agenda', elapsed: 0 };
}

export const MeetingScreen: React.FC<{ answer: MeetingScreenAnswer; offset: number }> = ({ answer: a, offset }) => {
  const now = useSeconds();
  // The pages and «خودکار» start over whenever the remote changes the screen.
  const since = useRef({ version: a.screen.version, at: Date.now() });
  if (since.current.version !== a.screen.version) since.current = { version: a.screen.version, at: Date.now() };
  const elapsed = Math.max(0, Math.floor((now - since.current.at) / 1000));

  useEffect(() => {
    document.title = `صفحهٔ بزرگ جلسه · ${a.meeting.title}`;
  }, [a.meeting.title]);

  let scene: MeetingScreenScene = a.screen.scene;
  let sceneElapsed = elapsed;
  if (scene === 'auto') ({ scene, elapsed: sceneElapsed } = autoScene(a, elapsed));
  const per = a.settings.rowsPerPage;
  const clock = clockText(now + offset);
  const m = a.meeting;
  const meta = [m.location, m.place].filter(Boolean).join(' · ');
  const when = [m.date ? fa(m.date) : '', m.startTime ? `ساعت ${fa(m.startTime)}${m.endTime ? ` تا ${fa(m.endTime)}` : ''}` : ''].filter(Boolean).join(' · ');

  let body: React.ReactNode;
  if (scene === 'topic') body = <TopicScene a={a} />;
  else if (scene === 'actions') {
    const rows = actionRows(a);
    const page = screenPage(rows.length, per, sceneElapsed, a.settings.rotateSeconds);
    body = (
      <>
        <Title icon={<ListChecks className="w-[2.6vw] h-[2.6vw]" />} page={page}>
          اقدام‌های این جلسه
        </Title>
        {rows.length ? <ActionsTable rows={pageOf(rows, per, page.page)} showOwners={a.settings.showOwners} /> : <Empty>هنوز مصوبه‌ای که پیگیری بخواهد ثبت نشده است.</Empty>}
      </>
    );
  } else if (scene === 'followup') {
    const rows = followRows(a);
    const page = screenPage(rows.length, per, sceneElapsed, a.settings.rotateSeconds);
    body = (
      <>
        <Title icon={<RefreshCcw className="w-[2.6vw] h-[2.6vw]" />} page={page}>
          {a.settings.followUp === 'attendees' ? 'اقدام‌های بازِ حاضران' : 'پیگیری جلسه‌های قبل'}
        </Title>
        {a.settings.followUp === 'none' ? (
          <Empty>نمایش پیگیری‌های قبلی در تنظیمات خاموش است.</Empty>
        ) : rows.length ? (
          <ActionsTable rows={pageOf(rows, per, page.page)} showOwners={a.settings.showOwners} withSource />
        ) : (
          <Empty>اقدام بازی از جلسه‌های قبل نمانده است.</Empty>
        )}
      </>
    );
  } else body = <AgendaScene a={a} />;

  return (
    <div className="fixed inset-0 text-white flex flex-col select-none overflow-hidden" style={{ background: C.bg }} dir="rtl">
      <header className="shrink-0 flex items-center gap-[2vw] px-[3vw] py-[1.6vw]" style={{ borderBottom: `1px solid ${C.line}` }}>
        <span className="rounded-[0.8vw] px-[1.2vw] py-[0.5vw] text-[1.6vw] font-black tabular-nums" style={{ background: C.accent }}>
          {meetingKindLabel(m.kind)} {fa(m.number)}
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-[2.8vw] font-black leading-tight truncate">{m.title}</h1>
          <p className="text-[1.5vw] flex flex-wrap gap-x-[1.6vw]" style={{ color: C.soft }}>
            {when && (
              <span className="inline-flex items-center gap-[0.5vw]">
                <CalendarClock className="w-[1.5vw] h-[1.5vw]" /> {when}
              </span>
            )}
            {meta && (
              <span className="inline-flex items-center gap-[0.5vw]">
                <MapPin className="w-[1.5vw] h-[1.5vw]" /> {meta}
              </span>
            )}
            {m.kind === 'external' ? m.party && <span>با {m.party}</span> : m.hostDepartment && <span>میزبان: {m.hostDepartment}</span>}
          </p>
        </div>
        <span className="inline-flex items-center gap-[0.6vw] text-[3vw] font-black tabular-nums" aria-label="ساعت">
          <Clock3 className="w-[2.4vw] h-[2.4vw]" style={{ color: C.faint }} />
          {clock}
        </span>
      </header>
      <main className="flex-1 min-h-0 px-[3vw] py-[2vw] overflow-hidden">{body}</main>
      <footer className="shrink-0 flex items-center gap-[2vw] px-[3vw] py-[1vw] text-[1.4vw]" style={{ borderTop: `1px solid ${C.line}`, color: C.faint }}>
        {m.secretary && <span>دبیر: {m.secretary}</span>}
        {m.chair && <span>رئیس جلسه: {m.chair}</span>}
        <span className="mr-auto">صفحهٔ بزرگ جلسه · پرتال سازمانی رویا</span>
      </footer>
    </div>
  );
};
