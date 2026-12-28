import React, { useEffect, useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import type { Audience } from '../../../shared/audience';
import { type Clash, CLASH_LABELS, CLASHES_SHOWN } from '../../../shared/clashes';
import { usePortal } from '../../context/PortalContext';
import { api } from '../../lib/api';
import { todayJalali, toPersianDigits } from '../../lib/jalali';

interface Props {
  date: string;
  startTime?: string | null;
  endTime?: string | null;
  /** Those invited by name (a meeting), or the audience of a calendar event. */
  people?: string[];
  audience?: Audience;
  exceptMeeting?: string;
  exceptEvent?: string;
}

/**
 * «هشدار تداخل»: who among the invited is on a mission or in another meeting at that time. It asks again when the
 * time or the people change, and keeps nobody from inviting them.
 */
export const ClashNote: React.FC<Props> = ({ date, startTime, endTime, people, audience, exceptMeeting, exceptEvent }) => {
  const { featureOn } = usePortal();
  const on = featureOn('clashWarnings') && Boolean(date) && date >= todayJalali() && (Boolean(audience) || Boolean(people?.length));
  const ask = JSON.stringify({ date, startTime: startTime ?? '', endTime: (startTime && endTime) || '', people, audience, exceptMeeting, exceptEvent });
  const [clashes, setClashes] = useState<Clash[]>([]);
  const [all, setAll] = useState(false);

  useEffect(() => {
    if (!on) {
      setClashes([]);
      return;
    }
    let live = true;
    // Waits until the typing stops.
    const timer = window.setTimeout(() => {
      api
        .post<Clash[]>('/api/clashes', JSON.parse(ask))
        .then((found) => live && setClashes(found))
        // Only a hint: a half-written hour or a lost connection must not get in the way of the form.
        .catch(() => live && setClashes([]));
    }, 400);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [on, ask]);

  if (clashes.length === 0) return null;
  const shown = all ? clashes : clashes.slice(0, CLASHES_SHOWN);
  return (
    <div role="status" aria-label="هشدار تداخل" className="flex items-start gap-2 p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 leading-relaxed">
      <TriangleAlert className="w-4 h-4 mt-0.5 shrink-0 text-amber-700" />
      <div className="space-y-1 min-w-0">
        <p className="font-bold">{clashes.length === 1 ? 'یک نفر در این زمان آزاد نیست:' : `${toPersianDigits(clashes.length)} نفر در این زمان آزاد نیستند:`}</p>
        <ul className="space-y-0.5">
          {shown.map((c) => (
            <li key={c.id}>
              <span className="font-bold">{c.name}</span>: {c.reasons.map((r) => CLASH_LABELS[r]).join('، ')}
            </li>
          ))}
        </ul>
        {clashes.length > shown.length && (
          <button type="button" onClick={() => setAll(true)} className="font-bold underline">
            و {toPersianDigits(clashes.length - shown.length)} نفر دیگر
          </button>
        )}
        <p>این فقط یک یادآوری است و جلوی دعوت را نمی‌گیرد.</p>
      </div>
    </div>
  );
};
