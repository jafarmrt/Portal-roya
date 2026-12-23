import { NO_SALES, type SalesAnswer } from '../../../shared/sales';
import { liveAnswer } from '../../lib/liveAnswer';

/** The one copy of the sales figures: every card and the page read it. */
export const useSales = liveAnswer<SalesAnswer>({ path: '/api/sales/summary', feature: 'salesTarget', resources: ['sales', 'settings', 'employees'], none: NO_SALES });
