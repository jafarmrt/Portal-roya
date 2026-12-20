import { useEffect, useState } from 'react';
import { MEETINGS_EVENT, usePortal } from '../../context/PortalContext';
import { api } from '../../lib/api';
import type { ActionStatus, Approval, Attendance, FileTextSource, FileTextStatus, MeetingKind, MeetingRole, MeetingSettings, MeetingStatus, OwnerKind } from '../../../shared/meetings';

// The lists of «صورت‌جلسات», loaded again whenever the server says something changed for this person.

export interface MeetingPerson {
  id: string;
  name: string;
  avatarUrl: string;
  position: string;
  department: string;
}

export interface MeetingFileView {
  name: string;
  url: string;
  size: number;
  mimeType: string;
}

export interface MeetingListItem {
  id: string;
  kind: MeetingKind;
  number: string;
  year: number;
  title: string;
  date: string | null;
  location: string;
  hostDepartment: string;
  party: string;
  status: MeetingStatus;
  confidential: boolean;
  imported: boolean;
  secretary: MeetingPerson | null;
  chair: MeetingPerson | null;
  updatedAt: string;
  actions: { total: number; open: number; done: number; late: number };
  snippet: string;
  myApproval: Approval;
}

export interface ActionEventView {
  id: string;
  kind: string;
  by: string;
  reason: string;
  oldDue: string | null;
  newDue: string | null;
  at: string;
}

export interface ActionOwnerView {
  id: string;
  kind: OwnerKind;
  label: string;
  employeeId: string | null;
  department: string;
  responder: MeetingPerson | null;
  responderId: string | null;
  originalDue: string | null;
  dueDate: string | null;
  status: ActionStatus;
  extensions: number;
  requestedDue: string | null;
  requestReason: string;
  result: string;
  evidence: MeetingFileView[];
  doneAt: string | null;
  doneOnTime: boolean | null;
  lateDays: number;
  history: ActionEventView[];
  can: { answer: boolean; decide: boolean; manage: boolean };
}

export interface ActionRow extends ActionOwnerView {
  decision: string;
  meeting: { id: string; number: string; title: string; date: string | null; kind: MeetingKind; secretary: MeetingPerson | null };
}

export interface MeetingDetail extends Omit<MeetingListItem, 'actions' | 'snippet' | 'myApproval'> {
  agenda: string;
  place: string;
  startTime: string | null;
  endTime: string | null;
  approvalDeadline: string | null;
  files: MeetingFileView[];
  /** Where the reading of each attached file stands (OCR of scans); the text is fetched on its own. */
  fileTexts: FileTextState[];
  revisions: { at: string; by: string; reason: string }[];
  createdBy: MeetingPerson | null;
  people: {
    id: string;
    employeeId: string | null;
    person: MeetingPerson | null;
    guestName: string;
    role: MeetingRole;
    attendance: Attendance;
    approval: Approval;
    comment: string;
  }[];
  items: {
    id: string;
    title: string;
    discussion: string;
    decisions: { id: string; text: string; followUp: boolean; tags: string[]; owners: ActionOwnerView[] }[];
  }[];
  mineOnly: boolean;
  can: { edit: boolean; finalize: boolean; send: boolean; approve: boolean; cancel: boolean; remove: boolean };
  myApproval: Approval;
}

export interface MeetingsSummary {
  canManage: boolean;
  open: number;
  dueToday: number;
  late: number;
  toApprove: number;
  extensionsToDecide: number;
  rules: { freeExtensions: number; requireEvidence: boolean; approvalDays: number };
  hidden?: boolean;
}

export interface FileTextState {
  url: string;
  status: FileTextStatus;
  source: FileTextSource;
  pages: number;
  error: string;
  chars: number;
}

export interface OcrStatus {
  engine: { tesseract: string | null; languages: string[]; pdftoppm: boolean };
  /** Why scans cannot be read right now ('' when they can). */
  problem: string;
  counts: Record<FileTextStatus, number>;
}

export interface MeetingSettingsResponse {
  settings: MeetingSettings;
  defaults: MeetingSettings;
  ocr: OcrStatus;
}

/** Loads `load` now and again whenever something of «صورت‌جلسات» changes; `key` reloads it too. */
export function useMeetingsLive<T>(enabled: boolean, load: () => Promise<T>, key?: unknown) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!enabled) {
      setData(null);
      return;
    }
    let alive = true;
    const run = () =>
      load()
        .then((d) => {
          if (!alive) return;
          setData(d);
          setError(false);
        })
        .catch(() => alive && setError(true));
    void run();
    window.addEventListener(MEETINGS_EVENT, run);
    return () => {
      alive = false;
      window.removeEventListener(MEETINGS_EVENT, run);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, key, tick]);
  return { data, error, reload: () => setTick((t) => t + 1) };
}

/** Tells every list of the part to load again (after this person changed something). */
export const refreshMeetings = () => window.dispatchEvent(new Event(MEETINGS_EVENT));

// The menu and the page both read the summary; they share one request.
let shared: { key: string; at: number; promise: Promise<MeetingsSummary> } | null = null;
const FRESH_MS = 3_000;
function loadSummary(key: string) {
  if (!shared || shared.key !== key || Date.now() - shared.at > FRESH_MS) {
    shared = { key, at: Date.now(), promise: api.get<MeetingsSummary>('/api/meetings/summary') };
    shared.promise.catch(() => {
      shared = null;
    });
  }
  return shared.promise;
}

export function useMeetingsSummary(): MeetingsSummary | null {
  const { currentUser, featureOn, notifications } = usePortal();
  const enabled = Boolean(currentUser) && featureOn('meetings');
  const latest = notifications.find((n) => n.type === 'meeting')?.id;
  const key = `${currentUser?.id}:${latest}`;
  const { data } = useMeetingsLive(enabled, () => loadSummary(key), key);
  return data && !data.hidden ? data : null;
}
