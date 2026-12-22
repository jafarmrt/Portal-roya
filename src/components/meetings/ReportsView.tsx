import React, { useState } from 'react';
import { BarChart3, Bell, FileSpreadsheet } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { api } from '../../lib/api';
import { toPersianDigits } from '../../lib/jalali';
import { MEETING_KINDS, type ActionStats } from '../../../shared/meetings';
import { EmptyState, SkeletonRows } from '../common/Placeholder';
import { JalaliDateInput } from '../common/JalaliDateInput';
import { secondaryButtonClass } from '../common/Modal';
import { Tabs, card, meetingNo, pill } from './parts';
import { useMeetingsLive } from './meetingsStore';

interface ReportGroup {
  key: string;
  name: string;
  department?: string;
  personId?: string | null;
  stats: ActionStats;
}

interface LateAction {
  id: string;
  decision: string;
  owner: string;
  responder: string;
  unit: string;
  dueDate: string;
  lateDays: number;
  extensions: number;
  meeting: { id: string; number: string; title: string };
}

interface MeetingsReport {
  totals: ActionStats;
  units: ReportGroup[];
  people: ReportGroup[];
  late: LateAction[];
  meetings: number;
  locations: string[];
  reach: { manage: boolean; keeps: boolean; team: number; units: string[] };
  today: string;
  dueSoonDays: number;
}

interface Filters {
  kind: string;
  location: string;
  from: string;
  to: string;
  includeArchived: boolean;
}

const NONE: Filters = { kind: '', location: '', from: '', to: '', includeArchived: false };
const fa = (n: number | null | undefined) => (n === null || n === undefined ? '—' : toPersianDigits(n));
const percent = (n: number | null) => (n === null ? '—' : `${toPersianDigits(n)}٪`);

const Tile: React.FC<{ label: string; value: string; tone?: string; hint?: string }> = ({ label, value, tone = 'text-ink', hint }) => (
  <div className={`${card} p-3`}>
    <p className="text-xs text-muted">{label}</p>
    <p className={`text-2xl font-black mt-1 ${tone}`}>{value}</p>
    {hint && <p className="text-[11px] text-faint mt-0.5">{hint}</p>}
  </div>
);

/** One row of the table: the counts of a unit or a person, the late ones red. */
const GroupTable: React.FC<{ groups: ReportGroup[]; first: string; showUnit?: boolean }> = ({ groups, first, showUnit }) => (
  <div className={`${card} overflow-x-auto`}>
    <table className="w-full text-xs">
      <thead className="bg-stone-50 text-muted">
        <tr>
          <th className="text-right font-bold p-2">{first}</th>
          {showUnit && <th className="text-right font-bold p-2">واحد</th>}
          <th className="font-bold p-2">کل</th>
          <th className="font-bold p-2">باز</th>
          <th className="font-bold p-2">عقب‌افتاده</th>
          <th className="font-bold p-2">میانگین تأخیر (روز)</th>
          <th className="font-bold p-2">انجام‌شده</th>
          <th className="font-bold p-2">به‌موقع</th>
          <th className="font-bold p-2">به‌موقع با موعد اول</th>
          <th className="font-bold p-2">تمدیدشده</th>
        </tr>
      </thead>
      <tbody>
        {groups.map((g) => (
          <tr key={g.key} className="border-t border-line">
            <td className="p-2 font-bold text-ink">{g.name}</td>
            {showUnit && <td className="p-2 text-muted">{g.department || '—'}</td>}
            <td className="p-2 text-center">{fa(g.stats.total)}</td>
            <td className="p-2 text-center">{fa(g.stats.open)}</td>
            <td className={`p-2 text-center font-bold ${g.stats.late ? 'text-red-700' : 'text-faint'}`}>{fa(g.stats.late)}</td>
            <td className="p-2 text-center">{fa(g.stats.avgLateDays)}</td>
            <td className="p-2 text-center">{fa(g.stats.done)}</td>
            <td className="p-2 text-center">{percent(g.stats.onTimePercent)}</td>
            <td className="p-2 text-center">{fa(g.stats.onTimeOriginal)}</td>
            <td className="p-2 text-center">{g.stats.extended ? `${fa(g.stats.extended)} (${fa(g.stats.extensions)} بار)` : '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

/**
 * «گزارش‌ها»: the actions of the meetings the viewer keeps, of the people they manage and of the units they head,
 * by unit and by person; the late ones; the Excel file; and what this week's digest says to them.
 */
export const ReportsView: React.FC<{ onOpenMeeting: (id: string) => void }> = ({ onOpenMeeting }) => {
  const { appSettings } = usePortal();
  const [filters, setFilters] = useState<Filters>(NONE);
  const [by, setBy] = useState<'units' | 'people'>('units');
  const [split, setSplit] = useState(false);
  const [digest, setDigest] = useState<{ note: { title: string; message: string } | null } | null>(null);
  const params = new URLSearchParams(Object.entries(filters).filter(([, v]) => v).map(([k, v]) => [k, String(v)]));
  const query = params.toString();
  const { data, error } = useMeetingsLive(true, () => api.get<MeetingsReport>(`/api/meetings/reports?${query}`), query);
  const exportParams = new URLSearchParams(params);
  if (split) exportParams.set('splitByLocation', 'true');
  const select = 'p-2 border border-line-strong rounded-xl bg-white text-xs';
  const locations = [...new Set([...(appSettings?.locations ?? []), ...(data?.locations ?? [])])];
  const t = data?.totals;
  return (
    <div className="space-y-4">
      <div className={`${card} p-3 flex flex-wrap items-center gap-2`}>
        <select className={select} value={filters.kind} onChange={(e) => setFilters({ ...filters, kind: e.target.value })} aria-label="نوع جلسه">
          <option value="">داخلی و خارجی</option>
          {MEETING_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
        </select>
        {locations.length > 0 && (
          <select className={select} value={filters.location} onChange={(e) => setFilters({ ...filters, location: e.target.value })} aria-label="شعبه">
            <option value="">همهٔ شعبه‌ها</option>
            {locations.map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
        )}
        <div className="flex items-center gap-1 text-xs text-muted">
          جلسه‌های از <div className="w-32"><JalaliDateInput value={filters.from} onChange={(v) => setFilters({ ...filters, from: v })} placeholder="تاریخ" /></div>
          تا <div className="w-32"><JalaliDateInput value={filters.to} onChange={(v) => setFilters({ ...filters, to: v })} placeholder="تاریخ" /></div>
        </div>
        <label className="flex items-center gap-1.5 text-xs font-bold text-ink-soft cursor-pointer">
          <input type="checkbox" className="accent-red-700" checked={filters.includeArchived} onChange={(e) => setFilters({ ...filters, includeArchived: e.target.checked })} />
          سوابق بایگانی‌شدهٔ اکسل هم
        </label>
        <span className="flex-1" />
        <label className="flex items-center gap-1.5 text-xs text-ink-soft cursor-pointer">
          <input type="checkbox" className="accent-red-700" checked={split} onChange={(e) => setSplit(e.target.checked)} />
          هر شعبه در یک برگه
        </label>
        <a className={secondaryButtonClass} href={`/api/meetings/export.xlsx?${exportParams.toString()}`} download>
          <FileSpreadsheet className="w-4 h-4" /> خروجی اکسل
        </a>
      </div>

      {error && <p className="text-sm text-danger-700">گزارش بار نشد.</p>}
      {!data && !error && <SkeletonRows rows={5} tall />}
      {data && t && t.total === 0 && (
        <EmptyState
          icon={<BarChart3 />}
          title="اقدامی برای گزارش نیست"
          hint="گزارش، اقدام‌های جلسه‌هایی را که دبیر یا رئیسشان هستید، و اقدام‌های همکارانی را که مدیرشان هستید نشان می‌دهد."
        />
      )}
      {data && t && t.total > 0 && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <Tile label="اقدام باز" value={fa(t.open)} hint={`از ${fa(t.total)} اقدام در ${fa(data.meetings)} جلسه`} />
            <Tile label="عقب‌افتاده" value={fa(t.late)} tone={t.late ? 'text-red-700' : 'text-ink'} hint={t.avgLateDays !== null ? `به‌طور میانگین ${fa(t.avgLateDays)} روز` : undefined} />
            <Tile label="موعد نزدیک" value={fa(t.dueSoon)} tone={t.dueSoon ? 'text-amber-800' : 'text-ink'} hint={`تا ${fa(data.dueSoonDays)} روز آینده`} />
            <Tile label="انجام‌شده" value={fa(t.done)} hint={t.doneLate ? `${fa(t.doneLate)} با تأخیر` : undefined} />
            <Tile label="انجام به‌موقع" value={percent(t.onTimePercent)} tone="text-emerald-800" hint={t.done ? `${fa(t.onTimeOriginal)} با همان موعد اول` : undefined} />
            <Tile label="تمدیدشده" value={fa(t.extended)} hint={t.extensions ? `روی هم ${fa(t.extensions)} تمدید` : undefined} />
          </div>

          <Tabs
            tabs={[
              { id: 'units' as const, label: 'به تفکیک واحد' },
              { id: 'people' as const, label: 'به تفکیک فرد' },
            ]}
            value={by}
            onChange={setBy}
            label="گزارش به تفکیک"
          />
          {by === 'units' ? <GroupTable groups={data.units} first="واحد" /> : <GroupTable groups={data.people} first="مسئول" showUnit />}

          {data.late.length > 0 && (
            <div className={`${card} p-3 space-y-2`}>
              <h3 className="text-sm font-black text-ink">اقدام‌های عقب‌افتاده</h3>
              <ul className="divide-y divide-line">
                {data.late.map((a) => (
                  <li key={a.id} className="py-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                    <span className={`${pill} bg-red-100 text-red-800`}>{fa(a.lateDays)} روز</span>
                    <span className="font-bold text-ink flex-1 min-w-48">{a.decision}</span>
                    <span className="text-ink-soft">{a.responder}{a.unit ? ` · ${a.unit}` : ''}</span>
                    <span className="text-muted">موعد {toPersianDigits(a.dueDate)}{a.extensions ? ` · ${fa(a.extensions)} تمدید` : ''}</span>
                    <button type="button" className="text-red-700 font-bold hover:underline" onClick={() => onOpenMeeting(a.meeting.id)}>
                      جلسهٔ {meetingNo(a.meeting.number)}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      <div className={`${card} p-3 space-y-2`}>
        <div className="flex flex-wrap items-center gap-2">
          <Bell className="w-4 h-4 text-muted" />
          <span className="text-xs text-ink-soft flex-1">هر هفته خلاصهٔ اقدام‌های باز و عقب‌افتاده برای دبیران، مدیران و مسئول صورت‌جلسات فرستاده می‌شود.</span>
          <button type="button" className="text-xs font-bold text-red-700 hover:underline" onClick={() => api.get<{ note: { title: string; message: string } | null }>('/api/meetings/digest/preview').then(setDigest).catch(() => setDigest({ note: null }))}>
            خلاصهٔ این هفتهٔ من را نشان بده
          </button>
        </div>
        {digest && (digest.note ? <p className="text-xs text-ink whitespace-pre-line bg-stone-50 rounded-xl p-3">{digest.note.message}</p> : <p className="text-xs text-muted">این هفته خلاصه‌ای برای شما نیست.</p>)}
      </div>
    </div>
  );
};
