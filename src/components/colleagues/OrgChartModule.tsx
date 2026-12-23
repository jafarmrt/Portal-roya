import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, ChevronDown, ChevronLeft, ChevronUp, Network, Phone, Plus, Search, TriangleAlert, UserRound } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { api } from '../../lib/api';
import { toPersianDigits } from '../../lib/jalali';
import type { UserProfile } from '../../types';
import { placeText, unitHeads } from '../../../shared/profile';
import {
  branchTitle,
  buildOrg,
  EMPTY_ORG_CHART,
  type Org,
  type OrgChartData,
  type OrgVacancy,
  searchPeople,
  seats,
  unitsLedBy,
  vacanciesIn,
} from '../../../shared/orgChart';
import { Avatar } from '../common/Avatar';

type O = Org<UserProfile>;
const fa = (n: number) => toPersianDigits(n);
const name = (p: UserProfile) => `${p.firstName} ${p.lastName}`;

/** A colour for each branch under the top, so a unit is recognisable wherever it shows. */
const TONES = [
  { dot: 'bg-sky-500', text: 'text-sky-800', soft: 'bg-sky-100' },
  { dot: 'bg-teal-500', text: 'text-teal-800', soft: 'bg-teal-100' },
  { dot: 'bg-amber-500', text: 'text-amber-800', soft: 'bg-amber-100' },
  { dot: 'bg-violet-500', text: 'text-violet-800', soft: 'bg-violet-100' },
  { dot: 'bg-emerald-500', text: 'text-emerald-800', soft: 'bg-emerald-100' },
];

interface Ctx {
  org: O;
  data: OrgChartData;
  heads: ReadonlyMap<string, string>;
  open: (id: string) => void;
}

/** «مدیر», «معاون» or «سرپرست», from what the person leads. */
function roleBadge(p: UserProfile, { org, data, heads }: Ctx) {
  if (data.leaderIds.includes(p.id) && !org.managerOf.get(p.id)) return null;
  if (data.deputies.some((d) => d.personId === p.id)) return 'معاون';
  if ([...heads.values()].includes(p.id)) return 'مدیر';
  return org.reportsOf(p.id).length ? 'سرپرست' : null;
}

const Badge: React.FC<{ label: string | null }> = ({ label }) =>
  label ? (
    <span className={`shrink-0 text-[11px] font-bold rounded-md px-1.5 py-0.5 ${label === 'سرپرست' ? 'bg-surface text-ink' : 'bg-red-100 text-red-800'}`}>{label}</span>
  ) : null;

/** One colleague as a clickable row card; opens them in the centre of the chart. */
const PersonCard: React.FC<{ p: UserProfile; ctx: Ctx; size?: 'md' | 'sm'; quiet?: boolean }> = ({ p, ctx, size = 'md', quiet }) => {
  const under = ctx.org.sizeOf(p.id);
  return (
    <button
      onClick={() => ctx.open(p.id)}
      className={`w-full flex items-center gap-2.5 p-2.5 rounded-2xl text-right transition-colors ${quiet ? 'bg-page hover:bg-surface' : 'bg-white border border-line hover:border-red-600'}`}
    >
      <Avatar src={p.avatar} firstName={p.firstName} lastName={p.lastName} className={`${size === 'md' ? 'w-10 h-10' : 'w-9 h-9'} rounded-xl text-xs shrink-0`} />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-bold text-ink truncate">{name(p)}</span>
        <span className="block text-xs text-muted truncate">{p.position || placeText(p)}</span>
      </span>
      {under > 0 ? <span className="shrink-0 text-[11px] text-muted">{fa(under)} نفر</span> : <Badge label={roleBadge(p, ctx)} />}
    </button>
  );
};

const VacancyCard: React.FC<{ v: OrgVacancy; showUnit?: boolean }> = ({ v, showUnit }) => (
  <div className="flex items-center gap-2.5 p-2.5 rounded-2xl border-[1.5px] border-dashed border-red-500 bg-white">
    <span className="w-9 h-9 shrink-0 rounded-xl border-[1.5px] border-dashed border-red-500 text-red-700 flex items-center justify-center">
      <Plus className="w-4 h-4" />
    </span>
    <span className="min-w-0">
      <span className="block text-sm font-bold text-red-800 truncate">{v.jobTitle}</span>
      <span className="block text-xs text-muted">
        در حال جذب{v.open > 1 && ` · ${fa(v.open)} نفر`}
        {showUnit && ` · ${v.department}`}
      </span>
    </span>
  </div>
);

/** Shows the first few, with a button for the rest. */
function useFew<T>(items: T[], few: number) {
  const [all, setAll] = useState(false);
  return { shown: all ? items : items.slice(0, few), more: all ? 0 : Math.max(0, items.length - few), toggle: () => setAll((a) => !a), all };
}

/** A column of the open branch: a manager and the people under them. */
const TeamColumn: React.FC<{ title: string; lead: UserProfile | null; members: UserProfile[]; vacancies: OrgVacancy[]; ctx: Ctx }> = ({
  title,
  lead,
  members,
  vacancies,
  ctx,
}) => {
  const few = useFew(members, 4);
  const count = members.length + (lead ? 1 : 0);
  return (
    <div className="flex flex-col gap-2 min-w-0">
      <div className="flex items-center justify-between gap-2 text-sm font-black text-ink">
        <span className="truncate">{title}</span>
        <span className="shrink-0 text-xs font-medium text-muted">{fa(count)} نفر</span>
      </div>
      {lead && <PersonCard p={lead} ctx={ctx} />}
      {few.shown.map((m) => <PersonCard key={m.id} p={m} ctx={ctx} size="sm" />)}
      {vacancies.map((v) => <VacancyCard key={v.id} v={v} />)}
      {(few.more > 0 || few.all) && members.length > 4 && (
        <button onClick={few.toggle} className="self-start text-xs font-bold text-brand-strong hover:underline px-1">
          {few.all ? 'کمتر' : `و ${fa(few.more)} همکار دیگر`}
        </button>
      )}
    </div>
  );
};

/** The units and people of the branch under one of the top's reports. */
const BranchTray: React.FC<{ head: UserProfile; ctx: Ctx; tone: (typeof TONES)[number] }> = ({ head, ctx, tone }) => {
  const { org, data } = ctx;
  const reports = org.reportsOf(head.id);
  const leads = reports.filter((r) => org.reportsOf(r.id).length > 0);
  const direct = reports.filter((r) => org.reportsOf(r.id).length === 0);
  const units = new Set([...org.departmentsUnder(head.id), ...unitsLedBy(head.id, ctx.heads, data.deputies)]);
  const placed = new Set<string>();
  const columns = leads.map((l) => {
    const mine = vacanciesIn(data.vacancies, org.departmentsUnder(l.id)).filter((v) => !placed.has(v.id));
    mine.forEach((v) => placed.add(v.id));
    return { lead: l, vacancies: mine };
  });
  const rest = vacanciesIn(data.vacancies, units).filter((v) => !placed.has(v.id));

  return (
    <div className="w-full bg-brand-soft border border-line rounded-3xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className={`text-base font-black ${tone.text}`}>زیرمجموعهٔ {branchTitle(head, data.deputies)}</h3>
        <span className="text-xs text-muted">روی هر همکار بزنید تا جایگاهش در سازمان را ببینید</span>
      </div>
      <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))' }}>
        {columns.map(({ lead, vacancies }) => (
          <TeamColumn key={lead.id} title={lead.department || name(lead)} lead={lead} members={org.reportsOf(lead.id)} vacancies={vacancies} ctx={ctx} />
        ))}
        {(direct.length > 0 || rest.length > 0) && (
          <TeamColumn title={columns.length ? `تیم مستقیم ${name(head)}` : branchTitle(head, data.deputies)} lead={null} members={direct} vacancies={rest} ctx={ctx} />
        )}
      </div>
    </div>
  );
};

/** One report of the top, as a card in the row under it. */
const BranchCard: React.FC<{ p: UserProfile; ctx: Ctx; tone: (typeof TONES)[number]; selected: boolean; onSelect: () => void }> = ({
  p,
  ctx,
  tone,
  selected,
  onSelect,
}) => {
  const { org, data } = ctx;
  const units = new Set([...org.departmentsUnder(p.id), ...unitsLedBy(p.id, ctx.heads, data.deputies)]);
  const open = seats(vacanciesIn(data.vacancies, units));
  const subUnits = new Set(org.reportsOf(p.id).filter((r) => org.reportsOf(r.id).length).map((r) => r.department)).size;
  return (
    <button
      onClick={onSelect}
      aria-expanded={selected}
      className={`w-full text-right rounded-2xl p-3.5 flex flex-col gap-3 transition-colors ${selected ? 'bg-brand-soft border-2 border-brand' : 'bg-white border border-line hover:border-red-600'}`}
    >
      <span className="flex items-center justify-between gap-2 w-full">
        <span className="flex items-center gap-2 min-w-0">
          <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${tone.dot}`} />
          <span className={`text-sm font-black truncate ${tone.text}`}>{branchTitle(p, data.deputies)}</span>
        </span>
        {selected ? <ChevronDown className="w-4 h-4 text-muted shrink-0" /> : <ChevronLeft className="w-4 h-4 text-muted shrink-0" />}
      </span>
      <span className="flex items-center gap-2.5">
        <Avatar src={p.avatar} firstName={p.firstName} lastName={p.lastName} className="w-11 h-11 rounded-xl text-xs shrink-0" />
        <span className="min-w-0">
          <span className="block text-sm font-bold text-ink truncate">{name(p)}</span>
          <span className="block text-xs text-muted truncate">{p.position}</span>
        </span>
      </span>
      <span className="flex flex-wrap gap-1.5 text-xs">
        <span className="bg-surface rounded-full px-2.5 py-0.5 text-ink">
          {fa(org.sizeOf(p.id) + 1)} نفر{subUnits > 1 && ` · ${fa(subUnits)} واحد`}
        </span>
        {open > 0 && <span className="border border-dashed border-red-500 text-red-800 rounded-full px-2.5 py-0.5">{fa(open)} در حال جذب</span>}
      </span>
    </button>
  );
};

/** Narrowest a branch card gets before the row wraps. */
const BRANCH_MIN = 180;

/** The element's width, kept current as it resizes. */
function useWidth(ref: React.RefObject<HTMLElement | null>) {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => setWidth(el.clientWidth);
    fit();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

/** A top and its branches: the top's card, a line down to a row of branches, and the open branch below. */
const TreeOf: React.FC<{ top: UserProfile; ctx: Ctx; main: boolean }> = ({ top, ctx, main }) => {
  const { org } = ctx;
  const leads = (id: string) => org.reportsOf(id).filter((r) => org.reportsOf(r.id).length > 0);
  // A top with a single manager under it (a board's chair over the CEO) is drawn as a column down to
  // the first person with several managers under them, whose managers then make the row of branches.
  const spine = [top];
  while (spine.length < 6) {
    const next = leads(spine[spine.length - 1].id);
    if (next.length !== 1) break;
    spine.push(next[0]);
  }
  const last = spine[spine.length - 1];
  const branches = leads(last.id);
  const [selected, setSelected] = useState<string | null>(main ? (branches[0]?.id ?? null) : null);
  const n = branches.length;
  const rowRef = useRef<HTMLDivElement>(null);
  const width = useWidth(rowRef);
  // Rows as even as they can be: seven branches where five fit make rows of four and three, not five and two.
  const fit = Math.max(1, Math.min(n, width < 640 ? 1 : Math.floor((width + 16) / (BRANCH_MIN + 16))));
  const cols = Math.ceil(n / Math.ceil(n / fit));
  const rows = Array.from({ length: Math.ceil(n / cols) }, (_, r) => branches.slice(r * cols, r * cols + cols));

  return (
    <div className="bg-white border border-line rounded-3xl p-4 sm:p-8 flex flex-col items-center min-w-0">
      {spine.map((p, i) => {
        const office = org.reportsOf(p.id).filter((r) => org.reportsOf(r.id).length === 0);
        const dark = main && i === spine.length - 1;
        return (
          <React.Fragment key={p.id}>
            {i > 0 && <div className="w-0.5 h-5 bg-line" />}
            <button
              onClick={() => ctx.open(p.id)}
              className={`w-full max-w-xs flex items-center gap-3 p-4 rounded-2xl text-right ${dark ? 'bg-brand-deep text-white' : 'bg-surface text-ink hover:bg-line'}`}
            >
              <Avatar src={p.avatar} firstName={p.firstName} lastName={p.lastName} className="w-14 h-14 rounded-2xl text-base shrink-0" />
              <span className="min-w-0 flex-1">
                <span className="block text-base font-black truncate">{name(p)}</span>
                <span className={`block text-sm truncate ${dark ? 'text-on-brand-muted' : 'text-muted'}`}>{p.position || placeText(p)}</span>
              </span>
              <span className={`shrink-0 text-xs font-bold rounded-full px-2.5 py-1 ${dark ? 'bg-white/15' : 'bg-white'}`}>{fa(org.sizeOf(p.id) + 1)} نفر</span>
            </button>
            {office.length > 0 && (
              <>
                <div className="w-0.5 h-3 bg-line" />
                <div className="flex flex-wrap justify-center gap-2 max-w-3xl">
                  {office.map((o) => (
                    <button key={o.id} onClick={() => ctx.open(o.id)} className="flex items-center gap-2 bg-page hover:bg-surface rounded-full pl-3 pr-1 py-1 text-xs">
                      <Avatar src={o.avatar} firstName={o.firstName} lastName={o.lastName} className="w-7 h-7 rounded-full text-[10px]" />
                      <span className="font-bold text-ink">{name(o)}</span>
                      <span className="text-muted">{o.position}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </React.Fragment>
        );
      })}

      {n > 0 && (
        <>
          <div className="w-0.5 h-6 bg-line" />
          {/* As many branch cards in a row as the width allows: the rest wrap to more rows, never past the edge.
              The open branch's units show under the row its card is in; on a phone, one card a row. */}
          <div ref={rowRef} className="w-full min-w-0 space-y-4">
            {rows.map((row, r) => {
              const at = row.findIndex((b) => b.id === selected);
              const k = row.length;
              return (
                <div key={r} className="relative">
                  {cols > 1 && k > 1 && (
                    <div className="absolute top-0 h-0.5 bg-line" style={{ insetInlineStart: `${50 / cols}%`, insetInlineEnd: `${(100 * (cols - k)) / cols + 50 / cols}%` }} />
                  )}
                  <div className="grid gap-3 md:gap-4" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
                    {row.map((b) => {
                      const i = branches.indexOf(b);
                      return (
                        <div key={b.id} className="flex flex-col items-center min-w-0">
                          {cols > 1 && <div className="w-0.5 h-5 bg-line" />}
                          <BranchCard p={b} ctx={ctx} tone={TONES[i % TONES.length]} selected={b.id === selected} onSelect={() => setSelected(b.id === selected ? null : b.id)} />
                        </div>
                      );
                    })}
                  </div>
                  {at >= 0 && (
                    <div className="mt-3">
                      <div className="h-3 relative">
                        <div
                          className="absolute bottom-0 w-0 h-0 border-x-[10px] border-x-transparent border-b-[10px] border-b-line"
                          style={{ insetInlineStart: `calc(${((at + 0.5) * 100) / cols}% - 10px)` }}
                        />
                      </div>
                      <BranchTray key={selected} head={row[at]} ctx={ctx} tone={TONES[branches.indexOf(row[at]) % TONES.length]} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};

/** One colleague in the middle: their manager above, the people beside them and their team below. */
const FocusView: React.FC<{ person: UserProfile; ctx: Ctx }> = ({ person, ctx }) => {
  const { org, data, heads } = ctx;
  const { setActiveTab } = usePortal();
  const chain = org.chainOf(person.id).reverse();
  const managerId = org.managerOf.get(person.id);
  const manager = managerId ? org.byId.get(managerId) : undefined;
  const peers = manager ? org.reportsOf(manager.id).filter((p) => p.id !== person.id) : [];
  const reports = org.reportsOf(person.id);
  const vacancies = vacanciesIn(data.vacancies, unitsLedBy(person.id, heads, data.deputies));
  const fewPeers = useFew(peers, 6);
  const badge = roleBadge(person, ctx);
  const [before, after] = [fewPeers.shown.filter((_, i) => i % 2 === 0), fewPeers.shown.filter((_, i) => i % 2 === 1)];

  const peerColumn = (list: UserProfile[], label: boolean) => (
    <div className="flex flex-col gap-2 w-full lg:w-64 min-w-0">
      <div className="text-xs font-bold text-muted h-4">{label && peers.length > 0 && 'هم‌تیمی‌ها'}</div>
      {list.map((p) => <PersonCard key={p.id} p={p} ctx={ctx} size="sm" quiet />)}
    </div>
  );

  return (
    <div className="space-y-4">
      <nav aria-label="مسیر سازمانی" className="flex flex-wrap items-center gap-1.5 text-sm">
        {chain.map((p, i) =>
          i === chain.length - 1 ? (
            <span key={p.id} className="bg-brand-deep text-white rounded-full px-3 py-1 font-bold">{name(p)}</span>
          ) : (
            <React.Fragment key={p.id}>
              <button onClick={() => ctx.open(p.id)} className="bg-white border border-line hover:border-red-600 rounded-full px-3 py-1 text-ink">
                {name(p)}
                {p.position && <span className="text-muted"> · {p.position}</span>}
              </button>
              <ChevronLeft className="w-4 h-4 text-faint" />
            </React.Fragment>
          ),
        )}
      </nav>

      <div className="bg-white border border-line rounded-3xl p-4 sm:p-8 flex flex-col items-center">
        {manager && (
          <>
            <div className="text-xs font-bold text-muted mb-2">مدیر</div>
            <button onClick={() => ctx.open(manager.id)} className="w-full max-w-xs flex items-center gap-3 p-3 bg-white border border-line hover:border-red-600 rounded-2xl text-right">
              <Avatar src={manager.avatar} firstName={manager.firstName} lastName={manager.lastName} className="w-11 h-11 rounded-xl text-xs shrink-0" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-bold text-ink truncate">{name(manager)}</span>
                <span className="block text-xs text-muted truncate">{manager.position || placeText(manager)}</span>
              </span>
              <ChevronUp className="w-4 h-4 text-muted" />
            </button>
            <div className="w-0.5 h-8 bg-line" />
          </>
        )}

        <div className="w-full flex flex-col lg:flex-row items-center lg:items-start justify-center gap-5">
          <div className="hidden lg:flex">{peerColumn(before, true)}</div>
          <div className="w-full max-w-md bg-brand-soft border-2 border-brand rounded-3xl p-6 flex flex-col items-center gap-2.5 text-center shadow-lg">
            <Avatar src={person.avatar} firstName={person.firstName} lastName={person.lastName} className="w-24 h-24 rounded-3xl text-3xl" />
            <div>
              <h3 className="text-xl font-black text-ink">{name(person)}</h3>
              <p className="text-sm text-muted">{placeText(person)}</p>
            </div>
            <div className="flex flex-wrap justify-center gap-1.5 text-xs">
              {badge && <span className="bg-red-100 text-red-800 font-bold rounded-full px-2.5 py-0.5">{badge}</span>}
              {reports.length > 0 && <span className="bg-white border border-line rounded-full px-2.5 py-0.5">{fa(org.sizeOf(person.id))} نفر زیرمجموعه</span>}
              {person.location && <span className="bg-white border border-line rounded-full px-2.5 py-0.5">{person.location}</span>}
            </div>
            <div className="flex flex-wrap justify-center gap-2 mt-1">
              {person.extension && (
                <span className="flex items-center gap-1.5 h-11 px-4 rounded-xl bg-brand-deep text-white text-sm font-bold">
                  <Phone className="w-4 h-4" />
                  داخلی {toPersianDigits(person.extension)}
                </span>
              )}
              <button onClick={() => setActiveTab('colleagues', person.id)} className="flex items-center gap-1.5 h-11 px-4 rounded-xl bg-white border border-line hover:border-red-600 text-sm font-bold text-ink">
                <UserRound className="w-4 h-4" />
                پروفایل کامل
              </button>
            </div>
          </div>
          <div className="hidden lg:flex">{peerColumn(after, false)}</div>
          <div className="lg:hidden w-full">{peerColumn(fewPeers.shown, true)}</div>
        </div>
        {fewPeers.more > 0 && (
          <button onClick={fewPeers.toggle} className="mt-3 text-xs font-bold text-brand-strong hover:underline">
            و {fa(fewPeers.more)} هم‌تیمی دیگر
          </button>
        )}

        {(reports.length > 0 || vacancies.length > 0) && (
          <>
            <div className="w-0.5 h-8 bg-line" />
            <div className="text-xs font-bold text-muted mb-3">
              تیم زیر نظر {name(person)} ({fa(reports.length)} نفر)
            </div>
            <div className="w-full grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))' }}>
              {reports.map((r) => <PersonCard key={r.id} p={r} ctx={ctx} />)}
              {vacancies.map((v) => <VacancyCard key={v.id} v={v} showUnit={unitsLedBy(person.id, heads, data.deputies).size > 1} />)}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

/** Colleagues missing from the tree: no position or unit, or no manager and nobody under them. */
const Leftovers: React.FC<{ org: O; open: (id: string) => void }> = ({ org, open }) => {
  const { can, setActiveTab } = usePortal();
  const [shown, setShown] = useState(false);
  const total = org.incomplete.length + org.loose.length;
  if (!total) return null;
  const list = (title: string, people: UserProfile[]) =>
    people.length > 0 && (
      <div className="space-y-2">
        <div className="text-xs font-bold text-amber-900">{title}</div>
        <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))' }}>
          {people.map((p) => (
            <button key={p.id} onClick={() => (can('users.manage') ? setActiveTab('colleagues', p.id) : open(p.id))} className="flex items-center gap-2.5 p-2 bg-white rounded-xl text-right border border-amber-200">
              <Avatar src={p.avatar} firstName={p.firstName} lastName={p.lastName} className="w-8 h-8 rounded-lg text-[10px] shrink-0" />
              <span className="min-w-0">
                <span className="block text-sm font-bold text-ink truncate">{name(p)}</span>
                <span className="block text-xs text-muted truncate">{placeText(p)}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    );
  return (
    <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm text-amber-950">
          <TriangleAlert className="w-4 h-4 shrink-0" />
          <span>
            <b>{fa(total)} همکار</b> در چارت جایی ندارند، چون سمت، واحد یا مدیرشان ثبت نشده است.
          </span>
        </p>
        <button onClick={() => setShown((s) => !s)} aria-expanded={shown} className="text-sm font-bold text-amber-900 hover:underline">
          {shown ? 'بستن فهرست' : 'دیدن فهرست'}
        </button>
      </div>
      {shown && (
        <>
          {list('سمت یا واحد ثبت نشده', org.incomplete)}
          {list('بدون مدیر و بدون زیرمجموعه', org.loose)}
          {can('users.manage') && <p className="text-xs text-amber-900">با زدن روی هر نفر، پروفایلش باز می‌شود تا سمت، واحد یا «مدیر مستقیم» را کامل کنید.</p>}
        </>
      )}
    </div>
  );
};

const SearchBox: React.FC<{ people: UserProfile[]; open: (id: string) => void }> = ({ people, open }) => {
  const [query, setQuery] = useState('');
  const results = useMemo(() => searchPeople(people, query), [people, query]);
  const pick = (id: string) => {
    setQuery('');
    open(id);
  };
  return (
    <div className="relative w-full sm:w-80">
      <label className="flex items-center gap-2 h-11 px-3.5 bg-white border border-line focus-within:border-red-600 rounded-xl">
        <Search className="w-4 h-4 text-muted shrink-0" />
        <input
          type="search"
          aria-label="جستجوی همکار در چارت"
          placeholder="جستجوی نام، سمت یا واحد…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && results[0]) pick(results[0].id);
            if (e.key === 'Escape') setQuery('');
          }}
          className="w-full bg-transparent outline-none text-sm"
        />
      </label>
      {query.trim() && (
        <ul className="absolute z-20 top-12 inset-x-0 bg-white border border-line rounded-2xl shadow-xl p-1.5 max-h-80 overflow-y-auto">
          {results.length === 0 ? (
            <li className="p-3 text-sm text-muted">همکاری با این مشخصات پیدا نشد.</li>
          ) : (
            results.map((p) => (
              <li key={p.id}>
                <button onClick={() => pick(p.id)} className="w-full flex items-center gap-2.5 p-2 rounded-xl hover:bg-surface text-right">
                  <Avatar src={p.avatar} firstName={p.firstName} lastName={p.lastName} className="w-8 h-8 rounded-lg text-[10px] shrink-0" />
                  <span className="min-w-0">
                    <span className="block text-sm font-bold text-ink truncate">{name(p)}</span>
                    <span className="block text-xs text-muted truncate">{placeText(p)}</span>
                  </span>
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
};

export const OrgChartModule: React.FC = () => {
  const { employees, departmentPages, focusId, setActiveTab } = usePortal();
  const [data, setData] = useState<OrgChartData>(EMPTY_ORG_CHART);

  useEffect(() => {
    let live = true;
    api
      .get<OrgChartData>('/api/orgchart')
      .then((d) => live && setData(d))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  const active = useMemo(() => employees.filter((e) => e.isActive), [employees]);
  const heads = useMemo(() => unitHeads(departmentPages), [departmentPages]);
  const org = useMemo(() => buildOrg(active, heads, data.leaderIds), [active, heads, data.leaderIds]);
  const open = (id: string) => setActiveTab('orgchart', id);
  const ctx: Ctx = { org, data, heads, open };
  const focused = focusId ? org.byId.get(focusId) : undefined;
  const unitCount = new Set(active.map((e) => e.department).filter(Boolean)).size;
  const openSeats = seats(data.vacancies);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-brand-deep text-white rounded-2xl shadow-lg">
            <Network className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-xl font-black text-ink">چارت سازمانی</h2>
            <p className="text-sm text-muted">
              {fa(active.length)} همکار · {fa(unitCount)} واحد
              {openSeats > 0 && ` · ${fa(openSeats)} جایگاه در حال جذب`}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SearchBox people={active} open={open} />
          {focused && (
            <button onClick={() => setActiveTab('orgchart')} className="flex items-center gap-1.5 h-11 px-4 bg-white border border-line hover:border-red-600 rounded-xl text-sm font-bold text-ink">
              <ArrowRight className="w-4 h-4" />
              کل سازمان
            </button>
          )}
        </div>
      </div>

      {focusId && !focused && (
        <p className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950">این همکار در چارت نیست؛ شاید غیرفعال شده یا سمت و واحدش ثبت نشده باشد.</p>
      )}

      {focused ? (
        <FocusView key={focused.id} person={focused} ctx={ctx} />
      ) : !org.root ? (
        <p className="bg-white border border-line rounded-3xl text-sm text-muted text-center py-12">
          {active.length ? 'هنوز «مدیر مستقیم» کسی ثبت نشده است، پس چارتی برای کشیدن نیست.' : 'همکاری برای نمایش وجود ندارد.'}
        </p>
      ) : (
        <>
          <TreeOf top={org.root} ctx={ctx} main />
          {org.otherRoots.map((r) => <TreeOf key={r.id} top={r} ctx={ctx} main={false} />)}
        </>
      )}

      <Leftovers org={org} open={open} />

      <p className="text-xs text-faint">
        چارت از «مدیر مستقیم» هر همکار ساخته می‌شود (اگر ثبت نشده باشد، مسئول واحدش). نام معاونت‌ها از «مرکز تنظیمات» می‌آید. کسی که «مدیریت کارکنان» دارد می‌تواند مدیر مستقیم هر همکار را در ویرایش پروفایلش تغییر دهد.
      </p>
    </div>
  );
};
