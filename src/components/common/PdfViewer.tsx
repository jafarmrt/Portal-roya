import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Download, FileWarning, Loader2, RotateCw, ZoomIn, ZoomOut } from 'lucide-react';
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy, type PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { toPersianDigits } from '../../lib/jalali';
import { ModalCloseButton, ModalShell, secondaryButtonClass } from './Modal';

// Drawn with pdf.js instead of the browser's own reader: phones and the installed app have none, and the
// files are served as downloads on purpose. Load this component lazily, pdf.js is large.
GlobalWorkerOptions.workerSrc = workerUrl;

const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];
/** Safari on phones draws nothing on a canvas larger than about 16.7 million pixels. */
const MAX_CANVAS_PIXELS = 16_000_000;
const PAGE_GAP = 12;
const A4_RATIO = Math.SQRT2;

const statusOf = (err: unknown) => (err as { status?: number } | null)?.status;

function loadError(err: unknown) {
  const name = (err as { name?: string } | null)?.name;
  if (name === 'PasswordException') return 'این فایل رمز دارد و اینجا باز نمی‌شود. آن را دانلود کنید.';
  if (name === 'InvalidPDFException') return 'این فایل خراب است یا PDF نیست. می‌توانید آن را دانلود کنید.';
  if (statusOf(err) === 401) return 'نشست شما تمام شده است. دوباره وارد شوید.';
  if (statusOf(err) === 404) return 'این فایل پیدا نشد یا به آن دسترسی ندارید.';
  return 'فایل باز نشد. اتصال شبکه را بررسی کنید و دوباره تلاش کنید.';
}

interface PageProps {
  doc: PDFDocumentProxy;
  number: number;
  width: number;
  rotation: number;
  /** Height divided by width of the first page, until this page's own is known. */
  guess: number;
  root: React.RefObject<HTMLDivElement | null>;
}

/** One page: drawn when it comes near the visible part, and let go when it is far, so long files stay light. */
const PdfPage: React.FC<PageProps> = ({ doc, number, width, rotation, guess, root }) => {
  const boxRef = useRef<HTMLDivElement>(null);
  const holderRef = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [page, setPage] = useState<PDFPageProxy | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const observer = new IntersectionObserver((entries) => setNear(entries[entries.length - 1].isIntersecting), { root: root.current, rootMargin: '100% 0px' });
    observer.observe(boxRef.current!);
    return () => observer.disconnect();
  }, [root]);

  useEffect(() => {
    if (!near || page) return;
    let live = true;
    doc.getPage(number).then(
      (p) => live && setPage(p),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [doc, near, number, page]);

  useEffect(() => {
    const holder = holderRef.current!;
    if (!near || !page) {
      holder.replaceChildren();
      return;
    }
    const turn = (page.rotate + rotation) % 360;
    const scale = width / page.getViewport({ scale: 1, rotation: turn }).width;
    const shown = page.getViewport({ scale, rotation: turn });
    const density = Math.min(window.devicePixelRatio || 1, 3, Math.sqrt(MAX_CANVAS_PIXELS / (shown.width * shown.height)));
    const viewport = page.getViewport({ scale: scale * density, rotation: turn });
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    canvas.className = 'block w-full h-full';
    const task = page.render({ canvas, viewport });
    let live = true;
    task.promise.then(
      () => {
        if (!live) return;
        // The page before a zoom stays, stretched, until the sharp one is ready.
        holder.replaceChildren(canvas);
        setFailed(false);
      },
      () => live && setFailed(true),
    );
    return () => {
      live = false;
      task.cancel();
    };
  }, [near, page, width, rotation]);

  let ratio = rotation % 180 === 0 ? guess : 1 / guess;
  if (page) {
    const size = page.getViewport({ scale: 1, rotation: (page.rotate + rotation) % 360 });
    ratio = size.height / size.width;
  }

  return (
    <div
      ref={boxRef}
      data-page={number}
      role="img"
      aria-label={`صفحهٔ ${toPersianDigits(number)}`}
      className="relative mx-auto shadow-md"
      style={{ width, height: width * ratio, marginBottom: PAGE_GAP, background: '#fff' }}
    >
      <div ref={holderRef} className="absolute inset-0" />
      {failed && <p dir="rtl" className="absolute inset-0 flex items-center justify-center p-4 text-xs" style={{ color: '#57534e' }}>این صفحه نمایش داده نشد. فایل را دانلود کنید.</p>}
    </div>
  );
};

const toolClass = 'p-2 rounded-xl text-ink-soft hover:text-ink hover:bg-line transition-colors disabled:opacity-30 shrink-0';

/** A PDF opened inside the portal: pages under each other, with zoom, turning (for sideways scans) and download. */
export const PdfViewer: React.FC<{ file: { name: string; url: string }; onClose: () => void }> = ({ file, onClose }) => {
  const titleId = useId();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [guess, setGuess] = useState(A4_RATIO);
  const [error, setError] = useState('');
  const [percent, setPercent] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [current, setCurrent] = useState(1);
  const [room, setRoom] = useState(0);

  useEffect(() => {
    setDoc(null);
    setError('');
    setPercent(0);
    const base = `${import.meta.env.BASE_URL}${__PDFJS_ASSETS__}`;
    const task = getDocument({
      url: file.url,
      // Fetched once from start to end, so the server checks the access once too.
      disableRange: true,
      cMapUrl: `${base}cmaps/`,
      standardFontDataUrl: `${base}standard_fonts/`,
      // The portal's security policy does not allow WebAssembly; the JavaScript decoders read scans as well.
      useWasm: false,
      wasmUrl: `${base}wasm/`,
    });
    let live = true;
    task.onProgress = ({ loaded, total }: { loaded: number; total: number }) => {
      if (live && total > 0) setPercent(Math.min(100, Math.round((loaded / total) * 100)));
    };
    void (async () => {
      try {
        const opened = await task.promise;
        const size = (await opened.getPage(1)).getViewport({ scale: 1 });
        if (!live) return;
        setGuess(size.height / size.width);
        setDoc(opened);
      } catch (err) {
        if (live) setError(loadError(err));
      }
    })();
    return () => {
      live = false;
      void task.destroy();
    };
  }, [file.url, attempt]);

  // The width pages may take follows the window (a phone turned on its side).
  useLayoutEffect(() => {
    const box = scrollRef.current!;
    const measure = () => setRoom(box.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  // Arrow keys and Page Down scroll the pages as soon as they are there.
  useEffect(() => {
    if (doc) scrollRef.current?.focus({ preventScroll: true });
  }, [doc]);

  const width = Math.max(120, Math.round(Math.min(room - 2 * PAGE_GAP, 900) * zoom));

  // After a zoom the same part of the page stays in the middle.
  const lastWidth = useRef(width);
  useLayoutEffect(() => {
    const box = scrollRef.current!;
    const ratio = width / lastWidth.current;
    lastWidth.current = width;
    if (ratio === 1) return;
    box.scrollTop = (box.scrollTop + box.clientHeight / 2) * ratio - box.clientHeight / 2;
    box.scrollLeft = (box.scrollLeft + box.clientWidth / 2) * ratio - box.clientWidth / 2;
  }, [width]);

  const onScroll = useCallback(() => {
    const box = scrollRef.current!;
    const middle = box.getBoundingClientRect().top + box.clientHeight / 2;
    let seen = 1;
    for (const el of box.querySelectorAll<HTMLElement>('[data-page]')) {
      if (el.getBoundingClientRect().top > middle) break;
      seen = Number(el.dataset.page);
    }
    setCurrent(seen);
  }, []);

  const step = ZOOMS.indexOf(zoom);

  return (
    <ModalShell onClose={onClose} labelledBy={titleId} className="h-[92dvh] sm:h-[calc(100dvh-2rem)] sm:!max-w-5xl">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-4 sm:px-5 py-2.5 bg-surface border-b border-line shrink-0">
        <h3 id={titleId} className="text-sm font-bold text-ink truncate flex-1 min-w-0" title={file.name}>
          <bdi>{file.name}</bdi>
        </h3>
        <div className="order-last sm:order-none w-full sm:w-auto flex items-center justify-center gap-1">
          {doc && (
            <>
              <span className="text-xs text-muted whitespace-nowrap me-2" aria-live="polite">
                صفحهٔ {toPersianDigits(current)} از {toPersianDigits(doc.numPages)}
              </span>
              <button type="button" className={toolClass} aria-label="کوچک‌تر" title="کوچک‌تر" disabled={step === 0} onClick={() => setZoom(ZOOMS[step - 1])}>
                <ZoomOut className="w-4 h-4" />
              </button>
              <button type="button" className="px-1.5 py-1 rounded-lg text-xs font-bold text-ink-soft hover:bg-line min-w-12" aria-label="اندازهٔ عادی" title="اندازهٔ عادی" onClick={() => setZoom(1)}>
                {toPersianDigits(Math.round(zoom * 100))}٪
              </button>
              <button type="button" className={toolClass} aria-label="بزرگ‌تر" title="بزرگ‌تر" disabled={step === ZOOMS.length - 1} onClick={() => setZoom(ZOOMS[step + 1])}>
                <ZoomIn className="w-4 h-4" />
              </button>
              <button type="button" className={toolClass} aria-label="چرخاندن" title="چرخاندن" onClick={() => setRotation((r) => (r + 90) % 360)}>
                <RotateCw className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
        <a href={file.url} download={file.name} className={`${secondaryButtonClass} !px-3 shrink-0`}>
          <Download className="w-4 h-4" /> دانلود
        </a>
        <ModalCloseButton onClose={onClose} />
      </div>
      {/* Left to right, so a page wider than the screen scrolls the same way in every browser. */}
      <div ref={scrollRef} dir="ltr" tabIndex={0} role="region" aria-label="صفحه‌های فایل" onScroll={onScroll} className="flex-1 min-h-0 overflow-auto overscroll-contain bg-line outline-none">
        {error ? (
          <div dir="rtl" role="alert" className="h-full flex flex-col items-center justify-center gap-3 p-6 text-center text-sm text-ink-soft">
            <FileWarning className="w-8 h-8 text-muted" />
            <p>{error}</p>
            <button type="button" className={secondaryButtonClass} onClick={() => setAttempt((n) => n + 1)}>
              تلاش دوباره
            </button>
          </div>
        ) : !doc ? (
          <div dir="rtl" role="status" className="h-full flex flex-col items-center justify-center gap-2 text-xs text-muted">
            <Loader2 className="w-6 h-6 animate-spin" />
            در حال باز کردن فایل{percent > 0 && percent < 100 ? ` (${toPersianDigits(percent)}٪)` : ''}…
          </div>
        ) : (
          <div className="w-max min-w-full" style={{ padding: `${PAGE_GAP}px ${PAGE_GAP}px 0` }}>
            {room > 0 && Array.from({ length: doc.numPages }, (_, i) => <PdfPage key={i} doc={doc} number={i + 1} width={width} rotation={rotation} guess={guess} root={scrollRef} />)}
          </div>
        )}
      </div>
    </ModalShell>
  );
};

export default PdfViewer;
