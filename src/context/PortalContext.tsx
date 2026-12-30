import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { chimeNow } from '../lib/sound';
import type { MoodReason } from '../../shared/mood';
import type { ReactionTarget } from '../../shared/reactions';
import toast from 'react-hot-toast';
import { deleteWithUndo } from '../components/common/UndoToast';
import { ApiError, api, errorMessage, setUnauthorizedHandler } from '../lib/api';
import { buildSearchResults } from '../lib/search';
import { systemLink } from '../../shared/systemLinks';
import { type FeatureKey, featureOfTab } from '../../shared/features';
import { isModuleId } from '../../shared/modules';
import type { GridCard } from '../../shared/dashboardGrid';
import type { MyHome } from '../../shared/homeCards';
import type { TodoStep } from '../../shared/todos';
import type { TaskAnswer } from '../../shared/tasks';
import { hasEvent, type SpecialEventPayload } from '../components/event/types';
import { featureOn as isFeatureOn } from '../lib/features';
import { announcePushChange, disablePushHere, showLocal } from '../lib/push';
import { mayLeavePage } from '../lib/leaveGuard';
import { reportServerBuild } from '../lib/appUpdate';
import { clearDrafts } from '../lib/drafts';
import { clearPollDrafts } from '../lib/pollDraft';
import type {
  ExternalSystem,
  ActiveTab,
  AppSettings,
  Attachment,
  BirthdayWish,
  GreetingCardInput,
  CalendarEvent,
  CalendarEventInput,
  CurrentUser,
  CustomHolidays,
  DepartmentPage,
  Guide,
  GuideInput,
  GuideImportResult,
  MoodState,
  NewColleagueWelcome,
  NewsInput,
  NewsItem,
  NotificationItem,
  Poll,
  PollAnswerInput,
  PollInput,
  Permission,
  PersonalTodo,
  AssignedTask,
  OrgData,
  TaskLists,
  Notice,
  PortalDocument,
  DocumentDetails,
  RoleInfo,
  SearchResultItem,
  TodoInput,
  TrainingInput,
  TrainingProgram,
  UserMood,
  UserProfile,
  UserRole,
  WorkExperience,
} from '../types';
import { todayJalali, toPersianDigits } from '../lib/jalali';

const NEWS_PAGE_SIZE = 30;
const NO_ORG: OrgData = { units: [], roles: [], assignments: [], canManage: { units: false, roles: false, assign: false } };

/** Fired on window when the list of online colleagues may have changed. */
export const PRESENCE_EVENT = 'portal:presence';
/** Fired on window when this person's emoji banner changed (one arrived, or it was closed on another page). */
export const KUDOS_EVENT = 'portal:kudos';
/** Fired on window when something of «سپاس» changed for this person or on the wall (src/components/thanks). */
export const THANKS_EVENT = 'portal:thanks';
/** «جذب و استخدام» changed somewhere: its summary (menu badge) and open lists load again. */
export const RECRUITMENT_EVENT = 'portal:recruitment';
/** «اداری و منابع انسانی» keeps its own lists (src/components/hr/hrStore.ts). */
export const HR_EVENT = 'portal:hr';
/** «صورت‌جلسات» keeps its own lists (src/components/meetings/meetingsStore.ts). */
export const MEETINGS_EVENT = 'portal:meetings';
/** Any live signal, with the name of what changed («کار من» gathers from many parts). */
export const LIVE_EVENT = 'portal:live';
/** Pages spread their refetches after a live signal over this long, so they do not all ask at once. */
const LIVE_SPREAD_MS = 800;
// Inside or outside the company is checked again this often while the page is open (see below).
const NETWORK_CHECK_MS = 3 * 60_000;

/** How a colleague with portal access signs in: a portal password, or their Active Directory password. */
export type SignInMethod = 'local' | 'ldap';

/** The kinds of data the dashboard waits for before it may say "nothing here". */
export type LoadedResource = 'news' | 'polls' | 'employees' | 'new_colleagues' | 'birthday_wishes' | 'trainings' | 'calendar' | 'notifications' | 'todos' | 'tasks' | 'notices' | 'documents' | 'moods';

export interface AccountInput {
  username: string;
  role: UserRole;
  signIn: SignInMethod;
}

export interface NewEmployeeInput {
  firstName: string;
  lastName: string;
  hasAccount: boolean;
  signIn: SignInMethod;
  username: string;
  position: string;
  department: string;
  role: UserRole;
  extension: string;
  mobile: string;
  email: string;
  birthDate: string;
  hireDate: string;
  bio: string;
  location: string;
  avatar: string;
  directManagerId: string | null;
  isNewColleague: boolean;
  newColleagueMessage: string;
}

export type ProfileUpdate = Partial<
  Pick<
    UserProfile,
    | 'firstName'
    | 'lastName'
    | 'position'
    | 'department'
    | 'role'
    | 'extension'
    | 'mobile'
    | 'email'
    | 'birthDate'
    | 'hideBirthday'
    | 'hideAnniversary'
    | 'hireDate'
    | 'bio'
    | 'aboutMe'
    | 'location'
    | 'avatar'
    | 'directManagerId'
    | 'isActive'
  >
>;

/** A profile update from staff management. */
export type ManagedProfileUpdate = ProfileUpdate & {
  /** When switching someone off: who takes over their roles and open work, or null for nobody. */
  handoverTo?: string | null;
};

export interface FirstProfile {
  firstName: string;
  lastName: string;
  birthDate: string;
  hideBirthday: boolean;
  /** Only while the colleague has none (see profileGaps). */
  department?: string;
  position?: string;
  /** The phone-book entry the colleague said is them, or null for none of them. */
  claim?: string | null;
}

/** A phone-book entry without a portal account that has the name a colleague entered on first sign-in. */
export interface PhoneBookMatch {
  id: string;
  name: string;
  position: string;
  department: string;
}

interface PortalContextType {
  // Session
  isSetupComplete: boolean | null;
  completeSetup: (user: CurrentUser) => void;
  authChecked: boolean;
  currentUser: CurrentUser | null;
  isLoggedIn: boolean;
  /** Browsing without a session while the manager allows guest access (read-only). */
  isGuest: boolean;
  guestAccess: boolean;
  /** The visitor is inside the company network (false when they came from the internet). */
  companyNetwork: boolean;
  visitorAddress: string;
  /** The address of an organisation app that works where the visitor is; '' when it has none. */
  systemHref: (system: ExternalSystem) => string;
  /** Staff sign in with their Active Directory (Windows) username and password. */
  directoryLogin: boolean;
  /** Address of the uploaded company logo, or null for the built-in ROYA wordmark. */
  logoSrc: string | null;
  /** Why the sign-in dialog is open (null when closed). Guests see it when they try to interact. */
  loginPrompt: string | null;
  requestLogin: (reason?: string) => void;
  closeLoginPrompt: () => void;
  /** Whether the signed-in user's role grants the permission. */
  can: (permission: Permission) => boolean;
  isAdmin: boolean;
  /** The access levels. */
  roles: RoleInfo[];
  /** The units, the roles in the organisation and who holds them today (shared/org.ts). */
  org: OrgData;
  /** Puts the answer of a change there at once. */
  setOrg: (org: OrgData) => void;
  /** The name of an access level or of a role. */
  roleName: (roleId: string) => string;
  login: (username: string, password: string) => Promise<CurrentUser>;
  logout: () => Promise<void>;
  logoutEverywhere: () => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  /** Saves the first-sign-in profile, or returns the phone-book entries that may be this colleague (asked about first). */
  completeProfile: (profile: FirstProfile) => Promise<PhoneBookMatch[] | null>;

  // Loading state for portal data
  isLoading: boolean;
  /** Whether a kind of data has arrived since the page opened (or the person signed in), so a card can
   *  show a placeholder instead of saying "nothing yet" while it is still on its way. */
  isLoaded: (resource: LoadedResource) => boolean;
  error: string | null;

  // Navigation (mirrored in location.hash so items can be linked)
  activeTab: ActiveTab;
  focusId: string | null;
  setActiveTab: (tab: ActiveTab, focusId?: string | null) => void;
  globalSearchQuery: string;
  setGlobalSearchQuery: (query: string) => void;
  getGlobalSearchResults: (query: string) => SearchResultItem[];

  // Data
  appSettings: AppSettings | null;
  employees: UserProfile[];
  polls: Poll[];
  news: NewsItem[];
  newsHasMore: boolean;
  loadMoreNews: () => Promise<void>;
  newColleagues: NewColleagueWelcome[];
  birthdayWishes: Record<string, BirthdayWish[]>;
  trainings: TrainingProgram[];
  calendarEvents: CalendarEvent[];
  customHolidays: CustomHolidays;
  notifications: NotificationItem[];
  documents: PortalDocument[];
  guides: Guide[];
  departmentPages: DepartmentPage[];
  userMoods: UserMood[];
  todayMoodSubmitted: boolean;
  /** This person's own to-do notes (empty for guests and while the part is hidden). */
  todos: PersonalTodo[];
  /** «کارهای ارجاعی»: tasks handed to this person and by this person (empty for guests and while the part is hidden). */
  tasks: TaskLists;
  /** «رویداد ویژه» (e.g. Yalda night) this person sees, with everything on its page; null until loaded. */
  specialEvent: SpecialEventPayload | null;
  /** Puts an answer of the event's API on screen at once (the live signal refetches it for everyone else). */
  setSpecialEvent: (payload: SpecialEventPayload) => void;
  /** Fetches the event page again. */
  reloadSpecialEvent: () => Promise<void>;
  /** Hands a task to colleagues; resolves to true when it went. */
  assignTask: (input: { title: string; note: string; dueDate: string; assigneeIds: string[] }) => Promise<boolean>;
  /** The colleague a task went to accepts, declines, works on or finishes it. */
  answerTask: (id: string, status: TaskAnswer, reply?: string) => Promise<boolean>;
  /** The one who handed a task over changes every unfinished copy of it. */
  editTask: (groupId: string, changes: { title: string; note: string; dueDate: string }) => Promise<boolean>;
  /** Takes a task off this person's list (the one who handed it over takes back an unfinished one). */
  removeTask: (task: AssignedTask) => Promise<boolean>;
  /** Passes a declined copy on to another colleague, with the old due date or a new one. */
  reassignTask: (task: AssignedTask, assigneeId: string, dueDate: string) => Promise<boolean>;
  /** Notices on «تابلوی اعلانات» for this person right now (guests: those for everyone). */
  notices: Notice[];
  /** «دیدم» folds a notice away on this person's dashboard; false opens it again. */
  setNoticeSeen: (id: string, seen: boolean) => Promise<void>;
  reloadNotices: () => Promise<void>;

  /** Whether this person sees a part an administrator can keep hidden until it is introduced. */
  featureOn: (key: FeatureKey) => boolean;
  /** «جدید» goes away once the person opens the part or closes its introduction. */
  markFeatureSeen: (key: FeatureKey) => void;
  /** Switches the once-a-day effect of the occasions and seasons on or off for this person. */
  setOccasionEffects: (on: boolean) => Promise<boolean>;
  /** The colleague's own morning reminder of «شروع روز». */
  setDayStartReminder: (on: boolean) => Promise<boolean>;
  /** Saves this person's order of the dashboard cards; an empty list puts the default order back. */
  setDashboardOrder: (order: string[]) => Promise<boolean>;
  /** Saves the person's arrangement of the cards by size and row; with `reset` they are back to everyone's. */
  setDashboardGrid: (cards: GridCard[], reset: boolean) => Promise<boolean>;
  /** The pages kept at the top of the dashboard. */
  setPinnedPages: (pages: string[]) => Promise<boolean>;
  /** What the person changed in the home page of their role. */
  setMyHome: (home: MyHome) => Promise<boolean>;
  /** Saves the ticked steps of «هفتهٔ اول من» (shown at once; put back if saving fails). */
  setFirstWeekDone: (done: string[]) => Promise<boolean>;

  // Actions
  updateSettings: (settings: Partial<AppSettings>) => Promise<boolean>;
  setBanner: (banner: { text: string; level: 'info' | 'warning'; expiresAt: string }) => Promise<boolean>;
  clearBanner: () => Promise<boolean>;
  submitMood: (mood: MoodState) => Promise<void>;
  /** «چه چیزی بیشتر اثر داشت؟» for today's mood. */
  setMoodReasons: (reasons: MoodReason[]) => Promise<void>;
  /** Resolves to the new note, or undefined when it failed (e.g. it is already in the list). */
  /** `quiet`: without the «اضافه شد» message, for a caller that says so itself (several notes at once). */
  addTodo: (input: TodoInput, options?: { quiet?: boolean }) => Promise<PersonalTodo | undefined>;
  updateTodo: (
    id: string,
    changes: Partial<Pick<PersonalTodo, 'title' | 'note' | 'important' | 'repeat' | 'remind'>> & {
      dueDate?: string;
      steps?: Pick<TodoStep, 'text' | 'done'>[];
      done?: boolean;
      /** Puts a done note in «آرشیو», or (false) back on the page. */
      archived?: boolean;
    },
  ) => Promise<boolean>;
  deleteTodo: (id: string) => Promise<boolean>;
  /** Takes an open note off the page at once, with «برگرداندن» for a few seconds before it is deleted. */
  removeTodo: (id: string) => void;
  /** This person's open notes due on a Jalali day, for the calendar; none while the part is hidden. */
  myDueTodos: (date: string) => PersonalTodo[];
  /** Moves done notes from the page to «آرشیو»: all of them, or only those named (one day's card). */
  archiveDoneTodos: (ids?: string[]) => Promise<boolean>;
  addPoll: (poll: PollInput) => Promise<boolean>;
  votePoll: (pollId: string, answers: PollAnswerInput[]) => Promise<boolean>;
  togglePollActiveStatus: (pollId: string) => Promise<void>;
  deletePoll: (pollId: string) => Promise<void>;
  updatePoll: (pollId: string, poll: PollInput) => Promise<boolean>;
  /** Resolves to the one-time password (null when none is needed), or undefined when it failed. */
  addEmployee: (data: NewEmployeeInput) => Promise<{ temporaryPassword: string | null } | undefined>;
  grantAccess: (id: string, account: AccountInput) => Promise<{ temporaryPassword: string | null } | undefined>;
  revokeAccess: (id: string, handoverTo?: string | null) => Promise<boolean>;
  updateUserProfile: (id: string, update: ManagedProfileUpdate) => Promise<boolean>;
  resetEmployeePassword: (id: string) => Promise<string | null>;
  /** These say whether it was saved, so a form keeps its text when it was not. */
  addWorkExperience: (userId: string, exp: Omit<WorkExperience, 'id'>) => Promise<boolean>;
  updateWorkExperience: (userId: string, expId: string, exp: Omit<WorkExperience, 'id'>) => Promise<boolean>;
  removeWorkExperience: (userId: string, expId: string) => Promise<boolean>;
  addSkill: (userId: string, skill: { name: string; category: string }) => Promise<boolean>;
  removeSkill: (userId: string, skillId: string) => Promise<boolean>;
  endorseSkill: (userId: string, skillId: string) => Promise<boolean>;
  saveNews: (data: NewsInput, id?: string, message?: string) => Promise<boolean>;
  deleteNews: (id: string) => Promise<void>;
  toggleLikeNews: (newsId: string) => Promise<void>;
  markNewsRead: (newsId: string) => Promise<void>;
  acknowledgeNews: (newsId: string) => Promise<void>;
  /** Signs up, or joins the waitlist when the course is full. */
  enrollTraining: (trainingId: string) => Promise<void>;
  /** Cancels one's sign-up or place on the waitlist. */
  leaveTraining: (trainingId: string) => Promise<void>;
  /** The short survey after a course. */
  sendTrainingFeedback: (trainingId: string, feedback: { satisfaction: number; usefulness: number; comment: string }) => Promise<boolean>;
  /** Handouts and slides, by the instructor or the people who run trainings. */
  saveTrainingMaterials: (trainingId: string, materials: Attachment[]) => Promise<boolean>;
  addTraining: (training: TrainingInput) => Promise<boolean>;
  deleteTraining: (trainingId: string) => Promise<void>;
  updateTraining: (trainingId: string, training: TrainingInput, notifyEnrolled: boolean) => Promise<boolean>;
  sendBirthdayWish: (userId: string, card: GreetingCardInput) => Promise<boolean>;
  reactToWish: (wishId: string, reaction: string) => Promise<void>;
  /** Gives, changes or ('' ) takes back one's emoji under an introduction, welcome message or greeting card. */
  react: (target: ReactionTarget, id: string, emoji: string) => Promise<boolean>;
  sendWelcomeWish: (newColleagueId: string, message: string) => Promise<boolean>;
  deleteBirthdayWish: (wishId: string) => Promise<void>;
  deleteWelcomeWish: (wishId: string) => Promise<void>;
  introduceColleague: (userId: string, input: { message: string; joinDate: string }) => Promise<boolean>;
  updateIntroduction: (id: string, input: { welcomeMessage: string; joinDate: string }) => Promise<boolean>;
  deleteIntroduction: (id: string) => Promise<void>;
  saveRole: (role: { id?: string; name: string; description: string; permissions?: Permission[] }) => Promise<boolean>;
  deleteRole: (roleId: string) => Promise<boolean>;
  addCalendarEvent: (event: CalendarEventInput) => Promise<boolean>;
  deleteCalendarEvent: (id: string) => Promise<void>;
  updateCalendarEvent: (id: string, event: CalendarEventInput) => Promise<boolean>;
  /** "Attending or not" for an event that asks; can be changed until the day. */
  rsvpCalendarEvent: (id: string, attending: boolean) => Promise<boolean>;
  setCustomHoliday: (date: string, title: string, isHoliday: boolean) => Promise<void>;
  removeCustomHoliday: (date: string) => Promise<void>;
  addDocument: (doc: DocumentDetails & { file: Attachment; notify: boolean }) => Promise<boolean>;
  deleteDocument: (id: string) => Promise<void>;
  updateDocument: (id: string, doc: DocumentDetails) => Promise<boolean>;
  addDocumentVersion: (id: string, version: { file: Attachment; note: string; reAck: boolean; notify: boolean; reviewDate: string }) => Promise<boolean>;
  markDocumentReviewed: (id: string, reviewDate: string) => Promise<boolean>;
  acknowledgeDocument: (id: string) => Promise<void>;
  saveGuide: (guide: GuideInput, id?: string) => Promise<boolean>;
  deleteGuide: (id: string) => Promise<boolean>;
  /** Saves the checked rows of an Excel file of guides. Resolves to what was saved, or undefined when it failed. */
  importGuides: (rows: Record<string, string>[], updateExisting: boolean) => Promise<GuideImportResult | undefined>;
  markGuideReviewed: (id: string, reviewDate: string) => Promise<boolean>;
  sendGuideFeedback: (id: string, helpful: boolean) => Promise<void>;
  /** Resolves to the name of the colleague the question went to, or undefined when it failed. */
  askGuideQuestion: (id: string, text: string) => Promise<string | undefined>;
  saveDepartmentPage: (department: string, page: { about: string }) => Promise<boolean>;
  markNotificationRead: (id: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  deleteNotification: (id: string) => Promise<void>;
}

const NO_TASKS: TaskLists = { mine: [], given: [], recipients: null };

const PortalContext = createContext<PortalContextType | undefined>(undefined);

/** Ids in the address are encoded, since a department's page is named by the department. */
function decodeId(id: string | undefined) {
  if (!id) return null;
  try {
    return decodeURIComponent(id);
  } catch {
    return id;
  }
}

function readHash(): { tab: ActiveTab; id: string | null } {
  const [tab, id] = window.location.hash.replace(/^#/, '').split('/');
  return isModuleId(tab) ? { tab, id: decodeId(id) } : { tab: 'dashboard', id: null };
}

const addressOf = (tab: ActiveTab, id: string | null) => `#${tab}${id ? `/${encodeURIComponent(id)}` : ''}`;

export const DEFAULT_LOGIN_REASON = 'برای ثبت نظر، رأی، تبریک و سایر تعامل‌ها وارد حساب کاربری خود شوید.';

/** Runs an API call and shows its error as a toast. Returns undefined on failure. */
async function attempt<T>(fn: () => Promise<T>, success?: string): Promise<T | undefined> {
  try {
    const result = await fn();
    if (success) toast.success(success);
    return result;
  } catch (err) {
    // A 401 opens the sign-in dialog (see the unauthorized handler), so no toast is needed.
    if (!(err instanceof ApiError && err.status === 401)) toast.error(errorMessage(err));
    return undefined;
  }
}

export const PortalProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isSetupComplete, setIsSetupComplete] = useState<boolean | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null);
  const [guestAccess, setGuestAccess] = useState(false);
  // Guests may only read from inside the company network; from the internet everyone signs in.
  const [companyNetwork, setCompanyNetwork] = useState(true);
  // The address the server sees for this visitor; managers see it next to the app links.
  const [visitorAddress, setVisitorAddress] = useState('');
  const [directoryLogin, setDirectoryLogin] = useState(false);
  const [logoUrl, setLogoUrl] = useState('');
  const [loginPrompt, setLoginPrompt] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [{ tab: activeTab, id: focusId }, setRoute] = useState(readHash);
  const [globalSearchQuery, setGlobalSearchQuery] = useState('');

  const [appSettings, setAppSettings] = useState<AppSettings | null>(null);
  const [employees, setEmployees] = useState<UserProfile[]>([]);
  const [polls, setPolls] = useState<Poll[]>([]);
  const [news, setNews] = useState<NewsItem[]>([]);
  const [newsHasMore, setNewsHasMore] = useState(false);
  const [newColleagues, setNewColleagues] = useState<NewColleagueWelcome[]>([]);
  const [birthdayWishes, setBirthdayWishes] = useState<Record<string, BirthdayWish[]>>({});
  const [trainings, setTrainings] = useState<TrainingProgram[]>([]);
  const [calendarEvents, setCalendarEvents] = useState<CalendarEvent[]>([]);
  const [customHolidays, setCustomHolidays] = useState<CustomHolidays>({});
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  // Read on this page: a list that left the server just before must not show them as unread again.
  const readHere = useRef(new Set<string>());
  const [documents, setDocuments] = useState<PortalDocument[]>([]);
  const [guides, setGuides] = useState<Guide[]>([]);
  const [departmentPages, setDepartmentPages] = useState<DepartmentPage[]>([]);
  const [userMoods, setUserMoods] = useState<UserMood[]>([]);
  const [todos, setTodos] = useState<PersonalTodo[]>([]);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [tasks, setTasks] = useState<TaskLists>(NO_TASKS);
  const [specialEvent, setSpecialEventState] = useState<SpecialEventPayload | null>(null);
  const [roles, setRoles] = useState<RoleInfo[]>([]);
  const [org, setOrg] = useState<OrgData>(NO_ORG);
  const newsCount = useRef(NEWS_PAGE_SIZE);

  const isGuest = !currentUser && guestAccess;
  const isReady = Boolean(currentUser && !currentUser.mustChangePassword) || isGuest;
  const guestAccessRef = useRef(false);
  guestAccessRef.current = guestAccess;
  // Read when a signal arrives, long after the listener was made.
  const missionsOnCalendar = useRef(false);
  missionsOnCalendar.current = isFeatureOn(appSettings, 'missionCalendar');

  const requestLogin = useCallback((reason?: string) => setLoginPrompt(reason || DEFAULT_LOGIN_REASON), []);
  const closeLoginPrompt = useCallback(() => setLoginPrompt(null), []);

  // --- Session ---

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setCurrentUser(null);
      // Guests (or users whose session expired) can keep reading; offer them the sign-in dialog.
      if (guestAccessRef.current) setLoginPrompt(DEFAULT_LOGIN_REASON);
    });
    (async () => {
      try {
        const status = await api.get<{
          isSetupComplete: boolean;
          guestAccess?: boolean;
          companyNetwork?: boolean;
          visitorAddress?: string;
          directoryLogin?: boolean;
          logoUrl?: string;
          clientBuild?: string | null;
        }>('/api/system/status');
        reportServerBuild(status.clientBuild);
        setLogoUrl(status.logoUrl ?? '');
        setIsSetupComplete(status.isSetupComplete);
        setGuestAccess(Boolean(status.guestAccess));
        setCompanyNetwork(status.companyNetwork !== false);
        setVisitorAddress(status.visitorAddress ?? '');
        setDirectoryLogin(Boolean(status.directoryLogin));
        if (status.isSetupComplete) {
          const me = await api.get<{ user: CurrentUser }>('/api/auth/me').catch(() => null);
          setCurrentUser(me?.user ?? null);
        }
      } catch (err) {
        setError(errorMessage(err));
      } finally {
        setAuthChecked(true);
      }
    })();
    return () => setUnauthorizedHandler(null);
  }, []);

  const login = async (username: string, password: string) => {
    const { user } = await api.post<{ user: CurrentUser }>('/api/auth/login', { username, password });
    setCurrentUser(user);
    setLoginPrompt(null);
    return user;
  };

  const logout = async () => {
    // A shared computer must not show the next person's colleague notifications of this one.
    await disablePushHere();
    await api.post('/api/auth/logout').catch(() => undefined);
    clearPollDrafts();
    clearDrafts();
    setCurrentUser(null);
    toast.success('از حساب کاربری خود خارج شدید');
  };

  /** Signs out on every computer and phone, for when a device is lost or was left signed in. */
  const logoutEverywhere = async () => {
    try {
      await api.post('/api/auth/logout-everywhere');
    } catch (err) {
      toast.error(errorMessage(err));
      return;
    }
    clearPollDrafts();
    clearDrafts();
    setCurrentUser(null);
    toast.success('از حساب کاربری خود در همهٔ دستگاه‌ها خارج شدید');
  };

  const changePassword = async (currentPassword: string, newPassword: string) => {
    const { user } = await api.post<{ user: CurrentUser }>('/api/auth/change-password', { currentPassword, newPassword });
    setCurrentUser(user);
    // The new password took every device off the server's list; this one goes back on at once.
    announcePushChange();
  };

  const completeProfile = async (profile: FirstProfile) => {
    const res = await api.post<{ user?: CurrentUser; matches?: PhoneBookMatch[] }>('/api/auth/profile', profile);
    if (res.matches) return res.matches;
    if (res.user) setCurrentUser(res.user);
    return null;
  };

  const completeSetup = (user: CurrentUser) => {
    setIsSetupComplete(true);
    setCurrentUser(user);
  };

  // A click on a device notification while the portal is open: go to its page here.
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; url?: string } | null;
      if (data?.type !== 'open-link' || !data.url) return;
      const url = new URL(data.url, window.location.origin);
      if (url.origin === window.location.origin && url.hash) window.location.hash = url.hash;
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, []);

  // --- Navigation ---

  const routeRef = useRef({ tab: activeTab, id: focusId });
  useEffect(() => {
    routeRef.current = { tab: activeTab, id: focusId };
  });

  useEffect(() => {
    const onHashChange = () => {
      const next = readHash();
      const { tab, id } = routeRef.current;
      // The page holds unsaved changes the person wants to keep: the address goes back to it.
      if (next.tab !== tab && !mayLeavePage()) window.history.pushState(null, '', addressOf(tab, id));
      else setRoute(next);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const setActiveTab = useCallback((tab: ActiveTab, id: string | null = null) => {
    if (tab !== routeRef.current.tab && !mayLeavePage()) return;
    const hash = addressOf(tab, id);
    if (window.location.hash !== hash) window.history.pushState(null, '', hash);
    setRoute({ tab, id });
    window.scrollTo({ top: 0 });
  }, []);

  // --- Loaders ---

  const [loadedResources, setLoadedResources] = useState<ReadonlySet<string>>(() => new Set());
  // Whose lists those are (a colleague's id, null for a visitor). While the portal still asks who is
  // signed in, a visitor's empty personal lists count as loaded for a moment; they are not the colleague's.
  const [loadedFor, setLoadedFor] = useState<string | null | undefined>(undefined);

  // New notifications also go to the device while the portal is open in the background (no internet needed).
  const knownNotificationIds = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!currentUser) {
      knownNotificationIds.current = null;
      return;
    }
    if (!loadedResources.has('notifications')) return;
    const known = knownNotificationIds.current;
    knownNotificationIds.current = new Set(notifications.map((n) => n.id));
    // The first list after sign-in is old news.
    if (known) void showLocal(notifications.filter((n) => !n.isRead && !known.has(n.id)));
  }, [notifications, currentUser, loadedResources]);

  const markLoaded = useCallback(
    (resource: string) => setLoadedResources((prev) => (prev.has(resource) ? prev : new Set(prev).add(resource))),
    [],
  );

  // The changes to each personal note still on their way to the server (see inTodoOrder below).
  const todoQueue = useRef(new Map<string, Promise<unknown>>());

  const loaders = useMemo(() => {
    const raw = {
      settings: () => api.get<AppSettings>('/api/settings').then(setAppSettings),
      employees: () => api.get<UserProfile[]>('/api/employees').then(setEmployees),
      polls: () => api.get<Poll[]>('/api/polls').then(setPolls),
      news: () =>
        api
          .get<{ items: NewsItem[]; hasMore: boolean }>(`/api/news?limit=${newsCount.current}`)
          .then((page) => {
            setNews(page.items);
            setNewsHasMore(page.hasMore);
          }),
      new_colleagues: () => api.get<NewColleagueWelcome[]>('/api/new_colleagues').then(setNewColleagues),
      birthday_wishes: () => api.get<Record<string, BirthdayWish[]>>('/api/birthday_wishes').then(setBirthdayWishes),
      trainings: () => api.get<TrainingProgram[]>('/api/trainings').then(setTrainings),
      calendar: () => api.get<CalendarEvent[]>('/api/calendar_events').then(setCalendarEvents),
      holidays: () => api.get<CustomHolidays>('/api/holidays').then(setCustomHolidays),
      notifications: () => api.get<NotificationItem[]>('/api/notifications').then((list) => setNotifications(list.map((n) => (readHere.current.has(n.id) ? { ...n, isRead: true } : n)))),
      documents: () => api.get<PortalDocument[]>('/api/documents').then(setDocuments),
      guides: () => api.get<Guide[]>('/api/guides').then(setGuides),
      department_pages: () => api.get<DepartmentPage[]>('/api/department_pages').then(setDepartmentPages),
      moods: () => api.get<UserMood[]>('/api/moods/me').then(setUserMoods),
      // A list loaded while a note's change is still on its way does not know of that change yet: such a
      // note stays as it is on screen (or gone from it) until its own answer comes back with the server's copy.
      // A note whose change was on its way when the list was asked for counts too: the list may still be older than it.
      todos: () => {
        const pendingAtStart = new Set(todoQueue.current.keys());
        return api.get<PersonalTodo[]>('/api/todos').then((list) => {
          setTodos((prev) => {
            const keep = (id: string) => pendingAtStart.has(id) || todoQueue.current.has(id);
            if (pendingAtStart.size === 0 && todoQueue.current.size === 0) return list;
            return [...list.filter((t) => !keep(t.id)), ...prev.filter((t) => keep(t.id))];
          });
        });
      },
      notices: () => api.get<Notice[]>('/api/notices').then(setNotices),
      tasks: () => api.get<TaskLists>('/api/tasks').then(setTasks),
      special_event: () => api.get<SpecialEventPayload>('/api/special_events/current').then((next) =>
          // A refetch that left before an action and arrives after its answer would put the old page back.
          setSpecialEventState((prev) => (hasEvent(prev) && hasEvent(next) && prev.event.id === next.event.id && prev.serverNow > next.serverNow ? prev : next)),
        ),
      roles: () => api.get<RoleInfo[]>('/api/roles').then(setRoles),
      org: () => api.get<OrgData>('/api/org').then(setOrg),
      // An admin may change this user's role or the role's permissions at any time.
      me: () => api.get<{ user: CurrentUser }>('/api/auth/me').then(({ user }) => setCurrentUser(user)),
    };
    // Each loader also notes that its data has arrived at least once.
    return Object.fromEntries(
      Object.entries(raw).map(([key, load]) => [key, () => load().then(() => markLoaded(key))]),
    ) as { [K in keyof typeof raw]: () => Promise<void> };
  }, [markLoaded]);
  type Resource = keyof typeof loaders;

  const refresh = useCallback(
    (resource: Resource) => loaders[resource]().catch((err) => console.error(`Failed to refresh ${resource}`, err)),
    [loaders],
  );

  const sessionKey = currentUser && !currentUser.mustChangePassword ? currentUser.id : null;

  useEffect(() => {
    if (!isReady) return;
    setIsLoading(true);
    setError(null);
    // A new session (signing in, or out to the guest view) loads everything again.
    // A guest has no personal lists, so those count as loaded (and empty) at once.
    // The notifications already there when the session's list arrives are old news, not new ones for the device.
    knownNotificationIds.current = null;
    setLoadedResources(new Set(sessionKey ? ['settings'] : ['settings', 'notifications', 'moods', 'todos', 'tasks', 'me', 'org']));
    setLoadedFor(sessionKey);
    // Guests only load the shared, read-only content; personal data comes after sign-in.
    const { notifications: loadNotifications, moods: loadMoods, todos: loadTodos, tasks: loadTasks, me: loadMe, org: loadOrg, ...shared } = loaders;
    const toLoad = sessionKey ? [...Object.values(shared), loadNotifications, loadMoods, loadTodos, loadTasks, loadMe, loadOrg] : Object.values(shared);
    if (!sessionKey) {
      setNotifications([]);
      setUserMoods([]);
      setTodos([]);
      setTasks(NO_TASKS);
      setOrg(NO_ORG);
    }
    Promise.all(toLoad.map((load) => load()))
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setIsLoading(false));

    if (!sessionKey) return;

    // Live updates: the server sends "changed" signals and we refetch that resource. Every open page
    // gets a signal at the same moment, so each waits a random moment (under a second) before fetching,
    // and several signals for one resource meanwhile still mean one fetch.
    const source = new EventSource('/api/events');
    const waiting = new Map<Resource, number>();
    const refreshSoon = (resource: Resource) => {
      if (waiting.has(resource)) return;
      waiting.set(
        resource,
        window.setTimeout(() => {
          waiting.delete(resource);
          void refresh(resource);
        }, Math.random() * LIVE_SPREAD_MS),
      );
    };
    // The browser reconnects on its own (after an update restarts the server, a dropped Wi-Fi, a laptop
    // waking up); whatever changed meanwhile was not signalled, so everything is fetched again.
    // A refetch that a signal asked for while the network was down failed, so coming back online does the same.
    const refreshAll = () => {
      for (const resource of Object.keys(loaders) as Resource[]) void refresh(resource);
    };
    let connectedBefore = false;
    source.addEventListener('open', () => {
      if (connectedBefore) {
        refreshAll();
        // Emoji may have arrived while the connection was down (see src/components/online).
        window.dispatchEvent(new Event(KUDOS_EVENT));
        window.dispatchEvent(new Event(THANKS_EVENT));
      }
      connectedBefore = true;
      // «همکاران آنلاین» keeps its own list.
      window.dispatchEvent(new Event(PRESENCE_EVENT));
    });
    window.addEventListener('online', refreshAll);
    source.addEventListener('changed', (e) => {
      try {
        const { resource } = JSON.parse((e as MessageEvent).data) as { resource: string };
        window.dispatchEvent(new CustomEvent(LIVE_EVENT, { detail: resource }));
        if (resource === 'roles' || resource === 'employees' || resource === 'org') refreshSoon('me');
        if (resource === 'presence') window.dispatchEvent(new Event(PRESENCE_EVENT));
        // «سپاس» keeps its own wallet and lists.
        if (resource === 'recognition') window.dispatchEvent(new Event(THANKS_EVENT));
        // «جذب و استخدام» keeps its own lists (src/components/recruitment/recruitmentStore.ts).
        if (resource === 'recruitment') window.dispatchEvent(new Event(RECRUITMENT_EVENT));
        if (resource === 'hr') window.dispatchEvent(new Event(HR_EVENT));
        // A mission approved or cancelled comes to the calendar or leaves it.
        if (resource === 'hr' && missionsOnCalendar.current) refreshSoon('calendar');
        if (resource === 'meetings') window.dispatchEvent(new Event(MEETINGS_EVENT));
        // The person's own meetings are on their calendar too.
        if (resource === 'meetings') refreshSoon('calendar');
        if (resource in loaders) refreshSoon(resource as Resource);
      } catch {
        // Ignore malformed events.
      }
    });
    source.addEventListener('notification', () => {
      void refresh('notifications');
      window.dispatchEvent(new CustomEvent(LIVE_EVENT, { detail: 'notifications' }));
    });
    // The first thing on every connection, also the one made again after an update restarted the server.
    source.addEventListener('hello', (e) => {
      try {
        reportServerBuild((JSON.parse((e as MessageEvent).data) as { clientBuild?: unknown }).clientBuild);
      } catch {
        // Ignore malformed events.
      }
    });
    // Someone liked or unliked a news item: only its count changed.
    source.addEventListener('news-likes', (e) => {
      try {
        const { id, likesCount } = JSON.parse((e as MessageEvent).data) as { id: string; likesCount: number };
        setNews((prev) => (prev.some((n) => n.id === id) ? prev.map((n) => (n.id === id ? { ...n, likesCount } : n)) : prev));
      } catch {
        // Ignore malformed events.
      }
    });
    source.addEventListener('kudos', () => window.dispatchEvent(new Event(KUDOS_EVENT)));
    // A colleague reacted with an emoji to something of this person's: a soft chime (the counts come with the refresh).
    source.addEventListener('reaction', () => chimeNow());
    return () => {
      source.close();
      window.removeEventListener('online', refreshAll);
      for (const timer of waiting.values()) clearTimeout(timer);
    };
  }, [isReady, sessionKey, loaders, refresh]);

  // A phone or laptop moves between the office Wi-Fi and the internet while the page (or the installed
  // app) stays open, so inside/outside is checked again whenever the page comes back into view, the
  // network returns, and every few minutes. Otherwise app links keep the address of where it was opened.
  useEffect(() => {
    if (!isSetupComplete) return;
    let stopped = false;
    // Coming back to the tab fires both «visibilitychange» and «focus»: one question is enough.
    let lastAsked = 0;
    const check = async () => {
      const now = Date.now();
      if (now - lastAsked < 2000) return;
      lastAsked = now;
      try {
        const status = await api.get<{ companyNetwork?: boolean; visitorAddress?: string; clientBuild?: string | null }>('/api/system/status');
        if (stopped) return;
        // The same answer says which build of the page the server hands out now (src/lib/appUpdate.ts).
        reportServerBuild(status.clientBuild);
        setCompanyNetwork(status.companyNetwork !== false);
        setVisitorAddress(status.visitorAddress ?? '');
      } catch {
        // Offline: keep the last answer.
      }
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') void check();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', check);
    window.addEventListener('focus', check);
    const timer = window.setInterval(check, NETWORK_CHECK_MS);
    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', check);
      window.removeEventListener('focus', check);
      clearInterval(timer);
    };
  }, [isSetupComplete]);

  // A manager may switch guest access or replace the logo while the page is open.
  useEffect(() => {
    if (!appSettings) return;
    setGuestAccess(appSettings.guestAccess && companyNetwork);
    setLogoUrl(appSettings.logoUrl ?? '');
  }, [appSettings, companyNetwork]);
  // Served through /api/system/logo so the sign-in page can show it too; the file name busts the cache.
  const logoSrc = logoUrl ? `/api/system/logo?v=${encodeURIComponent(logoUrl.replace(/^\/uploads\//, ''))}` : null;

  // When this user's permissions change, what the server shows them changes too (scheduled news, other departments' polls...).
  const permissionKey = currentUser?.permissions.join(',') ?? null;
  const lastPermissionKey = useRef(permissionKey);
  useEffect(() => {
    if (lastPermissionKey.current === permissionKey) return;
    const hadSession = lastPermissionKey.current !== null;
    lastPermissionKey.current = permissionKey;
    if (hadSession && permissionKey !== null && isReady) {
      void Promise.all(Object.values(loaders).map((load) => load())).catch(() => undefined);
    }
  }, [permissionKey, isReady, loaders]);

  const can = useCallback((permission: Permission) => Boolean(currentUser?.permissions.includes(permission)), [currentUser]);
  const roleName = useCallback((roleId: string) => (roles.find((r) => r.id === roleId) ?? org.roles.find((r) => r.id === roleId))?.name ?? roleId, [roles, org]);

  const loadMoreNews = async () => {
    newsCount.current += NEWS_PAGE_SIZE;
    await attempt(loaders.news);
  };

  // --- Actions ---

  const featureOn = useCallback((key: FeatureKey) => isFeatureOn(appSettings, key), [appSettings]);

  const markFeatureSeen = useCallback((key: FeatureKey) => {
    setAppSettings((s) => (s ? { ...s, featureNews: s.featureNews.filter((n) => n.key !== key) } : s));
    api.post<AppSettings>(`/api/settings/features/${key}/seen`).then(setAppSettings).catch(() => undefined);
  }, []);

  // Opening a newly introduced page counts as having seen it.
  const unseenTabFeature = featureOfTab(activeTab);
  const tabIsNew = Boolean(currentUser && unseenTabFeature && appSettings?.featureNews.some((n) => n.key === unseenTabFeature));
  useEffect(() => {
    if (tabIsNew && unseenTabFeature) markFeatureSeen(unseenTabFeature);
  }, [tabIsNew, unseenTabFeature, markFeatureSeen]);

  const setDayStartReminder = async (on: boolean) => {
    const updated = await attempt(
      () => api.put<AppSettings>('/api/settings/day-start-reminder', { on }),
      on ? 'هر صبح کاری «شروع روز» را به شما یادآوری می‌کنیم.' : 'یادآوری صبح خاموش شد.',
    );
    if (updated) setAppSettings(updated);
    return Boolean(updated);
  };

  const setOccasionEffects = async (on: boolean) => {
    const updated = await attempt(
      () => api.put<AppSettings>('/api/settings/occasion-effects', { on }),
      on ? 'افکت مناسبت‌ها برای شما روشن شد.' : 'افکت مناسبت‌ها برای شما خاموش شد.',
    );
    if (updated) setAppSettings(updated);
    return Boolean(updated);
  };

  const setDashboardOrder = async (order: string[]) => {
    const updated = await attempt(
      () => api.put<AppSettings>('/api/settings/dashboard-order', { order }),
      order.length === 0 ? 'چیدمان پیش‌فرض داشبورد برگشت.' : 'چیدمان داشبورد ذخیره شد.',
    );
    if (updated) setAppSettings(updated);
    return Boolean(updated);
  };

  const setDashboardGrid = async (cards: GridCard[], reset: boolean) => {
    const updated = await attempt(
      () => api.put<AppSettings>('/api/settings/dashboard-grid', { cards: reset ? [] : cards }),
      reset ? 'چیدمان پیش‌فرض داشبورد برگشت.' : 'چیدمان داشبورد ذخیره شد.',
    );
    if (updated) setAppSettings(updated);
    return Boolean(updated);
  };

  const setPinnedPages = async (pages: string[]) => {
    const updated = await attempt(() => api.put<AppSettings>('/api/settings/pinned-pages', { pages }), 'صفحه‌های سنجاق‌شده ذخیره شد.');
    if (updated) setAppSettings(updated);
    return Boolean(updated);
  };

  const setMyHome = async (home: MyHome) => {
    const updated = await attempt(() => api.put<AppSettings>('/api/settings/home', home), 'چیدمان خانه ذخیره شد.');
    if (updated) setAppSettings(updated);
    return Boolean(updated);
  };

  const setFirstWeekDone = async (done: string[]) => {
    const before = appSettings;
    setAppSettings((s) => (s ? { ...s, firstWeekDone: done } : s));
    const updated = await attempt(() => api.put<AppSettings>('/api/settings/first-week', { done }));
    setAppSettings(updated ?? before);
    return Boolean(updated);
  };

  const updateSettings = async (settings: Partial<AppSettings>) => {
    const updated = await attempt(() => api.put<AppSettings>('/api/settings', settings), 'تنظیمات ذخیره شد.');
    if (updated) setAppSettings(updated);
    return Boolean(updated);
  };

  const setBanner: PortalContextType['setBanner'] = async (banner) => {
    const updated = await attempt(() => api.put<AppSettings>('/api/settings/banner', banner), 'پیام سراسری منتشر شد.');
    if (updated) setAppSettings(updated);
    return Boolean(updated);
  };

  const clearBanner = async () => {
    const updated = await attempt(() => api.delete<AppSettings>('/api/settings/banner'), 'پیام سراسری برداشته شد.');
    if (updated) setAppSettings(updated);
    return Boolean(updated);
  };

  const submitMood = async (mood: MoodState) => {
    const result = await attempt(() => api.post<{ mood: UserMood }>('/api/moods', { mood }));
    if (result) setUserMoods((prev) => [result.mood, ...prev.filter((m) => m.date !== result.mood.date)]);
  };
  const setMoodReasons = async (reasons: MoodReason[]) => {
    const result = await attempt(() => api.put<{ mood: UserMood }>('/api/moods/reasons', { reasons }));
    if (result) setUserMoods((prev) => [result.mood, ...prev.filter((m) => m.date !== result.mood.date)]);
  };
  const todayMoodSubmitted = userMoods.some((m) => m.date === todayJalali());

  // A guest sees the event only while the phone book is open to guests; the API says so.
  const setSpecialEvent = useCallback((payload: SpecialEventPayload) => setSpecialEventState(payload), []);
  const reloadSpecialEvent = useCallback(() => refresh('special_event'), [refresh]);

  const assignTask: PortalContextType['assignTask'] = async (input) => {
    const created = await attempt(() => api.post<AssignedTask[]>('/api/tasks', input), 'کار سپرده شد.');
    if (created) setTasks((prev) => ({ ...prev, given: [...prev.given, ...created] }));
    return Boolean(created);
  };
  const answerTask: PortalContextType['answerTask'] = async (id, status, reply) => {
    const updated = await attempt(() => api.post<AssignedTask>(`/api/tasks/${id}/status`, { status, reply }));
    if (updated) setTasks((prev) => ({ ...prev, mine: prev.mine.map((t) => (t.id === id ? updated : t)) }));
    return Boolean(updated);
  };
  const editTask: PortalContextType['editTask'] = async (groupId, changes) => {
    const updated = await attempt(() => api.patch<AssignedTask[]>(`/api/tasks/groups/${groupId}`, changes), 'تغییرها ذخیره شد.');
    if (updated) {
      const byId = new Map(updated.map((t) => [t.id, t]));
      setTasks((prev) => ({ ...prev, given: prev.given.map((t) => byId.get(t.id) ?? t) }));
    }
    return Boolean(updated);
  };
  const removeTask: PortalContextType['removeTask'] = async (task) => {
    const ok = await attempt(() => api.delete(`/api/tasks/${task.id}`).then(() => true));
    if (ok) setTasks((prev) => ({ ...prev, mine: prev.mine.filter((t) => t.id !== task.id), given: prev.given.filter((t) => t.id !== task.id) }));
    return Boolean(ok);
  };
  const reassignTask: PortalContextType['reassignTask'] = async (task, assigneeId, dueDate) => {
    const copies = await attempt(() => api.post<AssignedTask[]>(`/api/tasks/${task.id}/reassign`, { assigneeId, dueDate }), 'کار به همکار دیگر سپرده شد.');
    if (copies) {
      const fresh = new Map(copies.map((t) => [t.id, t]));
      setTasks((prev) => ({
        ...prev,
        given: [...prev.given.map((t) => fresh.get(t.id) ?? t), ...copies.filter((t) => !prev.given.some((g) => g.id === t.id))],
      }));
    }
    return Boolean(copies);
  };

  const addTodo: PortalContextType['addTodo'] = async (input, options) => {
    const created = await attempt(() => api.post<PersonalTodo>('/api/todos', input), options?.quiet ? undefined : 'به یادداشت‌های شما اضافه شد.');
    if (created) setTodos((prev) => [...prev.filter((t) => t.id !== created.id), created]);
    return created;
  };

  // Changes to one note go to the server one after the other, in the order they were made. A tick shows
  // at once, so «بایگانی» can be pressed before the tick is saved; sent side by side, the server would
  // get the second while the note was still open and refuse it. (`todoQueue` itself is declared above
  // the loaders, which keep a note with changes on their way as it is on screen.)
  const inTodoOrder = <T,>(id: string, job: () => Promise<T>): Promise<T> => {
    const run = (todoQueue.current.get(id) ?? Promise.resolve()).then(job, job);
    const tail = run.catch(() => undefined);
    todoQueue.current.set(id, tail);
    void tail.then(() => {
      if (todoQueue.current.get(id) === tail) todoQueue.current.delete(id);
    });
    return run;
  };

  const updateTodo: PortalContextType['updateTodo'] = async (id, changes) => {
    // A tick, a star and a ticked step show at once, so the next click starts from them; the server's
    // copy replaces it (or the list reloads if it failed).
    const shown = changes.done !== undefined || changes.important !== undefined || changes.steps !== undefined;
    if (shown) {
      setTodos((prev) =>
        prev.map((t) => {
          if (t.id !== id) return t;
          const next = { ...t };
          if (changes.done !== undefined) next.doneAt = changes.done ? new Date().toISOString() : null;
          if (changes.important !== undefined) next.important = changes.important;
          // Only the ticks of the steps it already has; steps written or removed in the form come with the server's copy.
          const steps = changes.steps;
          if (steps && steps.length === t.steps.length) next.steps = t.steps.map((step, i) => ({ ...step, done: steps[i].done }));
          return next;
        }),
      );
    }
    const updated = await inTodoOrder(id, () => attempt(() => api.patch<PersonalTodo>(`/api/todos/${id}`, changes)));
    if (!updated && shown) void refresh('todos');
    // An archived note leaves the page; one taken out of the archive comes back to it.
    if (updated) setTodos((prev) => (updated.archivedAt ? prev.filter((t) => t.id !== id) : [...prev.filter((t) => t.id !== id), updated]));
    // Ticking a repeating note off writes the next one, and un-ticking takes it back.
    if (updated && changes.done !== undefined && updated.repeat) void refresh('todos');
    return Boolean(updated);
  };

  const removeTodo: PortalContextType['removeTodo'] = (id) => {
    const todo = todos.find((t) => t.id === id);
    deleteWithUndo({
      message: todo ? `«${todo.title.length > 30 ? `${todo.title.slice(0, 30)}…` : todo.title}» پاک شد.` : 'یادداشت پاک شد.',
      hide: () => setTodos((prev) => prev.filter((t) => t.id !== id)),
      restore: () => void refresh('todos'),
      commit: async () => Boolean(await inTodoOrder(id, () => attempt(() => api.delete(`/api/todos/${id}`).then(() => true)))),
    });
  };

  const deleteTodo: PortalContextType['deleteTodo'] = async (id) => {
    const ok = await inTodoOrder(id, () => attempt(() => api.delete(`/api/todos/${id}`).then(() => true)));
    if (ok) setTodos((prev) => prev.filter((t) => t.id !== id));
    return Boolean(ok);
  };

  const myDueTodos: PortalContextType['myDueTodos'] = (date) =>
    featureOn('todos') ? todos.filter((t) => !t.doneAt && t.dueDate === date) : [];

  const archiveDoneTodos: PortalContextType['archiveDoneTodos'] = async (ids) => {
    // A note ticked a moment ago is done on the server only once its own change has been saved.
    await Promise.all(todoQueue.current.values());
    const result = await attempt(() => api.post<{ archived: number }>('/api/todos/archive', ids ? { ids } : {}), 'به آرشیو رفت.');
    if (result) setTodos((prev) => prev.filter((t) => !t.doneAt || (ids && !ids.includes(t.id))));
    return Boolean(result);
  };

  const setNoticeSeen: PortalContextType['setNoticeSeen'] = async (id, seen) => {
    setNotices((prev) => prev.map((n) => (n.id === id ? { ...n, seen } : n)));
    const ok = await attempt(() => (seen ? api.post(`/api/notices/${id}/seen`, {}) : api.delete(`/api/notices/${id}/seen`)).then(() => true));
    if (!ok) void refresh('notices');
  };
  const reloadNotices = async () => {
    await refresh('notices');
  };

  const replacePoll = (poll: Poll) => setPolls((prev) => prev.map((p) => (p.id === poll.id ? poll : p)));

  const addPoll: PortalContextType['addPoll'] = async (poll) => {
    const created = await attempt(() => api.post<Poll>('/api/polls', poll), 'نظرسنجی منتشر شد.');
    if (created) setPolls((prev) => [created, ...prev.filter((p) => p.id !== created.id)]);
    return Boolean(created);
  };

  const votePoll: PortalContextType['votePoll'] = async (pollId, answers) => {
    const updated = await attempt(() => api.post<Poll>(`/api/polls/${pollId}/vote`, { answers }), 'پاسخ شما ثبت شد.');
    if (updated) replacePoll(updated);
    return Boolean(updated);
  };

  const togglePollActiveStatus = async (pollId: string) => {
    const poll = polls.find((p) => p.id === pollId);
    if (!poll) return;
    const updated = await attempt(() => api.patch<Poll>(`/api/polls/${pollId}/status`, { isActive: !poll.isActive }));
    if (updated) replacePoll(updated);
  };

  const updatePoll: PortalContextType['updatePoll'] = async (pollId, poll) => {
    const updated = await attempt(() => api.put<Poll>(`/api/polls/${pollId}`, poll), 'نظرسنجی ویرایش شد.');
    if (updated) replacePoll(updated);
    return Boolean(updated);
  };

  const deletePoll = async (pollId: string) => {
    const ok = await attempt(() => api.delete(`/api/polls/${pollId}`), 'نظرسنجی حذف شد.');
    if (ok !== undefined) setPolls((prev) => prev.filter((p) => p.id !== pollId));
  };

  const replaceEmployee = (emp: UserProfile) => {
    setEmployees((prev) => prev.map((e) => (e.id === emp.id ? emp : e)));
    setCurrentUser((me) => (me && me.id === emp.id ? { ...me, ...emp } : me));
  };

  const addEmployee = async ({ username, ...data }: NewEmployeeInput) => {
    const result = await attempt(
      () =>
        api.post<{ employee: UserProfile; temporaryPassword: string | null }>(
          '/api/employees',
          data.hasAccount ? { ...data, username: username.trim().toLowerCase() } : data,
        ),
      'همکار جدید اضافه شد.',
    );
    if (!result) return undefined;
    setEmployees((prev) => [...prev.filter((e) => e.id !== result.employee.id), result.employee]);
    return { temporaryPassword: result.temporaryPassword };
  };

  const grantAccess = async (id: string, account: AccountInput) => {
    const result = await attempt(
      () => api.post<{ employee: UserProfile; temporaryPassword: string | null }>(`/api/employees/${id}/account`, account),
      'حساب پرتال ساخته شد.',
    );
    if (!result) return undefined;
    replaceEmployee(result.employee);
    return { temporaryPassword: result.temporaryPassword };
  };

  /** What a colleague who left still has open is said once, long enough to read. */
  const sayWhatIsLeft = (updated: { handoverLeft?: string }) => {
    if (updated.handoverLeft) toast(`سپرده نشد و دستی باید پیگیری شود: ${updated.handoverLeft}`, { duration: 12_000 });
  };

  const revokeAccess = async (id: string, handoverTo?: string | null) => {
    const updated = await attempt(() => api.delete<UserProfile & { handoverLeft?: string }>(`/api/employees/${id}/account`, { handoverTo }), 'حساب پرتال برداشته شد.');
    if (updated) {
      replaceEmployee(updated);
      sayWhatIsLeft(updated);
    }
    return Boolean(updated);
  };

  const updateUserProfile = async (id: string, update: ManagedProfileUpdate) => {
    const updated = await attempt(() => api.patch<UserProfile & { handoverLeft?: string }>(`/api/employees/${id}`, update), 'پروفایل ذخیره شد.');
    if (updated) {
      replaceEmployee(updated);
      sayWhatIsLeft(updated);
    }
    return Boolean(updated);
  };

  const resetEmployeePassword = async (id: string) => {
    const result = await attempt(() => api.post<{ temporaryPassword: string }>(`/api/employees/${id}/reset-password`));
    return result?.temporaryPassword ?? null;
  };

  const profileAction = async (fn: () => Promise<UserProfile>) => {
    const updated = await attempt(fn);
    if (updated) replaceEmployee(updated);
    return Boolean(updated);
  };

  const addWorkExperience = (userId: string, exp: Omit<WorkExperience, 'id'>) =>
    profileAction(() => api.post(`/api/employees/${userId}/experiences`, exp));
  const updateWorkExperience = (userId: string, expId: string, exp: Omit<WorkExperience, 'id'>) =>
    profileAction(() => api.patch(`/api/employees/${userId}/experiences/${expId}`, exp));
  const removeWorkExperience = (userId: string, expId: string) =>
    profileAction(() => api.delete(`/api/employees/${userId}/experiences/${expId}`));
  const addSkill = (userId: string, skill: { name: string; category: string }) =>
    profileAction(() => api.post(`/api/employees/${userId}/skills`, skill));
  const removeSkill = (userId: string, skillId: string) =>
    profileAction(() => api.delete(`/api/employees/${userId}/skills/${skillId}`));
  const endorseSkill = (userId: string, skillId: string) =>
    profileAction(() => api.post(`/api/employees/${userId}/skills/${skillId}/endorse`));

  const replaceNews = (item: NewsItem) => setNews((prev) => prev.map((n) => (n.id === item.id ? item : n)));

  const saveNews = async (data: NewsInput, id?: string, message?: string) => {
    const saved = await attempt(
      () => (id ? api.patch<NewsItem>(`/api/news/${id}`, data) : api.post<NewsItem>('/api/news', data)),
      message ?? (id ? 'خبر ویرایش شد.' : 'خبر منتشر شد.'),
    );
    if (saved) await refresh('news');
    return Boolean(saved);
  };

  const deleteNews = async (id: string) => {
    const ok = await attempt(() => api.delete(`/api/news/${id}`), 'خبر حذف شد.');
    if (ok !== undefined) setNews((prev) => prev.filter((n) => n.id !== id));
  };

  const toggleLikeNews = async (newsId: string) => {
    // The heart fills at once; the server's count follows.
    const before = news.find((n) => n.id === newsId);
    if (before && currentUser) {
      replaceNews({ ...before, likedByMe: !before.likedByMe, likesCount: before.likesCount + (before.likedByMe ? -1 : 1) });
    }
    const updated = await attempt(() => api.post<NewsItem>(`/api/news/${newsId}/like`));
    if (updated) replaceNews(updated);
    else if (before) replaceNews(before);
  };

  const markNewsRead = async (newsId: string) => {
    // Opening an article is not an interaction worth a sign-in prompt for guests.
    if (!currentUser) return;
    const item = news.find((n) => n.id === newsId);
    if (item?.isRead) return;
    const updated = await api.post<NewsItem>(`/api/news/${newsId}/read`).catch(() => null);
    if (updated) replaceNews(updated);
  };

  const acknowledgeNews = async (newsId: string) => {
    const updated = await attempt(() => api.post<NewsItem>(`/api/news/${newsId}/ack`), 'مطالعهٔ بخشنامه تأیید شد.');
    if (updated) replaceNews(updated);
  };

  const enrollTraining = async (trainingId: string) => {
    const result = await attempt(() => api.post<{ status: 'enrolled' | 'waitlist'; position?: number }>(`/api/trainings/${trainingId}/enroll`));
    if (result) {
      toast.success(
        result.status === 'enrolled'
          ? 'ثبت‌نام شما انجام شد.'
          : `ظرفیت پر است؛ نفر ${toPersianDigits(result.position ?? 1)} لیست انتظار هستید. اگر جایی آزاد شود، خودکار ثبت‌نام می‌شوید و خبردار می‌شوید.`,
      );
      await refresh('trainings');
    }
  };

  const leaveTraining = async (trainingId: string) => {
    const ok = await attempt(() => api.delete(`/api/trainings/${trainingId}/enroll`), 'ثبت‌نام شما لغو شد.');
    if (ok !== undefined) await refresh('trainings');
  };

  const sendTrainingFeedback: PortalContextType['sendTrainingFeedback'] = async (trainingId, feedback) => {
    const ok = await attempt(() => api.post(`/api/trainings/${trainingId}/feedback`, feedback), 'نظر شما ثبت شد. ممنون!');
    if (ok !== undefined) await refresh('trainings');
    return ok !== undefined;
  };

  const saveTrainingMaterials: PortalContextType['saveTrainingMaterials'] = async (trainingId, materials) => {
    const ok = await attempt(() => api.put(`/api/trainings/${trainingId}/materials`, { materials }));
    if (ok !== undefined) await refresh('trainings');
    return ok !== undefined;
  };

  const addTraining = async (training: TrainingInput) => {
    const ok = await attempt(() => api.post('/api/trainings', training), 'دوره آموزشی اضافه شد.');
    if (ok) await Promise.all([refresh('trainings'), refresh('calendar')]);
    return Boolean(ok);
  };

  const updateTraining: PortalContextType['updateTraining'] = async (trainingId, training, notifyEnrolled) => {
    const ok = await attempt(() => api.put(`/api/trainings/${trainingId}`, { ...training, notifyEnrolled }), 'دوره ویرایش شد.');
    if (ok) await Promise.all([refresh('trainings'), refresh('calendar')]);
    return Boolean(ok);
  };

  const deleteTraining = async (trainingId: string) => {
    const ok = await attempt(() => api.delete(`/api/trainings/${trainingId}`), 'دوره حذف شد.');
    if (ok !== undefined) {
      setTrainings((prev) => prev.filter((t) => t.id !== trainingId));
      setCalendarEvents((prev) => prev.filter((e) => e.trainingId !== trainingId));
    }
  };

  const sendBirthdayWish = async (userId: string, card: GreetingCardInput) => {
    const ok = await attempt(() => api.post(`/api/employees/${userId}/birthday_wishes`, card), 'کارت تبریک فرستاده شد.');
    if (ok) await refresh('birthday_wishes');
    return Boolean(ok);
  };

  const reactToWish = async (wishId: string, reaction: string) => {
    const ok = await attempt(() => api.put(`/api/birthday_wishes/${wishId}/reaction`, { reaction }));
    if (ok !== undefined) await refresh('birthday_wishes');
  };

  const react = async (target: ReactionTarget, id: string, emoji: string) => {
    const ok = await attempt(() => api.put('/api/reactions', { target, id, emoji }));
    if (ok === undefined) return false;
    await refresh(target === 'greeting' ? 'birthday_wishes' : 'new_colleagues');
    return true;
  };

  const sendWelcomeWish = async (newColleagueId: string, message: string) => {
    const ok = await attempt(() => api.post(`/api/new_colleagues/${newColleagueId}/wishes`, { message }), 'پیام خوش‌آمد ارسال شد.');
    if (ok) await refresh('new_colleagues');
    return Boolean(ok);
  };

  // One's own (or, for a moderator, anyone's) message leaves at once, with «برگرداندن» for a few seconds.
  const deleteBirthdayWish = async (wishId: string) => {
    deleteWithUndo({
      message: 'کارت تبریک حذف شد.',
      hide: () =>
        setBirthdayWishes((prev) => Object.fromEntries(Object.entries(prev).map(([k, list]) => [k, list.filter((w) => w.id !== wishId)]))),
      restore: () => void refresh('birthday_wishes'),
      commit: async () => (await attempt(() => api.delete(`/api/birthday_wishes/${wishId}`))) !== undefined,
    });
  };

  const deleteWelcomeWish = async (wishId: string) => {
    deleteWithUndo({
      message: 'پیام حذف شد.',
      hide: () => setNewColleagues((prev) => prev.map((nc) => ({ ...nc, wishes: nc.wishes?.filter((w) => w.id !== wishId) }))),
      restore: () => void refresh('new_colleagues'),
      commit: async () => (await attempt(() => api.delete(`/api/colleague_wishes/${wishId}`))) !== undefined,
    });
  };

  const introduceColleague: PortalContextType['introduceColleague'] = async (userId, input) => {
    const ok = await attempt(() => api.post(`/api/employees/${userId}/introduce`, input), 'همکار در داشبورد معرفی شد.');
    if (ok) await refresh('new_colleagues');
    return Boolean(ok);
  };

  const updateIntroduction: PortalContextType['updateIntroduction'] = async (id, input) => {
    const ok = await attempt(() => api.patch(`/api/new_colleagues/${id}`, input), 'کارت معرفی ویرایش شد.');
    if (ok) await refresh('new_colleagues');
    return Boolean(ok);
  };

  const deleteIntroduction = async (id: string) => {
    const ok = await attempt(() => api.delete(`/api/new_colleagues/${id}`), 'کارت معرفی حذف شد.');
    if (ok !== undefined) await refresh('new_colleagues');
  };

  const saveRole: PortalContextType['saveRole'] = async ({ id, ...role }) => {
    const ok = await attempt(
      () => (id ? api.patch(`/api/roles/${id}`, role) : api.post('/api/roles', role)),
      id ? 'سطح دسترسی ذخیره شد.' : 'سطح دسترسی تازه ساخته شد.',
    );
    if (ok) await Promise.all([refresh('roles'), refresh('me')]);
    return Boolean(ok);
  };

  const deleteRole = async (roleId: string) => {
    const ok = await attempt(() => api.delete(`/api/roles/${roleId}`), 'سطح دسترسی حذف شد.');
    if (ok !== undefined) await refresh('roles');
    return ok !== undefined;
  };

  const addCalendarEvent: PortalContextType['addCalendarEvent'] = async (event) => {
    const ok = await attempt(() => api.post('/api/calendar_events', event), 'رویداد به تقویم اضافه شد.');
    if (ok) await refresh('calendar');
    return Boolean(ok);
  };

  const updateCalendarEvent: PortalContextType['updateCalendarEvent'] = async (id, event) => {
    const ok = await attempt(() => api.put(`/api/calendar_events/${id}`, event), 'رویداد ویرایش شد.');
    if (ok) await refresh('calendar');
    return Boolean(ok);
  };

  const deleteCalendarEvent = async (id: string) => {
    const ok = await attempt(() => api.delete(`/api/calendar_events/${id}`), 'رویداد حذف شد.');
    if (ok !== undefined) setCalendarEvents((prev) => prev.filter((e) => e.id !== id));
  };

  const rsvpCalendarEvent: PortalContextType['rsvpCalendarEvent'] = async (id, attending) => {
    const updated = await attempt(
      () => api.post<CalendarEvent>(`/api/calendar_events/${id}/rsvp`, { attending }),
      attending ? 'حضورتان ثبت شد.' : 'ثبت شد که شرکت نمی‌کنید.',
    );
    if (updated) setCalendarEvents((prev) => prev.map((e) => (e.id === id ? updated : e)));
    return Boolean(updated);
  };

  const setCustomHoliday = async (date: string, title: string, isHoliday: boolean) => {
    const ok = await attempt(() => api.put(`/api/holidays/${date}`, { title, isHoliday }), 'تقویم به‌روزرسانی شد.');
    if (ok) setCustomHolidays((prev) => ({ ...prev, [date]: { title, isHoliday } }));
  };

  const removeCustomHoliday = async (date: string) => {
    const ok = await attempt(() => api.delete(`/api/holidays/${date}`));
    if (ok !== undefined) {
      setCustomHolidays((prev) => {
        const next = { ...prev };
        delete next[date];
        return next;
      });
    }
  };

  const addDocument: PortalContextType['addDocument'] = async (doc) => {
    const ok = await attempt(() => api.post('/api/documents', doc), 'سند به کتابخانه اضافه شد.');
    if (ok) await refresh('documents');
    return Boolean(ok);
  };

  const updateDocument: PortalContextType['updateDocument'] = async (id, doc) => {
    const ok = await attempt(() => api.put(`/api/documents/${id}`, doc), 'مشخصات سند ذخیره شد.');
    if (ok) await refresh('documents');
    return Boolean(ok);
  };

  const deleteDocument = async (id: string) => {
    const ok = await attempt(() => api.delete(`/api/documents/${id}`), 'سند حذف شد.');
    if (ok !== undefined) setDocuments((prev) => prev.filter((d) => d.id !== id));
  };

  const replaceDocument = (doc: PortalDocument) => setDocuments((prev) => prev.map((d) => (d.id === doc.id ? doc : d)));

  const addDocumentVersion: PortalContextType['addDocumentVersion'] = async (id, version) => {
    const doc = await attempt(() => api.post<PortalDocument>(`/api/documents/${id}/versions`, version), 'نسخهٔ جدید جایگزین شد.');
    if (doc) replaceDocument(doc);
    return Boolean(doc);
  };

  const markDocumentReviewed: PortalContextType['markDocumentReviewed'] = async (id, reviewDate) => {
    const doc = await attempt(() => api.post<PortalDocument>(`/api/documents/${id}/review`, { reviewDate }), 'بازبینی ثبت شد.');
    if (doc) replaceDocument(doc);
    return Boolean(doc);
  };

  const acknowledgeDocument = async (id: string) => {
    const doc = await attempt(() => api.post<PortalDocument>(`/api/documents/${id}/ack`), 'تأیید مطالعه ثبت شد.');
    if (doc) replaceDocument(doc);
  };

  const replaceGuide = (guide: Guide) => setGuides((prev) => prev.map((g) => (g.id === guide.id ? guide : g)));

  const saveGuide: PortalContextType['saveGuide'] = async (guide, id) => {
    const saved = await attempt(
      () => (id ? api.put<Guide>(`/api/guides/${id}`, guide) : api.post<Guide>('/api/guides', guide)),
      id ? 'راهنما ذخیره شد.' : 'راهنما منتشر شد.',
    );
    if (saved) await refresh('guides');
    return Boolean(saved);
  };

  const deleteGuide = async (id: string) => {
    const ok = await attempt(() => api.delete(`/api/guides/${id}`), 'راهنما حذف شد.');
    if (ok !== undefined) setGuides((prev) => prev.filter((g) => g.id !== id));
    return ok !== undefined;
  };

  const importGuides: PortalContextType['importGuides'] = async (rows, updateExisting) => {
    const result = await attempt(() => api.post<GuideImportResult>('/api/guides/import', { rows, updateExisting }));
    if (result) await refresh('guides');
    return result;
  };

  const markGuideReviewed: PortalContextType['markGuideReviewed'] = async (id, reviewDate) => {
    const guide = await attempt(() => api.post<Guide>(`/api/guides/${id}/review`, { reviewDate }), 'بازبینی ثبت شد.');
    if (guide) replaceGuide(guide);
    return Boolean(guide);
  };

  const sendGuideFeedback = async (id: string, helpful: boolean) => {
    const guide = await attempt(() => api.post<Guide>(`/api/guides/${id}/feedback`, { helpful }), 'از نظرتان ممنونیم.');
    if (guide) replaceGuide(guide);
  };

  const askGuideQuestion: PortalContextType['askGuideQuestion'] = async (id, text) => {
    const result = await attempt(() => api.post<{ sentTo: string }>(`/api/guides/${id}/question`, { text }));
    if (result) {
      toast.success(`پرسش شما برای ${result.sentTo} فرستاده شد.`);
      setGuides((prev) => prev.map((g) => (g.id === id ? { ...g, myFeedback: false } : g)));
    }
    return result?.sentTo;
  };

  const saveDepartmentPage: PortalContextType['saveDepartmentPage'] = async (department, page) => {
    const ok = await attempt(() => api.put(`/api/department_pages/${encodeURIComponent(department)}`, page), 'صفحهٔ واحد ذخیره شد.');
    if (ok) await refresh('department_pages');
    return Boolean(ok);
  };

  const markNotificationRead = async (id: string) => {
    readHere.current.add(id);
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
    await api.post(`/api/notifications/${id}/read`).catch(() => undefined);
  };

  const markAllNotificationsRead = async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    await attempt(() => api.post('/api/notifications/read-all'));
  };

  const deleteNotification = async (id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
    await api.delete(`/api/notifications/${id}`).catch(() => undefined);
  };

  const systemHref = useCallback((system: ExternalSystem) => systemLink(system, companyNetwork), [companyNetwork]);

  const getGlobalSearchResults = (query: string) =>
    buildSearchResults(query, { employees, news, polls, trainings, calendarEvents, documents, guides, departmentPages, departments: appSettings?.departments ?? [] });

  return (
    <PortalContext.Provider
      value={{
        isSetupComplete,
        completeSetup,
        authChecked,
        currentUser,
        isLoggedIn: Boolean(currentUser),
        isGuest,
        guestAccess,
        companyNetwork,
        visitorAddress,
        systemHref,
        directoryLogin,
        logoSrc,
        loginPrompt,
        requestLogin,
        closeLoginPrompt,
        can,
        isAdmin: currentUser?.role === 'admin',
        roles,
        org,
        setOrg,
        roleName,
        login,
        logout,
        logoutEverywhere,
        changePassword,
        completeProfile,
        isLoading,
        isLoaded: (resource: LoadedResource) => loadedFor === sessionKey && loadedResources.has(resource),
        error,
        activeTab,
        focusId,
        setActiveTab,
        globalSearchQuery,
        setGlobalSearchQuery,
        getGlobalSearchResults,
        appSettings,
        employees,
        polls,
        news,
        newsHasMore,
        loadMoreNews,
        newColleagues,
        birthdayWishes,
        trainings,
        calendarEvents,
        customHolidays,
        notifications,
        documents,
        guides,
        departmentPages,
        userMoods,
        todayMoodSubmitted,
        todos,
        tasks,
        specialEvent,
        setSpecialEvent,
        reloadSpecialEvent,
        assignTask,
        answerTask,
        editTask,
        removeTask,
        reassignTask,
        notices,
        setNoticeSeen,
        reloadNotices,
        featureOn,
        markFeatureSeen,
        setOccasionEffects,
        setDayStartReminder,
        setDashboardOrder,
        setDashboardGrid,
        setPinnedPages,
        setMyHome,
        setFirstWeekDone,
        updateSettings,
        setBanner,
        clearBanner,
        submitMood,
        setMoodReasons,
        addTodo,
        updateTodo,
        deleteTodo,
        removeTodo,
        myDueTodos,
        archiveDoneTodos,
        addPoll,
        votePoll,
        togglePollActiveStatus,
        deletePoll,
        updatePoll,
        addEmployee,
        grantAccess,
        revokeAccess,
        updateUserProfile,
        resetEmployeePassword,
        addWorkExperience,
        updateWorkExperience,
        removeWorkExperience,
        addSkill,
        removeSkill,
        endorseSkill,
        saveNews,
        deleteNews,
        toggleLikeNews,
        markNewsRead,
        acknowledgeNews,
        enrollTraining,
        leaveTraining,
        sendTrainingFeedback,
        saveTrainingMaterials,
        addTraining,
        deleteTraining,
        updateTraining,
        sendBirthdayWish,
        reactToWish,
        react,
        sendWelcomeWish,
        deleteBirthdayWish,
        deleteWelcomeWish,
        introduceColleague,
        updateIntroduction,
        deleteIntroduction,
        saveRole,
        deleteRole,
        addCalendarEvent,
        deleteCalendarEvent,
        updateCalendarEvent,
        rsvpCalendarEvent,
        setCustomHoliday,
        removeCustomHoliday,
        addDocument,
        deleteDocument,
        updateDocument,
        addDocumentVersion,
        markDocumentReviewed,
        acknowledgeDocument,
        saveGuide,
        deleteGuide,
        importGuides,
        markGuideReviewed,
        sendGuideFeedback,
        askGuideQuestion,
        saveDepartmentPage,
        markNotificationRead,
        markAllNotificationsRead,
        deleteNotification,
      }}
    >
      {children}
    </PortalContext.Provider>
  );
};

export const usePortal = () => {
  const context = useContext(PortalContext);
  if (!context) throw new Error('usePortal must be used within PortalProvider');
  return context;
};
