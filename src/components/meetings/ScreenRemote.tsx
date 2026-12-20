import React, { useId, useState } from 'react';
import toast from 'react-hot-toast';
import { Link2, Tv, Unlink } from 'lucide-react';
import { api, errorMessage } from '../../lib/api';
import { toPersianDigits } from '../../lib/jalali';
import { MEETING_SCREEN_SCENES, type MeetingScreenScene, type MeetingScreenState } from '../../../shared/meetings';
import { Modal, inputClass, primaryButtonClass, secondaryButtonClass } from '../common/Modal';
import { refreshMeetings, type MeetingDetail } from './meetingsStore';

const toLatin = (text: string) => text.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));

/**
 * The secretary's remote for the TV of the meeting room: pair it with the code it shows (the portal's
 * address with #screen at the end), then choose what it shows and which topic is being discussed.
 */
export const ScreenRemote: React.FC<{ m: MeetingDetail; onClose: () => void }> = ({ m, onClose }) => {
  const codeId = useId();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<MeetingScreenState>(m.screen?.state ?? { scene: 'agenda', itemId: null, version: 0 });
  const [connected, setConnected] = useState(m.screen?.connected ?? 0);

  const run = async <T extends { connected: number },>(call: () => Promise<T>, done?: string) => {
    setBusy(true);
    try {
      const res = await call();
      setConnected(res.connected);
      if (done) toast.success(done);
      refreshMeetings();
      return res;
    } catch (err) {
      toast.error(errorMessage(err));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const pair = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await run(() => api.post<{ connected: number }>(`/api/meetings/${m.id}/screens/pair`, { code: toLatin(code) }), 'صفحهٔ بزرگ وصل شد.')) setCode('');
  };
  const show = async (scene: MeetingScreenScene, itemId: string | null = state.itemId) => {
    const res = await run(() => api.put<{ state: MeetingScreenState; connected: number }>(`/api/meetings/${m.id}/screen`, { scene, itemId }));
    if (res) setState(res.state);
  };
  const topics = m.items.filter((i) => i.title || i.decisions.length > 0);

  return (
    <Modal title="صفحهٔ بزرگ اتاق جلسه" subtitle={m.title} onClose={onClose} size="md">
      <div className="space-y-5 text-sm">
        <form onSubmit={pair} className="space-y-2">
          <h3 className="text-sm font-black text-ink flex items-center gap-1.5">
            <Link2 className="w-4 h-4 text-red-700" /> وصل کردن تلویزیون
          </h3>
          <p className="text-xs text-muted leading-relaxed">
            روی تلویزیون اتاق جلسه مرورگر را باز کنید و نشانی پرتال را با <span dir="ltr" className="font-mono">#screen</span> در آخرش بزنید. صفحه یک کد ۴ رقمی نشان می‌دهد؛ همان را اینجا وارد کنید.
            تلویزیون حساب کاربری نمی‌خواهد، چیزی را تغییر نمی‌دهد و فقط همین جلسه را نشان می‌دهد.
          </p>
          <div className="flex gap-2">
            <label htmlFor={codeId} className="sr-only">کد صفحهٔ بزرگ</label>
            <input
              id={codeId}
              value={code}
              onChange={(e) => setCode(e.target.value.slice(0, 4))}
              inputMode="numeric"
              autoComplete="off"
              placeholder="کد ۴ رقمی"
              className={`${inputClass.replace('w-full', 'w-36')} text-center text-lg tracking-widest`}
              dir="ltr"
            />
            <button type="submit" disabled={busy || toLatin(code).length !== 4} className={`${primaryButtonClass} whitespace-nowrap`}>
              وصل کن
            </button>
          </div>
          <p className={`text-xs font-bold flex items-center gap-1.5 ${connected ? 'text-emerald-800' : 'text-muted'}`}>
            <Tv className="w-4 h-4" />
            {connected ? `${toPersianDigits(connected)} صفحه این جلسه را نشان می‌دهد.` : 'هنوز صفحه‌ای وصل نیست.'}
          </p>
        </form>

        <section className="space-y-2">
          <h3 className="text-sm font-black text-ink">روی صفحه چه باشد؟</h3>
          <div className="grid sm:grid-cols-2 gap-2">
            {MEETING_SCREEN_SCENES.map((sc) => (
              <button
                key={sc.id}
                type="button"
                disabled={busy}
                aria-pressed={state.scene === sc.id}
                onClick={() => void show(sc.id)}
                className={`text-right rounded-2xl border px-3 py-2 transition ${state.scene === sc.id ? 'border-red-700 bg-red-50' : 'border-line bg-white hover:bg-surface'}`}
              >
                <span className="block text-sm font-black text-ink">{sc.label}</span>
                <span className="block text-xs text-muted">{sc.hint}</span>
              </button>
            ))}
          </div>
        </section>

        {topics.length > 0 && (
          <section className="space-y-2">
            <h3 className="text-sm font-black text-ink">موضوع در حال بحث</h3>
            <div className="flex flex-wrap gap-1.5">
              <button type="button" disabled={busy} aria-pressed={!state.itemId} onClick={() => void show(state.scene === 'topic' ? 'agenda' : state.scene, null)} className={`px-3 py-1.5 rounded-xl border text-xs font-bold ${!state.itemId ? 'border-red-700 bg-red-50 text-red-800' : 'border-line bg-white'}`}>
                هیچ‌کدام
              </button>
              {topics.map((item, i) => (
                <button
                  key={item.id}
                  type="button"
                  disabled={busy}
                  aria-pressed={state.itemId === item.id}
                  onClick={() => void show(state.scene === 'agenda' || state.scene === 'topic' ? state.scene : 'topic', item.id)}
                  className={`px-3 py-1.5 rounded-xl border text-xs font-bold ${state.itemId === item.id ? 'border-red-700 bg-red-50 text-red-800' : 'border-line bg-white'}`}
                >
                  {toPersianDigits(i + 1)}. {item.title || `بند ${toPersianDigits(i + 1)}`}
                </button>
              ))}
            </div>
            <p className="text-xs text-muted">صفحه همیشه آخرین ذخیرهٔ صورت‌جلسه را نشان می‌دهد؛ مصوبه‌ای که در جلسه ثبت کنید چند ثانیه بعد روی آن می‌آید.</p>
          </section>
        )}

        <div className="flex justify-between gap-2 pt-1">
          <button
            type="button"
            disabled={busy || connected === 0}
            onClick={() => void run(() => api.post<{ connected: number }>(`/api/meetings/${m.id}/screens/disconnect`), 'صفحه‌ها جدا شدند.')}
            className={secondaryButtonClass}
          >
            <Unlink className="w-4 h-4" /> جدا کردن صفحه‌ها
          </button>
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            بستن
          </button>
        </div>
      </div>
    </Modal>
  );
};
