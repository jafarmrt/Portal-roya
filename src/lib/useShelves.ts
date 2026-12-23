import { useMemo } from 'react';
import { type DeskId, heldLinks, parseDeskLink } from '../../shared/desks';
import { usePortal } from '../context/PortalContext';
import type { PortalDocument } from '../types';

/** A shelf of a desk: the documents of one category that this person may read, the newest first. */
export interface Shelf {
  category: string;
  desk: DeskId;
  documents: PortalDocument[];
}

export const onShelf = (documents: PortalDocument[], category: string) =>
  documents.filter((d) => d.category === category).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

/** The shelves of the person's desks. An empty one is only there for whoever may put a document on it. */
export function useShelves(): Shelf[] {
  const { currentUser, appSettings, documents, can } = usePortal();
  const fills = can('documents.manage');
  const roles = currentUser?.orgRoles;
  return useMemo(
    () =>
      heldLinks(appSettings?.desks, appSettings?.deskExtras, roles ?? []).flatMap(({ link, desk }) => {
        const to = parseDeskLink(link);
        if (to?.kind !== 'docs') return [];
        const found = onShelf(documents, to.category);
        return found.length > 0 || fills ? [{ category: to.category, desk, documents: found }] : [];
      }),
    [appSettings, roles, documents, fills],
  );
}
