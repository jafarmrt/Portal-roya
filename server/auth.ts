import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { config } from './config.js';
import { db } from './db/index.js';
import { employees } from './db/schema.js';
import { fromCompanyNetwork } from './network.js';
import { guestSettings } from './settings.js';
import type { HeldRole } from '../shared/org.js';
import { ADMIN_ROLE_ID, DEFAULT_ROLE_ID, type Permission } from '../shared/permissions.js';
import { accessOfPerson, rolePermissions } from './roles.js';

export const SESSION_COOKIE = 'roya_session';
/** While it says «colleague», an administrator's own requests are answered as an ordinary colleague's. */
export const VIEW_COOKIE = 'roya_view';
const BCRYPT_ROUNDS = 12;
export const MAX_FAILED_LOGINS = 5;
export const LOCK_MINUTES = 15;

export type Employee = typeof employees.$inferSelect;

/** The signed-in user together with what they may do and their roles in the organisation today. */
export type SessionUser = Employee & {
  permissions: Permission[];
  orgRoles: HeldRole[];
  /** An administrator who is looking at the portal as an ordinary colleague; `role` and `permissions` are then a colleague's. */
  asColleague?: boolean;
};

export interface AuthedRequest extends Request {
  user?: SessionUser;
}

export function can(user: Pick<SessionUser, 'permissions'> | undefined | null, permission: Permission) {
  return Boolean(user?.permissions.includes(permission));
}

export function isAdmin(user: Pick<Employee, 'role'> | undefined | null) {
  return user?.role === ADMIN_ROLE_ID;
}

export async function withPermissions(user: Employee): Promise<SessionUser> {
  return { ...user, ...(await accessOfPerson(user)) };
}

/**
 * The administrator as an ordinary colleague: the same person, with their own work and roles in the organisation,
 * but without an administrator's access and outside the pilot group. It only ever takes access away.
 */
export async function seenAsColleague(user: SessionUser): Promise<SessionUser> {
  return { ...user, role: DEFAULT_ROLE_ID, permissions: await rolePermissions(DEFAULT_ROLE_ID), asColleague: true };
}

/** Starts or ends that view on this browser. It ends by itself with the browser or the session. */
export function setColleagueView(res: Response, on: boolean) {
  if (on) res.cookie(VIEW_COOKIE, 'colleague', { httpOnly: true, sameSite: 'lax', secure: config.cookieSecure, path: '/' });
  else res.clearCookie(VIEW_COOKIE, { path: '/' });
}

/**
 * bcryptjs works in JavaScript on the portal's only thread, about a quarter of a second per password.
 * When a whole room signs in at once, dozens of checks ran side by side: every page of the portal
 * waited behind them, and database requests timed out («خطای داخلی سرور»). A few at a time, the rest
 * queue: the room still gets in, one after another, and everyone else's pages keep working.
 */
export const PASSWORD_CHECKS_AT_ONCE = 2;
let checking = 0;
const queue: (() => void)[] = [];
async function oneOfFew<T>(work: () => Promise<T>): Promise<T> {
  if (checking < PASSWORD_CHECKS_AT_ONCE) checking++;
  // The slot is handed over by the check that ends.
  else await new Promise<void>((resolve) => queue.push(resolve));
  try {
    return await work();
  } finally {
    const next = queue.shift();
    if (next) next();
    else checking--;
  }
}

export function hashPassword(password: string) {
  return oneOfFew(() => bcrypt.hash(password, BCRYPT_ROUNDS));
}

export function verifyPassword(password: string, hash: string) {
  return oneOfFew(() => bcrypt.compare(password, hash));
}

let dummyHash: string | null = null;
/** Compares against a throwaway hash so failed lookups take as long as real ones. */
export async function burnPasswordCheck(password: string) {
  dummyHash ??= await hashPassword('not-a-real-password');
  await oneOfFew(() => bcrypt.compare(password, dummyHash!));
}

// How long a sign-in lasts without opening the portal: the settings page's number, or SESSION_DAYS.
let sessionDays = config.sessionDays;
export const setSessionDays = (days: number | null | undefined) => {
  sessionDays = days ?? config.sessionDays;
};

/** Signs the colleague in on this browser. The session lasts until their session version is raised. */
export function issueSession(res: Response, user: Pick<Employee, 'id' | 'sessionVersion'>) {
  const token = jwt.sign({ sub: user.id, sv: user.sessionVersion }, config.sessionSecret, {
    expiresIn: `${sessionDays}d`,
  });
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    maxAge: sessionDays * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

export function clearSession(res: Response) {
  res.clearCookie(SESSION_COOKIE, { path: '/' });
  setColleagueView(res, false);
}

/** "Last seen" is written at most this often per colleague. */
const SEEN_EVERY_MS = 5 * 60 * 1000;

/** Notes that the colleague is using the portal, so the reports can list who has been away. */
async function markSeen(user: Employee) {
  const now = new Date();
  if (user.lastSeenAt && now.getTime() - user.lastSeenAt.getTime() < SEEN_EVERY_MS) return;
  try {
    await db.update(employees).set({ lastSeenAt: now }).where(eq(employees.id, user.id));
    user.lastSeenAt = now;
  } catch (err) {
    console.error('Last seen error:', err);
  }
}

/** A session this old is renewed, so it only runs out after SESSION_DAYS without using the portal. */
const RENEW_AFTER_MS = 24 * 60 * 60 * 1000;

async function loadUserFromRequest(req: Request, res: Response): Promise<SessionUser | null> {
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token) return null;
  try {
    const payload = jwt.verify(token, config.sessionSecret) as { sub?: string; sv?: number; iat?: number };
    if (!payload.sub) return null;
    const [user] = await db.select().from(employees).where(eq(employees.id, payload.sub)).limit(1);
    // Taking away portal access ends the colleague's open sessions too.
    if (!user || !user.isActive || !user.hasAccount) return null;
    // A new password, a reset or «خروج از همهٔ دستگاه‌ها» raised the version: older sessions have ended.
    if ((payload.sv ?? 0) !== user.sessionVersion) return null;
    if (payload.iat && Date.now() - payload.iat * 1000 > RENEW_AFTER_MS && !res.headersSent) issueSession(res, user);
    await markSeen(user);
    const session = await withPermissions(user);
    return isAdmin(user) && req.cookies?.[VIEW_COOKIE] === 'colleague' ? await seenAsColleague(session) : session;
  } catch {
    return null;
  }
}

/** Attaches the signed-in user when there is a valid session, without rejecting visitors. */
export async function attachUser(req: AuthedRequest, res: Response, next: NextFunction) {
  req.user = (await loadUserFromRequest(req, res)) ?? undefined;
  next();
}

/** Requires a valid session. Users who must change their password can only reach the auth routes. */
export async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const user = await loadUserFromRequest(req, res);
  if (!user) {
    res.status(401).json({ error: 'لطفاً وارد حساب کاربری خود شوید.' });
    return;
  }
  req.user = user;
  next();
}

// Read-only endpoints a visitor may open when guest access is enabled in the settings.
const GUEST_READABLE = [
  /^\/settings$/,
  /^\/news(\/[^/]+)?$/,
  /^\/news\/[^/]+\/questions$/,
  /^\/polls$/,
  /^\/trainings$/,
  /^\/calendar_events$/,
  /^\/calendar_events\/[^/]+\/ics$/,
  /^\/holidays$/,
  /^\/documents$/,
  /^\/documents\/[^/]+\/versions$/,
  /^\/guides$/,
  /^\/department_pages$/,
  /^\/orgchart$/,
  /^\/search$/,
  /^\/employees$/,
  /^\/new_colleagues$/,
  /^\/birthday_wishes$/,
  /^\/roles$/,
  /^\/notices$/,
  /^\/special_events\/current$/,
  /^\/event_badges$/,
];

/** True for any read, e.g. downloading an uploaded file. */
export const isReadRequest = (req: Request) => req.method === 'GET' || req.method === 'HEAD';

/** True for the public read-only API endpoints. */
export const isGuestReadable = (req: Request) => isReadRequest(req) && GUEST_READABLE.some((re) => re.test(req.path));

/** True when this visitor may read without signing in: guest access is on and they are inside the company network. */
export async function guestAllowed(req: Request) {
  return fromCompanyNetwork(req) && (await guestSettings()).guestAccess;
}

/**
 * Lets signed-in users through and admits visitors to the requests `isPublic` allows while guest
 * access is on and they are inside the company network. Everything else (any write, personal data,
 * anything from the internet) needs a session.
 */
export function requireUserOrGuest(isPublic: (req: Request) => boolean = isGuestReadable) {
  return async (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      if (req.user || (isPublic(req) && (await guestAllowed(req)))) {
        next();
        return;
      }
      res.status(401).json({ error: 'برای این کار ابتدا وارد حساب کاربری خود شوید.', code: 'LOGIN_REQUIRED' });
    } catch (err) {
      next(err);
    }
  };
}

export function requirePasswordChanged(req: AuthedRequest, res: Response, next: NextFunction) {
  if (req.user?.mustChangePassword) {
    res.status(403).json({ error: 'ابتدا رمز عبور خود را تغییر دهید.', code: 'PASSWORD_CHANGE_REQUIRED' });
    return;
  }
  next();
}

const FORBIDDEN = 'شما به این بخش دسترسی ندارید.';

/** Allows the request only when the user's role grants the permission. */
export function requirePermission(permission: Permission) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!can(req.user, permission)) {
      res.status(403).json({ error: FORBIDDEN });
      return;
    }
    next();
  };
}

export function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!isAdmin(req.user)) {
    res.status(403).json({ error: 'این کار فقط با ادمین پرتال است.' });
    return;
  }
  next();
}
