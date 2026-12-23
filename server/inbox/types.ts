import type { FeatureKey } from '../../shared/features.js';
import type { GivenItem, InboxItem, RequestItem } from '../../shared/inbox.js';
import type { ModuleId } from '../../shared/modules.js';
import type { SessionUser } from '../auth.js';

/** For whom and when a list is made. */
export interface InboxContext {
  viewer: SessionUser;
  now: Date;
  /** Jalali. */
  today: string;
  /** The parts this person does not see. */
  hidden: Set<FeatureKey>;
}

/**
 * A part's share of «کار من». A part that is hidden from someone is not asked. Rows carry only what the
 * person may already read in the part itself.
 */
export interface InboxSource {
  module: ModuleId;
  waiting?: (c: InboxContext) => Promise<InboxItem[]>;
  given?: (c: InboxContext) => Promise<GivenItem[]>;
  requests?: (c: InboxContext) => Promise<RequestItem[]>;
}
