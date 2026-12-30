import { eq } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import {
  FEATURE_STATES,
  FEATURES,
  type FeatureKey,
  type FeatureState,
  featureInfo,
  featureState,
  featureVisible,
  introCardsAllowed,
  isFeatureKey,
  LAUNCH_NEWS_DAYS,
  switchable,
} from '../../shared/features.js';
import { allBoxNames, boxNames, SUGGESTION_BOXES } from '../../shared/suggestions.js';
import { unitSeesTasks, workSettings } from '../../shared/inbox.js';
import { allDesks, allExtras, changedExtras, DESK_EXTRAS_MAX, DESK_LINKS_MAX, deskLabel, parseDeskLink, type DeskId } from '../../shared/desks.js';
import { BUILT_IN_ORG_ROLES, DESKS } from '../../shared/org.js';
import { mayPin, PINNED_MAX } from '../../shared/modules.js';
import { dashboardOrder } from '../../shared/dashboard.js';
import { GRID_CARDS, type GridCard, gridOf, sameGrid } from '../../shared/dashboardGrid.js';
import { allLayouts, changedLayouts, cleanCards, DEFAULT_FIXED, EMPTY_HOME, HOME_ROWS, isEmptyHome, isLayoutKey, LAYOUT_OWNERS } from '../../shared/homeCards.js';
import { cleanLayout, layoutChange, layoutProblem, MENU_GROUPS_MAX, MENU_NAME_MAX, shownMenu } from '../../shared/menuLayout.js';
import { DEFAULT_KUDOS_EMOJIS, KUDOS_EMOJI_MAX, kudosEmojis } from '../../shared/kudos.js';
import { toPersianDigits } from '../../shared/jalali.js';
import { markRecognitionStarts } from '../recognition.js';
import { audit, fromTo } from '../audit.js';
import { can, requirePermission, setSessionDays, type SessionUser } from '../auth.js';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { employees, news, settings } from '../db/schema.js';
import {
  checkDepartmentList,
  checkLocationList,
  departmentImpact,
  departmentList,
  departmentUsage,
  locationList,
  locationUsage,
  renameDepartment,
  requireDepartment,
  renameLocation,
} from '../departments.js';
import { broadcastChange, type ResourceName } from '../events.js';
import { featureConfig } from '../features.js';
import { lockOrg, syncUnits } from '../org.js';
import { currentUser, HttpError, newId, parse, route, viewerOf } from '../http.js';
import { offsiteNow, serverStatus } from '../maintenance.js';
import { offsiteBusy, offsiteProblem } from '../offsite.js';
import { ensureSettings } from '../settings.js';
import { recordChanges } from '../settingsHistory.js';
import { sameSetting } from '../../shared/settingsCentre.js';
import { unitPlaceCounts } from '../unitPlaces.js';
import { jalaliDateValue, requiredText } from '../validation.js';
import { FIRST_WEEK_EXTRA_LENGTH, FIRST_WEEK_EXTRA_MAX } from '../../shared/firstWeek.js';

export const settingsRouter = Router();

/**
 * The settings everyone (guests included) receives; a banner past its end time is left out. The part
 * switches come as what this viewer sees: the parts shown to them (in preview or for everyone) and the
 * newly introduced ones they have not opened yet. The pilot group is only for the settings page.
 */
export function publicSettings(row: typeof settings.$inferSelect, viewer: SessionUser | null) {
  // Only what the pages show goes out: a new column of the settings stays on the server until it is named here.
  // Who approves what, the substitutes and each section's own rules are read from that section by those who
  // work there (GET /hr/settings, /recruitment/settings, /meetings/settings, /recognitions/wallet, /rahkaran/status).
  const { features: states, featureLaunches, pilotRoles, pilotUserIds } = row;
  const banner = row.banner && new Date(row.banner.expiresAt) > new Date() ? row.banner : null;
  const config = { states, pilotRoles, pilotUserIds };
  const features: Partial<Record<FeatureKey, 'preview' | 'on'>> = {};
  const featureNews: { key: FeatureKey; badge: boolean; card: boolean }[] = [];
  const since = Date.now() - LAUNCH_NEWS_DAYS * 24 * 60 * 60 * 1000;
  for (const { key } of FEATURES) {
    if (!featureVisible(config, key, viewer)) continue;
    const state = featureState(config, key);
    features[key] = state === 'on' ? 'on' : 'preview';
    const launch = featureLaunches[key];
    const card = Boolean(launch?.card && introCardsAllowed(launch.at));
    if (state === 'on' && viewer && launch && (launch.badge || card) && new Date(launch.at).getTime() > since && !viewer.seenFeatures.includes(key)) {
      featureNews.push({ key, badge: launch.badge, card });
    }
  }
  const holdsDesk = Boolean(viewer && (features.myWork || features.roleHome || features.toolsCard || features.deskPage || features.myDesk));
  // Guests cannot switch the effect off, but can stop it each time it plays.
  return {
    id: row.id,
    departments: row.departments,
    locations: row.locations,
    newsCategories: row.newsCategories,
    trainingCategories: row.trainingCategories,
    documentCategories: row.documentCategories,
    systems: row.systems,
    guestAccess: row.guestAccess,
    guestDirectory: row.guestDirectory,
    dashboardCards: row.dashboardCards,
    dashboardDefaultOrder: row.dashboardDefaultOrder,
    logoUrl: row.logoUrl,
    foundingDate: row.foundingDate,
    foundingMessage: row.foundingMessage,
    suggestionBoxNames: row.suggestionBoxNames,
    kudosEmojis: row.kudosEmojis,
    firstWeekSteps: row.firstWeekSteps,
    banner,
    features,
    featureNews,
    occasionEffects: viewer?.occasionEffects ?? true,
    // The colleague's own card order, only while the switch for it is on; otherwise the default order.
    dashboardOrder: viewer && features.dashboardLayout ? viewer.dashboardOrder : [],
    // The cards by size and row, only with «اندازه و چینش کارت‌ها»: the arrangement for everyone and the colleague's own.
    dashboardGrid: features.cardSizes ? { everyone: row.dashboardDefaultGrid, mine: viewer && features.dashboardLayout ? viewer.dashboardGrid : null } : null,
    // The pages they keep at the top of the dashboard, with «منوی تازه و «کار من»».
    pinnedPages: viewer && features.myWork ? viewer.pinnedPages.filter(mayPin) : [],
    // The links of every desk; which desks are this person's comes with their roles.
    desks: holdsDesk ? allDesks(row.desks) : {},
    deskExtras: holdsDesk ? allExtras(row.deskExtras) : {},
    // The home page of the person's roles, and their own changes to it.
    home: viewer && features.roleHome ? { layouts: row.homeLayouts ?? {}, fixed: row.homeFixed ?? DEFAULT_FIXED, rows: row.homeRows ?? HOME_ROWS.default, mine: viewer.home ?? EMPTY_HOME } : null,
    // The menu an administrator published, without what is hidden in it; null = the built-in one.
    menu: row.menu && { entries: shownMenu(cleanLayout(row.menu), () => true, () => true) },
    // Whether a unit's head sees the tasks handed to their colleagues («واحد من»): written where tasks are handed out.
    unitSeesTasks: Boolean(viewer) && (['myWork', 'unitCard', 'myDesk'] as const).some((key) => featureState(config, key) !== 'off') && unitSeesTasks(workSettings(row.myWork)),
    // The morning reminder of «شروع روز», for those who see it and asked for it.
    dayStartReminder: Boolean(viewer?.dayStartReminder && features.dayStart && features.mood),
    // The steps of «هفتهٔ اول من» this colleague ticked.
    firstWeekDone: viewer && features.firstWeek ? viewer.firstWeekDone : [],
  };
}

settingsRouter.get(
  '/settings',
  route(async (req, res) => {
    res.json(publicSettings(await ensureSettings(), viewerOf(req)));
  }),
);

const list = z.array(requiredText(100)).max(100);
// Logos must live on this server: only images returned by /api/uploads are accepted.
const uploadedImage = (message: string) =>
  z
    .string()
    .trim()
    .max(200)
    .refine((v) => v === '' || /^\/uploads\/[\w-]+\.(jpg|png|webp|gif)$/.test(v), message);
const systemSchema = z.object({
  id: requiredText(100),
  name: requiredText(100),
  description: z.string().trim().max(300).default(''),
  iconName: requiredText(50),
  imageUrl: uploadedImage('تصویر سامانه باید روی همین سرور بارگذاری شده باشد').default(''),
  // Inside the company network, and from the internet; either may be left empty.
  url: z
    .string()
    .trim()
    .max(500)
    .refine((v) => v === '' || v === '#' || /^https?:\/\//.test(v), 'آدرس داخلی سامانه باید با http:// یا https:// شروع شود'),
  externalUrl: z
    .string()
    .trim()
    .max(500)
    .refine((v) => v === '' || /^https?:\/\//.test(v), 'آدرس بیرونی سامانه باید با http:// یا https:// شروع شود')
    .default(''),
  bgColor: requiredText(50),
  textColor: requiredText(50),
  // The department that runs it ('' for none), shown on that department's page.
  department: z.string().trim().max(100).optional().default(''),
});

const deskLinkList = (max: number, full: string) =>
  z
    .array(z.string().max(120).refine((link) => parseDeskLink(link) !== null, 'این صفحه در پرتال نیست.'))
    .max(max, full)
    .transform((links) => [...new Set(links)]);

const menuName = z.string().trim().max(MENU_NAME_MAX, `هر نام در منو حداکثر ${toPersianDigits(MENU_NAME_MAX)} حرف است.`);
const menuPage = z.object({ page: z.string().max(50), name: menuName.optional(), hidden: z.boolean().optional() });

const gridCards = z
  .array(z.object({ id: z.string().max(50), size: z.union([z.literal(1), z.literal(2), z.literal(3)]) }))
  .max(100)
  .transform((cards) => cards.filter((c): c is GridCard => GRID_CARDS.some((known) => known.id === c.id)));

const updateSchema = z
  .object({
    departments: list,
    newsCategories: list,
    trainingCategories: list,
    documentCategories: list,
    systems: z.array(systemSchema).max(50),
    guestAccess: z.boolean(),
    guestDirectory: z.boolean(),
    locations: list,
    // Dashboard cards switched on or off, by card id.
    dashboardCards: z.record(z.string().max(50), z.boolean()),
    // Company logo in the header; '' puts the built-in ROYA wordmark back.
    logoUrl: uploadedImage('لوگو باید روی همین سرور بارگذاری شده باشد'),
    // The company's founding day and the message everyone sees on it.
    foundingDate: jalaliDateValue,
    foundingMessage: z.string().trim().max(500),
    // The suggestion boxes' names, e.g. «صندوق مدیرعامل»; '' keeps the built-in name.
    suggestionBoxNames: z.object(
      Object.fromEntries(SUGGESTION_BOXES.map((b) => [b.id, z.object({ label: z.string().trim().max(60), to: z.string().trim().max(60) }).optional()])) as Record<
        (typeof SUGGESTION_BOXES)[number]['id'],
        z.ZodOptional<z.ZodObject<{ label: z.ZodString; to: z.ZodString }>>
      >,
    ),
    // The order of the dashboard cards for everyone who has not arranged their own; [] = the built-in order.
    dashboardDefaultOrder: z.array(z.string().max(50)).max(50).transform((order) => (order.length ? dashboardOrder(order) : [])),
    // The same for the cards by size and row («اندازه و چینش کارت‌ها»); the built-in arrangement is saved as null.
    dashboardDefaultGrid: gridCards.transform((cards) => (sameGrid(gridOf(cards), gridOf()) ? null : gridOf(cards))),
    // The emoji colleagues can send each other in «همکاران آنلاین»; [] = the built-in six.
    kudosEmojis: z
      .array(z.object({ id: requiredText(50), emoji: requiredText(16), label: requiredText(40) }))
      .max(KUDOS_EMOJI_MAX, `حداکثر ${KUDOS_EMOJI_MAX} ایموجی`)
      .refine((list) => new Set(list.map((e) => e.id)).size === list.length, 'ایموجی تکراری در فهرست است'),
    // The links of each role's desk in the menu; a desk left out keeps its own.
    desks: z.partialRecord(
      z.enum(DESKS.map((d) => d.id) as [DeskId, ...DeskId[]]),
      deskLinkList(DESK_LINKS_MAX, `هر میز حداکثر ${toPersianDigits(DESK_LINKS_MAX)} پیوند دارد.`),
    ),
    // What single roles have besides their desk, by role id; the whole list of roles at once.
    deskExtras: z
      .record(z.string().min(1).max(60), deskLinkList(DESK_EXTRAS_MAX, `هر نقش حداکثر ${toPersianDigits(DESK_EXTRAS_MAX)} پیوند جدا دارد.`))
      .refine((extras) => Object.keys(extras).length <= 200, 'تعداد نقش‌ها زیاد است.')
      .transform(changedExtras),
    // The home page of each desk, of everyone else and of single roles; what is left out goes back to its start.
    homeLayouts: z
      .record(z.string().refine(isLayoutKey, 'این چیدمان برای میز یا نقشی نیست.'), z.array(z.string().max(50)).max(100).transform(cleanCards))
      .transform(changedLayouts),
    homeFixed: z.array(z.string().max(50)).max(100).transform(cleanCards),
    homeRows: z.number().int().min(HOME_ROWS.min).max(HOME_ROWS.max),
    // The menu of «منوساز»; null puts the built-in one back.
    menu: z
      .object({
        entries: z
          .array(z.union([z.object({ group: z.string().regex(/^[a-z0-9-]{1,40}$/), name: menuName, hidden: z.boolean().optional(), pages: z.array(menuPage).max(100) }), menuPage]))
          .max(200)
          .refine((entries) => entries.filter((e) => 'group' in e).length <= MENU_GROUPS_MAX, `منو حداکثر ${toPersianDigits(MENU_GROUPS_MAX)} گروه دارد.`),
      })
      .transform((layout) => cleanLayout(layout, true))
      .superRefine((layout, ctx) => {
        const problem = layoutProblem(layout);
        if (problem) ctx.addIssue({ code: 'custom', message: problem });
      })
      .nullable(),
    // The administrator's own steps in every new colleague's «هفتهٔ اول من».
    firstWeekSteps: z
      .array(z.string().trim().min(1).max(FIRST_WEEK_EXTRA_LENGTH, `هر مرحله حداکثر ${FIRST_WEEK_EXTRA_LENGTH} حرف است`))
      .max(FIRST_WEEK_EXTRA_MAX, `حداکثر ${FIRST_WEEK_EXTRA_MAX} مرحله`),
    // Days a colleague stays signed in without opening the portal.
    sessionDays: z.number().int().min(1).max(365),
  })
  .partial();
type SettingsUpdate = z.infer<typeof updateSchema>;

const SETTING_LABELS: Record<keyof z.infer<typeof updateSchema>, string> = {
  departments: 'واحدهای سازمانی',
  newsCategories: 'دسته‌بندی اخبار',
  trainingCategories: 'دسته‌بندی دوره‌ها',
  documentCategories: 'دسته‌بندی اسناد',
  systems: 'لینک سامانه‌ها',
  guestAccess: 'دسترسی مهمان',
  guestDirectory: 'دفتر تلفن برای مهمان',
  locations: 'محل‌های استقرار',
  dashboardCards: 'کارت‌های داشبورد',
  logoUrl: 'لوگوی شرکت',
  foundingDate: 'تاریخ تأسیس شرکت',
  foundingMessage: 'پیام سالگرد تأسیس',
  suggestionBoxNames: 'نام صندوق‌های انتقادات و پیشنهادات',
  dashboardDefaultOrder: 'ترتیب پیش‌فرض کارت‌های داشبورد',
  dashboardDefaultGrid: 'اندازه و چینش کارت‌های داشبورد',
  kudosEmojis: 'ایموجی‌های همکاران آنلاین',
  desks: 'میزهای نقش',
  deskExtras: 'پیوندهای جدای هر نقش',
  homeLayouts: 'خانهٔ هر نقش',
  homeFixed: 'کارت‌های ثابت خانه',
  homeRows: 'ردیف‌های خانه',
  menu: 'منوی پرتال',
  firstWeekSteps: 'مرحله‌های «هفتهٔ اول من»',
  sessionDays: 'مدت ورود بدون استفاده',
};

type SettingsRow = typeof settings.$inferSelect;

/** A portal setting as the settings page and the change history compare it: what is stored empty for «built-in» is written out. */
export function portalValue(row: SettingsRow, key: keyof typeof SETTING_LABELS): unknown {
  switch (key) {
    case 'sessionDays':
      return row.sessionDays ?? config.sessionDays;
    case 'kudosEmojis':
      return kudosEmojis(row.kudosEmojis);
    case 'desks':
      return allDesks(row.desks);
    case 'deskExtras':
      return allExtras(row.deskExtras);
    case 'homeLayouts':
      return allLayouts(row.homeLayouts);
    case 'dashboardDefaultGrid':
      return gridOf(row.dashboardDefaultGrid);
    case 'homeFixed':
      return row.homeFixed ?? DEFAULT_FIXED;
    case 'menu':
      return row.menu && cleanLayout(row.menu);
    case 'homeRows':
      return row.homeRows ?? HOME_ROWS.default;
    case 'suggestionBoxNames':
      return allBoxNames(row.suggestionBoxNames);
    case 'dashboardCards':
      return Object.fromEntries(Object.entries(row.dashboardCards).filter(([, on]) => !on));
    default:
      return row[key];
  }
}

/** What a settings save changed, in words: items added to and removed from a list, a switch turned on or off. */
function settingChanges(before: SettingsRow, after: SettingsRow, keys: (keyof typeof SETTING_LABELS)[]) {
  const changes: { key: keyof typeof SETTING_LABELS; label: string; detail: string }[] = [];
  for (const key of keys) {
    const was = before[key];
    const now = after[key];
    if (JSON.stringify(was) === JSON.stringify(now)) continue;
    let detail = '';
    if (typeof now === 'boolean') detail = now ? 'روشن شد' : 'خاموش شد';
    else if (key === 'systems') {
      const names = (list: SettingsRow['systems']) => list.map((s) => s.name);
      const added = names(after.systems).filter((n) => !names(before.systems).includes(n));
      const removed = names(before.systems).filter((n) => !names(after.systems).includes(n));
      detail = [added.length ? `اضافه: ${added.join('، ')}` : '', removed.length ? `حذف: ${removed.join('، ')}` : ''].filter(Boolean).join('؛ ') || 'ویرایش';
    } else if (key === 'dashboardDefaultOrder') {
      detail = after.dashboardDefaultOrder.length ? 'ترتیب تازه' : 'برگشت به ترتیب اولیه';
    } else if (key === 'dashboardDefaultGrid') {
      detail = after.dashboardDefaultGrid ? 'چینش تازه' : 'برگشت به چینش اولیه';
    } else if (key === 'desks') {
      const [old, fresh] = [allDesks(before.desks), allDesks(after.desks)];
      detail = DESKS.filter((d) => JSON.stringify(old[d.id]) !== JSON.stringify(fresh[d.id])).map((d) => deskLabel(d.id)).join('، ');
      if (!detail) continue;
    } else if (key === 'deskExtras') {
      const [old, fresh] = [allExtras(before.deskExtras), allExtras(after.deskExtras)];
      const changed = [...new Set([...Object.keys(old), ...Object.keys(fresh)])].filter((id) => JSON.stringify(old[id]) !== JSON.stringify(fresh[id]));
      if (changed.length === 0) continue;
      detail = changed.map((id) => BUILT_IN_ORG_ROLES.find((r) => r.id === id)?.name ?? 'یک نقش').join('، ');
    } else if (key === 'homeLayouts') {
      const [old, fresh] = [allLayouts(before.homeLayouts), allLayouts(after.homeLayouts)];
      detail = [...new Set([...Object.keys(old), ...Object.keys(fresh)])]
        .filter((k) => JSON.stringify(old[k]) !== JSON.stringify(fresh[k]))
        .map((k) => LAYOUT_OWNERS.find((o) => o.id === k)?.label ?? 'چیدمان یک نقش')
        .join('، ');
    } else if (key === 'menu') {
      detail = layoutChange(before.menu, after.menu);
    } else if (key === 'homeRows') {
      detail = fromTo(String(before.homeRows ?? HOME_ROWS.default), String(after.homeRows ?? HOME_ROWS.default));
    } else if (key === 'kudosEmojis') {
      const shown = (list: SettingsRow['kudosEmojis']) => (list.length ? list.map((e) => `${e.emoji} ${e.label}`).join('، ') : 'فهرست پیش‌فرض');
      detail = shown(after.kudosEmojis);
    } else if (Array.isArray(now) && Array.isArray(was)) {
      const added = (now as string[]).filter((n) => !(was as string[]).includes(n));
      const removed = (was as string[]).filter((n) => !(now as string[]).includes(n));
      detail = [added.length ? `اضافه: ${added.join('، ')}` : '', removed.length ? `حذف: ${removed.join('، ')}` : ''].filter(Boolean).join('؛ ') || 'ترتیب';
    } else if (key === 'dashboardCards') {
      detail = 'روشن و خاموش کردن کارت‌ها';
    } else if (key === 'logoUrl') {
      detail = after.logoUrl ? 'لوگوی جدید' : 'برگشت به لوگوی پیش‌فرض';
    } else if (key === 'foundingDate') {
      detail = fromTo(before.foundingDate, after.foundingDate);
    } else if (key === 'sessionDays') {
      detail = `${fromTo(String(before.sessionDays ?? config.sessionDays), String(after.sessionDays ?? config.sessionDays))} روز`;
    } else if (key === 'suggestionBoxNames') {
      const names = (row: SettingsRow, id: string) => Object.values(boxNames(row.suggestionBoxNames, id)).join(' / ');
      detail = SUGGESTION_BOXES.filter((b) => names(before, b.id) !== names(after, b.id))
        .map((b) => fromTo(names(before, b.id), names(after, b.id)))
        .join('؛ ');
    }
    changes.push({ key, label: SETTING_LABELS[key], detail });
  }
  return changes;
}

/** Checks and saves the given portal settings, and writes what changed into the history. */
export async function savePortalSettings(viewer: SessionUser, input: unknown) {
  const body: SettingsUpdate = parse(updateSchema, input);
  // App links have their own permission; everything else is portal configuration.
  const { systems, ...lists } = body;
  if (systems !== undefined && !can(viewer, 'systems.manage')) {
    throw new HttpError(403, 'شما اجازهٔ ویرایش سامانه‌ها را ندارید.');
  }
  if (Object.keys(lists).length > 0 && !can(viewer, 'settings.manage')) {
    throw new HttpError(403, 'شما اجازهٔ تغییر تنظیمات پرتال را ندارید.');
  }
  const before = await ensureSettings();
  if (body.departments) body.departments = await checkDepartmentList(body.departments);
  if (body.locations) body.locations = await checkLocationList(body.locations);
  for (const system of systems ?? []) if (system.department) system.department = await requireDepartment(system.department);
  // A box left out keeps its names.
  if (body.suggestionBoxNames) body.suggestionBoxNames = { ...before.suggestionBoxNames, ...body.suggestionBoxNames };
  if (body.desks) body.desks = { ...before.desks, ...body.desks };
  // The built-in list is saved as empty, so a later change to it reaches this portal too.
  if (body.kudosEmojis && sameSetting(body.kudosEmojis, DEFAULT_KUDOS_EMOJIS)) body.kudosEmojis = [];
  if (Object.keys(body).length === 0) return before;
  const updated = await db.transaction(async (tx) => {
    await lockOrg(tx);
    const [row] = await tx.update(settings).set(body).where(eq(settings.id, 'global')).returning();
    if (body.departments) await syncUnits(tx, body.departments);
    return row;
  });
  if (body.departments) broadcastChange('org');
  if (body.sessionDays !== undefined) setSessionDays(updated.sessionDays);
  await recordChanges(
    viewer,
    settingChanges(before, updated, Object.keys(body) as (keyof typeof SETTING_LABELS)[]).map((c) => ({
      key: c.key === 'systems' ? 'systems.systems' : `portal.${c.key}`,
      before: portalValue(before, c.key),
      after: portalValue(updated, c.key),
      title: c.label,
      // A text (the founding-day message) is worded from its value.
      detail: c.detail || undefined,
    })),
  );
  broadcastChange('settings');
  return updated;
}

settingsRouter.put(
  '/settings',
  route(async (req, res) => {
    res.json(publicSettings(await savePortalSettings(currentUser(req), req.body), viewerOf(req)));
  }),
);

const MAX_BANNER_DAYS = 30;
const bannerSchema = z.object({
  text: requiredText(200),
  level: z.enum(['info', 'warning']),
  expiresAt: z.iso.datetime({ offset: true }),
});

/** Sets the short message shown above every page until expiresAt (people who publish news may do this). */
settingsRouter.put(
  '/settings/banner',
  requirePermission('news.manage'),
  route(async (req, res) => {
    const viewer = currentUser(req);
    const body = parse(bannerSchema, req.body);
    const expiresAt = new Date(body.expiresAt);
    const now = new Date();
    if (expiresAt <= now) throw new HttpError(400, 'زمان پایان پیام باید در آینده باشد.');
    if (expiresAt.getTime() - now.getTime() > MAX_BANNER_DAYS * 24 * 60 * 60 * 1000) {
      throw new HttpError(400, `پیام سراسری حداکثر ${MAX_BANNER_DAYS} روز نمایش داده می‌شود؛ برای خبرهای ماندگار اطلاعیه منتشر کنید.`);
    }
    await ensureSettings();
    const banner = { text: body.text, level: body.level, expiresAt: expiresAt.toISOString(), updatedById: viewer.id, updatedAt: now.toISOString() };
    const [updated] = await db.update(settings).set({ banner }).where(eq(settings.id, 'global')).returning();
    await audit(viewer, { action: 'update', entity: 'settings', title: 'پیام سراسری', detail: body.text });
    broadcastChange('settings');
    res.json(publicSettings(updated, viewerOf(req)));
  }),
);

settingsRouter.delete(
  '/settings/banner',
  requirePermission('news.manage'),
  route(async (req, res) => {
    const before = await ensureSettings();
    const [updated] = await db.update(settings).set({ banner: null }).where(eq(settings.id, 'global')).returning();
    if (before.banner) await audit(currentUser(req), { action: 'delete', entity: 'settings', title: 'پیام سراسری', detail: before.banner.text });
    broadcastChange('settings');
    res.json(publicSettings(updated, viewerOf(req)));
  }),
);

/** Disk space, backups and housekeeping, for the "server status" card. */
settingsRouter.get(
  '/settings/server-status',
  requirePermission('settings.manage'),
  route(async (_req, res) => {
    res.json(await serverStatus());
  }),
);

/** Copies the backups off the server, or tries restoring them, right away; the answer comes with the status. */
settingsRouter.post(
  '/settings/server-status/offsite',
  requirePermission('settings.manage'),
  route(async (req, res) => {
    const { what } = parse(z.object({ what: z.enum(['copy', 'test']) }), req.body);
    if (!config.offsite.to) throw new HttpError(400, 'جای پشتیبان بیرونی هنوز در فایل .env سرور تنظیم نشده است.');
    const problem = offsiteProblem(config.offsite);
    if (problem) throw new HttpError(400, problem);
    if (offsiteBusy()) throw new HttpError(409, 'کپی یا آزمون پشتیبان همین حالا در جریان است؛ چند دقیقه بعد نتیجه را ببینید.');
    // It may take minutes; a failure is kept in the status.
    void offsiteNow(what).catch((err) => console.error('Off-site backup failed:', err));
    await audit(currentUser(req), { action: 'update', entity: 'settings', title: 'پشتیبان بیرونی', detail: what === 'copy' ? 'کپی دستی' : 'آزمون بازیابی دستی' });
    res.status(202).json(await serverStatus());
  }),
);

/** Each department in the list with how many colleagues, news items, documents and polls use it. */
settingsRouter.get(
  '/settings/departments',
  requirePermission('settings.manage'),
  route(async (_req, res) => {
    const [usage, places, list] = await Promise.all([departmentUsage(), unitPlaceCounts(), departmentList()]);
    res.json(
      list.map((name) => ({
        name,
        ...(usage.get(name) ?? { employees: 0, activeEmployees: 0, news: 0, documents: 0, polls: 0, events: 0, guides: 0 }),
        // Requests, minutes, notices and deputyships that name it (GET /settings/departments/impact has them by kind).
        other: (places.get(name) ?? []).reduce((sum, p) => sum + p.count, 0),
      })),
    );
  }),
);

/** What renaming or merging a department would touch, asked before it is done. */
settingsRouter.get(
  '/settings/departments/impact',
  requirePermission('settings.manage'),
  route(async (req, res) => {
    res.json(await departmentImpact(parse(requiredText(100), req.query.name)));
  }),
);

const renameSchema = z.object({ from: requiredText(100), to: requiredText(100) });

/** Renames an entry of a managed list; a plain rename can be taken back from the history, a merge cannot. */
export async function renameListed(viewer: SessionUser, list: 'departments' | 'locations', from: string, to: string) {
  const title = list === 'departments' ? 'تغییر نام واحد' : 'تغییر نام محل استقرار';
  const result = await (list === 'departments' ? renameDepartment : renameLocation)(from, to);
  const detail = fromTo(result.from, result.to);
  if (result.merged) await audit(viewer, { action: 'update', entity: 'settings', title, detail: `${detail} (ادغام)` });
  else await recordChanges(viewer, [{ key: `rename.${list}`, before: result.from, after: result.to, title, detail }]);
  return result;
}

/** Renames a department everywhere, or merges it into another one when `to` is already in the list. */
settingsRouter.post(
  '/settings/departments/rename',
  requirePermission('settings.manage'),
  route(async (req, res) => {
    const body = parse(renameSchema, req.body);
    res.json(await renameListed(currentUser(req), 'departments', body.from, body.to));
  }),
);

/** Each location in the list with how many colleagues and news items use it. */
settingsRouter.get(
  '/settings/locations',
  requirePermission('settings.manage'),
  route(async (_req, res) => {
    const usage = await locationUsage();
    const list = await locationList();
    res.json(list.map((name) => ({ name, ...(usage.get(name) ?? { employees: 0, activeEmployees: 0, news: 0, documents: 0, polls: 0, events: 0, guides: 0 }) })));
  }),
);

/** Renames a location everywhere, or merges it into another one when `to` is already in the list. */
settingsRouter.post(
  '/settings/locations/rename',
  requirePermission('settings.manage'),
  route(async (req, res) => {
    const body = parse(renameSchema, req.body);
    res.json(await renameListed(currentUser(req), 'locations', body.from, body.to));
  }),
);

// --- Parts of the portal switched off, in preview, or on for everyone ---

/** What an open page loads again when a part appears or disappears for someone. */
const FEATURE_RESOURCES: Record<FeatureKey, ResourceName[]> = {
  suggestions: ['notifications'],
  suggestionsManagement: ['notifications'],
  suggestionsHr: ['notifications'],
  polls: ['polls', 'notifications'],
  training: ['trainings', 'calendar', 'notifications'],
  guides: ['guides'],
  departmentPages: ['department_pages'],
  mood: ['moods'],
  dayStart: [],
  missionCalendar: ['calendar'],
  clashWarnings: [],
  meetingsOnePlace: [],
  leavingFile: [],
  todos: ['todos', 'notifications'],
  myWork: ['notifications'],
  homeOnce: [],
  oneMorning: ['notifications'],
  waitingCard: [],
  todayCard: [],
  toolsCard: [],
  unitCard: [],
  deskPage: [],
  targetCard: [],
  unitTargetCard: [],
  yearPathCard: [],
  followUpsCard: [],
  myDesk: [],
  cardSizes: [],
  roleHome: [],
  salesTarget: ['notifications'],
  crmFollowUps: [],
  tasks: ['tasks', 'notifications'],
  specialEvents: ['special_event', 'notifications'],
  occasionThemes: [],
  dashboardLayout: [],
  onlineColleagues: ['presence', 'notifications'],
  noticeBoard: ['notices', 'notifications'],
  firstWeek: [],
  pushNotifications: [],
  recognition: ['recognition', 'notifications'],
  coin3d: [],
  recruitment: ['recruitment', 'notifications'],
  jobinjaImport: [],
  hrServices: ['hr', 'notifications'],
  paymentsList: [],
  meetings: ['meetings', 'notifications'],
};

function broadcastFeatures(keys: FeatureKey[]) {
  for (const resource of new Set(['settings' as const, ...keys.flatMap((k) => FEATURE_RESOURCES[k])])) broadcastChange(resource);
}

/** A part's name as the settings page and the change history show it; a suggestion box by the name the administrator gave it. */
function featureLabel(row: SettingsRow, key: FeatureKey) {
  const box = SUGGESTION_BOXES.find((b) => b.feature === key);
  return box ? boxNames(row.suggestionBoxNames, box.id).label : featureInfo(key).label;
}

/** Every part with a switch of its own, with its state and the pilot group, for the settings page. */
async function featureSettings() {
  const row = await ensureSettings();
  return {
    features: FEATURES.filter((f) => switchable(f.key)).map((f) => ({
      key: f.key,
      label: featureLabel(row, f.key),
      hint: f.hint,
      group: 'group' in f ? f.group : null,
      state: featureState({ states: row.features }, f.key),
      launchedAt: row.featureLaunches[f.key]?.at ?? null,
    })),
    pilotRoles: row.pilotRoles,
    pilotUserIds: row.pilotUserIds,
  };
}

settingsRouter.get(
  '/settings/features',
  requirePermission('settings.manage'),
  route(async (_req, res) => {
    res.json(await featureSettings());
  }),
);

const featureUpdateSchema = z.object({
  state: z.enum(['off', 'preview', 'on']),
  // How to introduce it when it is switched on for everyone; all optional.
  announce: z.object({ badge: z.boolean(), card: z.boolean(), draft: z.boolean() }).partial().default({}),
});

const stateLabel = (state: FeatureState) => FEATURE_STATES.find((s) => s.id === state)?.label ?? state;

/** Switches one part off, to preview or on for everyone (with how to introduce it). Returns the news draft it made. */
export async function saveFeature(viewer: SessionUser, key: string, input: unknown) {
  if (!isFeatureKey(key)) throw new HttpError(404, 'این بخش در پرتال نیست.');
  if (!switchable(key)) throw new HttpError(400, 'این بخش کلید جداگانه ندارد؛ هر صندوق را جدا روشن یا خاموش کنید.');
  const body = parse(featureUpdateSchema, input);
  const row = await ensureSettings();
  const before = featureState({ states: row.features }, key);
  const info = featureInfo(key);
  const label = featureLabel(row, key);
  const states = { ...row.features };
  // A box of a section that had one switch for both: the other box keeps the section's old state.
  const group = info.group && isFeatureKey(info.group) ? info.group : null;
  const groupBefore = group ? featureState({ states: row.features }, group) : null;
  if (group && states[group] !== undefined) {
    for (const f of FEATURES) if ('group' in f && f.group === group && states[f.key] === undefined) states[f.key] = states[group];
    delete states[group];
  }
  states[key] = body.state;
  const launches = { ...row.featureLaunches };
  let draftId: string | null = null;
  if (body.state === 'on' && before !== 'on') {
    const { badge = false, card = false, draft = false } = body.announce;
    const launch = { at: new Date().toISOString(), badge, card };
    // The first box switched on for everyone introduces the whole section (its page and its «جدید»).
    launches[group && groupBefore !== 'on' ? group : key] = launch;
    // A draft only: whoever publishes news edits and publishes it when the day comes.
    if (draft) {
      draftId = newId('news');
      await db.insert(news).values({
        id: draftId,
        title: `تازه در پرتال: ${label}`,
        summary: info.hint,
        content: `${info.intro}\n\nاگر پرسشی داشتید، با واحد فناوری اطلاعات در میان بگذارید.`,
        contentFormat: 'text',
        category: row.newsCategories[0] ?? 'اخبار سازمان',
        authorId: viewer.id,
        isDraft: true,
      });
      broadcastChange('news');
    }
  }
  await db.update(settings).set({ features: states, featureLaunches: launches }).where(eq(settings.id, 'global'));
  await recordChanges(viewer, [{ key: `feature.${key}`, before, after: body.state, title: `امکانات پرتال: ${label}`, detail: fromTo(stateLabel(before), stateLabel(body.state)) }]);
  // Whoever sees «سپاس» from now on has it from now: a first month's share counts from today.
  if (key === 'recognition') await markRecognitionStarts();
  broadcastFeatures(group ? [key, group] : [key]);
  return draftId;
}

settingsRouter.put(
  '/settings/features/:key',
  requirePermission('settings.manage'),
  route(async (req, res) => {
    const draftId = await saveFeature(currentUser(req), String(req.params.key), req.body);
    res.json({ ...(await featureSettings()), draftId });
  }),
);

const pilotSchema = z.object({
  roles: z.array(requiredText(100)).max(50),
  userIds: z.array(requiredText(100)).max(300),
});

/** Who tries the parts in preview besides the administrator; a list left out stays as it is. */
export async function savePilot(viewer: SessionUser, input: unknown) {
  const body = parse(pilotSchema.partial(), input);
  const row = await ensureSettings();
  const roles = body.roles ? [...new Set(body.roles)] : row.pilotRoles;
  const userIds = body.userIds ? [...new Set(body.userIds)] : row.pilotUserIds;
  await db.update(settings).set({ pilotRoles: roles, pilotUserIds: userIds }).where(eq(settings.id, 'global'));
  const detail = `${toPersianDigits(roles.length)} سطح دسترسی و ${toPersianDigits(userIds.length)} همکار`;
  await recordChanges(viewer, [
    { key: 'pilot.roles', before: row.pilotRoles, after: roles, title: 'گروه آزمایشی', detail },
    { key: 'pilot.people', before: row.pilotUserIds, after: userIds, title: 'گروه آزمایشی' },
  ]);
  // Someone new in the pilot group sees «سپاس» (if it is in preview) from now on.
  await markRecognitionStarts();
  broadcastFeatures(FEATURES.map((f) => f.key));
}

settingsRouter.put(
  '/settings/pilot',
  requirePermission('settings.manage'),
  route(async (req, res) => {
    await savePilot(currentUser(req), parse(pilotSchema, req.body));
    res.json(await featureSettings());
  }),
);

/** The colleague opened a newly introduced part or closed its introduction; «جدید» goes away for them. */
settingsRouter.post(
  '/settings/features/:key/seen',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const key = String(req.params.key);
    if (!isFeatureKey(key)) throw new HttpError(404, 'این بخش در پرتال نیست.');
    let seen = viewer.seenFeatures;
    if (!seen.includes(key)) {
      seen = [...seen, key];
      await db.update(employees).set({ seenFeatures: seen }).where(eq(employees.id, viewer.id));
    }
    res.json(publicSettings(await ensureSettings(), { ...viewer, seenFeatures: seen }));
  }),
);

/** The colleague's own switch for the once-a-day effect of the occasions and seasons. */
settingsRouter.put(
  '/settings/occasion-effects',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const { on } = parse(z.object({ on: z.boolean() }), req.body);
    await db.update(employees).set({ occasionEffects: on }).where(eq(employees.id, viewer.id));
    res.json(publicSettings(await ensureSettings(), { ...viewer, occasionEffects: on }));
  }),
);

/** The colleague's own switch for the morning reminder of «شروع روز» (off until they ask for it). */
settingsRouter.put(
  '/settings/day-start-reminder',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const { on } = parse(z.object({ on: z.boolean() }), req.body);
    await db.update(employees).set({ dayStartReminder: on }).where(eq(employees.id, viewer.id));
    res.json(publicSettings(await ensureSettings(), { ...viewer, dayStartReminder: on }));
  }),
);

/** The steps of «هفتهٔ اول من» the colleague ticked ('closed' when they closed the list). */
settingsRouter.put(
  '/settings/first-week',
  route(async (req, res) => {
    const viewer = currentUser(req);
    if (!featureVisible(await featureConfig(), 'firstWeek', viewer)) throw new HttpError(404, 'مسیر یافت نشد.');
    const { done } = parse(z.object({ done: z.array(z.string().trim().min(1).max(60)).max(40) }), req.body);
    const saved = [...new Set(done)];
    await db.update(employees).set({ firstWeekDone: saved }).where(eq(employees.id, viewer.id));
    res.json(publicSettings(await ensureSettings(), { ...viewer, firstWeekDone: saved }));
  }),
);

/** The pages a colleague keeps at the top of the dashboard, in their order. */
settingsRouter.put(
  '/settings/pinned-pages',
  route(async (req, res) => {
    const viewer = currentUser(req);
    if (!featureVisible(await featureConfig(), 'myWork', viewer)) throw new HttpError(404, 'مسیر یافت نشد.');
    const { pages } = parse(z.object({ pages: z.array(z.string().max(50)).max(PINNED_MAX, `تا ${toPersianDigits(PINNED_MAX)} صفحه را می‌شود سنجاق کرد.`) }), req.body);
    const saved = [...new Set(pages.filter(mayPin))];
    await db.update(employees).set({ pinnedPages: saved }).where(eq(employees.id, viewer.id));
    res.json(publicSettings(await ensureSettings(), { ...viewer, pinnedPages: saved }));
  }),
);

const cardIds = z.array(z.string().max(50)).max(100).transform(cleanCards);
/** What a colleague changed in the home page of their role; with nothing in it, they are back to the role's own. */
settingsRouter.put(
  '/settings/home',
  route(async (req, res) => {
    const viewer = currentUser(req);
    if (!featureVisible(await featureConfig(), 'roleHome', viewer)) throw new HttpError(404, 'مسیر یافت نشد.');
    const input = parse(z.object({ order: cardIds, hidden: cardIds, added: cardIds }), req.body);
    const home = isEmptyHome(input) ? null : input;
    await db.update(employees).set({ home }).where(eq(employees.id, viewer.id));
    res.json(publicSettings(await ensureSettings(), { ...viewer, home }));
  }),
);

/** The colleague's own arrangement of the cards by size and row; one that is the same as everyone's is not kept. */
settingsRouter.put(
  '/settings/dashboard-grid',
  route(async (req, res) => {
    const viewer = currentUser(req);
    const config = await featureConfig();
    if (!featureVisible(config, 'cardSizes', viewer) || !featureVisible(config, 'dashboardLayout', viewer)) throw new HttpError(404, 'مسیر یافت نشد.');
    const { cards } = parse(z.object({ cards: gridCards }), req.body);
    const row = await ensureSettings();
    const mine = gridOf(row.dashboardDefaultGrid, cards);
    const dashboardGrid = sameGrid(mine, gridOf(row.dashboardDefaultGrid)) ? null : mine;
    await db.update(employees).set({ dashboardGrid }).where(eq(employees.id, viewer.id));
    res.json(publicSettings(row, { ...viewer, dashboardGrid }));
  }),
);

/** The colleague's own order of the dashboard cards; an empty list puts the default order back. */
settingsRouter.put(
  '/settings/dashboard-order',
  route(async (req, res) => {
    const viewer = currentUser(req);
    if (!featureVisible(await featureConfig(), 'dashboardLayout', viewer)) throw new HttpError(404, 'مسیر یافت نشد.');
    const { order } = parse(z.object({ order: z.array(z.string().max(50)).max(50) }), req.body);
    const saved = order.length === 0 ? [] : dashboardOrder(order);
    await db.update(employees).set({ dashboardOrder: saved }).where(eq(employees.id, viewer.id));
    res.json(publicSettings(await ensureSettings(), { ...viewer, dashboardOrder: saved }));
  }),
);
