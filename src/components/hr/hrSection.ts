import { usePortal } from '../../context/PortalContext';
import { tabOn } from '../../lib/features';
import { useRecruitmentSummary } from '../recruitment/recruitmentStore';
import { useHrSummary } from './hrStore';

/**
 * «اداری و منابع انسانی» and, inside it, «جذب و استخدام». Once both are on for this person,
 * recruitment is one tab of the section and has no menu entry of its own; while the section is off,
 * recruitment keeps its own place under «مدیریت».
 */
export function useHrSection() {
  const { isGuest, appSettings } = usePortal();
  const hr = useHrSummary();
  const recruitment = useRecruitmentSummary();
  const hrOn = !isGuest && Boolean(hr) && tabOn(appSettings, 'hr');
  const recruitmentOn = !isGuest && Boolean(recruitment?.canSee || recruitment?.canManage) && tabOn(appSettings, 'recruitment');
  const hostsRecruitment = hrOn && recruitmentOn;
  return {
    hr,
    recruitment,
    hrOn,
    recruitmentOn,
    hostsRecruitment,
    /** Everything in the section that waits on this person, for the menu's number. */
    waiting: (hrOn ? hr?.waiting ?? 0 : 0) + (hostsRecruitment ? recruitment?.waiting ?? 0 : 0),
  };
}
