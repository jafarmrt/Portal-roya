// Settings of the Rahkaran link that whoever manages staff changes in the portal (the connection itself is in .env).

export interface RahkaranSettings {
  /** Deactivate colleagues Rahkaran no longer lists. */
  autoDeactivate: boolean;
  /** Days between the first sync that misses someone and their deactivation; managers are told at the start. */
  graceDays: number;
  /** More colleagues than this missing at once is taken for a fault of the view: nobody is deactivated. */
  maxPeople: number;
  /** So is a list this many percent shorter than the longest one of the last BASELINE_DAYS. */
  maxDropPercent: number;
}

export const DEFAULT_RAHKARAN_SETTINGS: RahkaranSettings = { autoDeactivate: true, graceDays: 3, maxPeople: 5, maxDropPercent: 10 };

/** At least one day, so nobody is ever deactivated on the word of a single reading. */
export const RAHKARAN_LIMITS = {
  graceDays: { min: 1, max: 60 },
  maxPeople: { min: 1, max: 200 },
  maxDropPercent: { min: 1, max: 90 },
} as const;

export const BASELINE_DAYS = 14;

/** Why a sync left everyone's account alone: the list was much shorter, or too many colleagues were missing. */
export type RahkaranHold = 'shorter' | 'many';

/** The stored settings with the defaults for what was never set. */
export function rahkaranSettings(stored: Partial<RahkaranSettings> | null | undefined): RahkaranSettings {
  return { ...DEFAULT_RAHKARAN_SETTINGS, ...stored };
}
