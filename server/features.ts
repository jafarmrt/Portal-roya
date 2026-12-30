import { eq } from 'drizzle-orm';
import type { NextFunction, Request, Response } from 'express';
import { type AuthedRequest, can } from './auth.js';
import { EMPTY_INBOX } from '../shared/inbox.js';
import type { Permission } from '../shared/permissions.js';
import { NO_FOLLOW_UPS } from '../shared/crm.js';
import { NO_SALES } from '../shared/sales.js';
import { db } from './db/index.js';
import { settings } from './db/schema.js';
import { type FeatureConfig, type FeatureKey, FEATURES, featureOfNotification, type FeatureViewer, featureVisible, INBOX_CARDS } from '../shared/features.js';

/** The switches and the pilot group, read on every request that touches a switchable part. */
export async function featureConfig(): Promise<FeatureConfig> {
  const [row] = await db
    .select({ states: settings.features, pilotRoles: settings.pilotRoles, pilotUserIds: settings.pilotUserIds })
    .from(settings)
    .where(eq(settings.id, 'global'));
  return row ?? { states: {}, pilotRoles: [], pilotUserIds: [] };
}

/** The parts this viewer (null for a guest) does not see. */
export async function hiddenFeatures(viewer: FeatureViewer | null) {
  const config = await featureConfig();
  return new Set<FeatureKey>(FEATURES.filter((f) => !featureVisible(config, f.key, viewer)).map((f) => f.key));
}

/** True when the notification belongs to a part this viewer does not see. */
export const hiddenNotification = (hidden: Set<FeatureKey>, type: string) => {
  const key = featureOfNotification(type);
  return Boolean(key && hidden.has(key));
};

// The API of each switchable part. While a part is hidden from someone, the lists the portal loads on
// every page come back empty (so an open page keeps working) and everything else answers "not found".
const FEATURE_ROUTES: {
  key: FeatureKey;
  pattern: RegExp;
  emptyReads: Record<string, unknown>;
  /** What the part's owner looks after stays in their reach even where the part is hidden from them. */
  owner?: { permission: Permission; pattern: RegExp };
  /** Other parts that read the same data; it is in reach while any of them is seen. */
  also?: readonly FeatureKey[];
}[] = [
  { key: 'suggestions', pattern: /^\/suggestions(\/|$)/, emptyReads: {} },
  { key: 'polls', pattern: /^\/polls(\/|$)/, emptyReads: { '/polls': [] } },
  { key: 'training', pattern: /^\/trainings(\/|$)/, emptyReads: { '/trainings': [] } },
  { key: 'guides', pattern: /^\/guides(\/|$)/, emptyReads: { '/guides': [] } },
  { key: 'departmentPages', pattern: /^\/department_pages(\/|$)/, emptyReads: { '/department_pages': [] } },
  // «حال‌وهوای ما», the day's question and reasons, and the count of what was offered belong to «شروع روز»; the rest of the mood API to the daily mood card itself.
  {
    key: 'dayStart',
    pattern: /^\/moods\/(team|steps|question|reasons|week)$/,
    // A page of «شروع روز» left open after it was hidden simply finds no question.
    emptyReads: { '/moods/question': { date: '', question: null, mine: null, results: null }, '/moods/week': { week: null } },
  },
  // The bank of questions is their owner's even before «شروع روز» is shown to them.
  {
    key: 'mood',
    pattern: /^\/moods(\/|$)/,
    emptyReads: { '/moods/me': [] },
    owner: { permission: 'mood.manage', pattern: /^\/moods\/questions(\/[^/]+)?$/ },
  },
  { key: 'todos', pattern: /^\/todos(\/|$)/, emptyReads: { '/todos': [], '/todos/archive': [] } },
  // The summary's settings stay in reach before the part is switched on.
  { key: 'myWork', also: INBOX_CARDS, pattern: /^\/inbox(\/|$)/, emptyReads: { '/inbox': EMPTY_INBOX }, owner: { permission: 'settings.manage', pattern: /^\/inbox\/settings$/ } },
  // What is read and who runs a unit can be put right before it is switched on.
  { key: 'salesTarget', pattern: /^\/sales(\/|$)/, emptyReads: { '/sales/summary': NO_SALES }, owner: { permission: 'settings.manage', pattern: /^\/sales\/(status|sync)$/ } },
  { key: 'crmFollowUps', pattern: /^\/crm(\/|$)/, emptyReads: { '/crm/summary': NO_FOLLOW_UPS }, owner: { permission: 'settings.manage', pattern: /^\/crm\/(status|sync|fields\/[^/]+)$/ } },
  { key: 'tasks', pattern: /^\/tasks(\/|$)/, emptyReads: { '/tasks': { mine: [], given: [], recipients: [] } } },
  // Its settings and the import stay in reach of the person in charge, so they can be ready before it is switched on.
  {
    key: 'meetings',
    pattern: /^\/meetings(\/|$)/,
    emptyReads: { '/meetings/summary': { hidden: true } },
    owner: { permission: 'meetings.manage', pattern: /^\/meetings\/(settings|imports?)(\/|$)/ },
  },
  { key: 'clashWarnings', pattern: /^\/clashes$/, emptyReads: {} },
  { key: 'onlineColleagues', pattern: /^\/(presence|kudos)(\/|$)/, emptyReads: {} },
  { key: 'noticeBoard', pattern: /^\/notices(\/|$)/, emptyReads: { '/notices': [], '/notices/manage': [] } },
  {
    key: 'specialEvents',
    pattern: /^\/(special_events|event_competitions|event_entries|event_matches|event_objections|event_awards|event_nominations|event_songs|event_ideas|event_badges|event_honors|event_quiz|event_wishes|event_wheel|event_kid_photos)(\/|$)/,
    emptyReads: { '/special_events/current': { event: null, canManage: false }, '/event_badges': {} },
  },
  { key: 'pushNotifications', pattern: /^\/push(\/|$)/, emptyReads: {} },
  // Before the section itself, which its address begins with; the router checks that the section is shown too.
  { key: 'jobinjaImport', pattern: /^\/recruitment\/jobinja(\/|$)/, emptyReads: {} },
  // Who approves what can be set before the part is switched on.
  {
    key: 'recruitment',
    pattern: /^\/recruitment(\/|$)/,
    emptyReads: {
      '/recruitment/summary': { canSee: false, canManage: false, canCreate: false, waiting: 0, interviews: 0, committees: false, tracker: false, onboarding: false },
      '/recruitment/onboarding/mine': { plan: null, tasks: [] },
    },
    owner: { permission: 'recruitment.manage', pattern: /^\/recruitment\/settings$/ },
  },
  // Who approves what (the organisation's structure) can be set before the part is switched on.
  {
    key: 'hrServices',
    pattern: /^\/hr(\/|$)/,
    emptyReads: {
      '/hr/summary': {
        canManage: false,
        canPrepareList: false,
        seesLists: false,
        finance: false,
        paymentsWaiting: 0,
        approver: false,
        waiting: 0,
        items: [],
        forms: { advance: { blocked: null }, mission: { blocked: null }, insurance: { blocked: null } },
        insurancePlans: [],
        fileFor: [],
        listDays: [],
        nextListDate: '',
        pool: 0,
        attendanceUrl: '',
        mine: [],
        hidden: true,
      },
      '/hr/ratings/mine': { scores: {}, pending: [] },
    },
    owner: { permission: 'hr.manage', pattern: /^\/hr\/settings$/ },
  },
  // Its settings (/settings/recognition) stay in reach, so they can be written before it is switched on.
  // The reports and «برگرداندن» are the owner's even when they are not in the preview's pilot group, and so
  // is the tutorial's progress, for the owner's own tour of «برنامهٔ سپاس».
  {
    key: 'recognition',
    pattern: /^\/recognitions(\/|$)/,
    emptyReads: {},
    owner: { permission: 'recognition.manage', pattern: /^\/recognitions\/(reports$|report$|tutorial$|fairness(\/seen)?$|[^/]+\/(report\/close|reverse)$)/ },
  },
];

/** Keeps a hidden part out of reach even for someone who types its address. */
export async function requireVisibleFeature(req: Request, res: Response, next: NextFunction) {
  try {
    const route = FEATURE_ROUTES.find((r) => r.pattern.test(req.path));
    if (!route) {
      next();
      return;
    }
    const viewer = (req as AuthedRequest).user ?? null;
    const config = await featureConfig();
    if ([route.key, ...(route.also ?? [])].some((key) => featureVisible(config, key, viewer)) || (route.owner && route.owner.pattern.test(req.path) && can(viewer, route.owner.permission))) {
      next();
      return;
    }
    if (req.method === 'GET' && req.path in route.emptyReads) {
      res.json(route.emptyReads[req.path]);
      return;
    }
    res.status(404).json({ error: 'مسیر یافت نشد.' });
  } catch (err) {
    next(err);
  }
}
