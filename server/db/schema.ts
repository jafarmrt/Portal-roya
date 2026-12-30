import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  bigint,
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import type { AboutMe } from '../../shared/aboutMe.js';
import type { AuditAction, AuditEntity } from '../../shared/audit.js';
import type { FeatureLaunch, FeatureState } from '../../shared/features.js';
import type { RahkaranHold, RahkaranSettings } from '../../shared/rahkaran.js';
import type { CrmModule, CrmSettings } from '../../shared/crm.js';
import type { SalesSettings } from '../../shared/sales.js';
import type { KudosEmoji } from '../../shared/kudos.js';
import type { RecognitionPreference, RecognitionValue, StoredRecognitionRules } from '../../shared/recognition.js';
import type { EventAction, Grade, RecruitmentSettings, RequestOrigin, RequestStatus } from '../../shared/recruitment.js';
import type { CandidateDecision, CommitteeId, HiringPlanData, MinutesStatus, PlanAction, PlanStatus } from '../../shared/hiring.js';
import type { LinkStatus, ResumeGeneral, ResumePrivate } from '../../shared/orgResume.js';
import type { OnboardingAction, Phase, PlanStatus as OnboardingStatus, Responsible } from '../../shared/onboarding.js';
import type { ContractType, Outcome, ReviewerRole, ReviewStatus, Score } from '../../shared/probation.js';
import type {
  ApplicationAction,
  ApplicationStage,
  ApplicationStatus,
  CandidateFileKind,
  InterviewKind,
  InterviewRating,
  InterviewStatus,
  ManagerReview,
  ResumeGrade,
  Screening,
  Verdict,
} from '../../shared/candidates.js';
import type { RecognitionTutorial } from '../../shared/recognitionTutorial.js';
import type { BatchStatus, Delegation, HrAction, HrFormId, HrSettings, HrStatus, StoredOrgStructure } from '../../shared/hrServices.js';
import type { DeskExtras, DeskSettings } from '../../shared/desks.js';
import type { GridCard } from '../../shared/dashboardGrid.js';
import type { HomeLayouts, MyHome } from '../../shared/homeCards.js';
import type { MenuLayout } from '../../shared/menuLayout.js';
import type { MorningItem } from '../../shared/morning.js';
import type { WorkSettings } from '../../shared/inbox.js';
import type { CaseFormDef, CaseRoles, CaseSignature, CaseStatus, CaseValues } from '../../shared/hrCases.js';
import type { ActionStatus, Approval, Attendance, FileTextSource, FileTextStatus, MeetingKind, MeetingRole, MeetingScreenState, MeetingSettings, MeetingStatus, OwnerKind, Rsvp, SeriesRecurrence } from '../../shared/meetings.js';
import type { Desk, OrgAdoption, OrgRoleKind, OrgRoleScope, UnitKind } from '../../shared/org.js';
import type { MonthlySummary } from '../../shared/reports.js';
import type { HonorStatus } from '../../shared/eventHonors.js';
import type { EntryKind, EventEffects, EventLimits, EventOverall, EventPhase, EventStatus, EventTheme, Format, IdeaKind, QuizState, RankBy, ScheduleItem, Scoring, ScreenState, StagePolicy, TieRule, WishStatus } from '../../shared/specialEvents.js';
import type { SuggestionBoxNames } from '../../shared/suggestions.js';
import type { TaskStatus } from '../../shared/tasks.js';
import type { TodoRemind, TodoRepeat, TodoStep } from '../../shared/todos.js';

export type { AuditAction, AuditEntity };

// Dates that are only meaningful on the Jalali calendar (birthdays, calendar
// days) are stored as 'YYYY/MM/DD' Jalali strings. Moments in time (creation,
// publish, expiry) are stored as timestamps and formatted on the client.

export interface SkillRecord {
  id: string;
  name: string;
  category: string;
  endorsedBy: string[];
}

export interface WorkExperienceRecord {
  id: string;
  company: string;
  role: string;
  startYear: string;
  endYear: string;
  description: string;
}

export interface AttachmentRecord {
  name: string;
  url: string;
  size: number;
  mimeType: string;
}

export interface ExternalSystemRecord {
  id: string;
  name: string;
  description: string;
  iconName: string;
  /** Optional logo uploaded to this server; shown instead of the icon when set. */
  imageUrl?: string;
  /** Address used inside the company network ('#' or '' = not set). */
  url: string;
  /** Address used from the internet; see shared/systemLinks.ts for the fallbacks. */
  externalUrl?: string;
  bgColor: string;
  textColor: string;
  /** The department that runs the system, so it shows on that department's page. */
  department?: string;
}

export interface BannerRecord {
  text: string;
  level: 'info' | 'warning';
  expiresAt: string; // ISO time
  updatedById: string;
  updatedAt: string; // ISO time
}

export const roles = pgTable('roles', {
  id: text('id').primaryKey(), // 'admin' | 'manager' | 'employee' | 'role-<uuid>' for roles added by an admin
  name: text('name').notNull().unique(),
  description: text('description').notNull().default(''),
  permissions: text('permissions').array().notNull().default([]),
  // Built-in roles cannot be deleted; the admin role's permissions cannot be changed.
  isSystem: boolean('is_system').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const employees = pgTable('employees', {
  id: text('id').primaryKey(),
  // Colleagues without a portal account (e.g. workshop staff listed only in the phone book) have no username.
  username: text('username').unique(),
  passwordHash: text('password_hash').notNull(),
  // False for people who appear in the phone book, org chart and birthday cards but cannot sign in.
  hasAccount: boolean('has_account').notNull().default(true),
  // 'local' accounts sign in with the portal password; 'ldap' accounts with their Active Directory password.
  authSource: text('auth_source').notNull().default('local'),
  mustChangePassword: boolean('must_change_password').notNull().default(true),
  role: text('role')
    .notNull()
    .default('employee')
    .references(() => roles.id, { onUpdate: 'cascade' }),
  isActive: boolean('is_active').notNull().default(true),
  firstName: text('first_name').notNull(),
  lastName: text('last_name').notNull(),
  position: text('position').notNull(),
  department: text('department').notNull(),
  email: text('email').notNull().default(''),
  mobile: text('mobile').notNull().default(''),
  extension: text('extension').notNull().default(''),
  bio: text('bio').notNull().default(''),
  /** Answers to the light «دربارهٔ من» questions (shared/aboutMe.ts); only the colleague edits them. */
  aboutMe: jsonb('about_me').$type<AboutMe>().notNull().default({}),
  location: text('location').notNull().default(''),
  avatarUrl: text('avatar_url').notNull().default(''),
  birthDate: text('birth_date').notNull().default(''),
  // The colleague asked not to show their birthday to others (cards, calendar, profile).
  hideBirthday: boolean('hide_birthday').notNull().default(false),
  hireDate: text('hire_date').notNull().default(''),
  // The colleague asked not to be congratulated on their work anniversary in front of others.
  hideAnniversary: boolean('hide_anniversary').notNull().default(false),
  directManagerId: text('direct_manager_id'),
  skills: jsonb('skills').$type<SkillRecord[]>().notNull().default([]),
  workExperiences: jsonb('work_experiences').$type<WorkExperienceRecord[]>().notNull().default([]),
  failedLogins: integer('failed_logins').notNull().default(0),
  /** Raised to end every open session (password change or reset, «خروج از همهٔ دستگاه‌ها»). */
  sessionVersion: integer('session_version').notNull().default(0),
  lockedUntil: timestamp('locked_until', { withTimezone: true }),
  /** The last time the colleague used the portal (signing in or any page), kept to within a few minutes. */
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
  /** Newly introduced parts of the portal the colleague has opened or whose introduction they closed. */
  seenFeatures: text('seen_features').array().notNull().default([]),
  /** The colleague wants the once-a-day effect of Nowruz, the seasons and the feasts on their dashboard. */
  occasionEffects: boolean('occasion_effects').notNull().default(true),
  /** The colleague's own order of the dashboard cards ([] = the default order). */
  dashboardOrder: text('dashboard_order').array().notNull().default([]),
  /** The colleague's own arrangement of the cards by size and row (shared/dashboardGrid.ts); null = everyone's. */
  dashboardGrid: jsonb('dashboard_grid').$type<GridCard[]>(),
  /** Up to five pages the person keeps at the top of the dashboard (ids of shared/modules.ts). */
  pinnedPages: text('pinned_pages').array().notNull().default([]),
  /** What the colleague changed in the home page of their role (shared/homeCards.ts); null = nothing. */
  home: jsonb('home').$type<MyHome>(),
  /** The colleague appears in «همکاران آنلاین»; turning it off also hides the list from them. */
  showOnline: boolean('show_online').notNull().default(true),
  /** Colleagues may send them a ready-made emoji. */
  acceptKudos: boolean('accept_kudos').notNull().default(true),
  /** Steps of «هفتهٔ اول من» the colleague ticked (and 'closed' once they closed the list). */
  firstWeekDone: text('first_week_done').array().notNull().default([]),
  /** Not used since «کشف پرتال» was taken off the dashboard (v3.34.0); kept for its data. */
  portalTried: text('portal_tried').array().notNull().default([]),
  /** Kinds of notification (shared/push.ts) the colleague does not want on their phone or computer; [] = all of them. */
  pushMuted: text('push_muted').array().notNull().default([]),
  /** The colleague wants the two monthly reminders of «سپاس» (the middle of the month, three days before its end). */
  recognitionReminders: boolean('recognition_reminders').notNull().default(true),
  /** The colleague asked for the morning reminder of «شروع روز» (off unless they switch it on). */
  dayStartReminder: boolean('day_start_reminder').notNull().default(false),
  /** The Jalali day that reminder last went out, so it goes once a day. */
  dayStartRemindedOn: text('day_start_reminded_on'),
  /** «قدردانی از من را…»: 'any', 'public' or 'private'; only the give form's default (shared/recognition.ts). */
  recognitionPreference: text('recognition_preference').$type<RecognitionPreference>().notNull().default('any'),
  /** How far the colleague got in the tutorials of «سپاس» (shared/recognitionTutorial.ts), kept here so a phone and a computer agree. */
  /**
   * The first moment the colleague could see «سپاس» (noted by `markRecognitionStarts`; never moved later).
   * A month in which it falls gets a newcomer's share, like the month someone joins the portal.
   */
  recognitionSince: timestamp('recognition_since', { withTimezone: true }),
  recognitionTutorial: jsonb('recognition_tutorial').$type<RecognitionTutorial>().notNull().default({}),
  /**
   * The colleague's PartyID in Rahkaran (server/rahkaran.ts), once the sync or a manager linked them.
   * While linked, the name, hire date and personnel code come from Rahkaran.
   */
  rahkaranPartyId: integer('rahkaran_party_id').unique(),
  /** Personnel code (کد پرسنلی) from Rahkaran; '' when not linked. */
  employeeCode: text('employee_code').notNull().default(''),
  /** Fields Rahkaran had a value for ('firstName', 'lastName', 'hireDate'), which are then not edited in the portal. */
  rahkaranFields: text('rahkaran_fields').array().notNull().default([]),
  /** The first sync that no longer found the linked colleague in Rahkaran; null while it lists them. */
  rahkaranMissingSince: timestamp('rahkaran_missing_since', { withTimezone: true }),
  /** When the sync deactivated them for that; null once they are active, or listed, again. */
  rahkaranDeactivatedAt: timestamp('rahkaran_deactivated_at', { withTimezone: true }),
  /** A manager keeps them active although Rahkaran does not list them (until it lists them again). */
  rahkaranKeepActive: boolean('rahkaran_keep_active').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const news = pgTable(
  'news',
  {
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    summary: text('summary').notNull(),
    content: text('content').notNull(),
    category: text('category').notNull(),
    authorId: text('author_id').notNull().references(() => employees.id),
    image: text('image').notNull().default(''),
    isPinned: boolean('is_pinned').notNull().default(false),
    isUrgent: boolean('is_urgent').notNull().default(false),
    requiresAck: boolean('requires_ack').notNull().default(false),
    tags: text('tags').array().notNull().default([]),
    // Who the item is for. All empty means the whole organization. The department, location and role
    // lists narrow each other (e.g. sales staff in the Shiraz branch); targetUserIds adds people on top.
    targetDepartments: text('target_departments').array().notNull().default([]),
    targetLocations: text('target_locations').array().notNull().default([]),
    targetRoles: text('target_roles').array().notNull().default([]),
    targetUserIds: text('target_user_ids').array().notNull().default([]),
    // 'html' for text written in the editor (sanitized when saved); older items are plain 'text'.
    contentFormat: text('content_format').notNull().default('text'),
    // Circulars: acknowledge by the end of this day. Reminder and overdue report are sent once each.
    ackDeadline: timestamp('ack_deadline', { withTimezone: true }),
    ackRemindedAt: timestamp('ack_reminded_at', { withTimezone: true }),
    ackAutoRemindedAt: timestamp('ack_auto_reminded_at', { withTimezone: true }),
    ackReportedAt: timestamp('ack_reported_at', { withTimezone: true }),
    attachments: jsonb('attachments').$type<AttachmentRecord[]>().notNull().default([]),
    publishAt: timestamp('publish_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    // Set once notifications for the item have been sent (immediately or by the scheduler).
    notifiedAt: timestamp('notified_at', { withTimezone: true }),
    // A draft is seen only by the people who publish news and is announced when it is published.
    isDraft: boolean('is_draft').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('news_publish_at_idx').on(t.publishAt)],
);

/** What an item looked like before an edit, for its edit history. */
export interface NewsSnapshot {
  title: string;
  summary: string;
  content: string;
  contentFormat: string;
  category: string;
  image: string;
  isPinned: boolean;
  isUrgent: boolean;
  requiresAck: boolean;
  tags: string[];
  targetDepartments: string[];
  targetLocations: string[];
  targetRoles: string[];
  targetUserIds: string[];
  attachments: AttachmentRecord[];
  publishAt: string;
  expiresAt: string | null;
  ackDeadline: string | null;
}

/** One entry of an item's edit history: a draft published, or a published item edited (with its earlier state). */
export const newsRevisions = pgTable(
  'news_revisions',
  {
    id: serial('id').primaryKey(),
    newsId: text('news_id').notNull().references(() => news.id, { onDelete: 'cascade' }),
    editorId: text('editor_id').references(() => employees.id, { onDelete: 'set null' }),
    action: text('action').$type<'publish' | 'edit'>().notNull(),
    /** Keys of NewsSnapshot that this edit changed. */
    changed: text('changed').array().notNull().default([]),
    snapshot: jsonb('snapshot').$type<NewsSnapshot>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('news_revisions_news_idx').on(t.newsId)],
);

/**
 * A colleague's question to the publisher of an item. Private between the two (and news managers)
 * unless the answer is shared, which adds it to the item's questions and answers without the name.
 */
export const newsQuestions = pgTable(
  'news_questions',
  {
    id: text('id').primaryKey(),
    newsId: text('news_id').notNull().references(() => news.id, { onDelete: 'cascade' }),
    askerId: text('asker_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    question: text('question').notNull(),
    answer: text('answer'),
    answeredById: text('answered_by_id').references(() => employees.id, { onDelete: 'set null' }),
    answeredAt: timestamp('answered_at', { withTimezone: true }),
    isPublic: boolean('is_public').notNull().default(false),
    /** The question as shown to everyone, when the publisher reworded it (e.g. to leave out personal details). */
    publicQuestion: text('public_question'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('news_questions_news_idx').on(t.newsId)],
);

/** Ready-made texts for recurring announcements; [جای خالی] marks what the publisher fills in. */
export const newsTemplates = pgTable('news_templates', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  title: text('title').notNull(),
  summary: text('summary').notNull().default(''),
  content: text('content').notNull().default(''),
  category: text('category').notNull().default(''),
  isUrgent: boolean('is_urgent').notNull().default(false),
  requiresAck: boolean('requires_ack').notNull().default(false),
  tags: text('tags').array().notNull().default([]),
  createdById: text('created_by_id').references(() => employees.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const newsLikes = pgTable(
  'news_likes',
  {
    newsId: text('news_id').notNull().references(() => news.id, { onDelete: 'cascade' }),
    userId: text('user_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.newsId, t.userId] })],
);

export const newsReads = pgTable(
  'news_reads',
  {
    newsId: text('news_id').notNull().references(() => news.id, { onDelete: 'cascade' }),
    userId: text('user_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    readAt: timestamp('read_at', { withTimezone: true }).notNull().defaultNow(),
    acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.newsId, t.userId] })],
);

/** Who may see a poll's results besides its creator and poll managers (who always may). */
export type PollResultsVisibility = 'managers' | 'after_answer' | 'after_close';

export const polls = pgTable('polls', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  createdById: text('created_by_id').notNull().references(() => employees.id),
  isActive: boolean('is_active').notNull().default(true),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  /** Anonymous polls never show who answered what, not even to their creator. */
  anonymous: boolean('anonymous').notNull().default(true),
  resultsVisibility: text('results_visibility').$type<PollResultsVisibility>().notNull().default('after_answer'),
  /** Written answers are shown to those who see the results; otherwise only to the creator and poll managers. */
  showTextAnswers: boolean('show_text_answers').notNull().default(false),
  targetDepartments: text('target_departments').array().notNull().default([]),
  targetLocations: text('target_locations').array().notNull().default([]),
  targetRoles: text('target_roles').array().notNull().default([]),
  targetUserIds: text('target_user_ids').array().notNull().default([]),
  remindedAt: timestamp('reminded_at', { withTimezone: true }),
  autoRemindedAt: timestamp('auto_reminded_at', { withTimezone: true }),
});

export type PollQuestionType = 'single' | 'multiple' | 'rating' | 'text';

export const pollQuestions = pgTable('poll_questions', {
  id: text('id').primaryKey(),
  pollId: text('poll_id').notNull().references(() => polls.id, { onDelete: 'cascade' }),
  position: integer('position').notNull().default(0),
  type: text('type').$type<PollQuestionType>().notNull(),
  /** Empty only for polls from before multi-question polls, whose title is the question. */
  text: text('text').notNull(),
  required: boolean('required').notNull().default(true),
});

export const pollOptions = pgTable('poll_options', {
  id: text('id').primaryKey(),
  pollId: text('poll_id').notNull().references(() => polls.id, { onDelete: 'cascade' }),
  questionId: text('question_id').notNull().references(() => pollQuestions.id, { onDelete: 'cascade' }),
  text: text('text').notNull(),
  position: integer('position').notNull().default(0),
});

/** One person's filled-in poll; a person answers a poll once. */
export const pollResponses = pgTable(
  'poll_responses',
  {
    id: serial('id').primaryKey(),
    pollId: text('poll_id').notNull().references(() => polls.id, { onDelete: 'cascade' }),
    userId: text('user_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('poll_responses_poll_user_uq').on(t.pollId, t.userId)],
);

/** An answer to one question: a chosen option (one row per option for multi-select), a rating or a text. */
export const pollAnswers = pgTable(
  'poll_answers',
  {
    id: serial('id').primaryKey(),
    responseId: integer('response_id').notNull().references(() => pollResponses.id, { onDelete: 'cascade' }),
    questionId: text('question_id').notNull().references(() => pollQuestions.id, { onDelete: 'cascade' }),
    optionId: text('option_id').references(() => pollOptions.id, { onDelete: 'cascade' }),
    rating: integer('rating'),
    text: text('text'),
  },
  (t) => [index('poll_answers_question_idx').on(t.questionId)],
);

export const moods = pgTable(
  'moods',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    date: text('date').notNull(), // Jalali YYYY/MM/DD
    mood: text('mood').notNull(),
    // «چه چیزی بیشتر اثر داشت؟»: the reasons the colleague added to the day's mood (see MOOD_REASONS).
    reasons: text('reasons').array().notNull().default([]),
    submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('moods_user_date_uq').on(t.userId, t.date)],
);

// «پرسش روز»: the bank the day's question is taken from (shared/dayQuestion.ts).
export const dayQuestions = pgTable('day_questions', {
  id: text('id').primaryKey(),
  text: text('text').notNull(),
  options: jsonb('options').$type<string[]>().notNull(),
  theme: text('theme').notNull(),
  active: boolean('active').notNull().default(true),
  // Asked on this Jalali day whatever the day's subject; '' for none.
  pinnedDate: text('pinned_date').notNull().default(''),
  // The key of the sample question this row began as, so «پرسش‌های نمونه» adds only the missing ones.
  sample: text('sample'),
  position: integer('position').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// The question each day was given, written down the first time anyone asks for it: the day's question
// stays the same for everyone even if the bank is edited at noon.
export const dayQuestionDays = pgTable('day_question_days', {
  date: text('date').primaryKey(), // Jalali YYYY/MM/DD
  questionId: text('question_id').notNull().references(() => dayQuestions.id, { onDelete: 'cascade' }),
});

// A colleague's answer to the day's question: one a day, kept with their name like the mood, and
// shown to managers only as totals.
export const dayAnswers = pgTable(
  'day_answers',
  {
    userId: text('user_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    date: text('date').notNull(), // Jalali YYYY/MM/DD
    questionId: text('question_id').notNull().references(() => dayQuestions.id, { onDelete: 'cascade' }),
    option: integer('option').notNull(),
    answeredAt: timestamp('answered_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.date] }), index('day_answers_date_idx').on(t.date)],
);

/**
 * «یک قدم برای امروز» in numbers: how often each kind of step was shown, taken, closed or switched
 * off on a day. Counts only, with no colleague on them: which step someone was offered depends on
 * their mood, so nothing here may lead back to a person.
 */
export const dayStepCounts = pgTable(
  'day_step_counts',
  {
    date: text('date').notNull(), // Jalali YYYY/MM/DD
    kind: text('kind').notNull(),
    outcome: text('outcome').notNull(),
    count: integer('count').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.date, t.kind, t.outcome] })],
);

export const trainings = pgTable('trainings', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  instructor: text('instructor').notNull(),
  instructorRole: text('instructor_role').notNull().default(''),
  date: text('date').notNull(), // Jalali YYYY/MM/DD
  time: text('time').notNull().default(''),
  duration: text('duration').notNull().default(''),
  location: text('location').notNull().default(''),
  capacity: integer('capacity').notNull(),
  description: text('description').notNull(),
  coverImage: text('cover_image').notNull().default(''),
  category: text('category').notNull(),
  prerequisites: text('prerequisites').notNull().default(''),
  /** The instructor's portal account, when they have one: they take attendance and see the feedback. */
  instructorId: text('instructor_id').references(() => employees.id, { onDelete: 'set null' }),
  /** Handouts and slides, for the people who took the course. */
  materials: jsonb('materials').$type<AttachmentRecord[]>().notNull().default([]),
  /** The day-before reminder was sent. */
  remindedAt: timestamp('reminded_at', { withTimezone: true }),
  /** Participants were asked for their feedback after the course. */
  feedbackRequestedAt: timestamp('feedback_requested_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const trainingEnrollments = pgTable(
  'training_enrollments',
  {
    trainingId: text('training_id').notNull().references(() => trainings.id, { onDelete: 'cascade' }),
    userId: text('user_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    /** 'enrolled', or 'waitlist' when the course was full; the waitlist is served in order of createdAt. */
    status: text('status').$type<'enrolled' | 'waitlist'>().notNull().default('enrolled'),
    /** Taken by the instructor: present, absent, or not recorded yet. */
    attended: boolean('attended'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.trainingId, t.userId] })],
);

/** The short survey after a course: two 1–5 ratings and an optional comment, shown without names. */
export const trainingFeedback = pgTable(
  'training_feedback',
  {
    trainingId: text('training_id').notNull().references(() => trainings.id, { onDelete: 'cascade' }),
    userId: text('user_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    satisfaction: integer('satisfaction').notNull(),
    usefulness: integer('usefulness').notNull(),
    comment: text('comment').notNull().default(''),
    submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.trainingId, t.userId] })],
);

export const newColleagues = pgTable('new_colleagues', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
  welcomeMessage: text('welcome_message').notNull(),
  joinDate: text('join_date').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const colleagueWishes = pgTable('colleague_wishes', {
  id: serial('id').primaryKey(),
  newColleagueId: text('new_colleague_id').notNull().references(() => newColleagues.id, { onDelete: 'cascade' }),
  senderId: text('sender_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
  message: text('message').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const birthdayWishes = pgTable('birthday_wishes', {
  id: serial('id').primaryKey(),
  targetUserId: text('target_user_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
  senderId: text('sender_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
  jalaliYear: integer('jalali_year').notNull(),
  text: text('text').notNull(),
  // 'birthday' or 'anniversary' (work anniversary); see shared/celebrations.ts.
  occasion: text('occasion').notNull().default('birthday'),
  // The card's look, one of WISH_DESIGNS.
  design: text('design').notNull().default('confetti'),
  // Private cards are seen only by the sender and the colleague they are for.
  isPrivate: boolean('is_private').notNull().default(false),
  // The colleague's reaction to the card ('' = none yet), one of WISH_REACTIONS.
  reaction: text('reaction').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// Colleagues' emoji reactions to a new colleague's introduction ('intro'), to a welcome message under
// it ('welcome', only the new colleague) and to a greeting card that is not private ('greeting'). One
// reaction per person and thing; target_id is the id of that introduction, message or card.
export const reactions = pgTable(
  'reactions',
  {
    id: serial('id').primaryKey(),
    targetType: text('target_type').notNull(),
    targetId: text('target_id').notNull(),
    userId: text('user_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    emoji: text('emoji').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('reactions_one_per_person').on(t.targetType, t.targetId, t.userId)],
);

// One row per colleague and Jalali year once the birthday notification has gone out.
export const birthdayAnnouncements = pgTable(
  'birthday_announcements',
  {
    employeeId: text('employee_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    jalaliYear: integer('jalali_year').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.employeeId, t.jalaliYear] })],
);

// Work anniversaries and the company's founding day, announced once per Jalali year.
export const occasionAnnouncements = pgTable(
  'occasion_announcements',
  {
    kind: text('kind').notNull(), // 'anniversary' | 'founding'
    subjectId: text('subject_id').notNull(), // the colleague's id, or 'company'
    jalaliYear: integer('jalali_year').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.kind, t.subjectId, t.jalaliYear] })],
);

export const calendarEvents = pgTable('calendar_events', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  date: text('date').notNull(), // Jalali YYYY/MM/DD
  type: text('type').notNull(),
  description: text('description').notNull().default(''),
  time: text('time'),
  location: text('location'),
  badgeColor: text('badge_color'),
  endTime: text('end_time'),
  // Set for the calendar entry of a training, so it follows the training when it is edited or deleted.
  trainingId: text('training_id').references(() => trainings.id, { onDelete: 'cascade' }),
  // Who sees the event, with the rules of news (shared/audience.ts); empty lists mean everyone.
  targetDepartments: text('target_departments').array().notNull().default([]),
  targetLocations: text('target_locations').array().notNull().default([]),
  targetRoles: text('target_roles').array().notNull().default([]),
  targetUserIds: text('target_user_ids').array().notNull().default([]),
  /** The audience is told when it is added, moved or cancelled, and reminded the day before. */
  notify: boolean('notify').notNull().default(true),
  /** Colleagues are asked "attending or not" and the answers are counted. */
  rsvp: boolean('rsvp').notNull().default(false),
  remindedAt: timestamp('reminded_at', { withTimezone: true }),
  createdById: text('created_by_id').references(() => employees.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/** "Attending or not" answers to an event that asks for them; one per person, changeable until the day. */
export const calendarRsvps = pgTable(
  'calendar_rsvps',
  {
    eventId: text('event_id').notNull().references(() => calendarEvents.id, { onDelete: 'cascade' }),
    userId: text('user_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    attending: boolean('attending').notNull(),
    respondedAt: timestamp('responded_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.eventId, t.userId] })],
);

// Organization-specific overrides of the built-in holiday table, keyed by 'YYYY-MM-DD' (Jalali).
export const customHolidays = pgTable('custom_holidays', {
  date: text('date').primaryKey(),
  title: text('title').notNull(),
  isHoliday: boolean('is_holiday').notNull().default(true),
});

export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    message: text('message').notNull(),
    type: text('type').notNull(),
    linkTab: text('link_tab'),
    linkId: text('link_id'),
    // The reminders gathered in a morning message («یک پیام صبح»), each with its own link.
    items: jsonb('items').$type<MorningItem[]>(),
    isRead: boolean('is_read').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('notifications_user_idx').on(t.userId, t.createdAt)],
);

/** Reminders that wait for the morning message of a colleague who gets one a day; they leave with it. */
export const morningReminders = pgTable(
  'morning_reminders',
  {
    id: serial('id').primaryKey(),
    userId: text('user_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    message: text('message').notNull(),
    type: text('type').notNull(),
    linkTab: text('link_tab'),
    linkId: text('link_id'),
    // On its own it would have gone by e-mail too.
    email: boolean('email').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('morning_reminders_user_idx').on(t.userId)],
);

/** A phone or computer browser that shows the colleague's notifications outside the portal (Web Push). */
export const pushSubscriptions = pgTable(
  'push_subscriptions',
  {
    // The browser's push address is unique to that browser; signing in as someone else moves it to them.
    endpoint: text('endpoint').primaryKey(),
    userId: text('user_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    p256dh: text('p256dh').notNull(),
    auth: text('auth').notNull(),
    // A short device name for the colleague's list, e.g. «Chrome روی اندروید».
    device: text('device').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    lastSentAt: timestamp('last_sent_at', { withTimezone: true }),
  },
  (t) => [index('push_subscriptions_user_idx').on(t.userId)],
);

export const documents = pgTable('documents', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  category: text('category').notNull(),
  fileUrl: text('file_url').notNull(),
  fileName: text('file_name').notNull(),
  fileSize: integer('file_size').notNull(),
  mimeType: text('mime_type').notNull(),
  uploadedById: text('uploaded_by_id').notNull().references(() => employees.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  // The file above is the current version. A new version replaces it under the same document (so
  // links to the document keep working) and the earlier file moves to document_versions.
  version: integer('version').notNull().default(1),
  versionNote: text('version_note').notNull().default(''),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  // Rules colleagues must read and confirm, like a circular. Confirmations of ackVersion or later
  // count; a new version that everyone must read again moves ackVersion to it.
  requiresAck: boolean('requires_ack').notNull().default(false),
  ackVersion: integer('ack_version').notNull().default(1),
  ackRemindedAt: timestamp('ack_reminded_at', { withTimezone: true }),
  // Who keeps the document current, and when they are reminded to look at it again (once per date).
  ownerId: text('owner_id').references(() => employees.id, { onDelete: 'set null' }),
  reviewAt: timestamp('review_at', { withTimezone: true }),
  reviewRemindedAt: timestamp('review_reminded_at', { withTimezone: true }),
  // Who the document is for, with the same rules as news (see shared/audience.ts). Empty: everyone.
  targetDepartments: text('target_departments').array().notNull().default([]),
  targetLocations: text('target_locations').array().notNull().default([]),
  targetRoles: text('target_roles').array().notNull().default([]),
  targetUserIds: text('target_user_ids').array().notNull().default([]),
  // Words of the current file (PDF, Word, Excel, PowerPoint, text) for search, normalized like the
  // search box (see server/textExtract.ts). Null until read; empty when nothing could be read.
  contentText: text('content_text'),
});

// Earlier files of a document, kept so its history can be opened and old links still download.
export const documentVersions = pgTable(
  'document_versions',
  {
    id: serial('id').primaryKey(),
    documentId: text('document_id').notNull().references(() => documents.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    fileUrl: text('file_url').notNull(),
    fileName: text('file_name').notNull(),
    fileSize: integer('file_size').notNull(),
    mimeType: text('mime_type').notNull(),
    note: text('note').notNull().default(''),
    uploadedById: text('uploaded_by_id').notNull().references(() => employees.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  (t) => [uniqueIndex('document_versions_doc_version_uq').on(t.documentId, t.version)],
);

// "I have read this and will follow it", for the version that was current at the time.
export const documentAcks = pgTable(
  'document_acks',
  {
    documentId: text('document_id').notNull().references(() => documents.id, { onDelete: 'cascade' }),
    userId: text('user_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.documentId, t.userId] })],
);

// Short "how do I...?" pages, e.g. requesting petty cash or leave, linking to the system or form to use.
export const guides = pgTable('guides', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  category: text('category').notNull(),
  summary: text('summary').notNull().default(''),
  // HTML from the editor, sanitized when saved (server/richText.ts).
  content: text('content').notNull(),
  // The department the guide belongs to, shown on that department's page ('' for none).
  department: text('department').notNull().default(''),
  ownerId: text('owner_id').references(() => employees.id, { onDelete: 'set null' }),
  reviewAt: timestamp('review_at', { withTimezone: true }),
  reviewRemindedAt: timestamp('review_reminded_at', { withTimezone: true }),
  createdById: text('created_by_id').notNull().references(() => employees.id),
  updatedById: text('updated_by_id').notNull().references(() => employees.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// "Was this guide helpful?", one answer per colleague (the latest counts).
export const guideFeedback = pgTable(
  'guide_feedback',
  {
    guideId: text('guide_id').notNull().references(() => guides.id, { onDelete: 'cascade' }),
    userId: text('user_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    helpful: boolean('helpful').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.guideId, t.userId] })],
);

// A department's own page: who leads it and what colleagues can come to it for.
export const departmentPages = pgTable('department_pages', {
  department: text('department').primaryKey(),
  /** Not read since the unit's head became a role (org_assignments); kept for its data. */
  headId: text('head_id').references(() => employees.id, { onDelete: 'set null' }),
  // "What to come to us for", HTML from the editor, sanitized when saved.
  about: text('about').notNull().default(''),
  updatedById: text('updated_by_id').references(() => employees.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// Searches that found nothing, so the people who write guides see what is missing.
export const searchMisses = pgTable('search_misses', {
  query: text('query').primaryKey(),
  count: integer('count').notNull().default(1),
  lastAt: timestamp('last_at', { withTimezone: true }).notNull().defaultNow(),
});

export const settings = pgTable('settings', {
  id: text('id').primaryKey(), // single row: 'global'
  departments: text('departments').array().notNull().default([]),
  newsCategories: text('news_categories').array().notNull().default([]),
  trainingCategories: text('training_categories').array().notNull().default([]),
  documentCategories: text('document_categories').array().notNull().default([]),
  systems: jsonb('systems').$type<ExternalSystemRecord[]>().notNull().default([]),
  // Visitors who are not signed in may read public content; the staff directory is opt-in separately.
  guestAccess: boolean('guest_access').notNull().default(true),
  guestDirectory: boolean('guest_directory').notNull().default(false),
  // Short message shown above every page until it expires (e.g. "the internet is down until noon").
  banner: jsonb('banner').$type<BannerRecord | null>(),
  // Where colleagues work (branches, warehouse, floors); a managed list like departments.
  locations: text('locations').array().notNull().default([]),
  // Dashboard cards an admin switched off, e.g. { mood: false }. Missing keys are shown.
  dashboardCards: jsonb('dashboard_cards').$type<Record<string, boolean>>().notNull().default({}),
  // Company logo shown in the header and on the sign-in page ('' = the built-in ROYA wordmark).
  logoUrl: text('logo_url').notNull().default(''),
  // The company's founding day (Jalali YYYY/MM/DD, '' = not set); every year on that day everyone is congratulated.
  foundingDate: text('founding_date').notNull().default(''),
  // The founding-day message ('' = the built-in one).
  foundingMessage: text('founding_message').notNull().default(''),
  // Parts of the portal switched off or in preview until they are introduced, e.g. { suggestions: 'preview' }.
  // Missing keys use the part's default (see shared/features.ts).
  features: jsonb('features').$type<Partial<Record<string, FeatureState>>>().notNull().default({}),
  // How each part was introduced when it was last switched on for everyone.
  featureLaunches: jsonb('feature_launches').$type<Partial<Record<string, FeatureLaunch>>>().notNull().default({}),
  // Who sees parts in preview besides the administrator: whole roles and named colleagues.
  pilotRoles: text('pilot_roles').array().notNull().default([]),
  pilotUserIds: text('pilot_user_ids').array().notNull().default([]),
  // «کار من»: the morning summary (see shared/inbox.ts); null = the defaults.
  myWork: jsonb('my_work').$type<Partial<WorkSettings>>(),
  // «میز نقش»: the links of each desk the administrator arranged (see shared/desks.ts); null = the defaults.
  desks: jsonb('desks').$type<DeskSettings>(),
  // What single roles have besides their desk, where it differs from the start; null = the defaults.
  deskExtras: jsonb('desk_extras').$type<DeskExtras>(),
  // «خانهٔ تازه بر اساس نقش» (see shared/homeCards.ts): the arrangements that differ from the start, the cards nobody
  // can take away and the rows shown before «کارت‌های بیشتر»; null = the defaults.
  homeLayouts: jsonb('home_layouts').$type<HomeLayouts>(),
  homeFixed: text('home_fixed').array(),
  homeRows: integer('home_rows'),
  // «منوساز»: the menu an administrator published (see shared/menuLayout.ts); null = the built-in one.
  menu: jsonb('menu').$type<MenuLayout>(),
  // The names an administrator gave the suggestion boxes, e.g. { management: { label: 'صندوق مدیرعامل', to: 'مدیرعامل' } }.
  suggestionBoxNames: jsonb('suggestion_box_names').$type<SuggestionBoxNames>().notNull().default({}),
  // The order of the dashboard cards for everyone who has not arranged their own ([] = the built-in order).
  dashboardDefaultOrder: text('dashboard_default_order').array().notNull().default([]),
  // The same for the cards by size and row (shared/dashboardGrid.ts); null = the built-in arrangement.
  dashboardDefaultGrid: jsonb('dashboard_default_grid').$type<GridCard[]>(),
  // The emoji colleagues can send each other ([] = the built-in six, see shared/kudos.ts).
  kudosEmojis: jsonb('kudos_emojis').$type<KudosEmoji[]>().notNull().default([]),
  // Steps the administrator adds to every new colleague's «هفتهٔ اول من» list.
  firstWeekSteps: text('first_week_steps').array().notNull().default([]),
  // Not used since «یک قدم برای امروز» was taken off the dashboard (v3.34.0); kept for its data.
  dayStepOrder: text('day_step_order').array().notNull().default([]),
  // The portal's own key pair for notifications on phones and computers (Web Push, VAPID); made on first start.
  vapidPublicKey: text('vapid_public_key').notNull().default(''),
  vapidPrivateKey: text('vapid_private_key').notNull().default(''),
  // «سپاس»: the monthly allowance and the limits, with a change that waits for the next month (null = the
  // built-in rules, see shared/recognition.ts).
  recognitionRules: jsonb('recognition_rules').$type<StoredRecognitionRules | null>(),
  // The organisation's values a recognition is given for ([] = the built-in five).
  recognitionValues: jsonb('recognition_values').$type<RecognitionValue[]>().notNull().default([]),
  /** Fairness flags the programme's owner has looked at («دیدم») (phase 2, 2.6). */
  recognitionFlagsSeen: jsonb('recognition_flags_seen').$type<string[]>().notNull().default([]),
  /** «جذب و استخدام»'s own settings ({} = the defaults, see shared/recruitment.ts); the people it names are in org_assignments. */
  recruitment: jsonb('recruitment').$type<Partial<RecruitmentSettings>>().notNull().default({}),
  /** What happens to colleagues Rahkaran no longer lists ({} = the defaults, see shared/rahkaran.ts). */
  rahkaran: jsonb('rahkaran').$type<Partial<RahkaranSettings>>().notNull().default({}),
  /** «تارگت فروش»: who sees what, how often it is read, who runs each sales unit ({} = the defaults, see shared/sales.ts). */
  sales: jsonb('sales').$type<Partial<SalesSettings>>().notNull().default({}),
  /** «پیگیری مشتریان»: which fields of the CRM are read, how often, and who is who there ({} = the defaults, see shared/crm.ts). */
  crm: jsonb('crm').$type<Partial<CrmSettings>>().notNull().default({}),
  /** Who held the forms' roles before org_assignments; read once by `adoptOrg` (server/org.ts) and kept for its data. */
  orgStructure: jsonb('org_structure').$type<StoredOrgStructure>().notNull().default({}),
  /** «اداری و منابع انسانی»: the attendance link, the advance list's days and limits ({} = the defaults). */
  hrServices: jsonb('hr_services').$type<Partial<HrSettings> & { lastListReminder?: string; delegations?: Delegation[] }>().notNull().default({}),
  /** Who held the managers' forms' roles before org_assignments; read once by `adoptOrg` and kept for its data. */
  hrCaseRoles: jsonb('hr_case_roles').$type<Partial<CaseRoles>>().notNull().default({}),
  /** «صورت‌جلسات»: reminder days, extension and approval rules, number formats ({} = the defaults, see shared/meetings.ts). */
  meetings: jsonb('meetings').$type<Partial<MeetingSettings>>().notNull().default({}),
  /** Days a colleague stays signed in without opening the portal (null = SESSION_DAYS of .env). */
  sessionDays: integer('session_days'),
  /**
   * When the lists of names this portal kept its roles in (above, the unit pages and the form builder) became
   * assignments, and what could not be matched then; null until `adoptOrg` (server/org.ts) has run.
   */
  orgAdoption: jsonb('org_adoption').$type<OrgAdoption | null>(),
  /** The empty roles in an approval path the admins were told of already (server/orgVacancies.ts). */
  orgVacantTold: jsonb('org_vacant_told').$type<string[]>().notNull().default([]),
});

/**
 * When each outside service (Rahkaran, Active Directory, e-mail, …) last answered and last failed, for
 * «اتصال‌ها» in the settings; kept here so a restart does not forget it.
 */
export const connectionChecks = pgTable('connection_checks', {
  id: text('id').primaryKey(),
  lastOkAt: timestamp('last_ok_at', { withTimezone: true }),
  lastErrorAt: timestamp('last_error_at', { withTimezone: true }),
  lastError: text('last_error').notNull().default(''),
});

// ——— «سازمان و نقش‌ها»: units, roles and who holds them (shared/org.ts, server/org.ts) ———

/**
 * The organisation's units. Records keep a unit's name; this table is what a name means: its fixed id, the
 * names it had before, what it belongs to. `settings.departments` holds the names of the listed ones in order,
 * and both are written together by server/departments.ts.
 */
export const orgUnits = pgTable(
  'org_units',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    parentId: text('parent_id').references((): AnyPgColumn => orgUnits.id, { onDelete: 'set null' }),
    kind: text('kind').$type<UnitKind>().notNull().default('unit'),
    /** In the list of units colleagues are placed in; a deputyship may only group others. */
    listed: boolean('listed').notNull().default(true),
    /** Names it had before, or that were merged into it: old records and files still find it. */
    aliases: text('aliases').array().notNull().default([]),
    position: integer('position').notNull().default(0),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('org_units_name_idx').on(t.name).where(sql`${t.archivedAt} is null`)],
);

/** What someone does in the organisation: a job (seller, unit head) or a duty in a process (a committee's chair). */
export const orgRoles = pgTable('org_roles', {
  id: text('id').primaryKey(), // a built-in's key (shared/org.ts) or 'role-<uuid>'
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  kind: text('kind').$type<OrgRoleKind>().notNull().default('job'),
  scope: text('scope').$type<OrgRoleScope>().notNull().default('company'),
  /** One holder at a time (per unit, for a unit's role). */
  single: boolean('single').notNull().default(false),
  desk: text('desk').$type<Desk>().notNull().default(''),
  /** What its holders may do, on top of their access level. */
  permissions: text('permissions').array().notNull().default([]),
  position: integer('position').notNull().default(1000),
  archivedAt: timestamp('archived_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Who holds which role, where and from when to when. Ended ones stay, as the history. */
export const orgAssignments = pgTable(
  'org_assignments',
  {
    id: serial('id').primaryKey(),
    personId: text('person_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    roleId: text('role_id').notNull().references(() => orgRoles.id, { onDelete: 'cascade' }),
    unitId: text('unit_id').references(() => orgUnits.id, { onDelete: 'cascade' }),
    /** Jalali days, both included; no last day = until further notice. */
    fromDate: text('from_date').notNull(),
    toDate: text('to_date'),
    /** The role the colleague's home page comes from, when they hold more than one. */
    isPrimary: boolean('is_primary').notNull().default(false),
    /** Taken away before its last day, at once. */
    endedAt: timestamp('ended_at', { withTimezone: true }),
    createdById: text('created_by_id').references(() => employees.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('org_assignments_person_idx').on(t.personId), index('org_assignments_role_idx').on(t.roleId)],
);

/** Who created, changed or deleted what in the portal's content, accounts and settings, for the admin. */
export const auditLog = pgTable(
  'audit_log',
  {
    id: serial('id').primaryKey(),
    actorId: text('actor_id').references(() => employees.id, { onDelete: 'set null' }),
    /** The actor's name at the time, so the entry reads the same later. */
    actorName: text('actor_name').notNull(),
    action: text('action').$type<AuditAction>().notNull(),
    entity: text('entity').$type<AuditEntity>().notNull(),
    entityId: text('entity_id'),
    /** What it was about: the item's title, the colleague's name, the settings section. */
    title: text('title').notNull(),
    /** What changed, in words. */
    detail: text('detail').notNull().default(''),
    /** For a setting: its key in shared/settingsCentre.ts and its value before and after, so it can be put back. */
    settingKey: text('setting_key'),
    before: jsonb('before').$type<{ value: unknown }>(),
    after: jsonb('after').$type<{ value: unknown }>(),
    /** The entry this one took back. */
    undoOf: integer('undo_of'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('audit_log_created_idx').on(t.createdAt),
    index('audit_log_entity_idx').on(t.entity, t.entityId),
    index('audit_log_setting_idx').on(t.settingKey, t.id),
  ],
);

/** The reports' summary of a Jalali month, made once at the start of the next month. */
export const reportSummaries = pgTable('report_summaries', {
  month: text('month').primaryKey(), // Jalali YYYY/MM
  data: jsonb('data').$type<MonthlySummary>().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Messages to the suggestions & complaints boxes. An anonymous message keeps no trace of its sender:
 * sender_id stays empty, created_at holds only the day, and the sender follows the answer with a
 * tracking code of which only a hash is stored.
 */
export const suggestions = pgTable(
  'suggestions',
  {
    id: text('id').primaryKey(),
    box: text('box').notNull(),
    kind: text('kind').notNull().default('suggestion'),
    subject: text('subject').notNull(),
    body: text('body').notNull(),
    isAnonymous: boolean('is_anonymous').notNull().default(false),
    senderId: text('sender_id').references(() => employees.id, { onDelete: 'set null' }),
    trackingHash: text('tracking_hash'),
    reply: text('reply'),
    repliedById: text('replied_by_id').references(() => employees.id, { onDelete: 'set null' }),
    repliedAt: timestamp('replied_at', { withTimezone: true }),
    readAt: timestamp('read_at', { withTimezone: true }),
    isClosed: boolean('is_closed').notNull().default(false),
    // Anonymous messages wait here until the daily release, so readers never learn when one was sent.
    released: boolean('released').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('suggestions_box_idx').on(t.box), index('suggestions_sender_idx').on(t.senderId), uniqueIndex('suggestions_tracking_idx').on(t.trackingHash)],
);

/**
 * Each person's own to-do notes: private to them (nobody else, not even an administrator, reads them
 * through the portal) and never assigned to anyone else. A note may point back at the news item,
 * event, course or document it was added from.
 */
export const personalTodos = pgTable(
  'personal_todos',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    note: text('note').notNull().default(''),
    dueDate: text('due_date'), // Jalali YYYY/MM/DD
    sourceType: text('source_type'),
    sourceId: text('source_id'),
    doneAt: timestamp('done_at', { withTimezone: true }),
    // Done notes stay on the page until the person archives them (or the server does, 60 days after
    // they were done); then they are only in «آرشیو».
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    // When the person last brought it back from «آرشیو»; the automatic archiving counts from here too.
    restoredAt: timestamp('restored_at', { withTimezone: true }),
    // The Jalali day the morning reminder went out, so it is sent once.
    remindedOn: text('reminded_on'),
    // The same for the reminder the morning before, when the person asked for it.
    remindedBeforeOn: text('reminded_before_on'),
    // 'day' (the morning of the due date), 'both' (the morning before too) or 'none'.
    remind: text('remind').$type<TodoRemind>().notNull().default('day'),
    // Starred notes come first in their group.
    important: boolean('important').notNull().default(false),
    // Ticking off a repeating note writes the next one ('daily' | 'weekly' | 'monthly').
    repeat: text('repeat').$type<TodoRepeat>(),
    // The day of the month a monthly note keeps, so one for the 31st is back on the 31st after a 30-day month.
    repeatDay: integer('repeat_day'),
    // The repeating note this one was written after; un-ticking that one takes this one back.
    previousId: text('previous_id'),
    steps: jsonb('steps').$type<TodoStep[]>().notNull().default([]),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('personal_todos_user_idx').on(t.userId)],
);

/**
 * «کارهای ارجاعی»: work one colleague hands to another. One row per person it went to; a task sent to
 * several colleagues at once shares a group id. Only the two people on a row ever read it.
 */
export const assignedTasks = pgTable(
  'assigned_tasks',
  {
    id: text('id').primaryKey(),
    groupId: text('group_id').notNull(),
    assignerId: text('assigner_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    assigneeId: text('assignee_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    note: text('note').notNull().default(''),
    dueDate: text('due_date').notNull(), // Jalali YYYY/MM/DD
    status: text('status').$type<TaskStatus>().notNull().default('new'),
    // The short answer that came with the last status (why it was declined, what was done).
    reply: text('reply').notNull().default(''),
    statusAt: timestamp('status_at', { withTimezone: true }),
    // The Jalali day the due-date reminder went out, so it is sent once.
    remindedOn: text('reminded_on'),
    // The Jalali day the «overdue» reminder (the morning after the due date) went out to both sides.
    overdueRemindedOn: text('overdue_reminded_on'),
    // A declined copy the person who handed it over passed on to someone else: the new copy's id.
    reassignedTo: text('reassigned_to'),
    // Each side takes a finished task off its own list; the row goes once both have.
    assignerHiddenAt: timestamp('assigner_hidden_at', { withTimezone: true }),
    assigneeHiddenAt: timestamp('assignee_hidden_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('assigned_tasks_assignee_idx').on(t.assigneeId), index('assigned_tasks_assigner_idx').on(t.assignerId)],
);

/** Ready-made emoji colleagues sent each other from «همکاران آنلاین». */
export const kudos = pgTable(
  'kudos',
  {
    id: serial('id').primaryKey(),
    fromId: text('from_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    toId: text('to_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    // The emoji and its label at the time, so a later change of the list does not rewrite it.
    emoji: text('emoji').notNull(),
    label: text('label').notNull(),
    // The emoji this one answers; an answer cannot itself be answered.
    replyToId: integer('reply_to_id'),
    // The receiver closed its banner (or answered it); until then it waits on their pages for a day.
    dismissedAt: timestamp('dismissed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('kudos_to_idx').on(t.toId, t.createdAt), index('kudos_from_idx').on(t.fromId, t.createdAt), uniqueIndex('kudos_reply_idx').on(t.replyToId)],
);

/**
 * «سپاس»: coins given with a message of thanks. A row is never changed in its substance or deleted: taking
 * one back (the sender, within a few minutes) and reversing one (the programme's owner, with a reason) are
 * moments written on it. So every number is a sum over these rows: what a colleague has left this month
 * is their allowance less what they gave in it, and what they hold is what they were given.
 */
export const recognitions = pgTable(
  'recognitions',
  {
    id: text('id').primaryKey(),
    fromId: text('from_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    toId: text('to_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    amount: integer('amount').notNull(),
    // The Jalali month (YYYY/MM) whose allowance it came out of: the month it was sent in, even when the
    // few minutes for taking it back run into the next one.
    month: text('month').notNull(),
    // «من هم»: the card on the wall this one adds to. It goes to the same colleague and has no message.
    parentId: text('parent_id').references((): AnyPgColumn => recognitions.id, { onDelete: 'cascade' }),
    // The value and its look at the time, so a later change of the list does not rewrite it.
    valueId: text('value_id').notNull(),
    valueLabel: text('value_label').notNull(),
    valueTone: text('value_tone').notNull(),
    message: text('message').notNull().default(''),
    // On the wall for everyone, or only between the two of them (nobody else reads it, administrators included).
    isPublic: boolean('is_public').notNull().default(true),
    // Until this moment the sender can take it back; the receiver is told (and the wall shows it) only after.
    deliverAt: timestamp('deliver_at', { withTimezone: true }).notNull(),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    // The receiver broke the seal and read it.
    openedAt: timestamp('opened_at', { withTimezone: true }),
    // The receiver's own answer to it ('' = none yet), one of WISH_REACTIONS.
    reaction: text('reaction').notNull().default(''),
    withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
    // The receiver took a public one off the wall.
    hiddenAt: timestamp('hidden_at', { withTimezone: true }),
    reversedAt: timestamp('reversed_at', { withTimezone: true }),
    reversedById: text('reversed_by_id').references(() => employees.id, { onDelete: 'set null' }),
    reverseReason: text('reverse_reason').notNull().default(''),
    // «گزارش»: the receiver asked the programme's owner to look at it. From then on the owner reads this
    // one, private or not, until they have dealt with it (closed it, or reversed the recognition).
    reportedAt: timestamp('reported_at', { withTimezone: true }),
    reportNote: text('report_note').notNull().default(''),
    reportClosedAt: timestamp('report_closed_at', { withTimezone: true }),
    reportClosedById: text('report_closed_by_id').references(() => employees.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('recognitions_from_idx').on(t.fromId, t.month),
    index('recognitions_to_idx').on(t.toId, t.createdAt),
    index('recognitions_wall_idx').on(t.deliverAt),
    index('recognitions_parent_idx').on(t.parentId),
    // What the scheduler looks for every minute: sent, not taken back, not handed over yet.
    index('recognitions_due_idx').on(t.deliverAt).where(sql`${t.deliveredAt} is null and ${t.withdrawnAt} is null`),
    // One «من هم» per colleague and card (one that was taken back does not count).
    uniqueIndex('recognitions_join_idx').on(t.parentId, t.fromId).where(sql`${t.parentId} is not null and ${t.withdrawnAt} is null`),
  ],
);

/** One row per colleague, Jalali month and kind once a reminder of «سپاس» has gone out, so it goes once. */
export const recognitionReminders = pgTable(
  'recognition_reminders',
  {
    userId: text('user_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    month: text('month').notNull(), // Jalali YYYY/MM
    kind: text('kind').notNull(), // 'mid' | 'last'
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.month, t.kind] })],
);

/**
 * «تابلوی اعلانات»: a short notice (not a news item) shown in full on the dashboard of its audience
 * between its first and last day. It never appears in the news list.
 */
export const notices = pgTable(
  'notices',
  {
    id: text('id').primaryKey(),
    text: text('text').notNull(),
    // Who it is from, as shown under the text (e.g. «واحد اداری»); empty shows nothing.
    sender: text('sender').notNull().default(''),
    // Shown first and highlighted.
    important: boolean('important').notNull().default(false),
    // Same audience rules as news (shared/audience.ts); all empty is everyone.
    targetDepartments: text('target_departments').array().notNull().default([]),
    targetLocations: text('target_locations').array().notNull().default([]),
    targetRoles: text('target_roles').array().notNull().default([]),
    targetUserIds: text('target_user_ids').array().notNull().default([]),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
    // The publisher asked for a bell notification; it goes out once, when the notice starts.
    notify: boolean('notify').notNull().default(false),
    notifiedAt: timestamp('notified_at', { withTimezone: true }),
    // Set once open pages were told the notice started, so a scheduled one shows on time.
    startedAt: timestamp('started_at', { withTimezone: true }),
    createdById: text('created_by_id').references(() => employees.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('notices_ends_at_idx').on(t.endsAt)],
);

/** A colleague pressed «دیدم» on a notice; it folds away on their dashboard. */
export const noticeDismissals = pgTable(
  'notice_dismissals',
  {
    noticeId: text('notice_id').notNull().references(() => notices.id, { onDelete: 'cascade' }),
    employeeId: text('employee_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.noticeId, t.employeeId] })],
);

/**
 * «رویداد ویژه» (e.g. Yalda night): one page a year with competitions, a jury and a big screen.
 * Nobody but its organizers sees a draft; the administrator switches it on («فعال کن») when it should open.
 */
export const specialEvents = pgTable('special_events', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  theme: text('theme').$type<EventTheme>().notNull().default('yalda'),
  intro: text('intro').notNull().default(''),
  status: text('status').$type<EventStatus>().notNull().default('draft'),
  programDate: text('program_date').notNull(), // Jalali YYYY/MM/DD
  programTime: text('program_time').notNull().default('15:00'),
  programPlace: text('program_place').notNull().default(''),
  signupEnd: text('signup_end').notNull(), // Jalali, last day of signup
  showUntil: text('show_until').notNull(), // Jalali, last day in the menu
  // While a draft, organizers may look at the page as it will be in another phase (the rehearsal).
  testPhase: text('test_phase').$type<EventPhase>(),
  organizerIds: text('organizer_ids').array().notNull().default([]),
  // The jury of every competition: 3 or 5 colleagues, one of them its head. Jurors take part in nothing.
  juryIds: text('jury_ids').array().notNull().default([]),
  juryHeadId: text('jury_head_id'),
  // A photo chosen for a juror instead of their profile photo.
  juryPhotos: jsonb('jury_photos').$type<Record<string, string>>().notNull().default({}),
  screen: jsonb('screen').$type<ScreenState>(),
  // Reminders that went out once («signup», «program»), so they are not sent again.
  sentReminders: text('sent_reminders').array().notNull().default([]),
  // «انتخاب‌های یلدا»: when the shortlists were made, shown to everyone, and the jury's votes closed.
  awardsShortlistedAt: timestamp('awards_shortlisted_at', { withTimezone: true }),
  awardsPublishedAt: timestamp('awards_published_at', { withTimezone: true }),
  awardsClosedAt: timestamp('awards_closed_at', { withTimezone: true }),
  // «چند دانه؟»: a number everyone guesses before the program (empty question = no game); the answer is
  // written only when it is opened on stage.
  guessQuestion: text('guess_question').notNull().default(''),
  guessAnswer: integer('guess_answer'),
  guessRevealedAt: timestamp('guess_revealed_at', { withTimezone: true }),
  // What each colleague may send (songs, wishes, ideas) where the organizers changed the usual number.
  limits: jsonb('limits').$type<Partial<EventLimits>>().notNull().default({}),
  // The big screen's effects (how strong, how long, with sound) where the organizers changed the usual choice.
  effects: jsonb('effects').$type<Partial<EventEffects>>().notNull().default({}),
  // «برندگان همگانی شب»: how many win and what a right prediction or guess is worth, where the organizers changed the usual.
  overall: jsonb('overall').$type<Partial<EventOverall>>().notNull().default({}),
  // «برنامهٔ امشب»: what happens when on the night, shown on the page and the big screen.
  schedule: jsonb('schedule').$type<ScheduleItem[]>().notNull().default([]),
  // «مسابقهٔ همه‌با‌هم»: the question on now, when it closes and whether its answer is shown.
  quizState: jsonb('quiz_state').$type<QuizState>(),
  // The news draft of the closing report, made from the event's page (kept to refresh it, not make another).
  closingNewsId: text('closing_news_id'),
  // When the overall winners were written to event_honors, before the childhood photos (part of their points) went.
  honorsKeptAt: timestamp('honors_kept_at', { withTimezone: true }),
  activatedAt: timestamp('activated_at', { withTimezone: true }),
  createdById: text('created_by_id').references(() => employees.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/** One competition of an event (FIFA, pantomime…), built from a form; release 1 plays them as a knockout. */
export const eventCompetitions = pgTable(
  'event_competitions',
  {
    id: text('id').primaryKey(),
    eventId: text('event_id').notNull().references(() => specialEvents.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    icon: text('icon').notNull().default('🏆'),
    rules: text('rules').notNull().default(''),
    kind: text('kind').$type<EntryKind>().notNull().default('individual'),
    teamMin: integer('team_min').notNull().default(1),
    teamMax: integer('team_max').notNull().default(1),
    // Entries (people or teams) that play; more go on the waiting list.
    capacity: integer('capacity').notNull().default(8),
    scoring: text('scoring').$type<Scoring>().notNull().default('points'),
    tieRule: text('tie_rule').$type<TieRule>().notNull().default('organizer'),
    thirdPlace: boolean('third_place').notNull().default(false),
    stagePolicy: text('stage_policy').$type<StagePolicy>().notNull().default('final'),
    // Knockout, a points table (everyone plays everyone) or a ranking (each performs alone).
    format: text('format').$type<Format>().notNull().default('knockout'),
    rankBy: text('rank_by').$type<RankBy>().notNull().default('high'),
    // When first place of a table or ranking is shared, the one the organizers or jury picked.
    championPickId: text('champion_pick_id'),
    // The pantomime's words (only organizers and jurors see them), and those already shown.
    words: text('words').array().notNull().default([]),
    usedWords: text('used_words').array().notNull().default([]),
    // Where and from when daytime matches are played, and how long each takes.
    dayPlace: text('day_place').notNull().default(''),
    dayStart: text('day_start').notNull().default('10:00'),
    slotMinutes: integer('slot_minutes').notNull().default(20),
    sortOrder: integer('sort_order').notNull().default(0),
    drawnAt: timestamp('drawn_at', { withTimezone: true }),
    // Off once an organizer takes a draw back after signup closed: from then on they draw and publish by
    // hand, so the minute job does not draw again behind them while they add someone.
    autoDraw: boolean('auto_draw').notNull().default(true),
    // Everyone sees the bracket from here on (before it, only organizers and the jury).
    publishedAt: timestamp('published_at', { withTimezone: true }),
    championAnnouncedAt: timestamp('champion_announced_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('event_competitions_event_idx').on(t.eventId)],
);

/** A person or a team signed up for a competition. Over capacity, it waits («waitlist») in order of signing up. */
export const eventEntries = pgTable(
  'event_entries',
  {
    id: text('id').primaryKey(),
    competitionId: text('competition_id').notNull().references(() => eventCompetitions.id, { onDelete: 'cascade' }),
    name: text('name').notNull().default(''),
    // A ready-made badge («emoji:🍉») or an uploaded picture.
    image: text('image').notNull().default(''),
    // «عکس گروه»: a photo of the team itself, put up by any of its members (besides the badge above).
    photo: text('photo').notNull().default(''),
    photoAt: timestamp('photo_at', { withTimezone: true }),
    captainId: text('captain_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    status: text('status').$type<'in' | 'waitlist'>().notNull().default('in'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('event_entries_competition_idx').on(t.competitionId)],
);

/** Who is in an entry; one place per person in each competition. */
export const eventEntryMembers = pgTable(
  'event_entry_members',
  {
    competitionId: text('competition_id').notNull().references(() => eventCompetitions.id, { onDelete: 'cascade' }),
    employeeId: text('employee_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    entryId: text('entry_id').notNull().references(() => eventEntries.id, { onDelete: 'cascade' }),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.competitionId, t.employeeId] }), index('event_entry_members_entry_idx').on(t.entryId)],
);

/** A match of a knockout bracket; later rounds are filled in as winners go through (shared/specialEvents.ts). */
export const eventMatches = pgTable(
  'event_matches',
  {
    id: text('id').primaryKey(),
    competitionId: text('competition_id').notNull().references(() => eventCompetitions.id, { onDelete: 'cascade' }),
    round: integer('round').notNull(),
    slot: integer('slot').notNull(),
    third: boolean('third').notNull().default(false),
    entryA: text('entry_a').references(() => eventEntries.id, { onDelete: 'set null' }),
    entryB: text('entry_b').references(() => eventEntries.id, { onDelete: 'set null' }),
    scoreA: integer('score_a'),
    scoreB: integer('score_b'),
    // Penalties (or another tie-break) when the scores were level.
    tieA: integer('tie_a'),
    tieB: integer('tie_b'),
    winnerId: text('winner_id'),
    bye: boolean('bye').notNull().default(false),
    // A result is in (a draw of a points table has no winner; a ranking's value is scoreA).
    done: boolean('done').notNull().default(false),
    // Won because the other side did not come («برد فنی»).
    walkover: boolean('walkover').notNull().default(false),
    // Being played on stage now; the remote moves the score.
    live: boolean('live').notNull().default(false),
    onStage: boolean('on_stage').notNull().default(false),
    // When a stage match began on the night: first shown on the big screen or first live score. Its
    // predictions close then (not at the program's start, so a final whose sides are known late still has them).
    startedAt: timestamp('started_at', { withTimezone: true }),
    day: text('day').notNull().default(''), // Jalali
    time: text('time').notNull().default(''), // HH:MM
    place: text('place').notNull().default(''),
    resultById: text('result_by_id'),
    resultAt: timestamp('result_at', { withTimezone: true }),
    remindedAt: timestamp('reminded_at', { withTimezone: true }),
    overdueRemindedAt: timestamp('overdue_reminded_at', { withTimezone: true }),
    // The pair the players were last told about, so «حریف شما» goes once per pairing.
    announcedPair: text('announced_pair'),
  },
  (t) => [index('event_matches_competition_idx').on(t.competitionId)],
);

/** «اعتراض به نتیجه»: a player asks the jury to look at a result again. */
export const eventObjections = pgTable(
  'event_objections',
  {
    id: text('id').primaryKey(),
    eventId: text('event_id').notNull().references(() => specialEvents.id, { onDelete: 'cascade' }),
    matchId: text('match_id').notNull().references(() => eventMatches.id, { onDelete: 'cascade' }),
    byId: text('by_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    text: text('text').notNull(),
    status: text('status').$type<'open' | 'accepted' | 'rejected'>().notNull().default('open'),
    decidedById: text('decided_by_id'),
    decision: text('decision').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
  },
  (t) => [index('event_objections_event_idx').on(t.eventId)],
);

/** What organizers and jurors changed (results, corrections, draws), with the reason they gave. */
export const eventLog = pgTable(
  'event_log',
  {
    id: serial('id').primaryKey(),
    eventId: text('event_id').notNull().references(() => specialEvents.id, { onDelete: 'cascade' }),
    matchId: text('match_id'),
    byId: text('by_id'),
    action: text('action').notNull(),
    detail: text('detail').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('event_log_event_idx').on(t.eventId)],
);

/**
 * A big screen in the hall. It has no account: it shows a 4-digit code, an organizer types the code on
 * their phone, and from then on the screen only displays the event (it can change nothing).
 */
export const eventScreens = pgTable('event_screens', {
  id: text('id').primaryKey(),
  tokenHash: text('token_hash').notNull().unique(),
  code: text('code').notNull(),
  eventId: text('event_id').references(() => specialEvents.id, { onDelete: 'cascade' }),
  // Or a meeting (the TV of the meeting room, «صورت‌جلسات»): the screen shows its agenda and open actions.
  meetingId: text('meeting_id').references((): AnyPgColumn => meetings.id, { onDelete: 'cascade' }),
  pairedById: text('paired_by_id'),
  pairedAt: timestamp('paired_at', { withTimezone: true }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/** A category of «انتخاب‌های یلدا» (خوش‌تیپ‌ترین…): colleagues nominate, the jury chooses. */
export const eventAwards = pgTable(
  'event_awards',
  {
    id: text('id').primaryKey(),
    eventId: text('event_id').notNull().references(() => specialEvents.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    icon: text('icon').notNull().default('🏅'),
    description: text('description').notNull().default(''),
    sortOrder: integer('sort_order').notNull().default(0),
    // Worked out when the votes close; nobody sees it until it is opened on stage (revealedAt).
    winnerId: text('winner_id').references(() => employees.id, { onDelete: 'set null' }),
    // A tie the head of the jury has to settle, and the head's pick.
    tieIds: text('tie_ids').array().notNull().default([]),
    pickedId: text('picked_id'),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    revealedAt: timestamp('revealed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('event_awards_event_idx').on(t.eventId)],
);

/** One colleague's nomination in a category (one per category, changeable); who nominated is never shown. */
export const eventNominations = pgTable(
  'event_nominations',
  {
    id: text('id').primaryKey(),
    awardId: text('award_id').notNull().references(() => eventAwards.id, { onDelete: 'cascade' }),
    nominatorId: text('nominator_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    nomineeId: text('nominee_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    // A line for the jury only; the jury hides one that is not kind.
    reason: text('reason').notNull().default(''),
    hidden: boolean('hidden').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('event_nominations_award_nominator_idx').on(t.awardId, t.nominatorId), index('event_nominations_nominee_idx').on(t.awardId, t.nomineeId)],
);

/** The shortlist of a category: the most nominated, or added by the jury; kept when removed or stepped down. */
export const eventNominees = pgTable(
  'event_nominees',
  {
    awardId: text('award_id').notNull().references(() => eventAwards.id, { onDelete: 'cascade' }),
    employeeId: text('employee_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    source: text('source').$type<'auto' | 'jury'>().notNull().default('auto'),
    rank: integer('rank').notNull().default(0),
    addedById: text('added_by_id'),
    note: text('note').notNull().default(''),
    // Stepped down (or asked to be left out of nominations), or taken off by the jury with a reason.
    withdrawn: boolean('withdrawn').notNull().default(false),
    removedById: text('removed_by_id'),
    removedReason: text('removed_reason').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.awardId, t.employeeId] })],
);

/** A juror's secret vote in a category (changeable until the votes close). */
export const eventAwardVotes = pgTable(
  'event_award_votes',
  {
    awardId: text('award_id').notNull().references(() => eventAwards.id, { onDelete: 'cascade' }),
    jurorId: text('juror_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    nomineeId: text('nominee_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.awardId, t.jurorId] })],
);

/** Colleagues who asked not to be put in any category of an event. */
export const eventAwardOptOuts = pgTable(
  'event_award_opt_outs',
  {
    eventId: text('event_id').notNull().references(() => specialEvents.id, { onDelete: 'cascade' }),
    employeeId: text('employee_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.eventId, t.employeeId] })],
);

/** A song suggested for the night; others vote «من هم». The same song twice is caught by `key`. */
export const eventSongs = pgTable(
  'event_songs',
  {
    id: text('id').primaryKey(),
    eventId: text('event_id').notNull().references(() => specialEvents.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    artist: text('artist').notNull().default(''),
    note: text('note').notNull().default(''),
    key: text('key').notNull(),
    byId: text('by_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    // Shown without the name of whoever suggested it.
    anonymous: boolean('anonymous').notNull().default(false),
    hidden: boolean('hidden').notNull().default(false),
    playedAt: timestamp('played_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('event_songs_key_idx').on(t.eventId, t.key)],
);

export const eventSongVotes = pgTable(
  'event_song_votes',
  {
    songId: text('song_id').notNull().references(() => eventSongs.id, { onDelete: 'cascade' }),
    employeeId: text('employee_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.songId, t.employeeId] })],
);

/** «امسال چه کنیم؟»: an idea for the program, liked by others, answered by the organizers. */
export const eventIdeas = pgTable(
  'event_ideas',
  {
    id: text('id').primaryKey(),
    eventId: text('event_id').notNull().references(() => specialEvents.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<IdeaKind>().notNull().default('other'),
    text: text('text').notNull(),
    byId: text('by_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    anonymous: boolean('anonymous').notNull().default(false),
    hidden: boolean('hidden').notNull().default(false),
    // «انجام می‌دهیم», with an optional line from the organizers.
    doing: boolean('doing').notNull().default(false),
    reply: text('reply').notNull().default(''),
    repliedById: text('replied_by_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('event_ideas_event_idx').on(t.eventId)],
);

export const eventIdeaLikes = pgTable(
  'event_idea_likes',
  {
    ideaId: text('idea_id').notNull().references(() => eventIdeas.id, { onDelete: 'cascade' }),
    employeeId: text('employee_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.ideaId, t.employeeId] })],
);

/** «پیش‌بینی برنده»: who a colleague thinks wins a match (an entry, or «draw» in a points table). */
export const eventPredictions = pgTable(
  'event_predictions',
  {
    matchId: text('match_id').notNull().references(() => eventMatches.id, { onDelete: 'cascade' }),
    employeeId: text('employee_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    pick: text('pick').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.matchId, t.employeeId] })],
);

/** One colleague's guess for the event's «چند دانه؟» game; changeable until the program starts. */
export const eventGuesses = pgTable(
  'event_guesses',
  {
    eventId: text('event_id').notNull().references(() => specialEvents.id, { onDelete: 'cascade' }),
    employeeId: text('employee_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    value: integer('value').notNull(),
    // The last change: of two equally close guesses, the earlier one wins.
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.eventId, t.employeeId] })],
);

/**
 * «نشان‌های رویداد»: a place or title a colleague won at an event (shared/eventHonors.ts) and what the
 * portal's administrator decided about it; an approved one is a badge in their profile.
 */
export const eventHonors = pgTable(
  'event_honors',
  {
    eventId: text('event_id').notNull().references(() => specialEvents.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    employeeId: text('employee_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    icon: text('icon').notNull(),
    label: text('label').notNull(),
    // The event as it was when the badge was decided («شب یلدا ۱۴۰۵»), so a badge never moves to another year.
    eventName: text('event_name').notNull(),
    eventDate: text('event_date').notNull(), // Jalali
    status: text('status').$type<HonorStatus>().notNull().default('waiting'),
    decidedById: text('decided_by_id').references(() => employees.id, { onDelete: 'set null' }),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    // The winner is told once, however often the decision changes.
    notifiedAt: timestamp('notified_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.eventId, t.key, t.employeeId] })],
);

/** «فال حافظ»: the one verse each colleague drew on an event (one fal a night). */
export const eventFals = pgTable(
  'event_fals',
  {
    eventId: text('event_id').notNull().references(() => specialEvents.id, { onDelete: 'cascade' }),
    employeeId: text('employee_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    verse: integer('verse').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.eventId, t.employeeId] })],
);

/** A question of the event's «مسابقهٔ همه‌با‌هم», written by the organizers before the night. */
export const eventQuizQuestions = pgTable(
  'event_quiz_questions',
  {
    id: text('id').primaryKey(),
    eventId: text('event_id').notNull().references(() => specialEvents.id, { onDelete: 'cascade' }),
    sortOrder: integer('sort_order').notNull().default(0),
    text: text('text').notNull(),
    options: text('options').array().notNull(),
    correct: integer('correct').notNull(),
    seconds: integer('seconds').notNull().default(20),
    askedAt: timestamp('asked_at', { withTimezone: true }),
  },
  (t) => [index('event_quiz_questions_event_idx').on(t.eventId)],
);

/** One colleague's answer to one question, with how long it took (for the speed points). */
export const eventQuizAnswers = pgTable(
  'event_quiz_answers',
  {
    questionId: text('question_id').notNull().references(() => eventQuizQuestions.id, { onDelete: 'cascade' }),
    employeeId: text('employee_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    choice: integer('choice').notNull(),
    ms: integer('ms').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.questionId, t.employeeId] })],
);

/** «آرزوهای یلدا»: a short wish for the new year; on the wall (and the big screen) once an organizer approves it. */
export const eventWishes = pgTable(
  'event_wishes',
  {
    id: text('id').primaryKey(),
    eventId: text('event_id').notNull().references(() => specialEvents.id, { onDelete: 'cascade' }),
    byId: text('by_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    text: text('text').notNull(),
    anonymous: boolean('anonymous').notNull().default(false),
    status: text('status').$type<WishStatus>().notNull().default('pending'),
    decidedById: text('decided_by_id'),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('event_wishes_event_idx').on(t.eventId)],
);

/** «گردونهٔ شانس»: one turn of the wheel on the night, with the names that ran on the screen before the winner. */
export const eventWheelSpins = pgTable(
  'event_wheel_spins',
  {
    id: text('id').primaryKey(),
    eventId: text('event_id').notNull().references(() => specialEvents.id, { onDelete: 'cascade' }),
    winnerId: text('winner_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    prize: text('prize').notNull().default(''),
    reel: text('reel').array().notNull(),
    // Not in the hall when the name came up: the wheel turns again, and this name stays out.
    absent: boolean('absent').notNull().default(false),
    byId: text('by_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('event_wheel_spins_event_idx').on(t.eventId)],
);

/**
 * «این بچه کیه؟»: a volunteer's childhood photo. Only the organizers see it until it is shown on the big
 * screen; the rows and the files are deleted once the event's page closes.
 */
export const eventKidPhotos = pgTable(
  'event_kid_photos',
  {
    id: text('id').primaryKey(),
    eventId: text('event_id').notNull().references(() => specialEvents.id, { onDelete: 'cascade' }),
    employeeId: text('employee_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    // The names offered on the phones, fixed when the photo is first shown.
    options: text('options').array().notNull().default([]),
    shownAt: timestamp('shown_at', { withTimezone: true }),
    revealedAt: timestamp('revealed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('event_kid_photos_person_idx').on(t.eventId, t.employeeId)],
);

/** One colleague's guess of whose childhood photo it is (changeable until the answer is shown). */
export const eventKidGuesses = pgTable(
  'event_kid_guesses',
  {
    photoId: text('photo_id').notNull().references(() => eventKidPhotos.id, { onDelete: 'cascade' }),
    employeeId: text('employee_id').notNull().references(() => employees.id, { onDelete: 'cascade' }),
    pick: text('pick').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.photoId, t.employeeId] })],
);

/**
 * The staff as the last sync read them from Rahkaran's view, replaced on every sync. Kept so a manager
 * can link a colleague by hand without asking SQL Server again, and to fill in a newly linked colleague.
 * Dates are Jalali 'YYYY/MM/DD' ('' when Rahkaran has none or a placeholder).
 */
export const rahkaranPeople = pgTable('rahkaran_people', {
  partyId: integer('party_id').primaryKey(),
  employeeCode: text('employee_code').notNull().default(''),
  /** The Windows (AD) username, normalized like portal usernames: lower case, without the domain. */
  domainUserName: text('domain_user_name').notNull().default(''),
  firstName: text('first_name').notNull().default(''),
  lastName: text('last_name').notNull().default(''),
  email: text('email').notNull().default(''),
  mobile: text('mobile').notNull().default(''),
  birthDate: text('birth_date').notNull().default(''),
  hireDate: text('hire_date').notNull().default(''),
  syncedAt: timestamp('synced_at', { withTimezone: true }).notNull().defaultNow(),
});

/** One run of the Rahkaran sync (automatic or «همگام‌سازی الان»), for the status shown to managers. */
export const rahkaranSyncs = pgTable('rahkaran_syncs', {
  id: serial('id').primaryKey(),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
  /** Who pressed «همگام‌سازی الان»; null for the daily run. */
  actorId: text('actor_id').references(() => employees.id, { onDelete: 'set null' }),
  ok: boolean('ok').notNull(),
  error: text('error').notNull().default(''),
  /** How many rows the view had, and what the run did (server/rahkaran.ts `SyncCounts`). */
  counts: jsonb('counts').$type<Record<string, number>>().notNull().default({}),
  /** Set when the list looked incomplete, so nobody was deactivated: 'shorter' or 'many'. */
  hold: text('hold').$type<RahkaranHold>(),
});

// ——— «تارگت فروش»: a copy of Rahkaran's sales views (server/sales/), replaced by every sync. Amounts are rials;
// days are Jalali 'YYYY/MM/DD'. People are PartyIDs, also of someone the portal does not know. ———

/** The sales units the views name, with their latest name. */
export const salesUnits = pgTable('sales_units', {
  code: text('code').primaryKey(),
  name: text('name').notNull(),
});

/** One month's target, by money and by number (null: none by that): of a person, of a whole unit (no person) or of the whole company (neither). */
export const salesTargets = pgTable(
  'sales_targets',
  {
    id: serial('id').primaryKey(),
    year: integer('year').notNull(),
    month: integer('month').notNull(),
    unitCode: text('unit_code'),
    partyId: integer('party_id'),
    amount: bigint('amount', { mode: 'number' }),
    quantity: doublePrecision('quantity'),
  },
  (t) => [index('sales_targets_year_idx').on(t.year)],
);

/** What a person sold on a day in a unit; returns make it negative. */
export const salesDaily = pgTable(
  'sales_daily',
  {
    id: serial('id').primaryKey(),
    day: text('day').notNull(),
    unitCode: text('unit_code'),
    partyId: integer('party_id'),
    amount: bigint('amount', { mode: 'number' }),
    quantity: doublePrecision('quantity'),
  },
  (t) => [index('sales_daily_day_idx').on(t.day)],
);

export const salesUnitMembers = pgTable('sales_unit_members', {
  id: serial('id').primaryKey(),
  unitCode: text('unit_code').notNull(),
  partyId: integer('party_id').notNull(),
  fromDay: text('from_day').notNull().default(''),
  /** Null while they are still in the unit. */
  toDay: text('to_day'),
});

/** One reading of the sales views, for the status in the settings and to know when the next one is due. */
export const salesSyncs = pgTable('sales_syncs', {
  id: serial('id').primaryKey(),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
  /** Who pressed «خواندن دوباره»; null for the scheduled ones. */
  actorId: text('actor_id').references(() => employees.id, { onDelete: 'set null' }),
  /** All days were read, not only the last two months. */
  full: boolean('full').notNull(),
  ok: boolean('ok').notNull(),
  error: text('error').notNull().default(''),
  counts: jsonb('counts').$type<Record<string, number>>().notNull().default({}),
});

/**
 * What was celebrated already, so nothing is announced twice: `subject` is 'company', 'unit:<code>' or
 * 'person:<party>' (with '#quantity' after it for the target by number), `step` the share of the month's target. A row with step 0 marks a warning that was sent.
 */
export const salesMoments = pgTable(
  'sales_moments',
  {
    id: serial('id').primaryKey(),
    subject: text('subject').notNull(),
    year: integer('year').notNull(),
    month: integer('month').notNull(),
    step: integer('step').notNull(),
    /** The day it was reached (Jalali); '' when it was already so at the first reading, which is not news. */
    day: text('day').notNull().default(''),
  },
  (t) => [uniqueIndex('sales_moments_once').on(t.subject, t.year, t.month, t.step)],
);

// ——— «پیگیری مشتریان»: a copy of the CRM's open records around today (server/crm/), replaced by every reading. ———

export const crmItems = pgTable(
  'crm_items',
  {
    module: text('module').$type<CrmModule>().notNull(),
    recordId: text('record_id').notNull(),
    subject: text('subject').notNull(),
    customer: text('customer').notNull().default(''),
    /** The CRM's own user id; the settings say which colleague that is. */
    ownerId: text('owner_id').notNull(),
    ownerName: text('owner_name').notNull().default(''),
    /** Jalali 'YYYY/MM/DD', and 'HH:MM' or ''. */
    day: text('day').notNull(),
    time: text('time').notNull().default(''),
  },
  (t) => [primaryKey({ columns: [t.module, t.recordId] }), index('crm_items_owner_idx').on(t.ownerId)],
);

export const crmSyncs = pgTable('crm_syncs', {
  id: serial('id').primaryKey(),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
  /** Who pressed «خواندن دوباره»; null for the scheduled ones. */
  actorId: text('actor_id').references(() => employees.id, { onDelete: 'set null' }),
  ok: boolean('ok').notNull(),
  error: text('error').notNull().default(''),
  counts: jsonb('counts').$type<Partial<Record<CrmModule, number>>>().notNull().default({}),
});

/**
 * «درخواست نیرو» (F-HR-010): a unit asks for staff, and the request goes through its approval chain
 * (shared/recruitment.ts). A request is never deleted; it ends rejected, cancelled or, once filled, closed.
 */
export const staffingRequests = pgTable(
  'staffing_requests',
  {
    id: text('id').primaryKey(),
    /** «۱۴۰۵/۰۱۲», unique; also the «شماره فرم طرح‌ریزی» of the later recruitment forms. */
    number: text('number').notNull().unique(),
    department: text('department').notNull(),
    requesterId: text('requester_id').references(() => employees.id, { onDelete: 'set null' }),
    /** The requester's name at the time, so the printed form reads the same later. */
    requesterName: text('requester_name').notNull(),
    /** The day the request was first sent (Jalali), the «تاریخ درخواست» of the form. */
    requestDate: text('request_date').notNull(),
    jobTitle: text('job_title').notNull(),
    headcount: integer('headcount').notNull(),
    /** «توضیحات»: what is wanted beyond the job's description (experience, skills, education). */
    jobNotes: text('job_notes').notNull().default(''),
    /** «علت درخواست نیرو». */
    reason: text('reason').notNull(),
    origin: text('origin').$type<RequestOrigin>().notNull().default('unit'),
    proposedGrade: integer('proposed_grade').$type<Grade>().notNull(),
    /** The grade HR settled on (null until the HR step approves). */
    grade: integer('grade').$type<Grade>(),
    status: text('status').$type<RequestStatus>().notNull().default('pending'),
    /** The steps fixed when the request was (last) sent, and the one it waits on now. */
    steps: text('steps').array().$type<string[]>().notNull().default([]),
    stepIndex: integer('step_index').notNull().default(0),
    /** Who already approved the current step, where every approver must (the final step set to «همه»). */
    stepApprovedBy: text('step_approved_by').array().notNull().default([]),
    /** When the current step began, for reminders and «منتظر از». */
    stepSince: timestamp('step_since', { withTimezone: true }).notNull().defaultNow(),
    /** The last reminder about the current step. */
    remindedAt: timestamp('reminded_at', { withTimezone: true }),
    /** The version of the form's path it is on (process_form_versions); none for one sent before v3.38.0. */
    formVersion: integer('form_version'),
    /** The signatures so far of a step several people sign. */
    signatures: jsonb('signatures').$type<Record<string, CaseSignature>>().notNull().default({}),
    formCode: text('form_code').notNull(),
    formRevision: text('form_revision').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('staffing_requests_status_idx').on(t.status), index('staffing_requests_department_idx').on(t.department)],
);

/**
 * What happened on a recruitment record, in order: every submission, approval (the electronic signature),
 * rejection, return and closing. Rows are only ever added; a correction is a new row.
 */
export const recruitmentEvents = pgTable(
  'recruitment_events',
  {
    id: serial('id').primaryKey(),
    /** 'staffing_request' or 'application'; the later recruitment forms add their own kinds. */
    recordType: text('record_type').notNull(),
    recordId: text('record_id').notNull(),
    step: text('step'),
    action: text('action').$type<EventAction | ApplicationAction | PlanAction | OnboardingAction>().notNull(),
    actorId: text('actor_id').references(() => employees.id, { onDelete: 'set null' }),
    /** The actor's name and position at the time. */
    actorName: text('actor_name').notNull(),
    actorPosition: text('actor_position').notNull().default(''),
    comment: text('comment').notNull().default(''),
    /** The grade HR set with its approval. */
    grade: integer('grade').$type<Grade>(),
    /** What an application event set: the new stage, or the resume grade («B»). */
    value: text('value'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('recruitment_events_record_idx').on(t.recordType, t.recordId)],
);

/**
 * A person who sent a resume (shared/candidates.ts). One candidate can apply for several posts; their
 * personal details are removed five years after their last application closed, unless they were hired.
 */
export const candidates = pgTable(
  'candidates',
  {
    id: text('id').primaryKey(),
    fullName: text('full_name').notNull(),
    /** Digits only («09123456789»), to find someone who applied before. */
    mobile: text('mobile').notNull().default(''),
    email: text('email').notNull().default(''),
    createdById: text('created_by_id').references(() => employees.id, { onDelete: 'set null' }),
    /** When the retention period ended and the person's details, files and interview notes were removed. */
    purgedAt: timestamp('purged_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('candidates_mobile_idx').on(t.mobile), index('candidates_email_idx').on(t.email)],
);

/** A candidate's place in one staffing request: source, screening, the unit manager's look, stage and status. */
export const applications = pgTable(
  'applications',
  {
    id: text('id').primaryKey(),
    requestId: text('request_id')
      .notNull()
      .references(() => staffingRequests.id),
    candidateId: text('candidate_id')
      .notNull()
      .references(() => candidates.id, { onDelete: 'cascade' }),
    /** S-HR-001: where the resume came from. */
    source: text('source').notNull().default(''),
    stage: text('stage').$type<ApplicationStage>().notNull().default('received'),
    status: text('status').$type<ApplicationStatus>().notNull().default('active'),
    resumeGrade: text('resume_grade').$type<ResumeGrade>(),
    screening: text('screening').$type<Screening>().notNull().default('pending'),
    /** Why the resume, or the candidate at a later stage, was turned down; required for the audit. */
    rejectReason: text('reject_reason').notNull().default(''),
    managerReview: text('manager_review').$type<ManagerReview>().notNull().default('none'),
    managerReviewById: text('manager_review_by_id').references(() => employees.id, { onDelete: 'set null' }),
    managerReviewAt: timestamp('manager_review_at', { withTimezone: true }),
    /** When the application stopped moving (rejected, withdrawn, hired); the 5-year clock starts here. */
    closedAt: timestamp('closed_at', { withTimezone: true }),
    /** F-HR-003 «نظر نهایی»: grade 1 by the CEO / deputy CEO, grade 2 by the HR manager. */
    finalDecision: text('final_decision').$type<Verdict>(),
    decidedById: text('decided_by_id').references(() => employees.id, { onDelete: 'set null' }),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    /** The hire (P-HR-001 5-5): first working day (Jalali), probation in months, the check of the degrees. */
    hireStartDate: text('hire_start_date'),
    probationMonths: integer('probation_months'),
    degreeVerified: boolean('degree_verified').notNull().default(false),
    createdById: text('created_by_id').references(() => employees.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('applications_request_candidate_idx').on(t.requestId, t.candidateId),
    index('applications_candidate_idx').on(t.candidateId),
  ],
);

/**
 * The Jobinja applicants already brought in by the browser extension (server/routes/jobinja.ts), so pressing its
 * button again sends only the new ones. An application may stand for several, when one person answered two ads.
 */
export const jobinjaImports = pgTable(
  'jobinja_imports',
  {
    /** The ad's short name in the address of Jobinja's panel, e.g. "tMEO". */
    post: text('post').notNull(),
    applicantId: text('applicant_id').notNull(),
    applicationId: text('application_id')
      .notNull()
      .references(() => applications.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.post, t.applicantId] }), index('jobinja_imports_application_idx').on(t.applicationId)],
);

/**
 * One interview of a candidate (the F-HR-014 schedule): kind, time, interviewers. Each has a calendar
 * event that only its interviewers see, so it shows in their calendar and they are reminded the day before.
 */
export const interviews = pgTable(
  'interviews',
  {
    id: text('id').primaryKey(),
    applicationId: text('application_id')
      .notNull()
      .references(() => applications.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<InterviewKind>().notNull(),
    /** Jalali YYYY/MM/DD and HH:MM. */
    date: text('date').notNull(),
    time: text('time').notNull(),
    durationMinutes: integer('duration_minutes').notNull().default(45),
    location: text('location').notNull().default(''),
    interviewerIds: text('interviewer_ids').array().notNull().default([]),
    status: text('status').$type<InterviewStatus>().notNull().default('scheduled'),
    calendarEventId: text('calendar_event_id').references(() => calendarEvents.id, { onDelete: 'set null' }),
    createdById: text('created_by_id').references(() => employees.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('interviews_application_idx').on(t.applicationId)],
);

/**
 * One interviewer's result (F-HR-003): the opinion, and an A–D rating or a verdict. Each interviewer
 * records their own and sees the others' only after; the psychologist's is for HR's manager and the CEO.
 */
export const interviewResults = pgTable(
  'interview_results',
  {
    id: text('id').primaryKey(),
    interviewId: text('interview_id')
      .notNull()
      .references(() => interviews.id, { onDelete: 'cascade' }),
    interviewerId: text('interviewer_id').references(() => employees.id, { onDelete: 'set null' }),
    /** The interviewer's name at the time, for the printed form. */
    interviewerName: text('interviewer_name').notNull(),
    opinion: text('opinion').notNull(),
    rating: text('rating').$type<InterviewRating>(),
    verdict: text('verdict').$type<Verdict>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('interview_results_interviewer_idx').on(t.interviewId, t.interviewerId)],
);

/**
 * A candidate's files (resume, photo, other). They are kept in the private folder (config.privateDir),
 * never under /uploads, and only come out of GET /api/recruitment/files/:id after its access check.
 */
export const candidateFiles = pgTable(
  'candidate_files',
  {
    id: text('id').primaryKey(),
    candidateId: text('candidate_id')
      .notNull()
      .references(() => candidates.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<CandidateFileKind>().notNull().default('resume'),
    /** The name it was uploaded with, for the download. */
    name: text('name').notNull(),
    mimeType: text('mime_type').notNull(),
    size: integer('size').notNull(),
    /** The file's name in the private folder (a random id). */
    storedName: text('stored_name').notNull().unique(),
    uploadedById: text('uploaded_by_id').references(() => employees.id, { onDelete: 'set null' }),
    /** The candidate's personal link it came through, when the candidate sent it themselves. */
    linkId: text('link_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('candidate_files_candidate_idx').on(t.candidateId)],
);

/**
 * Every opening of a candidate's file and every download of one of their files: who, what and when.
 * The audit log only records changes; this records reading, for the people whose data it is.
 */
export const recruitmentAccessLog = pgTable(
  'recruitment_access_log',
  {
    id: serial('id').primaryKey(),
    actorId: text('actor_id').references(() => employees.id, { onDelete: 'set null' }),
    actorName: text('actor_name').notNull(),
    candidateId: text('candidate_id').references(() => candidates.id, { onDelete: 'set null' }),
    /** The candidate's name at the time, kept after their details are removed. */
    candidateName: text('candidate_name').notNull(),
    action: text('action').$type<'view' | 'download'>().notNull(),
    /** The file downloaded, by its name. */
    detail: text('detail').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('recruitment_access_log_candidate_idx').on(t.candidateId), index('recruitment_access_log_created_idx').on(t.createdAt)],
);

/**
 * The hiring plan of a grade-1 post (F-HR-011, shared/hiring.ts): one per staffing request. HR writes it,
 * the chair of the HR technical committee and then the CEO / deputy CEO approve it. The people it names
 * are offered as the post's interviewers, its probation as the hire's, and later its onboarding owner
 * and evaluators.
 */
export const hiringPlans = pgTable('hiring_plans', {
  id: text('id').primaryKey(),
  requestId: text('request_id')
    .notNull()
    .unique()
    .references(() => staffingRequests.id, { onDelete: 'cascade' }),
  data: jsonb('data').$type<HiringPlanData>().notNull(),
  status: text('status').$type<PlanStatus>().notNull().default('draft'),
  /** Who already signed the final step, where every final approver must. */
  stepApprovedBy: text('step_approved_by').array().notNull().default([]),
  /** When it was last sent for approval, for «منتظر از». */
  submittedAt: timestamp('submitted_at', { withTimezone: true }),
  formCode: text('form_code').notNull(),
  formRevision: text('form_revision').notNull(),
  createdById: text('created_by_id').references(() => employees.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * The minutes of an HR committee meeting (P-HR-001 5-4-2): who attended, what was decided, and the
 * committee's opinion on candidates. The secretary writes them; the chair's approval makes them final.
 */
export const committeeMeetings = pgTable(
  'committee_meetings',
  {
    id: text('id').primaryKey(),
    committee: text('committee').$type<CommitteeId>().notNull(),
    /** Jalali YYYY/MM/DD. */
    date: text('date').notNull(),
    /** The post discussed, if any. */
    requestId: text('request_id').references(() => staffingRequests.id, { onDelete: 'set null' }),
    attendeeIds: text('attendee_ids').array().notNull().default([]),
    /** Guests from outside the portal, by name. */
    guests: text('guests').notNull().default(''),
    agenda: text('agenda').notNull().default(''),
    decisions: text('decisions').notNull().default(''),
    candidateDecisions: jsonb('candidate_decisions').$type<CandidateDecision[]>().notNull().default([]),
    status: text('status').$type<MinutesStatus>().notNull().default('draft'),
    /** The chair's note when sending the minutes back. */
    returnNote: text('return_note').notNull().default(''),
    createdById: text('created_by_id').references(() => employees.id, { onDelete: 'set null' }),
    createdByName: text('created_by_name').notNull(),
    approvedById: text('approved_by_id').references(() => employees.id, { onDelete: 'set null' }),
    approvedByName: text('approved_by_name').notNull().default(''),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('committee_meetings_committee_idx').on(t.committee, t.date)],
);

/**
 * A candidate's organizational resume (F-HR-017, shared/orgResume.ts), entered by HR or filled in by the
 * candidate through their personal link. `general` is read by whoever sees the candidate; `private`
 * (identity, family, money, health, criminal record, references, pay) only by HR and the CEO.
 */
export const candidateProfiles = pgTable('candidate_profiles', {
  candidateId: text('candidate_id')
    .primaryKey()
    .references(() => candidates.id, { onDelete: 'cascade' }),
  general: jsonb('general').$type<ResumeGeneral>().notNull(),
  private: jsonb('private').$type<ResumePrivate>().notNull(),
  /** When the candidate accepted the consent text, and sent the form through their link. */
  consentAt: timestamp('consent_at', { withTimezone: true }),
  submittedAt: timestamp('submitted_at', { withTimezone: true }),
  formCode: text('form_code').notNull(),
  formRevision: text('form_revision').notNull(),
  updatedById: text('updated_by_id').references(() => employees.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * A candidate's one-time personal link to their resume form. Only the token's SHA-256 is kept, so the
 * database never holds a working link; the link stops working when sent, revoked or expired.
 */
export const candidateLinks = pgTable(
  'candidate_links',
  {
    id: text('id').primaryKey(),
    candidateId: text('candidate_id')
      .notNull()
      .references(() => candidates.id, { onDelete: 'cascade' }),
    /** The post it was sent for, shown on the form. */
    applicationId: text('application_id').references(() => applications.id, { onDelete: 'set null' }),
    tokenHash: text('token_hash').notNull().unique(),
    status: text('status').$type<LinkStatus>().notNull().default('active'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    lastOpenedAt: timestamp('last_opened_at', { withTimezone: true }),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    /**
     * What the candidate has typed so far through this link. It becomes the resume only when they send it,
     * so a half-filled form never overwrites what HR entered, and a link opened by the wrong person shows
     * nothing but an empty form.
     */
    draft: jsonb('draft').$type<{ general: ResumeGeneral; private: ResumePrivate }>(),
    createdById: text('created_by_id').references(() => employees.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('candidate_links_candidate_idx').on(t.candidateId)],
);

/**
 * When whoever a stage of recruitment waits on was last reminded, one row per thing waiting (server/recruitmentWaiting.ts);
 * gone once it no longer waits. The staffing request keeps its own.
 */
export const recruitmentReminders = pgTable('recruitment_reminders', {
  key: text('key').primaryKey(),
  remindedAt: timestamp('reminded_at', { withTimezone: true }).notNull(),
});

/**
 * «جذب و استخدام», phase 3: the onboarding plan (W-HR-007, F-HR-033) of a new colleague, made when HR
 * records the hire (or for a colleague already at work who needs it again). Dates are Jalali.
 */
export const onboardingPlans = pgTable(
  'onboarding_plans',
  {
    id: text('id').primaryKey(),
    /** The hire it was made for; none for a renewed onboarding of a colleague already at work. */
    applicationId: text('application_id').references(() => applications.id, { onDelete: 'set null' }),
    /** The colleague's portal account, once it exists: they confirm items and raise concerns. */
    employeeId: text('employee_id').references(() => employees.id, { onDelete: 'set null' }),
    personName: text('person_name').notNull(),
    department: text('department').notNull(),
    jobTitle: text('job_title').notNull(),
    grade: integer('grade').$type<Grade>().notNull().default(2),
    renewal: boolean('renewal').notNull().default(false),
    startDate: text('start_date').notNull(),
    probationMonths: integer('probation_months').notNull(),
    /** Months added by the CEO's extensions (phase 4). */
    extendedMonths: integer('extended_months').notNull().default(0),
    probationEnd: text('probation_end').notNull(),
    /** «متولی جامعه‌پذیری» (the unit's manager by default), the buddy, and HR's follow-up person. */
    ownerId: text('owner_id').references(() => employees.id, { onDelete: 'set null' }),
    buddyId: text('buddy_id').references(() => employees.id, { onDelete: 'set null' }),
    followUpId: text('follow_up_id').references(() => employees.id, { onDelete: 'set null' }),
    /** The planning meeting of HR with the unit's head and deputy. */
    meetingDate: text('meeting_date').notNull().default(''),
    attendeeIds: text('attendee_ids').array().notNull().default(sql`'{}'::text[]`),
    guests: text('guests').notNull().default(''),
    /** F-HR-002: which documents were received, and by when they are due. */
    documents: jsonb('documents').$type<Record<string, boolean>>().notNull().default({}),
    documentsDue: text('documents_due').notNull().default(''),
    status: text('status').$type<OnboardingStatus>().notNull().default('draft'),
    returnNote: text('return_note').notNull().default(''),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    approvedById: text('approved_by_id').references(() => employees.id, { onDelete: 'set null' }),
    approvedByName: text('approved_by_name').notNull().default(''),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    /** When HR was told the probation ends in a week. */
    endReminderAt: timestamp('end_reminder_at', { withTimezone: true }),
    /** Phase 4: the probation review (F-HR-005) of the current round; a round per extension. */
    reviewStatus: text('review_status').$type<ReviewStatus>().notNull().default('none'),
    reviewRound: integer('review_round').notNull().default(1),
    reviewOpenedAt: timestamp('review_opened_at', { withTimezone: true }),
    formCode: text('form_code').notNull(),
    formRevision: text('form_revision').notNull(),
    createdById: text('created_by_id').references(() => employees.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('onboarding_plans_employee_idx').on(t.employeeId), uniqueIndex('onboarding_plans_application_idx').on(t.applicationId)],
);

/** One item of a plan: done by its person, then confirmed by the colleague. */
export const onboardingItems = pgTable(
  'onboarding_items',
  {
    id: text('id').primaryKey(),
    planId: text('plan_id')
      .notNull()
      .references(() => onboardingPlans.id, { onDelete: 'cascade' }),
    position: integer('position').notNull().default(0),
    title: text('title').notNull(),
    details: text('details').notNull().default(''),
    phase: text('phase').$type<Phase>().notNull(),
    responsible: text('responsible').$type<Responsible>().notNull().default('hr'),
    assigneeId: text('assignee_id').references(() => employees.id, { onDelete: 'set null' }),
    dueDate: text('due_date').notNull(),
    note: text('note').notNull().default(''),
    doneAt: timestamp('done_at', { withTimezone: true }),
    doneById: text('done_by_id').references(() => employees.id, { onDelete: 'set null' }),
    doneByName: text('done_by_name').notNull().default(''),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    confirmedById: text('confirmed_by_id').references(() => employees.id, { onDelete: 'set null' }),
    confirmedByName: text('confirmed_by_name').notNull().default(''),
    remindedAt: timestamp('reminded_at', { withTimezone: true }),
  },
  (t) => [index('onboarding_items_plan_idx').on(t.planId), index('onboarding_items_assignee_idx').on(t.assigneeId)],
);

/** A concern the new colleague raises during onboarding (W-HR-007 5-3), and HR's answer. */
export const onboardingConcerns = pgTable(
  'onboarding_concerns',
  {
    id: text('id').primaryKey(),
    planId: text('plan_id')
      .notNull()
      .references(() => onboardingPlans.id, { onDelete: 'cascade' }),
    text: text('text').notNull(),
    createdById: text('created_by_id').references(() => employees.id, { onDelete: 'set null' }),
    createdByName: text('created_by_name').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    answer: text('answer').notNull().default(''),
    answeredById: text('answered_by_id').references(() => employees.id, { onDelete: 'set null' }),
    answeredByName: text('answered_by_name').notNull().default(''),
    answeredAt: timestamp('answered_at', { withTimezone: true }),
  },
  (t) => [index('onboarding_concerns_plan_idx').on(t.planId)],
);

/** Phase 4: one reviewer's F-HR-005 for a round of a colleague's probation; one per role and round. */
export const probationReviews = pgTable(
  'probation_reviews',
  {
    id: text('id').primaryKey(),
    planId: text('plan_id')
      .notNull()
      .references(() => onboardingPlans.id, { onDelete: 'cascade' }),
    round: integer('round').notNull(),
    role: text('role').$type<ReviewerRole>().notNull(),
    reviewerId: text('reviewer_id').references(() => employees.id, { onDelete: 'set null' }),
    reviewerName: text('reviewer_name').notNull(),
    scores: jsonb('scores').$type<Record<string, Score>>().notNull().default({}),
    /** F-HR-005's «سوابق کاری»: related and unrelated work, as written. */
    workRelated: text('work_related').notNull().default(''),
    workUnrelated: text('work_unrelated').notNull().default(''),
    recommendation: text('recommendation').$type<Outcome>().notNull(),
    comment: text('comment').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('probation_reviews_round_role_idx').on(t.planId, t.round, t.role)],
);

/** Phase 4: the CEO's decision at the end of a round: hire, extend or end. */
export const probationDecisions = pgTable(
  'probation_decisions',
  {
    id: text('id').primaryKey(),
    planId: text('plan_id')
      .notNull()
      .references(() => onboardingPlans.id, { onDelete: 'cascade' }),
    round: integer('round').notNull(),
    outcome: text('outcome').$type<Outcome>().notNull(),
    extendMonths: integer('extend_months'),
    contractType: text('contract_type').$type<ContractType>(),
    contractMonths: integer('contract_months'),
    comment: text('comment').notNull().default(''),
    decidedById: text('decided_by_id').references(() => employees.id, { onDelete: 'set null' }),
    decidedByName: text('decided_by_name').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('probation_decisions_round_idx').on(t.planId, t.round)],
);

/**
 * A request of «اداری و منابع انسانی» (shared/hrServices.ts): one filled-in official form and where it is
 * in its chain. A request is never deleted; it ends rejected, cancelled or done.
 */
export const hrRequests = pgTable(
  'hr_requests',
  {
    id: text('id').primaryKey(),
    form: text('form').$type<HrFormId>().notNull(),
    /** «۱۴۰۵/۰۱۲», unique for each form. */
    number: text('number').notNull(),
    requesterId: text('requester_id').references(() => employees.id, { onDelete: 'set null' }),
    /** The requester's name at the time, so the printed form reads the same later. */
    requesterName: text('requester_name').notNull(),
    /** Whom the request is for (a unit head may send a mission for a colleague); their details at the time. */
    subjectId: text('subject_id').references(() => employees.id, { onDelete: 'set null' }),
    subjectName: text('subject_name').notNull(),
    subjectCode: text('subject_code').notNull().default(''),
    subjectPosition: text('subject_position').notNull().default(''),
    department: text('department').notNull(),
    /** The day it was first sent (Jalali). */
    requestDate: text('request_date').notNull(),
    /** The form's own fields (AdvanceData, MissionData). */
    data: jsonb('data').$type<Record<string, unknown>>().notNull().default({}),
    /** In rials: what was asked for, and what it is now after the approvers' changes. */
    requestedAmount: bigint('requested_amount', { mode: 'number' }).notNull().default(0),
    amount: bigint('amount', { mode: 'number' }).notNull().default(0),
    status: text('status').$type<HrStatus>().notNull().default('pending'),
    /** The steps fixed when the request was (last) sent, and the one it waits on now. */
    steps: text('steps').array().$type<string[]>().notNull().default([]),
    stepIndex: integer('step_index').notNull().default(0),
    stepSince: timestamp('step_since', { withTimezone: true }).notNull().defaultNow(),
    remindedAt: timestamp('reminded_at', { withTimezone: true }),
    /** The advance list (F-FI-007) an approved advance went to finance in. */
    batchId: text('batch_id'),
    /** «سند پرداخت شماره …» and when the payment was recorded. */
    paymentRef: text('payment_ref').notNull().default(''),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    /** The day the money was paid (Jalali), as finance wrote it; rows of one list may be paid on different days. */
    paidDate: text('paid_date').notNull().default(''),
    /** The version of the form's path it is on (process_form_versions); none for one sent before its form had versions. */
    formVersion: integer('form_version'),
    /** The signatures so far of a step several people sign. */
    signatures: jsonb('signatures').$type<Record<string, CaseSignature>>().notNull().default({}),
    formCode: text('form_code').notNull(),
    formRevision: text('form_revision').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('hr_requests_form_number_idx').on(t.form, t.number),
    index('hr_requests_status_idx').on(t.status),
    index('hr_requests_requester_idx').on(t.requesterId),
    index('hr_requests_batch_idx').on(t.batchId),
  ],
);

/**
 * A list of approved advances (F-FI-007) HR sent to finance: the finance manager approves it (and may take
 * rows out), then finance records the payment.
 */
export const hrBatches = pgTable('hr_batches', {
  id: text('id').primaryKey(),
  /** «۱۴۰۵/۰۹-۱»: the month and the list's place in it. */
  number: text('number').notNull().unique(),
  /** The day HR closed it (Jalali). */
  listDate: text('list_date').notNull(),
  status: text('status').$type<BatchStatus>().notNull().default('finance'),
  preparedById: text('prepared_by_id').references(() => employees.id, { onDelete: 'set null' }),
  preparedByName: text('prepared_by_name').notNull(),
  stepSince: timestamp('step_since', { withTimezone: true }).notNull().defaultNow(),
  remindedAt: timestamp('reminded_at', { withTimezone: true }),
  /** The last day finance paid of it (Jalali) and the references of its payments; each row has its own too. */
  paidDate: text('paid_date').notNull().default(''),
  paymentRef: text('payment_ref').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * What happened on a request or a list, in order: every submission, approval (the electronic signature),
 * return, payment and receipt. Rows are only ever added; a correction is a new row.
 */
export const hrEvents = pgTable(
  'hr_events',
  {
    id: serial('id').primaryKey(),
    recordType: text('record_type').$type<'request' | 'batch' | 'case'>().notNull(),
    recordId: text('record_id').notNull(),
    step: text('step'),
    action: text('action').$type<HrAction>().notNull(),
    actorId: text('actor_id').references(() => employees.id, { onDelete: 'set null' }),
    /** The actor's name and position at the time. */
    actorName: text('actor_name').notNull(),
    actorPosition: text('actor_position').notNull().default(''),
    comment: text('comment').notNull().default(''),
    /** The amount an approval set (rials), where it changed it. */
    amount: bigint('amount', { mode: 'number' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('hr_events_record_idx').on(t.recordType, t.recordId)],
);

/**
 * The forms of the process engine («موتور فرایند»): the ones the portal ships with (shared/hrCases.ts) and
 * the ones made in the portal. What a form asks and whom it goes past is in its versions.
 */
export const processForms = pgTable('process_forms', {
  id: text('id').primaryKey(),
  /** Whether new requests may start on it. Those on their way go on either way. */
  state: text('state').$type<'on' | 'off'>().notNull().default('on'),
  createdById: text('created_by_id').references(() => employees.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * A version of a form. A published version never changes: every request keeps to the version it started
 * with, so a later change of the form leaves it, its history and its print as they were. A version in pilot
 * is published too, but only the pilot group starts on it; the others stay on the one before.
 */
export const processFormVersions = pgTable(
  'process_form_versions',
  {
    formId: text('form_id').notNull().references(() => processForms.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    status: text('status').$type<'draft' | 'pilot' | 'published'>().notNull().default('draft'),
    definition: jsonb('definition').$type<CaseFormDef>().notNull(),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    publishedById: text('published_by_id').references(() => employees.id, { onDelete: 'set null' }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.formId, t.version] })],
);

/** The roles made in the form builder before org_roles; read once by `adoptOrg` and kept for its data. */
export const processRoles = pgTable('process_roles', {
  id: text('id').primaryKey(),
  label: text('label').notNull(),
  personIds: jsonb('person_ids').$type<string[]>().notNull().default([]),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * A managers' form of «اداری و منابع انسانی» (shared/hrCases.ts): unit training, transfer, salary change,
 * exit clearance or work handover, and where it is on its way. Its history is in hr_events (record type 'case').
 */
export const hrCases = pgTable(
  'hr_cases',
  {
    id: text('id').primaryKey(),
    form: text('form').notNull(),
    /** The version of the form it started with and keeps to (process_form_versions). */
    formVersion: integer('form_version').notNull().default(1),
    /** «۱۴۰۵/۰۰۳», unique for each form. */
    number: text('number').notNull(),
    requesterId: text('requester_id').references(() => employees.id, { onDelete: 'set null' }),
    requesterName: text('requester_name').notNull(),
    /** The colleague the case is about (none for unit training); their details at the time. */
    subjectId: text('subject_id').references(() => employees.id, { onDelete: 'set null' }),
    subjectName: text('subject_name').notNull().default(''),
    subjectCode: text('subject_code').notNull().default(''),
    subjectPosition: text('subject_position').notNull().default(''),
    /** The colleague's unit, or the unit a training is for. */
    department: text('department').notNull(),
    requestDate: text('request_date').notNull(),
    /** What the starter filled in. */
    data: jsonb('data').$type<CaseValues>().notNull().default({}),
    /** What each step's signer filled in, by the step's key. */
    stepData: jsonb('step_data').$type<Record<string, CaseValues>>().notNull().default({}),
    /** The parts of the step being signed now (several units in any order), by the part's key. */
    signatures: jsonb('signatures').$type<Record<string, CaseSignature>>().notNull().default({}),
    status: text('status').$type<CaseStatus>().notNull().default('pending'),
    steps: text('steps').array().notNull().default([]),
    stepIndex: integer('step_index').notNull().default(0),
    stepSince: timestamp('step_since', { withTimezone: true }).notNull().defaultNow(),
    remindedAt: timestamp('reminded_at', { withTimezone: true }),
    formCode: text('form_code').notNull(),
    formRevision: text('form_revision').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('hr_cases_form_number_idx').on(t.form, t.number),
    index('hr_cases_status_idx').on(t.status),
    index('hr_cases_subject_idx').on(t.subjectId),
  ],
);

/**
 * A file attached to a form. It is kept in the private folder (config.privateDir/forms), never under
 * /uploads, and served only to those who read its request; until the form is sent, only to its uploader.
 */
export const processFiles = pgTable(
  'process_files',
  {
    id: text('id').primaryKey(),
    caseId: text('case_id').references(() => hrCases.id, { onDelete: 'cascade' }),
    uploadedById: text('uploaded_by_id').references(() => employees.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    mimeType: text('mime_type').notNull(),
    size: integer('size').notNull(),
    storedName: text('stored_name').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('process_files_case_idx').on(t.caseId)],
);

/** Who opened a request that carries a national ID or a bank account, and when; shown to HR on the request. */
export const hrRequestViews = pgTable(
  'hr_request_views',
  {
    id: serial('id').primaryKey(),
    requestId: text('request_id')
      .notNull()
      .references(() => hrRequests.id, { onDelete: 'cascade' }),
    viewerId: text('viewer_id').references(() => employees.id, { onDelete: 'set null' }),
    /** The viewer's name and position at the time. */
    viewerName: text('viewer_name').notNull(),
    viewerPosition: text('viewer_position').notNull().default(''),
    viewedAt: timestamp('viewed_at', { withTimezone: true }).notNull().defaultNow(),
    /** The page reads an open request again on its own; the last time it did, within the same visit. */
    lastAt: timestamp('last_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('hr_request_views_request_idx').on(t.requestId, t.viewerId)],
);

/**
 * The satisfaction rating of a closed request (shared/hrRating.ts), in place of the paper survey F-HR-045:
 * one per request, given by the person it was for. HR reads them together, without the raters' names.
 */
export const hrRatings = pgTable(
  'hr_ratings',
  {
    requestId: text('request_id')
      .primaryKey()
      .references(() => hrRequests.id, { onDelete: 'cascade' }),
    raterId: text('rater_id').references(() => employees.id, { onDelete: 'set null' }),
    form: text('form').$type<HrFormId>().notNull(),
    /** 5 = «عالی» … 1 = «خیلی ضعیف». */
    score: integer('score').notNull(),
    comment: text('comment').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('hr_ratings_form_idx').on(t.form)],
);

/** «پروندهٔ خروج» of a colleague, closed by HR (shared/leaving.ts); the file itself is put together when it is read. */
export const leavingClosed = pgTable('leaving_closed', {
  employeeId: text('employee_id')
    .primaryKey()
    .references(() => employees.id, { onDelete: 'cascade' }),
  closedAt: timestamp('closed_at', { withTimezone: true }).notNull().defaultNow(),
  closedById: text('closed_by_id').references(() => employees.id, { onDelete: 'set null' }),
  closedByName: text('closed_by_name').notNull(),
  note: text('note').notNull().default(''),
});

/** A file kept with a meeting: the signed scan of its minutes, a presentation, a photo. */
export interface MeetingFile {
  name: string;
  url: string;
  size: number;
  mimeType: string;
}

/** An Excel import of earlier minutes (shared/meetings.ts): its preview until it is committed, then its counts. */
export const meetingImports = pgTable('meeting_imports', {
  id: text('id').primaryKey(),
  createdById: text('created_by_id').references(() => employees.id, { onDelete: 'set null' }),
  fileNames: text('file_names').array().notNull().default([]),
  // The parsed files (server/meetingsImport.ts `ImportPreview`) while it waits to be committed.
  preview: jsonb('preview').$type<unknown>(),
  status: text('status').$type<'preview' | 'committed' | 'undone'>().notNull().default('preview'),
  meetingCount: integer('meeting_count').notNull().default(0),
  actionCount: integer('action_count').notNull().default(0),
  committedAt: timestamp('committed_at', { withTimezone: true }),
  undoneAt: timestamp('undone_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * A series of meetings («کمیته»): a meeting held again and again with the same members, secretary and chair.
 * A new meeting of the series starts from these; its open actions come up again in the next one.
 */
export const meetingSeries = pgTable('meeting_series', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  kind: text('kind').$type<MeetingKind>().notNull().default('internal'),
  hostDepartment: text('host_department').notNull().default(''),
  location: text('location').notNull().default(''),
  place: text('place').notNull().default(''),
  party: text('party').notNull().default(''),
  startTime: text('start_time'),
  endTime: text('end_time'),
  recurrence: text('recurrence').$type<SeriesRecurrence>().notNull().default('none'),
  secretaryId: text('secretary_id').references(() => employees.id, { onDelete: 'set null' }),
  chairId: text('chair_id').references(() => employees.id, { onDelete: 'set null' }),
  confidential: boolean('confidential').notNull().default(false),
  // The usual members: attendees and those who receive the minutes («رونوشت»).
  members: jsonb('members').$type<{ employeeId: string; role: MeetingRole }[]>().notNull().default([]),
  // The agenda every meeting of the series starts with.
  agendaTemplate: text('agenda_template').notNull().default(''),
  active: boolean('active').notNull().default(true),
  createdById: text('created_by_id').references(() => employees.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * «صورت‌جلسات»: one meeting and its minutes. Internal and external meetings are numbered apart (`seq` runs
 * per kind and Jalali year; `number` is what is shown, e.g. 5001 or 1405-01).
 */
export const meetings = pgTable(
  'meetings',
  {
    id: text('id').primaryKey(),
    kind: text('kind').$type<MeetingKind>().notNull(),
    year: integer('year').notNull(),
    seq: integer('seq'),
    number: text('number').notNull().default(''),
    title: text('title').notNull(),
    date: text('date'), // Jalali YYYY/MM/DD
    startTime: text('start_time'),
    endTime: text('end_time'),
    // The branch or site it was held in (the portal's locations: Tehran, Mashhad…).
    location: text('location').notNull().default(''),
    // The room, address or online link.
    place: text('place').notNull().default(''),
    hostDepartment: text('host_department').notNull().default(''),
    // External meetings: the other company or person.
    party: text('party').notNull().default(''),
    agenda: text('agenda').notNull().default(''),
    secretaryId: text('secretary_id').references(() => employees.id, { onDelete: 'set null' }),
    chairId: text('chair_id').references(() => employees.id, { onDelete: 'set null' }),
    createdById: text('created_by_id').references(() => employees.id, { onDelete: 'set null' }),
    status: text('status').$type<MeetingStatus>().notNull().default('draft'),
    /** A cancelled meeting: the status it had, so cancelling can be taken back. */
    cancelledFrom: text('cancelled_from').$type<MeetingStatus>(),
    confidential: boolean('confidential').notNull().default(false),
    /** While the minutes wait for the attendees: the last day to answer (Jalali); silence after it counts as approval. */
    approvalDeadline: text('approval_deadline'),
    /** The secretary has been told that every attendee answered (or the time ran out). */
    readyNotifiedAt: timestamp('ready_notified_at', { withTimezone: true }),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    finalizedAt: timestamp('finalized_at', { withTimezone: true }),
    files: jsonb('files').$type<MeetingFile[]>().notNull().default([]),
    // Everything written in the meeting, normalized for search (shared/search.ts).
    searchText: text('search_text').notNull().default(''),
    /** The words read from its files (scans above all), normalized; null until the meeting is written for search. */
    scanText: text('scan_text'),
    importId: text('import_id').references(() => meetingImports.id, { onDelete: 'set null' }),
    seriesId: text('series_id').references(() => meetingSeries.id, { onDelete: 'set null' }),
    /** The attendees were invited (the meeting is on their calendars); null for minutes of a meeting held without one. */
    invitedAt: timestamp('invited_at', { withTimezone: true }),
    /** The date the attendees were last reminded of the meeting for, so a new date reminds afresh. */
    remindedFor: text('reminded_for'),
    // The previous versions of final minutes that were corrected, with the reason (newest last).
    revisions: jsonb('revisions').$type<{ at: string; byId: string; reason: string; snapshot: unknown }[]>().notNull().default([]),
    // What the meeting room's big screen shows now (shared/meetings.ts); null until a screen is first used.
    screen: jsonb('screen').$type<MeetingScreenState>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('meetings_kind_year_idx').on(t.kind, t.year),
    index('meetings_status_idx').on(t.status),
    index('meetings_import_idx').on(t.importId),
    index('meetings_series_idx').on(t.seriesId, t.date),
    index('meetings_secretary_idx').on(t.secretaryId),
    index('meetings_date_idx').on(t.date),
  ],
);

/**
 * The last number given to meetings of a kind in a Jalali year (and branch, when the setting numbers branches
 * apart). Taken with a row lock, so two meetings sent at once never share a number.
 */
export const meetingCounters = pgTable('meeting_counters', {
  key: text('key').primaryKey(),
  last: integer('last').notNull().default(0),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/** The people of a meeting: attendees (present or not) and those who only receive the minutes. */
export const meetingPeople = pgTable(
  'meeting_people',
  {
    id: text('id').primaryKey(),
    meetingId: text('meeting_id').notNull().references(() => meetings.id, { onDelete: 'cascade' }),
    employeeId: text('employee_id').references(() => employees.id, { onDelete: 'cascade' }),
    // Someone without a portal account (a guest from the other company): name and organisation.
    guestName: text('guest_name').notNull().default(''),
    role: text('role').$type<MeetingRole>().notNull().default('attendee'),
    attendance: text('attendance').$type<Attendance>().notNull().default('present'),
    approval: text('approval').$type<Approval>().notNull().default('none'),
    comment: text('comment').notNull().default(''),
    answeredAt: timestamp('answered_at', { withTimezone: true }),
    /** The answer to the invitation. */
    rsvp: text('rsvp').$type<Rsvp>().notNull().default('none'),
    /** «رونوشت»: when they confirmed they read the final minutes. */
    readAt: timestamp('read_at', { withTimezone: true }),
    order: integer('order').notNull().default(0),
  },
  (t) => [
    index('meeting_people_meeting_idx').on(t.meetingId),
    index('meeting_people_employee_idx').on(t.employeeId),
    // A colleague is on a meeting's list once (guests have no employee and may repeat).
    uniqueIndex('meeting_people_meeting_employee_uq').on(t.meetingId, t.employeeId),
  ],
);

/** A topic of the agenda and what was said about it. */
export const meetingItems = pgTable(
  'meeting_items',
  {
    id: text('id').primaryKey(),
    meetingId: text('meeting_id').notNull().references(() => meetings.id, { onDelete: 'cascade' }),
    order: integer('order').notNull().default(0),
    title: text('title').notNull().default(''),
    discussion: text('discussion').notNull().default(''),
  },
  (t) => [index('meeting_items_meeting_idx').on(t.meetingId)],
);

/** A decision of a topic; one that needs follow-up has people responsible (meeting_action_owners). */
export const meetingDecisions = pgTable(
  'meeting_decisions',
  {
    id: text('id').primaryKey(),
    meetingId: text('meeting_id').notNull().references(() => meetings.id, { onDelete: 'cascade' }),
    itemId: text('item_id').references(() => meetingItems.id, { onDelete: 'cascade' }),
    order: integer('order').notNull().default(0),
    text: text('text').notNull(),
    followUp: boolean('follow_up').notNull().default(false),
    tags: text('tags').array().notNull().default([]),
    // The row number in the Excel file it came from, for the import's report.
    sourceRow: text('source_row'),
  },
  (t) => [index('meeting_decisions_meeting_idx').on(t.meetingId)],
);

/**
 * One person (or unit, or outside party) responsible for a decision, with their own due date and answer.
 * `responderId` is who answers: the colleague, the unit's head, or the internal follower of an outside party.
 */
export const meetingActionOwners = pgTable(
  'meeting_action_owners',
  {
    id: text('id').primaryKey(),
    decisionId: text('decision_id').notNull().references(() => meetingDecisions.id, { onDelete: 'cascade' }),
    meetingId: text('meeting_id').notNull().references(() => meetings.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<OwnerKind>().notNull().default('person'),
    // What is shown: the colleague's name, the unit, the company.
    label: text('label').notNull().default(''),
    employeeId: text('employee_id').references(() => employees.id, { onDelete: 'set null' }),
    department: text('department').notNull().default(''),
    responderId: text('responder_id').references(() => employees.id, { onDelete: 'set null' }),
    /** A unit's action answered by whoever heads the unit: it follows the head when the unit gets a new one. */
    responderAuto: boolean('responder_auto').notNull().default(false),
    originalDue: text('original_due'),
    dueDate: text('due_date'),
    status: text('status').$type<ActionStatus>().notNull().default('open'),
    extensions: integer('extensions').notNull().default(0),
    // A new date waiting for the secretary's approval, and why.
    requestedDue: text('requested_due'),
    requestReason: text('request_reason').notNull().default(''),
    result: text('result').notNull().default(''),
    evidence: jsonb('evidence').$type<MeetingFile[]>().notNull().default([]),
    doneAt: text('done_at'), // Jalali day it was reported done
    doneOnTime: boolean('done_on_time'),
    // Reminders already sent, keyed with the due date they were for, so a new date starts them afresh.
    reminded: text('reminded').array().notNull().default([]),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('meeting_action_owners_meeting_idx').on(t.meetingId),
    index('meeting_action_owners_responder_idx').on(t.responderId),
    index('meeting_action_owners_status_idx').on(t.status),
    index('meeting_action_owners_employee_idx').on(t.employeeId),
    index('meeting_action_owners_decision_idx').on(t.decisionId),
  ],
);

/** The history of an action: every answer, reason, new date and change. */
export const meetingActionEvents = pgTable(
  'meeting_action_events',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id').notNull().references(() => meetingActionOwners.id, { onDelete: 'cascade' }),
    actorId: text('actor_id').references(() => employees.id, { onDelete: 'set null' }),
    kind: text('kind').notNull(),
    reason: text('reason').notNull().default(''),
    oldDue: text('old_due'),
    newDue: text('new_due'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('meeting_action_events_owner_idx').on(t.ownerId)],
);

/**
 * A file of «صورت‌جلسات» (a scan of the minutes, an attachment, the proof that an action was done). It is kept
 * in the private folder (config.privateDir/meetings), never under /uploads, and is served only to those who
 * see the meeting it belongs to. Until it is attached, only the one who uploaded it may open or attach it.
 */
export const meetingFiles = pgTable(
  'meeting_files',
  {
    // The stored name (a random id and the extension); the url is /api/meetings/files/<name>.
    name: text('name').primaryKey(),
    originalName: text('original_name').notNull().default(''),
    mimeType: text('mime_type').notNull().default(''),
    size: integer('size').notNull().default(0),
    uploadedById: text('uploaded_by_id').references(() => employees.id, { onDelete: 'set null' }),
    // The meeting it was attached to (its files, or an action's proof); null while it waits to be attached.
    meetingId: text('meeting_id').references(() => meetings.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('meeting_files_meeting_idx').on(t.meetingId)],
);

/**
 * An action taken off final minutes after it was answered: what it was and its whole history, kept when a
 * correction removes it (the minutes themselves no longer show it).
 */
export const meetingRemovedActions = pgTable(
  'meeting_removed_actions',
  {
    id: text('id').primaryKey(),
    meetingId: text('meeting_id').notNull().references(() => meetings.id, { onDelete: 'cascade' }),
    ownerId: text('owner_id').notNull(),
    decision: text('decision').notNull().default(''),
    // The action as it stood (who, due date, status, result, proof) and its events, names written out.
    snapshot: jsonb('snapshot').$type<Record<string, unknown>>().notNull(),
    reason: text('reason').notNull().default(''),
    removedById: text('removed_by_id').references(() => employees.id, { onDelete: 'set null' }),
    removedAt: timestamp('removed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('meeting_removed_actions_meeting_idx').on(t.meetingId)],
);

/** How a name written in the Excel files was matched, so the next file is matched the same way. */
export const meetingNameMap = pgTable('meeting_name_map', {
  name: text('name').primaryKey(),
  kind: text('kind').$type<OwnerKind | 'ignore'>().notNull(),
  employeeId: text('employee_id').references(() => employees.id, { onDelete: 'cascade' }),
  department: text('department').notNull().default(''),
  label: text('label').notNull().default(''),
});

/**
 * The words of a file attached to a meeting (server/meetingsOcr.ts): the PDF's own text, or what Tesseract
 * read from a scan or photo. One row per file; it goes when the file is taken off the meeting.
 */
export const meetingFileTexts = pgTable(
  'meeting_file_texts',
  {
    id: text('id').primaryKey(),
    meetingId: text('meeting_id').notNull().references(() => meetings.id, { onDelete: 'cascade' }),
    fileUrl: text('file_url').notNull(),
    fileName: text('file_name').notNull().default(''),
    status: text('status').$type<FileTextStatus>().notNull().default('pending'),
    source: text('source').$type<FileTextSource>().notNull().default(''),
    // As read, for people to look at; the meeting's `scan_text` holds it normalized.
    text: text('text').notNull().default(''),
    pages: integer('pages').notNull().default(0),
    /** Scans: percent of the words read with certainty; null when the file is not a scan, or was read before v3.33. */
    quality: integer('quality'),
    error: text('error').notNull().default(''),
    attempts: integer('attempts').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('meeting_file_texts_meeting_file_uq').on(t.meetingId, t.fileUrl), index('meeting_file_texts_status_idx').on(t.status)],
);

/**
 * What waited on a colleague when «کار من» last looked: each row's key and where it opens. When a row is gone,
 * the notifications that led to it are read too. Also the day (Jalali) of the last morning summary.
 */
export const inboxState = pgTable('inbox_state', {
  userId: text('user_id').primaryKey().references(() => employees.id, { onDelete: 'cascade' }),
  waiting: jsonb('waiting').$type<Record<string, string>>().notNull().default({}),
  seenAt: timestamp('seen_at', { withTimezone: true }).notNull().defaultNow(),
  digestDay: text('digest_day'),
});
