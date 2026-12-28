// «پروندهٔ خروج»: what is left before a colleague has properly left, in one place. It has no form of its own:
// the clearance and the handover are the managers' forms, the account is staff management's, and whether
// Rahkaran still lists them comes from its sync. HR closes the file when nothing is left, or says why it closes it.

export const LEAVING_NOTE_MAX = 500;
/** A handover sent up to this many days before the clearance (or before Rahkaran dropped them) is for this leaving. */
export const HANDOVER_DAYS = 120;

export type LeavingStep = 'clearance' | 'handover' | 'account' | 'rahkaran';
export type LeavingState = 'none' | 'going' | 'done';

export const LEAVING_STEPS: { key: LeavingStep; label: string }[] = [
  { key: 'clearance', label: 'تسویه‌حساب' },
  { key: 'handover', label: 'تحویل کار' },
  { key: 'account', label: 'حساب پرتال' },
  { key: 'rahkaran', label: 'راهکاران' },
];

export interface LeavingCase {
  id: string;
  number: string;
  state: LeavingState;
  /** The step it is on, and who it waits on; empty once it is done. */
  step: string;
  waitingOn: string[];
  /** Sent back to its sender for correction. */
  returned: boolean;
  daysWaiting: number;
}

export type RahkaranOutlook = 'deactivated' | 'inactive' | 'leaving' | 'waiting';

export interface LeavingFile {
  id: string;
  name: string;
  position: string;
  department: string;
  active: boolean;
  /** From the clearance, once there is one. */
  lastDay: string | null;
  clearance: LeavingCase | null;
  handover: LeavingCase | null;
  /** Off Rahkaran's list, and what its sync does about it; null while it lists them, 'unlinked' when it cannot tell. */
  rahkaran: { outlook: RahkaranOutlook; daysLeft: number | null; deactivatedAt: string | null } | 'unlinked' | null;
  closed: { at: string; by: string; note: string } | null;
}

export interface LeavingDetail extends LeavingFile {
  /** Roles and open work still in their name. */
  open: { roles: number; work: number };
  can: { close: boolean; start: boolean; read: boolean };
}

export function leavingState(f: Pick<LeavingFile, 'clearance' | 'handover' | 'active' | 'rahkaran'>, step: LeavingStep): LeavingState {
  if (step === 'clearance' || step === 'handover') return f[step]?.state ?? 'none';
  if (step === 'account') return f.active ? 'none' : 'done';
  // Rahkaran's own staff take them off its list.
  return f.rahkaran && f.rahkaran !== 'unlinked' ? 'done' : 'none';
}

/** What is still to be done; Rahkaran counts only for someone linked to it. */
export const leavingLeft = (f: Pick<LeavingFile, 'clearance' | 'handover' | 'active' | 'rahkaran'>) =>
  LEAVING_STEPS.filter((s) => leavingState(f, s.key) !== 'done' && !(s.key === 'rahkaran' && f.rahkaran === 'unlinked'));
