import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, Undo2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { settingField } from '../../../../shared/settingsCentre';
import { usePortal } from '../../../context/PortalContext';
import { ApiError, api, errorMessage } from '../../../lib/api';
import { formatDateTime, toPersianDigits } from '../../../lib/jalali';
import { secondaryButtonClass } from '../../common/Modal';
import { SkeletonRows } from '../../common/Placeholder';
import { Card } from './parts';
import { useCentre } from './store';

interface Entry {
  id: number;
  actorName: string;
  title: string;
  detail: string;
  settingKey: string | null;
  createdAt: string;
  isUndo: boolean;
  undone: { by: string; at: string } | null;
  canUndo: boolean;
}

/** «سابقهٔ تغییرها»: who changed which setting, from what to what, and a button that puts the old value back. */
export const HistoryPage: React.FC<{ onOpen: (key: string) => void }> = ({ onOpen }) => {
  const centre = useCentre();
  const { isAdmin, setActiveTab } = usePortal();
  const [items, setItems] = useState<Entry[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<number | 'more' | null>(null);

  const load = useCallback(async (before?: number) => {
    try {
      const page = await api.get<{ items: Entry[]; hasMore: boolean }>(`/api/settings/history${before ? `?before=${before}` : ''}`);
      setItems((now) => (before && now ? [...now, ...page.items] : page.items));
      setHasMore(page.hasMore);
      setError('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);
  useEffect(() => void load(), [load]);

  const undo = async (entry: Entry, force = false): Promise<void> => {
    if (!force && !window.confirm(`«${entry.title}» به مقدار پیش از این تغییر برگردد؟`)) return;
    setBusy(entry.id);
    try {
      const res = await api.post<{ values: Record<string, unknown> }>(`/api/settings/history/${entry.id}/undo`, { force });
      centre.replace(res.values);
      toast.success('برگشت و در سابقه ثبت شد.');
      await load();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'changed-since' && window.confirm(`${err.message} ادامه می‌دهید؟`)) return undo(entry, true);
      if (!(err instanceof ApiError && err.code === 'changed-since')) toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card
      title="سابقهٔ تغییرها"
      hint="هر تغییرِ تنظیمات با مقدار قبل و بعدش. «برگرداندن» مقدار قبلی را دوباره می‌گذارد و خودش هم در همین فهرست ثبت می‌شود."
      action={isAdmin && <button type="button" onClick={() => setActiveTab('audit')} className={secondaryButtonClass}>تاریخچهٔ کل پرتال</button>}
    >
      {error && <p role="alert" className="text-xs font-bold text-danger-700">{error}</p>}
      {!items && !error && <SkeletonRows rows={6} />}
      {items?.length === 0 && <p className="text-xs text-muted">هنوز تغییری ثبت نشده است.</p>}
      <ol className="divide-y divide-line/70" aria-label="تغییرهای تنظیمات">
        {items?.map((e) => (
          <li key={e.id} className="py-3 flex flex-wrap items-start gap-x-4 gap-y-2 text-xs">
            <div className="flex-1 min-w-56 space-y-0.5">
              {e.settingKey && settingField(e.settingKey) ? (
                <button type="button" onClick={() => onOpen(e.settingKey!)} className="font-bold text-ink hover:underline text-right">{e.title}</button>
              ) : (
                <p className="font-bold text-ink">{e.title}</p>
              )}
              {e.detail && <p className="text-ink-soft leading-relaxed whitespace-pre-line break-words">{toPersianDigits(e.detail)}</p>}
              <p className="text-muted">
                {e.actorName} · {formatDateTime(e.createdAt)}
                {e.isUndo && ' · برگرداندن یک تغییر'}
              </p>
            </div>
            {e.undone ? (
              <span className="text-muted">برگردانده شد ({e.undone.by})</span>
            ) : (
              e.canUndo && (
                <button type="button" disabled={busy !== null} onClick={() => void undo(e)} aria-label={`برگرداندن ${e.title}`} className={`${secondaryButtonClass} disabled:opacity-60`}>
                  <Undo2 className="w-4 h-4" /> برگرداندن
                </button>
              )
            )}
          </li>
        ))}
      </ol>
      {hasMore && items && (
        <button
          type="button"
          disabled={busy !== null}
          onClick={async () => {
            setBusy('more');
            await load(items[items.length - 1].id);
            setBusy(null);
          }}
          className={secondaryButtonClass}
        >
          {busy === 'more' && <Loader2 className="w-4 h-4 animate-spin" />} تغییرهای قدیمی‌تر
        </button>
      )}
    </Card>
  );
};
