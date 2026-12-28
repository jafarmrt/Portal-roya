import { and, asc, count, desc, eq, inArray, isNotNull, lt, or, sql, type SQL } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { FEATURES, featureState, isFeatureKey, switchable } from '../../shared/features.js';
import { toPersianDigits } from '../../shared/jalali.js';
import { effectivePermissions, PERMISSIONS } from '../../shared/permissions.js';
import { rahkaranSettings } from '../../shared/rahkaran.js';
import {
  isSettingsScope,
  mayChangeScope,
  sameSetting,
  SETTINGS_SCOPES,
  type SettingsScopeId,
  settingsVisible,
  scopeOf,
} from '../../shared/settingsCentre.js';
import { can, type SessionUser } from '../auth.js';
import { config } from '../config.js';
import { connectionStatuses, isConnection, testConnection } from '../connections.js';
import { db } from '../db/index.js';
import { auditLog, employees, roles } from '../db/schema.js';
import { clearServerErrors, serverErrors } from '../errorLog.js';
import { currentUser, HttpError, parse, route } from '../http.js';
import { loadMeetingSettings } from '../meetings.js';
import { expiredCandidates } from '../recruitmentRetention.js';
import { jobStatuses } from '../jobs.js';
import { serverStatus } from '../maintenance.js';
import { loadForms } from '../processForms.js';
import { formRoleIds } from '../../shared/orgPaths.js';
import { loadOrg } from '../org.js';
import { orgRoleValue, placeOf, savePlace, saveSeat, seatsOf, type UnitPlace } from '../orgHistory.js';
import { orgChanged, saveOrgRole } from './org.js';
import { ensureSettings } from '../settings.js';
import { whileUndoing } from '../settingsHistory.js';
import { loadHrSettings, saveHrSettings } from './hr.js';
import { saveMeetingSettings } from './meetings.js';
import { saveRahkaranInput } from './rahkaran.js';
import { loadCrmSettings } from '../crm/store.js';
import { loadSalesSettings } from '../sales/store.js';
import { saveCrmInput } from './crm.js';
import { saveSalesInput } from './sales.js';
import { loadRecruitmentSettings, saveRecruitmentSettings } from './recruitment.js';
import { saveRole } from './roles.js';
import { portalValue, renameListed, saveFeature, savePilot, savePortalSettings } from './settings.js';

// «مرکز تنظیمات»: every setting read and saved through one door. The rules stay where each part keeps them;
// this only finds the right one for a key, so a setting means the same whichever page changes it.
export const settingsCentreRouter = Router();

type Values = Record<string, unknown>;

interface Scope {
  read: () => Promise<Values>;
  save: (viewer: SessionUser, changes: Values, extra: Extra) => Promise<unknown>;
}

interface Extra {
  /** How to introduce a part being switched on for everyone, by the part's key. */
  announce?: Record<string, unknown>;
}

const PORTAL_KEYS = [
  'departments',
  'locations',
  'newsCategories',
  'trainingCategories',
  'documentCategories',
  'guestAccess',
  'guestDirectory',
  'dashboardCards',
  'dashboardDefaultOrder',
  'dashboardDefaultGrid',
  'logoUrl',
  'foundingDate',
  'foundingMessage',
  'suggestionBoxNames',
  'kudosEmojis',
  'firstWeekSteps',
  'sessionDays',
  'desks',
  'deskExtras',
  'homeLayouts',
  'homeFixed',
  'homeRows',
  'menu',
] as const;

const SCOPES: Record<SettingsScopeId, Scope> = {
  portal: {
    read: async () => {
      const row = await ensureSettings();
      return Object.fromEntries(PORTAL_KEYS.map((k) => [k, portalValue(row, k)]));
    },
    save: savePortalSettings,
  },
  systems: { read: async () => ({ systems: (await ensureSettings()).systems }), save: savePortalSettings },
  feature: {
    read: async () => {
      const row = await ensureSettings();
      return Object.fromEntries(FEATURES.filter((f) => switchable(f.key)).map((f) => [f.key, featureState({ states: row.features }, f.key)]));
    },
    save: async (viewer, changes, { announce }) => {
      for (const [key, state] of Object.entries(changes)) await saveFeature(viewer, key, { state, announce: announce?.[key] ?? {} });
    },
  },
  pilot: {
    read: async () => {
      const row = await ensureSettings();
      return { roles: row.pilotRoles, people: row.pilotUserIds };
    },
    save: (viewer, { roles: levels, people }) => savePilot(viewer, { ...(levels !== undefined ? { roles: levels } : {}), ...(people !== undefined ? { userIds: people } : {}) }),
  },
  hr: {
    read: async () => {
      const { lastListReminder: _reminder, delegations: _delegations, ...hr } = await loadHrSettings();
      return hr;
    },
    save: (viewer, hr) => saveHrSettings(viewer, { hr }),
  },
  recruitment: {
    read: async () => {
      // The people it names are the organisation's (scope `holder`).
      const { deputies: _deputies, hrApproverIds: _hr, finalApproverIds: _final, committees: _committees, itPersonId: _it, ...rest } = await loadRecruitmentSettings();
      return rest;
    },
    save: saveRecruitmentSettings,
  },
  meetings: { read: async () => ({ ...(await loadMeetingSettings()) }), save: saveMeetingSettings },
  rahkaran: { read: async () => ({ ...rahkaranSettings((await ensureSettings()).rahkaran) }), save: saveRahkaranInput },
  sales: { read: async () => ({ ...(await loadSalesSettings()) }), save: saveSalesInput },
  crm: { read: async () => ({ ...(await loadCrmSettings()) }), save: saveCrmInput },
  role: {
    read: async () =>
      Object.fromEntries((await db.select().from(roles)).map((r) => [r.id, { name: r.name, description: r.description, permissions: effectivePermissions(r.id, r.permissions) }])),
    save: async (viewer, changes) => {
      for (const [id, value] of Object.entries(changes)) {
        const { permissions, ...rest } = value as { name: string; description: string; permissions: string[] };
        await saveRole(viewer, id, id === 'admin' ? rest : { ...rest, permissions });
      }
    },
  },
  orgRole: {
    read: async () => Object.fromEntries([...(await loadOrg()).roles.values()].map((r) => [r.id, orgRoleValue(r)])),
    save: async (viewer, changes) => {
      for (const [id, value] of Object.entries(changes)) await saveOrgRole(viewer, id, value);
    },
  },
  holder: {
    read: async () => Object.fromEntries([...seatsOf(await loadOrg())].map(([key, seat]) => [key, seat.holders])),
    save: async (viewer, changes) => {
      for (const [key, ids] of Object.entries(changes)) await saveSeat(viewer, key, ids as string[]);
      orgChanged();
    },
  },
  unit: {
    read: async () => Object.fromEntries([...(await loadOrg()).units.values()].map((u) => [u.id, placeOf(u)])),
    save: async (viewer, changes) => {
      for (const [id, place] of Object.entries(changes)) await savePlace(viewer, id, place as UnitPlace);
      orgChanged();
    },
  },
};

const viewerRights = (viewer: SessionUser) => ({ isAdmin: viewer.role === 'admin', can: (p: Parameters<typeof can>[1]) => can(viewer, p) });
const scopesFor = (viewer: SessionUser) => (Object.keys(SETTINGS_SCOPES) as SettingsScopeId[]).filter((s) => mayChangeScope(s, viewerRights(viewer)));

function requireCentre(viewer: SessionUser) {
  if (!settingsVisible(viewerRights(viewer))) throw new HttpError(403, 'شما اجازهٔ دیدن تنظیمات را ندارید.');
}
function requireAny(viewer: SessionUser, ...permissions: Parameters<typeof can>[1][]) {
  if (!permissions.some((p) => can(viewer, p))) throw new HttpError(403, 'شما اجازهٔ دیدن این بخش را ندارید.');
}

/** Changed on the pages of the units and the roles, at once; here only to be put back from the history. */
const BY_HISTORY: SettingsScopeId[] = ['holder', 'unit'];

/** Every setting this person may change with the save bar, by key. */
async function valuesFor(viewer: SessionUser): Promise<Values> {
  const scopes = scopesFor(viewer).filter((s) => !BY_HISTORY.includes(s));
  const read = await Promise.all(scopes.map((s) => SCOPES[s].read()));
  return Object.fromEntries(scopes.flatMap((s, i) => Object.entries(read[i]).map(([k, v]) => [`${s}.${k}`, v])));
}

settingsCentreRouter.get(
  '/settings/centre',
  route(async (req, res) => {
    const viewer = currentUser(req);
    requireCentre(viewer);
    // The one default that .env decides.
    res.json({ values: await valuesFor(viewer), defaults: { 'portal.sessionDays': config.sessionDays } });
  }),
);

const changesSchema = z.object({
  changes: z
    .array(z.object({ key: z.string().max(200), value: z.unknown(), was: z.unknown() }))
    .min(1, 'تغییری برای ذخیره نیست.')
    .max(200),
  announce: z.record(z.string(), z.unknown()).optional(),
});

/** The changes of a request by scope, each scope being one this person may change. */
function byScope(viewer: SessionUser, changes: z.infer<typeof changesSchema>['changes']) {
  const allowed = new Set(scopesFor(viewer).filter((s) => !BY_HISTORY.includes(s)));
  const groups = new Map<SettingsScopeId, typeof changes>();
  for (const change of changes) {
    const scope = scopeOf(change.key);
    if (!isSettingsScope(scope)) throw new HttpError(400, 'یکی از تنظیمات شناخته نشد.');
    if (!allowed.has(scope)) throw new HttpError(403, 'شما اجازهٔ تغییر یکی از این تنظیمات را ندارید.');
    groups.set(scope, [...(groups.get(scope) ?? []), change]);
  }
  return groups;
}

const nameIn = (key: string) => key.slice(key.indexOf('.') + 1);

/**
 * Saves everything the person changed, one part of the portal after another. What a part refuses stays
 * unsaved and is told with its reason; the rest is saved. A setting someone else changed meanwhile is not
 * overwritten: the page shows the new value and the person saves again if they still want theirs.
 */
settingsCentreRouter.put(
  '/settings/centre',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const body = parse(changesSchema, req.body);
    const saved: string[] = [];
    const failed: { keys: string[]; message: string }[] = [];
    for (const [scope, changes] of byScope(viewer, body.changes)) {
      const current = await SCOPES[scope].read();
      const stale = changes.filter((c) => !(nameIn(c.key) in current) || !sameSetting(current[nameIn(c.key)], c.was));
      if (stale.length > 0) failed.push({ keys: stale.map((c) => c.key), message: 'همین حالا کس دیگری این را تغییر داد. مقدار تازه را ببینید و اگر هنوز لازم است دوباره ذخیره کنید.' });
      const fresh = changes.filter((c) => !stale.includes(c));
      if (fresh.length === 0) continue;
      try {
        await SCOPES[scope].save(viewer, Object.fromEntries(fresh.map((c) => [nameIn(c.key), c.value])), { announce: body.announce });
        saved.push(...fresh.map((c) => c.key));
      } catch (err) {
        if (!(err instanceof HttpError)) throw err;
        failed.push({ keys: fresh.map((c) => c.key), message: err.message });
      }
    }
    // Someone who just took a permission away from their own level sees what is left to them.
    res.json({ saved, failed, values: await valuesFor(viewer) });
  }),
);

// ——— What a change touches, before it is saved ———

const people = (n: number) => `${toPersianDigits(n)} همکار`;

/** How much of a part is in use now, for the parts whose switching off would hide someone's open work. */
const IN_USE: Partial<Record<string, { query: SQL; text: (n: number) => string }>> = {
  polls: { query: sql`select count(*)::int as n from polls where is_active and (expires_at is null or expires_at > now())`, text: (n) => `${n} نظرسنجی باز` },
  tasks: { query: sql`select count(*)::int as n from assigned_tasks where status in ('new', 'accepted', 'in_progress')`, text: (n) => `${n} کار ارجاعی باز` },
  hrServices: { query: sql`select count(*)::int as n from hr_requests where status = 'pending'`, text: (n) => `${n} درخواست در جریان` },
  recruitment: { query: sql`select count(*)::int as n from staffing_requests where status in ('pending', 'returned')`, text: (n) => `${n} درخواست نیروی در جریان` },
  meetings: { query: sql`select count(*)::int as n from meeting_action_owners where status in ('open', 'extension')`, text: (n) => `${n} اقدام باز` },
};

/** «… داده می‌شود؛ … گرفته می‌شود»; null when the permissions stay as they were. */
function permissionChange(before: string[], after: string[]) {
  const label = (keys: string[]) => PERMISSIONS.filter((p) => keys.includes(p.key)).map((p) => `«${p.label}»`).join('، ');
  const taken = before.filter((p) => !after.includes(p));
  const given = after.filter((p) => !before.includes(p));
  return [given.length ? `${label(given)} داده می‌شود` : '', taken.length ? `${label(taken)} گرفته می‌شود` : ''].filter(Boolean).join('؛ ') || null;
}

async function impactOf(key: string, was: unknown, value: unknown): Promise<string | null> {
  const name = nameIn(key);
  const activeCount = async (where?: SQL) => (await db.select({ n: count() }).from(employees).where(and(eq(employees.isActive, true), eq(employees.hasAccount, true), where)))[0].n;
  switch (scopeOf(key)) {
    case 'feature': {
      if (was !== 'on' || !isFeatureKey(name)) return null;
      const use = IN_USE[name];
      const open = use ? ((await db.execute<{ n: number }>(use.query)).rows[0]?.n ?? 0) : 0;
      const label = FEATURES.find((f) => f.key === name)?.label;
      const who = value === 'off' ? 'همه، حتی ادمین،' : 'همه جز گروه آزمایشی';
      return `«${label}» را ${who} دیگر نمی‌بینند${open ? `؛ ${toPersianDigits(use!.text(open))} دارد که تا روشن شدن دوباره دیده نمی‌شود` : ''}. چیزی پاک نمی‌شود.`;
    }
    case 'role': {
      const [before, after] = [was, value] as { name: string; permissions: string[] }[];
      const change = permissionChange(before.permissions, after.permissions);
      return change && `${people(await activeCount(eq(employees.role, name)))} با سطح «${after.name}»: ${change}.`;
    }
    case 'orgRole': {
      const [before, after] = [was, value] as { name: string; permissions: string[] }[];
      const change = permissionChange(before.permissions, after.permissions);
      return change && `${people((await loadOrg()).holders(name).length)} با نقش «${after.name}»: ${change}.`;
    }
    case 'portal':
      if (name === 'guestAccess' && !value) return 'از این پس هر کسی باید وارد شود؛ هیچ صفحه‌ای بدون ورود باز نمی‌شود.';
      if (name === 'menu') return value ? 'منوی همهٔ همکاران و مهمان‌ها با این چیدمان عوض می‌شود. تا انتشار بعدی، منو با هیچ به‌روزرسانی‌ای تغییر نمی‌کند.' : 'چیدمان منوساز برداشته می‌شود و همه به منوی اولیهٔ پرتال برمی‌گردند.';
      if (name === 'guestDirectory' && value) return 'نام، سمت، داخلی و ایمیل همکاران برای هر کس در شبکهٔ شرکت بدون ورود دیده می‌شود.';
      return null;
    case 'recruitment': {
      if (name !== 'retentionYears' || typeof value !== 'number' || value >= (was as number)) return null;
      const n = (await expiredCandidates(value)).length;
      return n ? `اطلاعات ${toPersianDigits(n)} متقاضی امشب برای همیشه پاک می‌شود و برگشتن این تنظیم آن را برنمی‌گرداند.` : null;
    }
    default:
      return null;
  }
}

settingsCentreRouter.post(
  '/settings/centre/impact',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const { changes } = parse(changesSchema, req.body);
    byScope(viewer, changes);
    const lines = await Promise.all(changes.map((c) => impactOf(c.key, c.was, c.value)));
    res.json({ lines: lines.filter((l): l is string => l !== null) });
  }),
);

// ——— The history of changes ———

const HISTORY_PAGE_SIZE = 40;

/** A rename is taken back by renaming; every other entry by saving its old value. */
const RENAMES = ['rename.departments', 'rename.locations'];

/** The entries this person may see: those of the settings they may change; the administrator all of them. */
function historyFilter(viewer: SessionUser): SQL | undefined {
  if (viewer.role === 'admin') return inArray(auditLog.entity, ['settings', 'role', 'org']);
  const scopes = scopesFor(viewer);
  return and(
    isNotNull(auditLog.settingKey),
    // Someone whose settings pages keep no values here (events, «سپاس») sees no one's changes.
    or(sql`false`, ...scopes.map((s) => sql`starts_with(${auditLog.settingKey}, ${`${s}.`})`), ...(can(viewer, 'settings.manage') ? [inArray(auditLog.settingKey, RENAMES)] : [])),
  );
}

settingsCentreRouter.get(
  '/settings/history',
  route(async (req, res) => {
    const viewer = currentUser(req);
    requireCentre(viewer);
    const query = parse(z.object({ before: z.coerce.number().int().positive().optional(), key: z.string().max(200).optional() }), req.query);
    const rows = await db
      .select()
      .from(auditLog)
      .where(and(historyFilter(viewer), query.before ? lt(auditLog.id, query.before) : undefined, query.key ? eq(auditLog.settingKey, query.key) : undefined))
      .orderBy(desc(auditLog.id))
      .limit(HISTORY_PAGE_SIZE + 1);
    const page = rows.slice(0, HISTORY_PAGE_SIZE);
    const undone = page.length ? await db.select({ of: auditLog.undoOf, by: auditLog.actorName, at: auditLog.createdAt }).from(auditLog).where(inArray(auditLog.undoOf, page.map((r) => r.id))).orderBy(asc(auditLog.id)) : [];
    const undoneBy = new Map(undone.map((u) => [u.of, { by: u.by, at: u.at.toISOString() }]));
    res.json({
      items: page.map((r) => ({
        id: r.id,
        actorName: r.actorName,
        title: r.title,
        detail: r.detail,
        settingKey: r.settingKey,
        createdAt: r.createdAt.toISOString(),
        isUndo: r.undoOf !== null,
        undone: undoneBy.get(r.id) ?? null,
        canUndo: Boolean(r.settingKey && r.before) && !undoneBy.has(r.id),
      })),
      hasMore: rows.length > HISTORY_PAGE_SIZE,
    });
  }),
);

/**
 * Puts back what a change replaced, through the same checks as any other save. When the setting was
 * changed again since, the person is asked first (409 with the code `changed-since`), as this drops that too.
 */
settingsCentreRouter.post(
  '/settings/history/:id/undo',
  route(async (req, res) => {
    const viewer = currentUser(req);
    requireCentre(viewer);
    const { force } = parse(z.object({ force: z.boolean().default(false) }), req.body ?? {});
    const id = Number(req.params.id);
    const [entry] = Number.isInteger(id) ? await db.select().from(auditLog).where(and(eq(auditLog.id, id), historyFilter(viewer))) : [];
    if (!entry) throw new HttpError(404, 'این تغییر در سابقه نیست.');
    if (!entry.settingKey || !entry.before || !entry.after) throw new HttpError(400, 'این تغییر را نمی‌شود خودکار برگرداند.');
    const [undoneAlready] = await db.select({ id: auditLog.id }).from(auditLog).where(eq(auditLog.undoOf, entry.id)).limit(1);
    if (undoneAlready) throw new HttpError(409, 'این تغییر پیش از این برگردانده شده است.');
    const key = entry.settingKey;
    const name = nameIn(key);
    const [before, after] = [entry.before.value, entry.after.value];

    if (RENAMES.includes(key)) {
      const list = name as 'departments' | 'locations';
      const names = (await ensureSettings())[list];
      if (!names.includes(after as string)) throw new HttpError(409, `«${String(after)}» دیگر در فهرست نیست؛ پس از این تغییر دوباره عوض شده است.`);
      if (names.includes(before as string)) throw new HttpError(409, `«${String(before)}» دوباره در فهرست هست؛ برای یکی کردن آن دو از «ادغام» استفاده کنید.`);
      await whileUndoing(entry.id, () => renameListed(viewer, list, after as string, before as string));
    } else {
      const scope = scopeOf(key);
      if (!isSettingsScope(scope) || !mayChangeScope(scope, viewerRights(viewer))) throw new HttpError(403, 'شما اجازهٔ تغییر این تنظیم را ندارید.');
      const current = (await SCOPES[scope].read())[name];
      if (current === undefined) throw new HttpError(409, 'آنچه تغییر کرده بود دیگر در پرتال نیست.');
      if (sameSetting(current, before)) throw new HttpError(409, 'مقدار این تنظیم همین حالا همان مقدار قبلی است.');
      if (!force && !sameSetting(current, after)) throw new HttpError(409, 'این تنظیم پس از این هم تغییر کرده است. با برگشت، تغییرهای بعدی هم کنار می‌روند.', 'changed-since');
      await whileUndoing(entry.id, () => SCOPES[scope].save(viewer, { [name]: before }, {}));
    }
    res.json({ values: await valuesFor(viewer) });
  }),
);

// ——— Forms and their approval paths ———

/** Every form with who signs it, for the search box, the list of forms and «کجا به کار رفته» beside each role. */
settingsCentreRouter.get(
  '/settings/forms',
  route(async (req, res) => {
    requireAny(currentUser(req), 'forms.manage', 'hr.manage', 'recruitment.manage');
    const book = await loadForms();
    res.json(
      book.ids().flatMap((id) => {
        const version = book.current(id, true) ?? book.versionsOf(id)[0];
        if (!version) return [];
        const { label, code, steps, remindAfter } = version.definition;
        return [
          {
            id,
            label,
            code,
            on: book.forms.get(id)?.state === 'on',
            published: version.status !== 'draft',
            remindAfter: remindAfter ?? null,
            steps: steps.map((s) => ({ label: s.label, signer: s.signer })),
            // The organisation's roles that sign it.
            roles: formRoleIds(version.definition),
          },
        ];
      }),
    );
  }),
);

// ——— Connections, scheduled jobs, errors ———

/** The marks beside «اتصال‌ها» and «سرور و پشتیبان» in the list of groups. */
settingsCentreRouter.get(
  '/settings/health',
  route(async (req, res) => {
    const viewer = currentUser(req);
    requireCentre(viewer);
    const manage = can(viewer, 'settings.manage');
    const [connections, server] = await Promise.all([manage || can(viewer, 'users.manage') ? connectionStatuses() : [], manage ? serverStatus() : null]);
    res.json({
      connectionErrors: connections.filter((c) => c.state === 'error').length,
      server: server && (server.backups.lastError || (server.disk && server.disk.free < server.lowDiskBytes) || jobStatuses().some((j) => j.failing) ? 'warning' : 'ok'),
    });
  }),
);

settingsCentreRouter.get(
  '/settings/connections',
  route(async (req, res) => {
    requireAny(currentUser(req), 'settings.manage', 'users.manage');
    res.json(await connectionStatuses());
  }),
);

settingsCentreRouter.post(
  '/settings/connections/:id/test',
  route(async (req, res) => {
    requireAny(currentUser(req), 'settings.manage', 'users.manage');
    const { id } = req.params;
    if (!isConnection(id)) throw new HttpError(404, 'این اتصال در پرتال نیست.');
    if ((await connectionStatuses()).find((c) => c.id === id)?.state === 'off') throw new HttpError(400, 'این اتصال تنظیم نشده یا خاموش است.');
    const result = await testConnection(id);
    res.json({ ...result, connections: await connectionStatuses() });
  }),
);

settingsCentreRouter.get(
  '/settings/jobs',
  route(async (req, res) => {
    requireAny(currentUser(req), 'settings.manage');
    res.json(jobStatuses());
  }),
);

settingsCentreRouter.get(
  '/settings/errors',
  route(async (req, res) => {
    requireAny(currentUser(req), 'settings.manage');
    res.json(serverErrors());
  }),
);

settingsCentreRouter.delete(
  '/settings/errors',
  route(async (req, res) => {
    requireAny(currentUser(req), 'settings.manage');
    clearServerErrors();
    res.json([]);
  }),
);
