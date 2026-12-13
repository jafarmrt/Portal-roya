import React, { useId, useState } from 'react';
import { PartyPopper, Sparkles, Volume2, VolumeX } from 'lucide-react';
import { inputClass, labelClass, primaryButtonClass } from '../common/Modal';
import { api, useEventAction } from './eventUi';
import { CELEBRATE_SEC_RANGE, CHEER_KINDS, EFFECT_LEVELS, type CheerKind, type EventEffects } from '../../../shared/specialEvents';
import { toLatinDigits, toPersianDigits } from '../../lib/jalali';

const card = 'bg-white border border-line rounded-3xl p-4 sm:p-5';

const CHEER_ICONS: Record<CheerKind, string> = { confetti: '🎊', fireworks: '🎆', seeds: '🔴', gold: '✨' };

/**
 * «جشن روی صفحهٔ بزرگ», on the remote: one tap plays a celebration over whatever the screen shows (a good
 * act, a point, the end of the night). The scene itself stays.
 */
export const CheerButtons: React.FC<{ eventId: string; effects: EventEffects }> = ({ eventId, effects }) => {
  const run = useEventAction();
  // A celebration lasts a few seconds; a second tap right away would only pile on the first.
  const [resting, setResting] = useState(false);
  const off = effects.level === 'off';
  const cheer = (kind: CheerKind) => {
    setResting(true);
    window.setTimeout(() => setResting(false), 1500);
    void run(() => api.post(`/api/special_events/${eventId}/screen/cheer`, { kind }));
  };
  return (
    <div role="group" aria-labelledby="remote-cheer-title">
      <p id="remote-cheer-title" className={`${labelClass} flex items-center gap-1.5`}>
        <PartyPopper className="w-4 h-4 text-red-700" aria-hidden /> جشن روی صفحهٔ بزرگ
      </p>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {CHEER_KINDS.map((c) => (
          <button key={c.id} type="button" disabled={off || resting} onClick={() => cheer(c.id)} className="p-2.5 rounded-2xl text-xs font-bold border-2 border-line bg-white text-ink hover:bg-surface disabled:opacity-50">
            <span aria-hidden>{CHEER_ICONS[c.id]}</span> {c.label}
          </button>
        ))}
      </div>
      <p className="text-[11px] text-muted mt-1.5">
        {off ? 'جلوه‌ها خاموش است؛ از «میز برگزارکننده»، «جلوه‌های صفحهٔ بزرگ» روشنش کنید.' : 'روی هر صحنه‌ای که باشد پخش می‌شود و صحنه عوض نمی‌شود. برنده‌ها خودشان جشن می‌گیرند: قهرمان، پاکت‌ها، گردونه و بازی روی صحنه.'}
      </p>
    </div>
  );
};

/**
 * «جلوه‌های صفحهٔ بزرگ», at the organizers' desk: how strong the effects are, how long a winner is
 * celebrated and whether they make a sound (remounted when they change, so it shows what is saved).
 */
export const EffectsSettings: React.FC<{ eventId: string; effects: EventEffects }> = ({ eventId, effects }) => {
  const run = useEventAction();
  const id = useId();
  const [seconds, setSeconds] = useState(toPersianDigits(effects.celebrateSec));
  const [problem, setProblem] = useState('');
  const save = (change: Partial<EventEffects>, done: string) => run(() => api.put(`/api/special_events/${eventId}/effects`, change), done);
  const text = toLatinDigits(seconds).trim();
  const number = /^\d{1,3}$/.test(text) ? Number(text) : NaN;
  const saveSeconds = (e: React.FormEvent) => {
    e.preventDefault();
    if (!(number >= CELEBRATE_SEC_RANGE.min && number <= CELEBRATE_SEC_RANGE.max)) {
      setProblem(`مدت جشن باید عددی از ${toPersianDigits(CELEBRATE_SEC_RANGE.min)} تا ${toPersianDigits(CELEBRATE_SEC_RANGE.max)} ثانیه باشد.`);
      return;
    }
    setProblem('');
    void save({ celebrateSec: number }, 'مدت جشن ذخیره شد.');
  };
  const level = EFFECT_LEVELS.find((l) => l.id === effects.level)!;
  return (
    <section className={card} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="text-sm font-black text-ink flex items-center gap-1.5">
        <Sparkles className="w-4 h-4 text-muted" /> جلوه‌های صفحهٔ بزرگ
      </h2>
      <p className="text-[11px] text-muted mt-1">
        برنده‌ها با کاغذرنگی، آتش‌بازی و بارش طلایی اعلام می‌شوند. هر وقت بخواهید عوض می‌شود، وسط برنامه هم. گوشی همکاران هم برای خبر خوش خودشان همین را دنبال می‌کند.
      </p>
      <div className="mt-3 grid sm:grid-cols-3 gap-4">
        <fieldset>
          <legend className={labelClass}>شدت جلوه‌ها</legend>
          <div className="flex rounded-2xl border border-line overflow-hidden">
            {EFFECT_LEVELS.map((l) => (
              <button
                key={l.id}
                type="button"
                aria-pressed={effects.level === l.id}
                onClick={() => effects.level !== l.id && void save({ level: l.id }, `شدت جلوه‌ها: ${l.label}`)}
                className={`flex-1 px-2 py-2 text-xs font-bold ${effects.level === l.id ? 'bg-red-700 text-white' : 'bg-white text-ink hover:bg-surface'}`}
              >
                {l.label}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-muted mt-1.5">{level.hint}</p>
        </fieldset>
        <form onSubmit={saveSeconds}>
          <label htmlFor={`${id}-sec`} className={labelClass}>
            مدت جشن برنده
          </label>
          <div className="flex items-center gap-2">
            <input id={`${id}-sec`} value={seconds} onChange={(e) => setSeconds(e.target.value)} inputMode="numeric" maxLength={3} className={`${inputClass.replace('w-full', 'w-20')} text-center tabular-nums`} />
            <span className="text-xs text-muted">ثانیه</span>
            <button type="submit" disabled={number === effects.celebrateSec} className={`${primaryButtonClass} ms-auto`}>
              ذخیره
            </button>
          </div>
          <p className="text-[11px] text-muted mt-1.5">
            برای قهرمان و برندهٔ هر پاکت؛ از {toPersianDigits(CELEBRATE_SEC_RANGE.min)} تا {toPersianDigits(CELEBRATE_SEC_RANGE.max)} ثانیه.
          </p>
          {problem && (
            <p role="alert" className="text-xs text-danger-800 mt-1">
              {problem}
            </p>
          )}
        </form>
        <div>
          <p className={labelClass}>صدای جلوه‌ها</p>
          <button
            type="button"
            role="switch"
            aria-checked={effects.sound}
            aria-label="صدای جلوه‌ها"
            onClick={() => void save({ sound: !effects.sound }, effects.sound ? 'صدای جلوه‌ها خاموش شد.' : 'صدای جلوه‌ها روشن شد.')}
            className={`w-full flex items-center justify-center gap-2 px-3 py-2 rounded-2xl text-xs font-bold border ${effects.sound ? 'border-emerald-300 bg-emerald-50 text-emerald-900' : 'border-line bg-white text-ink'}`}
          >
            {effects.sound ? <Volume2 className="w-4 h-4" aria-hidden /> : <VolumeX className="w-4 h-4" aria-hidden />}
            {effects.sound ? 'روشن' : 'خاموش'}
          </button>
          <p className="text-[11px] text-muted mt-1.5">فانفار کوتاه برای برنده و صدای آرام آتش‌بازی، از خود صفحهٔ بزرگ (بعد از یک بار لمس آن).</p>
        </div>
      </div>
    </section>
  );
};
