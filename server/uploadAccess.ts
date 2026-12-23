import path from 'path';
import { and, inArray } from 'drizzle-orm';
import type { NextFunction, Response } from 'express';
import type { AuthedRequest, SessionUser } from './auth.js';
import { db } from './db/index.js';
import { documents, documentVersions, news, newsRevisions, trainings } from './db/schema.js';
import { onChange, type ResourceName } from './events.js';
import { visibleTo as documentVisibleTo } from './routes/documents.js';
import { visibleTo as newsVisibleTo } from './routes/news.js';

// Who may open a file under /uploads. The names are random, but a link is passed on in one message, so
// knowing it is not enough: a file of a document, a news item or a course opens only for those who see that
// item. Other pictures (faces, logos, covers) are open to whoever may read the portal; any other file that
// belongs to none of them needs a signed-in colleague.

interface Holders {
  documents: Set<string>;
  news: Set<string>;
  /** Handouts of a course: for signed-in colleagues, as the course itself shows them. */
  training: boolean;
}

const UPLOAD_NAME = /\/uploads\/([\w-]+\.[a-z0-9]+)/gi;
const WATCHED: ResourceName[] = ['documents', 'news', 'trainings'];

export const isPicture = (name: string) => /\.(jpe?g|png|webp|gif)$/i.test(name);

let index: Promise<Map<string, Holders>> | null = null;
onChange((resource) => {
  if (WATCHED.includes(resource)) index = null;
});

/** Which items each uploaded file belongs to. A page asks for dozens of files, so it is kept until one of them changes. */
async function buildIndex() {
  const map = new Map<string, Holders>();
  const add = (text: string, put: (holders: Holders) => void) => {
    for (const [, name] of text.matchAll(UPLOAD_NAME)) {
      const holders = map.get(name) ?? { documents: new Set(), news: new Set(), training: false };
      put(holders);
      map.set(name, holders);
    }
  };
  const [docs, versions, items, revisions, courses] = await Promise.all([
    db.select({ id: documents.id, url: documents.fileUrl }).from(documents),
    db.select({ id: documentVersions.documentId, url: documentVersions.fileUrl }).from(documentVersions),
    db.select({ id: news.id, image: news.image, content: news.content, attachments: news.attachments }).from(news),
    db.select({ id: newsRevisions.newsId, snapshot: newsRevisions.snapshot }).from(newsRevisions),
    db.select({ materials: trainings.materials }).from(trainings),
  ]);
  for (const d of [...docs, ...versions]) add(d.url, (h) => h.documents.add(d.id));
  for (const n of items) add(JSON.stringify([n.image, n.content, n.attachments]), (h) => h.news.add(n.id));
  // A file taken off a news item stays with it: its earlier text is still in the item's history.
  for (const r of revisions) add(JSON.stringify([r.snapshot.image, r.snapshot.content, r.snapshot.attachments]), (h) => h.news.add(r.id));
  for (const t of courses) add(JSON.stringify(t.materials), (h) => void (h.training = true));
  return map;
}

async function holdersOf(name: string) {
  const current = (index ??= buildIndex());
  try {
    return (await current).get(name);
  } catch (err) {
    if (index === current) index = null;
    throw err;
  }
}

export async function mayOpenUpload(name: string, viewer: SessionUser | null): Promise<boolean> {
  const holders = await holdersOf(name);
  if (!holders) return Boolean(viewer) || isPicture(name);
  if (holders.training && viewer) return true;
  if (holders.documents.size > 0) {
    const [seen] = await db.select({ id: documents.id }).from(documents).where(and(inArray(documents.id, [...holders.documents]), documentVisibleTo(viewer))).limit(1);
    if (seen) return true;
  }
  if (holders.news.size > 0) {
    const [seen] = await db.select({ id: news.id }).from(news).where(and(inArray(news.id, [...holders.news]), newsVisibleTo(viewer))).limit(1);
    if (seen) return true;
  }
  return false;
}

/** Stands in front of the uploads folder; the session is already on the request. */
export async function requireUploadAccess(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    const name = path.posix.basename(decodeURIComponent(req.path));
    if (await mayOpenUpload(name, req.user ?? null)) {
      next();
      return;
    }
    if (req.user) res.status(404).json({ error: 'این فایل پیدا نشد یا برای شما منتشر نشده است.' });
    else res.status(401).json({ error: 'برای دیدن این فایل وارد حساب کاربری خود شوید.', code: 'LOGIN_REQUIRED' });
  } catch (err) {
    if (err instanceof URIError) res.status(400).json({ error: 'نشانی فایل درست نیست.' });
    else next(err);
  }
}
