import { useCallback } from 'react';
import { mayOpen, type ModuleId } from '../../shared/modules';
import { useHrSection } from '../components/hr/hrSection';
import { usePortal } from '../context/PortalContext';
import { tabOn } from './features';
import { useShelves } from './useShelves';

/**
 * Which pages are offered to this person in the menu and the search box: the ones they may open whose part
 * is switched on, less those that have nothing for them (recruitment is only for its managers and the people
 * of a request, a desk has its page once it has a shelf of documents, a special event only shows while there is one or for whoever sets it up).
 */
export function useModules() {
  const { isGuest, isAdmin, can, appSettings, specialEvent } = usePortal();
  const { hr, recruitment } = useHrSection();
  const recruits = Boolean(recruitment?.canSee || recruitment?.canManage);
  const hasHr = Boolean(hr);
  const hasEvent = Boolean(specialEvent?.event || specialEvent?.canManage);
  const hasShelves = useShelves().length > 0;
  const guestDirectory = Boolean(appSettings?.guestDirectory);
  return useCallback(
    (id: ModuleId) => {
      if (!tabOn(appSettings, id) || !mayOpen(id, { isGuest, isAdmin, can, guestDirectory })) return false;
      if (id === 'recruitment') return recruits;
      if (id === 'hr') return hasHr;
      if (id === 'desk') return hasShelves;
      if (id === 'event') return hasEvent;
      return true;
    },
    [appSettings, isGuest, isAdmin, can, guestDirectory, recruits, hasHr, hasEvent, hasShelves],
  );
}
