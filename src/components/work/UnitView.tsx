import React, { useEffect, useState } from 'react';
import { CheckCircle2, Lock } from 'lucide-react';
import { UNIT_PARTS, type UnitPart, type UnitRow, type UnitWork } from '../../../shared/inbox';
import { LIVE_EVENT, usePortal } from '../../context/PortalContext';
import { api, errorMessage } from '../../lib/api';
import { toPersianDigits } from '../../lib/jalali';
import { SkeletonRows } from '../common/Placeholder';
import { DuePill, RowFrame } from './InboxRow';
import { TONES } from './tones';

/** Rows of a part before «همه». */
const SHOWN = 6;
const EMPTY: Record<UnitPart, string> = {
  away: 'امروز کسی از این واحد در مأموریت نیست.',
  requests: 'درخواست بازی از این واحد نیست.',
  tasks: 'کار ارجاعی بازی نزد همکاران این واحد نیست.',
  actions: 'مصوبهٔ بازی نزد همکاران این واحد نیست.',
  training: 'دوره‌ای در ۳۰ روز آینده ثبت نشده است.',
};
/** The parts whose live signal changes this view. */
const PARTS = new Set(['tasks', 'meetings', 'hr', 'trainings', 'employees', 'org', 'department_pages']);

const chip = (on: boolean) =>
  `shrink-0 px-3 min-h-9 rounded-xl text-xs font-bold border transition-colors ${on ? 'bg-ink text-white border-ink' : 'bg-white text-ink-soft border-line hover:border-line-strong'}`;

const Part: React.FC<{ id: UnitPart; label: string; rows: UnitRow[] }> = ({ id, label, rows }) => {
  const [all, setAll] = useState(false);
  const late = rows.filter((r) => r.tone === 'late').length;
  return (
    <section aria-labelledby={`unit-${id}`} className="space-y-2">
      <h2 id={`unit-${id}`} className="text-xs font-black text-muted">
        {label} <span className="font-bold">({toPersianDigits(rows.length)})</span>
        {late > 0 && id !== 'training' && <span className="font-bold text-danger-700"> · {toPersianDigits(late)} مورد نیازمند پیگیری</span>}
      </h2>
      <ul className="space-y-2">
        {(all ? rows : rows.slice(0, SHOWN)).map((r) => (
          <RowFrame key={r.key} item={r} about={r.who} pill={id === 'away' ? null : <DuePill due={r.due} since={r.since} />}>
            <span className={`px-2.5 py-1 rounded-lg text-xs font-bold ${TONES[r.tone]}`}>{r.status}</span>
          </RowFrame>
        ))}
      </ul>
      {rows.length > SHOWN && (
        <button type="button" onClick={() => setAll((a) => !a)} className="tap-area text-xs font-bold text-brand hover:underline">
          {all ? 'نمایش کمتر' : `همهٔ ${toPersianDigits(rows.length)} مورد`}
        </button>
      )}
    </section>
  );
};

/** «واحد من»: how the work of a unit stands, for its head or deputy. Nothing is changed from here. */
export const UnitView: React.FC<{ units: string[]; asked: string }> = ({ units, asked }) => {
  const { setActiveTab } = usePortal();
  const unit = units.includes(asked) ? asked : units[0];
  const [work, setWork] = useState<UnitWork | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    let timer = 0;
    const read = () =>
      api
        .get<UnitWork>(`/api/inbox/unit?unit=${encodeURIComponent(unit)}`)
        .then((w) => !gone && (setWork(w), setError(null)))
        .catch((err) => !gone && setError(errorMessage(err)));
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

  const shown = work?.unit === unit ? work : null;
  const parts = UNIT_PARTS.filter((p) => shown?.parts[p.id]);
  const filled = parts.filter((p) => shown!.parts[p.id]!.length > 0);
  const empty = parts.filter((p) => shown!.parts[p.id]!.length === 0);
  return (
    <div className="space-y-5">
      {units.length > 1 && (
        <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-1 px-1" role="group" aria-label="انتخاب واحد">
          {units.map((u) => (
            <button key={u} type="button" aria-pressed={u === unit} onClick={() => setActiveTab('work', `unit:${u}`)} className={chip(u === unit)}>
              {u}
            </button>
          ))}
        </div>
      )}
      <p className="flex items-start gap-2 text-xs text-muted leading-relaxed">
        <Lock className="w-3.5 h-3.5 mt-0.5 shrink-0" />
        <span>
          {units.length === 1 && <b className="text-ink-soft">{unit}. </b>}
          {shown && `${toPersianDigits(shown.people)} همکار. `}
          این‌جا فقط وضعیت کارهاست. یادداشت‌های شخصی و حال‌وهوای همکاران به هیچ مدیری نشان داده نمی‌شود، و مرخصی در سامانهٔ حضور و غیاب است.
        </span>
      </p>
      {error ? (
        <p role="alert" className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
          {error}
        </p>
      ) : !shown ? (
        <SkeletonRows rows={4} tall />
      ) : (
        <>
          {filled.map((p) => (
            <Part key={p.id} id={p.id} label={p.label} rows={shown.parts[p.id]!} />
          ))}
          {/* Parts with nothing in them take one line together. */}
          {empty.length > 0 && (
            <ul className="p-4 bg-white border border-line rounded-2xl space-y-1.5">
              {empty.map((p) => (
                <li key={p.id} className="flex items-center gap-2 text-xs text-muted">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> {EMPTY[p.id]}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
};
