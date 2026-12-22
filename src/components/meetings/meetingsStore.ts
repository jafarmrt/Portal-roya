import { useEffect, useState } from 'react';
import { MEETINGS_EVENT, usePortal } from '../../context/PortalContext';
import { api } from '../../lib/api';
import type { ActionStatus, Approval, Attendance, FileTextSource, FileTextStatus, MeetingKind, MeetingRole, MeetingScreenState, MeetingSettings, MeetingStatus, OwnerKind, Rsvp, SeriesRecurrence } from '../../../shared/meetings';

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
  /** The snippet comes from an attached file (a scan), not from the minutes. */
  snippetFromFile: boolean;
  myApproval: Approval;
  startTime: string | null;
  invited: boolean;
  myRole: MeetingRole | null;
  myRsvp: Rsvp;
  /** «رونوشت» of final minutes this person has not confirmed reading. */
  toRead: boolean;
}

export interface ActionEventView {
  id: string;
  kind: string;
  by: string;
  /** Recorded by the secretary for the one who answers. */
  onBehalf?: boolean;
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
  /** The one who answers has no account here any more. */
  responderInactive?: boolean;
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
  can: { answer: boolean; onBehalf?: boolean; decide: boolean; manage: boolean };
}

export interface ActionRow extends ActionOwnerView {
  decision: string;
  meeting: { id: string; number: string; title: string; date: string | null; kind: MeetingKind; secretary: MeetingPerson | null };
}

export interface MeetingDetail extends Omit<MeetingListItem, 'actions' | 'snippet' | 'snippetFromFile' | 'myApproval' | 'startTime' | 'invited' | 'toRead'> {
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
    rsvp: Rsvp;
    readAt: string | null;
  }[];
  items: {
    id: string;
    title: string;
    discussion: string;
    decisions: { id: string; text: string; followUp: boolean; tags: string[]; owners: ActionOwnerView[] }[];
  }[];
  mineOnly: boolean;
  /** The meeting room's big screen, for those who run it (null for everyone else). */
  screen: { state: MeetingScreenState; connected: number } | null;
  /** How many attendees approve when it is sent (0: it becomes final at once); null when the viewer does not send it. */
  approverCount?: number | null;
  /** Why «نهایی کردن» cannot be pressed yet. */
  finalizeHint?: string;
  can: { screen: boolean; edit: boolean; finalize: boolean; send: boolean; approve: boolean; cancel: boolean; restore?: boolean; remove: boolean; invite: boolean; rsvp: boolean; read: boolean; nextInSeries: boolean };
  myApproval: Approval;
  invitedAt: string | null;
  series: { id: string; title: string; recurrence: SeriesRecurrence } | null;
  /** The suggested date of the series' next meeting. */
  nextDate: string | null;
  /** «پیگیری مصوبات جلسات قبل»: open actions of the series' earlier meetings, and those done since the last one. */
  carryOver: ActionRow[];
  /** Seen as an invitation (when, where, agenda) before the minutes are written. */
  invitation: boolean;
  myReadAt: string | null;
  /** Actions a correction took off the final minutes, with their answers and history (for those who run the meeting). */
  removedActions: RemovedActionView[];
}

export interface RemovedActionView {
  id: string;
  decision: string;
  reason: string;
  removedAt: string;
  removedBy: string;
  action: {
    label: string;
    responder: string;
    dueDate: string | null;
    status: string;
    result: string;
    evidence: MeetingFileView[];
    history: ActionEventView[];
  };
}

export interface SeriesView {
  id: string;
  title: string;
  kind: MeetingKind;
  hostDepartment: string;
  location: string;
  place: string;
  party: string;
  startTime: string | null;
  endTime: string | null;
  recurrence: SeriesRecurrence;
  secretary: MeetingPerson | null;
  chair: MeetingPerson | null;
  confidential: boolean;
  members: { employeeId: string; role: MeetingRole }[];
  agendaTemplate: string;
  active: boolean;
  meetingCount: number;
  lastDate: string | null;
  nextDate: string | null;
  canEdit: boolean;
}

export interface MeetingsSummary {
  canManage: boolean;
  /** Secretary or chair of some meeting: «کارتابل دبیر» is shown. */
  runsMeetings?: boolean;
  /** Things waiting in «کارتابل دبیر». */
  desk?: number;
  open: number;
  dueToday: number;
  late: number;
  toApprove: number;
  extensionsToDecide: number;
  toRead: number;
  invitations: number;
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
