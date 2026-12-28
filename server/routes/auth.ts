import { and, eq, ne, sql } from 'drizzle-orm';
import { Router } from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { z } from 'zod';
import {
  burnPasswordCheck,
  clearSession,
  guestAllowed,
  hashPassword,
  isAdmin,
  issueSession,
  LOCK_MINUTES,
  MAX_FAILED_LOGINS,
  requireAuth,
  setColleagueView,
  type Employee,
  type SessionUser,
  verifyPassword,
  withPermissions,
} from '../auth.js';
import { cleanDepartmentName, findDepartment } from '../../shared/departments.js';
import { ADMIN_ROLE_ID, DEFAULT_ROLE_ID } from '../../shared/permissions.js';
import { isPersian, profileGaps } from '../../shared/profile.js';
import { systemLink } from '../../shared/systemLinks.js';
import { audit } from '../audit.js';
import { claimPhoneBookEntry, phoneBookMatches } from '../claim.js';
import { linkAtFirstSignIn, lockedFields } from '../rahkaran.js';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { employees } from '../db/schema.js';
import { forgetPushDevices } from '../push.js';
import { departmentList, ensureDepartment, requireDepartment } from '../departments.js';
import { broadcastChange } from '../events.js';
import { currentUser, HttpError, newId, parse, route } from '../http.js';
import {
  authenticateWithDirectory,
  DIRECTORY_PASSWORD_MESSAGE,
  DirectoryUnavailableError,
  type DirectoryUser,
  isDirectoryEnabled,
  normalizeLoginName,
} from '../ldap.js';
import { fullName, serializeMe } from '../serializers.js';
import { fromCompanyNetwork, visitorAddress } from '../network.js';
import { ensureSettings, logoFile } from '../settings.js';
import { createNotifications } from '../notify.js';
import { ensureRoles, idsWithPermission } from '../roles.js';
import { jalaliDateValue, optionalText, password, requiredText, username } from '../validation.js';
import { clientBuild } from '../version.js';

export const authRouter = Router();

// Wrong sign-ins are limited per address, but many colleagues can share one: a training session on
// the office Wi-Fi, or a router that shows every phone as its own LAN address (OUTSIDE_ADDRESSES).
// Only failed attempts count, yet the counter goes up when a request arrives and down when it
// succeeds, so with one limit of 30 a room signing in at the same moment got «too many attempts»
// without a single wrong password, and 30 typos in that room locked everyone out for 15 minutes.
// Now each username has its own small allowance, and the address as a whole a large one.
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const TOO_MANY = { error: 'تعداد تلاش‌های ورود زیاد است. چند دقیقه دیگر دوباره امتحان کنید.' };

/** The username a sign-in is for, as the login form sends it (for the per-person allowance). */
const loginNameOf = (req: { body?: { username?: unknown } }) =>
  typeof req.body?.username === 'string' ? normalizeLoginName(req.body.username.slice(0, 200)) : '';

/**
 * `perAddress`: every failed sign-in from one address (someone trying many colleagues' passwords).
 * `perAccount`: failed sign-ins for one username from one address, as many as lock a portal account.
 */
export function loginLimiters({ perAddress, perAccount }: { perAddress: number; perAccount: number }) {
  const common = { windowMs: LOGIN_WINDOW_MS, skipSuccessfulRequests: true, standardHeaders: true, legacyHeaders: false, message: TOO_MANY } as const;
  return {
    address: rateLimit({ ...common, limit: perAddress }),
    account: rateLimit({ ...common, limit: perAccount, keyGenerator: (req) => `${ipKeyGenerator(req.ip ?? '')}|${loginNameOf(req)}` }),
  };
}
export const LOGIN_LIMITS = { perAddress: 200, perAccount: MAX_FAILED_LOGINS };
const limiters = loginLimiters(config.isTest ? { perAddress: 1000, perAccount: 1000 } : LOGIN_LIMITS);

/** A username typed with the Persian keyboard (e.g. «سشقش» for sara) can never match. */
const PERSIAN_LETTERS = /[\u0600-\u06FF]/;

async function hasAnyEmployee() {
  const [row] = await db.select({ count: sql<number>`count(*)::int` }).from(employees);
  return row.count > 0;
}

authRouter.get(
  '/system/status',
  route(async (req, res) => {
    const isSetupComplete = await hasAnyEmployee();
    const logo = isSetupComplete ? await logoFile() : null;
    res.json({
      isSetupComplete,
      guestAccess: isSetupComplete && (await guestAllowed(req)),
      // Guests may only read from inside the company network; from the internet everyone signs in.
      companyNetwork: fromCompanyNetwork(req),
      // The visitor's own address, so a manager can see why the portal thinks they are inside or outside.
      visitorAddress: visitorAddress(req),
      directoryLogin: isDirectoryEnabled(),
      logoUrl: logo ? `/uploads/${logo}` : '',
      // Which build of the page this server hands out; a page of another build offers to refresh itself.
      clientBuild: clientBuild(),
    });
  }),
);

/**
 * The company logo, also for visitors who are not signed in (the sign-in page shows it even when
 * guest access is off and /uploads is closed to them). Clients add ?v=<file> so a new logo is fetched at once.
 */
authRouter.get(
  '/system/logo',
  route(async (_req, res) => {
    const file = await logoFile();
    if (!file) throw new HttpError(404, 'لوگویی بارگذاری نشده است.');
    res.sendFile(file, { root: config.uploadDir, dotfiles: 'deny', maxAge: '1d' }, (err) => {
      if (err && !res.headersSent) res.status(404).json({ error: 'فایل لوگو پیدا نشد.' });
    });
  }),
);

/**
 * The organisation's app links for visitors who are not signed in, shown on the sign-in page. They follow
 * the guest-access switch but, unlike news and files, also reach visitors from the internet; each link is
 * the address that works where the visitor is (see shared/systemLinks.ts), and apps with none are left out.
 */
authRouter.get(
  '/system/apps',
  route(async (req, res) => {
    const row = (await hasAnyEmployee()) ? await ensureSettings() : null;
    if (!row?.guestAccess) {
      res.json([]);
      return;
    }
    const inside = fromCompanyNetwork(req);
    const apps = row.systems
      .map((s) => ({
        id: s.id,
        name: s.name,
        description: s.description,
        iconName: s.iconName,
        // /uploads is closed to visitors from the internet, so logos come through /api/system/apps/:id/logo.
        imageUrl: s.imageUrl ? `/api/system/apps/${encodeURIComponent(s.id)}/logo?v=${encodeURIComponent(s.imageUrl.replace(/^\/uploads\//, ''))}` : '',
        bgColor: s.bgColor,
        textColor: s.textColor,
        url: systemLink(s, inside),
      }))
      .filter((s) => s.url);
    res.json(apps);
  }),
);

authRouter.get(
  '/system/apps/:id/logo',
  route(async (req, res) => {
    const row = await ensureSettings();
    const file = row.guestAccess ? row.systems.find((s) => s.id === req.params.id)?.imageUrl?.replace(/^\/uploads\//, '') : undefined;
    if (!file) throw new HttpError(404, 'تصویری برای این سامانه نیست.');
    res.sendFile(file, { root: config.uploadDir, dotfiles: 'deny', maxAge: '1d' }, (err) => {
      if (err && !res.headersSent) res.status(404).json({ error: 'فایل تصویر پیدا نشد.' });
    });
  }),
);

const setupSchema = z.object({
  username,
  password,
  firstName: requiredText(100),
  lastName: requiredText(100),
  position: requiredText(100),
  department: requiredText(100),
  email: optionalText(200),
  mobile: optionalText(30),
  setupToken: z.string().optional(),
});

authRouter.post(
  '/system/setup',
  limiters.address,
  route(async (req, res) => {
    const body = parse(setupSchema, req.body);
    const expectedToken = process.env.SETUP_TOKEN;
    if (expectedToken && body.setupToken !== expectedToken) {
      throw new HttpError(403, 'کد راه‌اندازی نادرست است.');
    }

    const passwordHash = await hashPassword(body.password);
    await ensureRoles();
    // The advisory lock prevents two simultaneous setup requests from both succeeding.
    const created = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(724001)`);
      const [row] = await tx.select({ count: sql<number>`count(*)::int` }).from(employees);
      if (row.count > 0) return null;
      const [user] = await tx
        .insert(employees)
        .values({
          id: newId('emp'),
          username: body.username,
          passwordHash,
          mustChangePassword: false,
          role: ADMIN_ROLE_ID,
          firstName: body.firstName,
          lastName: body.lastName,
          position: body.position,
          department: body.department,
          email: body.email,
          mobile: body.mobile,
        })
        .returning();
      return user;
    });

    if (!created) throw new HttpError(409, 'پرتال قبلاً راه‌اندازی شده است.');
    await ensureSettings();
    // The first admin's department joins the department list (or takes its spelling there).
    const department = await ensureDepartment(created.department);
    const [admin] = department === created.department
      ? [created]
      : await db.update(employees).set({ department }).where(eq(employees.id, created.id)).returning();
    issueSession(res, admin);
    res.json({ user: serializeMe(await withPermissions(admin)) });
  }),
);

const loginSchema = z.object({
  // Long enough for DOMAIN\\user and user@domain forms, which are reduced to the plain username.
  username: z.string().trim().min(1).max(200).transform(normalizeLoginName),
  password: z.string().min(1).max(128),
});

const USERNAME_RE = /^[a-z0-9._-]{3,40}$/;

async function otherActiveAdmins(excludeId: string) {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(employees)
    .where(and(eq(employees.role, ADMIN_ROLE_ID), eq(employees.isActive, true), eq(employees.hasAccount, true), ne(employees.id, excludeId)));
  return row.count;
}

/**
 * Whether an AD value replaces the portal's. AD often holds text in English while the portal is in
 * Persian, so an English value never replaces a Persian one.
 */
function takeFromDirectory(portalValue: string | undefined, directoryValue: string) {
  if (!directoryValue) return false;
  const portalIsPersian = Boolean(portalValue) && isPersian(portalValue!);
  return !portalIsPersian || isPersian(directoryValue);
}

/** Creates the portal account on first AD sign-in, or refreshes it from AD on later ones. */
async function syncDirectoryUser(dir: DirectoryUser, existing: Employee | undefined): Promise<Employee> {
  // AD only overwrites a field when it has a value, so details entered in the portal survive. Names
  // never come from AD (they are in English there): colleagues enter their own on first sign-in.
  // Only a unit of the portal's list is taken from AD; an OU or department name the list does not have
  // is not a unit, so it is left out and the colleague picks their unit at first sign-in.
  const department = dir.department ? findDepartment(await departmentList(), dir.department) : undefined;
  const profile = {
    ...(dir.email ? { email: dir.email } : {}),
    ...(takeFromDirectory(existing?.position, dir.position) ? { position: dir.position } : {}),
    ...(department && takeFromDirectory(existing?.department, department) ? { department } : {}),
    ...(dir.extension ? { extension: dir.extension } : {}),
    ...(dir.mobile ? { mobile: dir.mobile } : {}),
  };
  const session = { authSource: 'ldap', mustChangePassword: false, failedLogins: 0, lockedUntil: null };

  if (existing) {
    let role = existing.role;
    if (dir.isAdmin === true) role = ADMIN_ROLE_ID;
    // Only admins are demoted (other roles are managed in the portal), and never the last active admin.
    if (dir.isAdmin === false && role === ADMIN_ROLE_ID && (await otherActiveAdmins(existing.id)) > 0) role = DEFAULT_ROLE_ID;
    const [updated] = await db
      .update(employees)
      .set({ ...profile, ...session, role })
      .where(eq(employees.id, existing.id))
      .returning();
    return updated;
  }

  const [created] = await db
    .insert(employees)
    .values({
      id: newId('emp'),
      username: dir.username,
      // AD accounts never use a portal password; an empty hash never matches.
      passwordHash: '',
      role: dir.isAdmin ? ADMIN_ROLE_ID : DEFAULT_ROLE_ID,
      firstName: dir.username,
      lastName: '',
      // Not set until the colleague picks them on the first-sign-in form (see profileGaps).
      position: '',
      department: '',
      ...profile,
      ...session,
    })
    .onConflictDoNothing({ target: employees.username })
    .returning();
  // Linked to Rahkaran straight away when it lists this Windows username, so the name is filled in.
  if (created) return linkAtFirstSignIn(created);
  // A simultaneous first sign-in created the row; update that one instead.
  const [row] = await db.select().from(employees).where(eq(employees.username, dir.username)).limit(1);
  return syncDirectoryUser(dir, row);
}

authRouter.post(
  '/auth/login',
  // Checked before the limits, so a try with the keyboard left on Persian is not counted as a wrong one.
  (req, res, next) => {
    if (typeof req.body?.username === 'string' && PERSIAN_LETTERS.test(req.body.username)) {
      res.status(400).json({ error: 'نام کاربری با حروف انگلیسی است (مثلاً ali.rezaei). صفحه‌کلید را انگلیسی کنید و دوباره بنویسید.' });
      return;
    }
    next();
  },
  limiters.address,
  limiters.account,
  route(async (req, res) => {
    const { username: name, password: pass } = parse(loginSchema, req.body);
    const [user] = await db.select().from(employees).where(eq(employees.username, name)).limit(1);
    const invalid = new HttpError(401, 'نام کاربری یا رمز عبور اشتباه است.');

    // People listed only in the phone book cannot sign in, not even with an AD password.
    if (user && (!user.isActive || !user.hasAccount)) {
      await burnPasswordCheck(pass);
      throw invalid;
    }
    if (user?.lockedUntil && user.lockedUntil > new Date()) {
      throw new HttpError(429, `حساب به دلیل تلاش‌های ناموفق تا ${LOCK_MINUTES} دقیقه قفل است.`);
    }

    let authed: Employee | null = null;
    if (user?.authSource === 'local' && (await verifyPassword(pass, user.passwordHash))) {
      authed = user;
    } else if (isDirectoryEnabled() && USERNAME_RE.test(name)) {
      // A local account whose AD password is accepted is linked to AD from then on.
      try {
        const dir = await authenticateWithDirectory(name, pass);
        if (dir && USERNAME_RE.test(dir.username)) authed = await syncDirectoryUser(dir, user);
      } catch (err) {
        if (!(err instanceof DirectoryUnavailableError)) throw err;
        console.error(err.message);
        // A local account with a wrong password is just a wrong password, AD or not.
        if (user?.authSource !== 'local') {
          throw new HttpError(503, 'ارتباط با سرور اکتیو دایرکتوری برقرار نشد. کمی بعد دوباره تلاش کنید یا به واحد فناوری اطلاعات اطلاع دهید.');
        }
      }
    } else if (!user) {
      await burnPasswordCheck(pass);
    }

    if (!authed) {
      if (user) {
        const failed = user.failedLogins + 1;
        await db
          .update(employees)
          .set({
            failedLogins: failed >= MAX_FAILED_LOGINS ? 0 : failed,
            lockedUntil: failed >= MAX_FAILED_LOGINS ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null,
          })
          .where(eq(employees.id, user.id));
      }
      throw invalid;
    }

    // Signing in clears the failed attempts and counts as using the portal (for the reports).
    await db
      .update(employees)
      .set({ lastSeenAt: new Date(), ...(authed === user ? { failedLogins: 0, lockedUntil: null } : {}) })
      .where(eq(employees.id, authed.id));
    issueSession(res, authed);
    setColleagueView(res, false);
    res.json({ user: serializeMe(await withPermissions(authed)) });
  }),
);

authRouter.post('/auth/logout', (_req, res) => {
  clearSession(res);
  res.json({ success: true });
});

/** Ends the colleague's sessions on every computer and phone, this one included. */
authRouter.post(
  '/auth/logout-everywhere',
  requireAuth,
  route(async (req, res) => {
    const user = currentUser(req);
    await db.update(employees).set({ sessionVersion: sql`${employees.sessionVersion} + 1` }).where(eq(employees.id, user.id));
    // A lost phone must not keep showing their notifications either.
    await forgetPushDevices(user.id);
    clearSession(res);
    res.json({ success: true });
  }),
);

/** «مثل همکار عادی ببین»: an administrator sees the portal as colleagues do, and comes back. */
authRouter.post(
  '/auth/view',
  requireAuth,
  route(async (req, res) => {
    const { as } = parse(z.object({ as: z.enum(['colleague', 'self']) }), req.body);
    const user = currentUser(req);
    if (as === 'colleague' && !isAdmin(user) && !user.asColleague) throw new HttpError(403, 'این کار فقط با ادمین پرتال است.');
    setColleagueView(res, as === 'colleague');
    res.json({ success: true });
  }),
);

authRouter.get(
  '/auth/me',
  requireAuth,
  route(async (req, res) => {
    res.json({ user: serializeMe(currentUser(req)) });
  }),
);

// The first-sign-in form (see profileGaps). Names must be in Persian, since that is what the form asks
// for and why it appears; the unit and position are only taken while they are not set.
const profileSchema = z.object({
  // Written the Persian way (ی and ک, single spaces), so the same name is spelled the same everywhere.
  firstName: requiredText(100).transform(cleanDepartmentName).refine(isPersian, 'نام را با حروف فارسی بنویسید'),
  lastName: requiredText(100).transform(cleanDepartmentName).refine(isPersian, 'نام خانوادگی را با حروف فارسی بنویسید'),
  birthDate: jalaliDateValue.refine((v) => v !== '', 'تاریخ تولد را وارد کنید'),
  hideBirthday: z.boolean().default(false),
  // The colleague's answer to "is this you?": the phone-book entry that is them, or null for none.
  claim: z.string().max(100).nullable().optional(),
});
const placeSchema = z.object({
  department: z.string().trim().max(100).default(''),
  position: z.string().max(100).default('').transform(cleanDepartmentName),
});

/** Tells the people who manage staff that a colleague placed themselves, so a wrong unit is caught. */
async function reportChosenPlace(user: SessionUser, chosen: { department?: string; position?: string }) {
  const parts = [
    chosen.position ? `سمت «${chosen.position}»` : '',
    chosen.department ? `واحد «${chosen.department}»` : '',
  ].filter(Boolean).join(' و ');
  await audit(user, { action: 'update', entity: 'employee', id: user.id, title: fullName(user), detail: `در اولین ورود ${parts} را برای خودش انتخاب کرد` });
  await createNotifications((await idsWithPermission('users.manage')).filter((id) => id !== user.id), {
    title: 'همکار تازه در پرتال',
    message: `${fullName(user)} (${user.username}) وارد پرتال شد و ${parts} را برای خودش انتخاب کرد؛ اگر درست نیست در «مدیریت کارکنان» اصلاحش کنید.`,
    type: 'profile',
    linkTab: 'people',
  });
}

authRouter.post(
  '/auth/profile',
  requireAuth,
  route(async (req, res) => {
    const user = currentUser(req);
    const gaps = profileGaps(user);
    const { claim, ...names } = gaps.names ? parse(profileSchema, req.body) : { claim: null };
    // A name that comes from Rahkaran stays as it is; the form shows it without letting it change.
    const own = names as Partial<Record<'firstName' | 'lastName', string>>;
    for (const field of lockedFields(user)) if (field in own && field !== 'hireDate') own[field] = user[field];
    // Only what is not set yet; a unit or position someone already has is changed in staff management.
    const place: { department?: string; position?: string } = {};
    if (gaps.department || gaps.position) {
      const given = parse(placeSchema, req.body);
      if (gaps.department) {
        if (!given.department) throw new HttpError(400, 'واحد خود را انتخاب کنید.');
        place.department = await requireDepartment(given.department);
      }
      if (gaps.position) {
        if (!given.position) throw new HttpError(400, 'سمت خود را بنویسید.');
        place.position = given.position;
      }
    }

    // On the first-sign-in form, someone already in the phone book without a username (entered by hand
    // or from Excel) is probably this colleague; they are asked before a second entry stays behind.
    if (user.authSource === 'ldap' && gaps.names && claim !== null) {
      const profile = names as z.infer<typeof profileSchema>;
      const matches = await phoneBookMatches(profile.firstName, profile.lastName);
      if (claim === undefined && matches.length > 0) {
        res.json({ matches: matches.map((e) => ({ id: e.id, name: fullName(e), position: e.position, department: e.department })) });
        return;
      }
      if (claim !== undefined) {
        const person = matches.find((e) => e.id === claim);
        if (!person) throw new HttpError(400, 'این ردیف دفتر تلفن پیدا نشد؛ دوباره تلاش کنید.');
        // The entry's unit and position were set by whoever entered it, so they stay.
        const chosen = {
          ...(person.department ? {} : { department: place.department }),
          ...(person.position ? {} : { position: place.position }),
        };
        // The entry's own name from Rahkaran is kept too.
        const entryProfile: Partial<typeof profile> = { ...profile };
        for (const field of lockedFields(person)) if (field !== 'hireDate') delete entryProfile[field];
        const joined = await withPermissions(await claimPhoneBookEntry(user, person, { ...entryProfile, ...chosen }));
        issueSession(res, joined);
        await audit(joined, {
          action: 'update',
          entity: 'employee',
          id: joined.id,
          title: fullName(joined),
          detail: `در اولین ورود با اکتیو دایرکتوری (${joined.username}) به ردیف موجود دفتر تلفن وصل شد`,
        });
        if (chosen.department || chosen.position) await reportChosenPlace(joined, chosen);
        broadcastChange('employees');
        res.json({ user: serializeMe(joined) });
        return;
      }
    }

    const changes = { ...names, ...place };
    if (Object.keys(changes).length === 0) {
      res.json({ user: serializeMe(user) });
      return;
    }
    const [updated] = await db.update(employees).set(changes).where(eq(employees.id, user.id)).returning();
    const me = await withPermissions(updated);
    if (place.department || place.position) await reportChosenPlace(me, place);
    broadcastChange('employees');
    res.json({ user: serializeMe(me) });
  }),
);

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: password,
});

authRouter.post(
  '/auth/change-password',
  requireAuth,
  route(async (req, res) => {
    const user = currentUser(req);
    if (user.authSource === 'ldap') throw new HttpError(400, DIRECTORY_PASSWORD_MESSAGE);
    const body = parse(changePasswordSchema, req.body);
    if (!(await verifyPassword(body.currentPassword, user.passwordHash))) {
      throw new HttpError(400, 'رمز عبور فعلی اشتباه است.');
    }
    if (body.currentPassword === body.newPassword) {
      throw new HttpError(400, 'رمز عبور جدید باید با رمز فعلی متفاوت باشد.');
    }
    // Other computers and phones signed in with the old password are signed out; this one stays.
    const [updated] = await db
      .update(employees)
      .set({
        passwordHash: await hashPassword(body.newPassword),
        mustChangePassword: false,
        sessionVersion: sql`${employees.sessionVersion} + 1`,
      })
      .where(eq(employees.id, user.id))
      .returning();
    // Those devices stop getting notifications too; this one subscribes again on its next page load.
    await forgetPushDevices(user.id);
    issueSession(res, updated);
    res.json({ user: serializeMe(await withPermissions(updated)) });
  }),
);
