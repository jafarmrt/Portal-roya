import React, { lazy, Suspense, useEffect, useState } from 'react';
import { Download, ExternalLink, Eye, FileCheck2, FileSpreadsheet, FileText, FolderOpen, LayoutGrid, Loader2, Plus, Search, SlidersHorizontal, Store } from 'lucide-react';
import { type DeskId, deskLabel, desksOf, heldLinks, parseDeskLink } from '../../../shared/desks';
import { DESKS } from '../../../shared/org';
import { usePortal } from '../../context/PortalContext';
import { formatDate, formatFileSize, toPersianDigits } from '../../lib/jalali';
import { matches } from '../../lib/search';
import { useDeskLinks, type DeskItem } from '../../lib/useDeskLinks';
import { onShelf, type Shelf, useShelves } from '../../lib/useShelves';
import type { PortalDocument } from '../../types';
import { loadModule } from '../common/ErrorBoundary';
import { inputClass, secondaryButtonClass } from '../common/Modal';
import { SkeletonRows } from '../common/Placeholder';
import { HomeCard } from '../dashboard/home/HomeCard';
import { DocumentFormModal } from '../documents/DocumentModals';

const PdfViewer = lazy(loadModule(() => import('../common/PdfViewer')));

/** Documents of a shelf before «همه»; a price list has one or two, a catalogue may have many. */
const SHOWN = 5;
/** A document is «تازه» for a week after its latest version. */
const FRESH_MS = 7 * 864e5;

const isPdf = (d: PortalDocument) => d.mimeType === 'application/pdf' || /\.pdf$/i.test(d.fileName);
const isDesk = (id: string | undefined): id is DeskId => DESKS.some((d) => d.id === id);
const button = 'shrink-0 inline-flex items-center justify-center gap-1.5 min-h-10 min-w-10 px-2.5 rounded-xl border border-line bg-white text-xs font-bold text-ink-soft hover:border-brand hover:text-brand-strong transition-colors';

/** One document in its latest version: read here when it is a PDF, or taken away as a file. */
const DocumentRow: React.FC<{ doc: PortalDocument }> = ({ doc }) => {
  const { setActiveTab } = usePortal();
  const [reading, setReading] = useState(false);
  const pdf = isPdf(doc);
  const fresh = Date.now() - new Date(doc.updatedAt).getTime() < FRESH_MS;
  const about = [doc.version > 1 ? `نسخهٔ ${toPersianDigits(doc.version)}` : '', `به‌روز شده ${formatDate(doc.updatedAt)}`, formatFileSize(doc.fileSize)].filter(Boolean).join(' · ');
  const Icon = /sheet|excel|csv/.test(doc.mimeType) ? FileSpreadsheet : FileText;
  return (
    <li className="flex items-center gap-3 py-2.5">
      <Icon className="hidden sm:block w-5 h-5 shrink-0 text-brand-strong" aria-hidden="true" />
      <div className="flex-1 min-w-0">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <button type="button" onClick={() => setActiveTab('documents', doc.id)} title="مشخصات سند" className="min-w-0 text-right text-sm font-bold text-ink hover:text-brand-strong">
            {doc.title}
          </button>
          {fresh && <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-xs font-bold text-emerald-900">تازه</span>}
          {doc.requiresAck && doc.forMe && !doc.acknowledgedAt && (
            <button type="button" onClick={() => setActiveTab('documents', doc.id)} className="tap-area inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-xs font-bold text-amber-900">
              <FileCheck2 className="w-3 h-3" /> منتظر تأیید شما
            </button>
          )}
        </p>
        <p className="text-xs text-muted">{about}</p>
        {doc.version > 1 && doc.versionNote && <p className="text-xs text-ink-soft line-clamp-2">تغییر این نسخه: {doc.versionNote}</p>}
      </div>
      {pdf && (
        <button type="button" onClick={() => setReading(true)} aria-label={`دیدن ${doc.title}`} className={button}>
          <Eye className="w-4 h-4" /> <span className="hidden sm:inline">دیدن</span>
        </button>
      )}
      <a href={doc.fileUrl} download={doc.fileName} aria-label={`دریافت ${doc.title}`} title="دریافت فایل" className={button}>
        <Download className="w-4 h-4" /> {!pdf && <span className="hidden sm:inline">دریافت</span>}
      </a>
      {reading && (
        <Suspense fallback={<Loader2 className="w-4 h-4 animate-spin text-muted" />}>
          <PdfViewer file={{ name: doc.fileName, url: doc.fileUrl }} onClose={() => setReading(false)} />
        </Suspense>
      )}
    </li>
  );
};

const ShelfCard: React.FC<{ shelf: Shelf; query: string; named: boolean; onAdd?: () => void }> = ({ shelf, query, named, onAdd }) => {
  const [all, setAll] = useState(false);
  const found = shelf.documents.filter((d) => !query.trim() || matches(query, d.title, d.description, d.fileName, d.category, d.versionNote));
  if (query.trim() && found.length === 0) return null;
  const shown = all || query.trim() ? found : found.slice(0, SHOWN);
  return (
    <div id={`shelf-${shelf.category}`} className={`scroll-mt-28 rounded-3xl ${named ? 'ring-2 ring-brand/40' : ''} ${shelf.documents.length === 0 ? 'opacity-90' : ''}`}>
      <HomeCard
        icon={<FolderOpen />}
        title={shelf.category}
        tools={
          onAdd && (
            <button type="button" onClick={onAdd} aria-label={`افزودن سند به ${shelf.category}`} title="افزودن سند" className={button}>
              <Plus className="w-4 h-4" />
            </button>
          )
        }
      >
        {shelf.documents.length === 0 ? (
          <p className="py-2 text-xs text-muted leading-relaxed">هنوز سندی در این قفسه نیست، پس همکاران آن را نمی‌بینند. اولین سند را با دکمهٔ + بگذارید.</p>
        ) : (
          <ul className="divide-y divide-line">
            {shown.map((d) => (
              <DocumentRow key={d.id} doc={d} />
            ))}
          </ul>
        )}
        {shown.length < found.length && (
          <button type="button" onClick={() => setAll(true)} className="tap-area self-start text-xs font-bold text-brand hover:underline">
            همهٔ {toPersianDigits(found.length)} سند
          </button>
        )}
      </HomeCard>
    </div>
  );
};

const LinkList: React.FC<{ items: DeskItem[] }> = ({ items }) => {
  const { setActiveTab } = usePortal();
  const row = 'w-full flex items-center gap-2.5 min-h-11 px-2 rounded-xl text-right text-sm font-bold text-ink hover:bg-surface hover:text-brand-strong transition-colors';
  return (
    <ul className="-mx-2">
      {items.map((i) => (
        <li key={i.link}>
          {i.href ? (
            <a href={i.href} target="_blank" rel="noopener noreferrer" title={`${i.label} (در زبانهٔ جدید باز می‌شود)`} className={row}>
              <span className="shrink-0 text-brand-strong">{i.icon}</span>
              <span className="flex-1 min-w-0 truncate">{i.label}</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0 text-faint" />
            </a>
          ) : (
            <button type="button" onClick={() => setActiveTab(i.id, i.focus)} title={i.hint} className={row}>
              <span className="shrink-0 text-brand-strong">{i.icon}</span>
              <span className="flex-1 min-w-0 truncate">{i.label}</span>
            </button>
          )}
        </li>
      ))}
    </ul>
  );
};

/**
 * The page of a role's desk («میز فروش»): its shelves of documents in their latest version, and beside them
 * the forms, pages and apps of the work. #desk/<desk>, or #desk/<desk>/<shelf> from a link to one shelf.
 */
export const DeskPage: React.FC = () => {
  const { currentUser, appSettings, org, documents, isLoaded, focusId, can, setActiveTab } = usePortal();
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState<string | null>(null);
  const ownShelves = useShelves();
  const links = useDeskLinks();
  const fills = can('documents.manage');
  const arranges = can('settings.manage');

  const slash = (focusId ?? '').indexOf('/');
  const [named, shelfName] = slash < 0 ? [focusId ?? '', ''] : [focusId!.slice(0, slash), focusId!.slice(slash + 1)];
  const own = desksOf(currentUser?.orgRoles ?? []);
  // Whoever fills or arranges the desks may look at one that is not theirs.
  const visits = isDesk(named) && !own.includes(named) && (fills || arranges);
  const desk: DeskId | undefined = visits || (isDesk(named) && own.includes(named)) ? (named as DeskId) : (ownShelves[0]?.desk ?? own[0]);
  const tabs = own.filter((d) => ownShelves.some((s) => s.desk === d));

  // Someone looking at a desk of others sees what all of its roles have.
  const holders = [{ roleId: '', desk: desk ?? '', isPrimary: true } as const, ...org.roles.filter((r) => r.desk === desk).map((r) => ({ roleId: r.id, desk: r.desk, isPrimary: false }))];
  const shelves: Shelf[] = visits
    ? heldLinks(appSettings?.desks, appSettings?.deskExtras, holders).flatMap(({ link, desk: of }) => {
        const to = parseDeskLink(link);
        return to?.kind === 'docs' ? [{ category: to.category, desk: of, documents: onShelf(documents, to.category) }] : [];
      })
    : ownShelves.filter((s) => s.desk === desk);
  const mine = links.filter((l) => l.desk === desk && l.id !== 'desk');
  const systems = mine.filter((l) => l.href);
  const pages = mine.filter((l) => !l.href);
  const loaded = isLoaded('documents');

  useEffect(() => {
    if (loaded && shelfName) document.getElementById(`shelf-${shelfName}`)?.scrollIntoView({ block: 'center' });
  }, [loaded, shelfName, desk]);

  const found = shelves.some((s) => s.documents.some((d) => matches(query, d.title, d.description, d.fileName, d.category, d.versionNote)));
  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-brand-deep text-white rounded-2xl shadow-lg">
            <Store className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-xl font-black text-ink">{desk ? `میز ${deskLabel(desk)}` : 'میز من'}</h2>
            <p className="text-sm text-muted">آخرین نسخهٔ سندهای کار شما، با فرم‌ها و سامانه‌ها کنارشان</p>
          </div>
        </div>
        {arranges && (
          <button type="button" onClick={() => setActiveTab('work', 'desks')} className={secondaryButtonClass}>
            <SlidersHorizontal className="w-4 h-4" /> چیدمان میزها
          </button>
        )}
      </div>

      {tabs.length > 1 && (
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="میزهای من">
          {tabs.map((d) => (
            <button
              key={d}
              type="button"
              role="tab"
              aria-selected={d === desk}
              onClick={() => setActiveTab('desk', d)}
              className={`px-3 min-h-10 rounded-xl text-xs font-bold border transition-colors ${d === desk ? 'bg-ink text-white border-ink' : 'bg-white text-ink-soft border-line hover:border-line-strong'}`}
            >
              میز {deskLabel(d)}
            </button>
          ))}
        </div>
      )}

      {!loaded ? (
        <SkeletonRows rows={5} tall />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
          <div className={`min-w-0 space-y-4 ${mine.length > 0 ? 'lg:col-span-2' : 'lg:col-span-3'}`}>
            {shelves.some((s) => s.documents.length > 0) && (
              <div className="relative">
                <Search className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 text-faint" />
                <input type="search" aria-label="جستجو در سندهای میز" placeholder="جستجو در لیست‌ها و سندهای این میز…" value={query} onChange={(e) => setQuery(e.target.value)} className={`${inputClass} pr-9`} />
              </div>
            )}
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 empty:hidden">
              {shelves.map((s) => (
                <ShelfCard key={s.category} shelf={s} query={query} named={s.category === shelfName} onAdd={fills ? () => setAdding(s.category) : undefined} />
              ))}
            </div>
            {shelves.length === 0 && <p className="p-6 rounded-3xl bg-white border border-dashed border-line text-center text-sm text-muted">هنوز سندی برای این میز نیست.</p>}
            {query.trim() && !found && <p className="p-6 rounded-3xl bg-white border border-dashed border-line text-center text-sm text-muted">سندی با این نام در این میز نیست.</p>}
          </div>
          {mine.length > 0 && (
            <div className="space-y-4">
              {pages.length > 0 && (
                <HomeCard icon={<FileText />} title="فرم‌ها و صفحه‌ها">
                  <LinkList items={pages} />
                </HomeCard>
              )}
              {systems.length > 0 && (
                <HomeCard icon={<LayoutGrid />} title="سامانه‌ها">
                  <LinkList items={systems} />
                </HomeCard>
              )}
            </div>
          )}
        </div>
      )}
      {adding !== null && <DocumentFormModal category={adding} onClose={() => setAdding(null)} />}
    </div>
  );
};
