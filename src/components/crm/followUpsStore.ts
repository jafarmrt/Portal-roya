import { NO_FOLLOW_UPS, type FollowUpAnswer } from '../../../shared/crm';
import { liveAnswer } from '../../lib/liveAnswer';

/** The one copy of what this person has to follow up: the card and the page read it. */
export const useFollowUps = liveAnswer<FollowUpAnswer>({ path: '/api/crm/summary', feature: 'crmFollowUps', resources: ['crm', 'settings', 'employees'], none: NO_FOLLOW_UPS });
