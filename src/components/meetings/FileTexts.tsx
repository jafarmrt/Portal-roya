import React, { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Copy, FileText, Loader2, Paperclip, RefreshCw } from 'lucide-react';
import { api, errorMessage } from '../../lib/api';
import { toPersianDigits } from '../../lib/jalali';
import { FILE_TEXT_STATUS_LABELS, type FileTextSource, type FileTextStatus } from '../../../shared/meetings';
import { Modal, secondaryButtonClass } from '../common/Modal';
import { SkeletonRows } from '../common/Placeholder';
import { pill } from './parts';
import { refreshMeetings, type FileTextState, type MeetingFileView } from './meetingsStore';

const tone: Record<FileTextStatus, string> = {
  pending: 'bg-stone-100 text-stone-600',
  running: 'bg-sky-100 text-sky-800',
  done: 'bg-emerald-100 text-emerald-900',
  empty: 'bg-stone-100 text-stone-600',
  failed: 'bg-danger-100 text-danger-800',
  skipped: 'bg-stone-100 text-stone-500',
};

interface FileText {
  url: string;
  name: string;
  status: FileTextStatus;
  source: FileTextSource;
  pages: number;
  error: string;
  text: string;
}

/** The words read from one file, as they were read (a scan may have misread letters). */
const FileTextModal: React.FC<{ meetingId: string; file: MeetingFileView; onClose: () => void }> = ({ meetingId, file, onClose }) => {
  const [data, setData] = useState<FileText | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    api
      .get<FileText>(`/api/meetings/${encodeURIComponent(meetingId)}/files/text?url=${encodeURIComponent(file.url)}`)
      .then(setData)
      .catch((err) => {
        toast.error(errorMessage(err));
        closeRef.current();
      });
  }, [meetingId, file.url]);
  return (
    <Modal title={`متن «${file.name}»`} subtitle={data?.source === 'ocr' ? 'از روی تصویر اسکن خوانده شده؛ ممکن است چند حرف درست خوانده نشده باشد.' : 'متن خودِ فایل'} icon={<FileText className="w-5 h-5" />} onClose={onClose} size="lg">
      {!data ? (
        <SkeletonRows rows={6} />
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
            {data.pages > 0 && <span>{toPersianDigits(data.pages)} صفحه</span>}
            {data.error && <span className="text-amber-800">{data.error}</span>}
            <button
              type="button"
              className={`${secondaryButtonClass} !py-1 !px-2 text-xs ms-auto`}
              onClick={() => navigator.clipboard?.writeText(data.text).then(() => toast.success('متن کپی شد.'), () => toast.error('کپی نشد.'))}
            >
              <Copy className="w-3.5 h-3.5" /> کپی متن
            </button>
          </div>
          <p dir="auto" className="whitespace-pre-line leading-loose text-sm text-ink bg-surface border border-line rounded-2xl p-4 max-h-[60vh] overflow-y-auto">
            {data.text || 'متنی پیدا نشد.'}
          </p>
        </div>
      )}
    </Modal>
  );
};

/** The files of a meeting, each with whether its words were read for search. */
export const MeetingFiles: React.FC<{ meetingId: string; files: MeetingFileView[]; states: FileTextState[]; canReread: boolean }> = ({ meetingId, files, states, canReread }) => {
  const [open, setOpen] = useState<MeetingFileView | null>(null);
  const [busy, setBusy] = useState('');
  const reread = async (f: MeetingFileView) => {
    setBusy(f.url);
    try {
      await api.post(`/api/meetings/${encodeURIComponent(meetingId)}/files/reread`, { url: f.url });
      toast.success('فایل دوباره در صف خواندن قرار گرفت.');
      refreshMeetings();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy('');
    }
  };
  return (
    <ul className="space-y-1.5">
      {files.map((f) => {
        const st = states.find((s) => s.url === f.url);
        return (
          <li key={f.url} className="flex flex-wrap items-center gap-1.5">
            <a href={f.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-surface border border-line text-xs text-ink hover:border-brand-deep">
              <Paperclip className="w-3.5 h-3.5" /> {f.name}
            </a>
            {st && (
              <span className={`${pill} ${tone[st.status]} inline-flex items-center gap-1`} title={st.error || undefined}>
                {(st.status === 'pending' || st.status === 'running') && <Loader2 className="w-3 h-3 animate-spin" />}
                {st.status === 'done' && st.source === 'ocr' ? 'متن اسکن خوانده شد' : FILE_TEXT_STATUS_LABELS[st.status]}
              </span>
            )}
            {st?.status === 'done' && (
              <button type="button" className="text-xs font-bold text-brand-deep hover:underline" onClick={() => setOpen(f)}>
                دیدن متن
              </button>
            )}
            {st && (st.status === 'failed' || st.status === 'skipped' || st.status === 'empty') && st.error && <span className="text-xs text-muted">{st.error}</span>}
            {canReread && st && st.status !== 'pending' && st.status !== 'running' && (
              <button type="button" className="text-xs text-muted hover:text-brand-deep inline-flex items-center gap-1" disabled={busy === f.url} onClick={() => reread(f)} title="خواندن دوبارهٔ متن">
                <RefreshCw className="w-3 h-3" /> خواندن دوباره
              </button>
            )}
          </li>
        );
      })}
      {open && <FileTextModal meetingId={meetingId} file={open} onClose={() => setOpen(null)} />}
    </ul>
  );
};
