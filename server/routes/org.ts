import { and, arrayContains, desc, eq, isNull, sql } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { formRoleIds } from '../../shared/orgPaths.js';
import { departmentKey } from '../../shared/departments.js';
import { isValidJalaliDate, jalaliToDate, toJalali, toPersianDigits } from '../../shared/jalali.js';
import { DESKS, HEAD_ROLES, headRoleOf, needsAccount, type OrgRole, type OrgUnit, suggestJob, UNIT_KINDS, unitTitle } from '../../shared/org.js';
import { isPermission, PERMISSIONS } from '../../shared/permissions.js';
import { audit } from '../audit.js';
import { can, isAdmin, requireAdmin, requirePermission, type SessionUser } from '../auth.js';
import { db } from '../db/index.js';
import { calendarEvents, documents, employees, news, notices, orgAssignments, orgRoles, orgUnits, polls, settings } from '../db/schema.js';
import { addDepartments, departmentList, departmentNamesUsed, linkDepartmentName } from '../departments.js';
import { broadcastChange } from '../events.js';
import { currentUser, HttpError, newId, parse, route } from '../http.js';
import { assertMayGive, changeUnit, endAssignments, loadOrg, lockOrg, type Org, overlaps } from '../org.js';
import { orgRoleValue, recordOrg } from '../orgHistory.js';
import { vacancies } from '../orgVacancies.js';
import { loadForms } from '../processForms.js';
import { fullName } from '../serializers.js';
import { recordChanges } from '../settingsHistory.js';
import { textValue, requiredText } from '../validation.js';

export const orgRouter = Router();

/** Who gives roles to colleagues: an admin, and HR's manager, who named the approvers before too. */
const mayAssign = (viewer: SessionUser) => isAdmin(viewer) || can(viewer, 'hr.manage');
const requireAssigner = (viewer: SessionUser) => {
  if (!mayAssign(viewer)) throw new HttpError(403, 'نقش همکاران را ادمین پرتال یا مدیر اداری و منابع انسانی تعیین می‌کند.');
};

/** Everything that shows who holds what reads it again. */
export function orgChanged() {
  for (const resource of ['org', 'hr', 'recruitment', 'department_pages'] as const) broadcastChange(resource);
}

function serializeOrg(org: Org, viewer: SessionUser) {
  const assign = mayAssign(viewer);
  return {
    units: [...org.units.values()],
    roles: [...org.roles.values()],
    // What starts later is for those who assign roles.
    assignments: assign ? org.assignments : org.current,
    canManage: { units: can(viewer, 'settings.manage'), roles: isAdmin(viewer), assign },
  };
}

/**
 * The units, the roles and who holds them today. Everyone signed in reads it: it says who heads a unit or signs
 * for finance, as the org chart and the requests' paths do.
 */
orgRouter.get(
  '/org',
  route(async (req, res) => {
    res.json(serializeOrg(await loadOrg(), currentUser(req)));
  }),
);

// ——— Roles ———

const permissionList = z
  .array(z.string())
  .max(50)
  .transform((list) => [...new Set(list)])
  .refine((list) => list.every(isPermission), 'دسترسی نامعتبر است');
const roleFields = {
  name: requiredText(60),
  description: textValue(300),
  desk: z.enum(['', ...DESKS.map((d) => d.id)] as ['', ...(typeof DESKS)[number]['id'][]]),
  permissions: permissionList,
};
const newRoleSchema = z.object({ ...roleFields, kind: z.enum(['job', 'duty']), scope: z.enum(['company', 'unit']).default('company'), single: z.boolean().default(false) });
const roleSchema = z.object({ ...roleFields, single: z.boolean() }).partial();

function assertRoleName(org: Org, name: string, exceptId?: string) {
  const other = [...org.roles.values()].find((r) => r.id !== exceptId && departmentKey(r.name) === departmentKey(name));
  if (other) throw new HttpError(409, `نقش دیگری با نام «${other.name}» هست.`);
}
const roleNamed = (org: Org, id: string): OrgRole => {
  const role = org.roles.get(id);
  if (!role) throw new HttpError(404, 'این نقش پیدا نشد.');
  return role;
};
const permissionNames = (keys: readonly string[]) => PERMISSIONS.filter((p) => keys.includes(p.key)).map((p) => p.label).join('، ');

orgRouter.post(
  '/org/roles',
  requireAdmin,
  route(async (req, res) => {
    const viewer = currentUser(req);
    const body = parse(newRoleSchema, req.body);
    assertRoleName(await loadOrg(), body.name);
    const id = newId('role');
    await db.insert(orgRoles).values({ id, ...body });
    await audit(viewer, { action: 'create', entity: 'org', id, title: `نقش ${body.name}`, detail: permissionNames(body.permissions) });
    orgChanged();
    res.status(201).json(roleNamed(await loadOrg(), id));
  }),
);

/** Changes what a role is called and brings: its desk and what it lets its holders do. */
export async function saveOrgRole(viewer: SessionUser, id: string, input: unknown) {
  if (!isAdmin(viewer)) throw new HttpError(403, 'مشخصات نقش‌ها را فقط ادمین پرتال تغییر می‌دهد.');
  const org = await loadOrg();
  const role = roleNamed(org, id);
  const body = parse(roleSchema, input);
  if (body.name !== undefined) assertRoleName(org, body.name, role.id);
  if (role.builtIn && body.single !== undefined && body.single !== role.single) throw new HttpError(400, 'تعداد دارندگان این نقش را پرتال تعیین می‌کند.');
  if (Object.keys(body).length > 0) await db.update(orgRoles).set(body).where(eq(orgRoles.id, role.id));
  const next = roleNamed(await loadOrg(), role.id);
  const granted = next.permissions.filter((p) => !role.permissions.includes(p));
  const taken = role.permissions.filter((p) => !next.permissions.includes(p));
  const detail = [
    role.name !== next.name && `نام قبلی: ${role.name}`,
    granted.length > 0 && `داده شد: ${permissionNames(granted)}`,
    taken.length > 0 && `گرفته شد: ${permissionNames(taken)}`,
    role.desk !== next.desk && `میز: ${DESKS.find((d) => d.id === next.desk)?.label ?? 'بدون میز'}`,
    role.description !== next.description && 'توضیح',
  ].filter(Boolean);
  await recordChanges(viewer, [{ key: `orgRole.${role.id}`, before: orgRoleValue(role), after: orgRoleValue(next), title: `نقش ${next.name}`, detail: detail.join('؛ '), entity: 'org', entityId: role.id }]);
  orgChanged();
  return next;
}

orgRouter.patch(
  '/org/roles/:id',
  requireAdmin,
  route(async (req, res) => {
    res.json(await saveOrgRole(currentUser(req), req.params.id, req.body));
  }),
);

/** The forms whose path (as it is, or as a draft has it) goes to a role. */
async function formsUsing(roleId: string) {
  const book = await loadForms();
  return book
    .ids()
    .filter((id) => book.versionsOf(id).some((v) => (v.status === 'draft' || v === book.current(id, false) || v === book.current(id, true)) && formRoleIds(v.definition).includes(roleId)))
    .map((id) => (book.current(id, true) ?? book.versionsOf(id)[0]).definition.label);
}

/** How much content is for the holders of a role; without the role nobody would see it. */
async function addressedTo(roleId: string) {
  const counts = await Promise.all([news, documents, polls, calendarEvents, notices].map((t) => db.$count(t, arrayContains(t.targetRoles, [roleId]))));
  return counts.reduce((sum, n) => sum + n, 0);
}

/** Puts a role away. The portal's own ones that a path or a part needs stay; its jobs that nothing needs can go. */
orgRouter.delete(
  '/org/roles/:id',
  requireAdmin,
  route(async (req, res) => {
    const org = await loadOrg();
    const role = roleNamed(org, req.params.id);
    if (role.builtIn && needsAccount(role)) throw new HttpError(400, `بخش‌های پرتال به نقش «${role.name}» نیاز دارند و حذف نمی‌شود؛ نامش را می‌توانید عوض کنید.`);
    const held = org.assignments.filter((a) => a.roleId === role.id).length;
    if (held > 0) throw new HttpError(409, `${toPersianDigits(held)} نفر این نقش را دارند. ابتدا نقش آن‌ها را بردارید.`);
    const forms = await formsUsing(role.id);
    if (forms.length > 0) throw new HttpError(409, `نقش «${role.name}» در مسیر تأیید «${forms[0]}» است و حذف نمی‌شود.`);
    const content = await addressedTo(role.id);
    if (content > 0) throw new HttpError(409, `${toPersianDigits(content)} خبر، سند، نظرسنجی یا رویداد مخاطبش همین نقش است؛ ابتدا مخاطب آن‌ها را عوض کنید.`);
    await db.update(orgRoles).set({ archivedAt: new Date() }).where(eq(orgRoles.id, role.id));
    await audit(currentUser(req), { action: 'delete', entity: 'org', id: role.id, title: `نقش ${role.name}` });
    orgChanged();
    res.json({ success: true });
  }),
);

// ——— Who holds them ———

const day = z.string().refine(isValidJalaliDate, 'تاریخ درست نیست.');
const assignSchema = z.object({
  personIds: z.array(z.string().min(1).max(100)).min(1, 'دست‌کم یک همکار انتخاب کنید.').max(200),
  roleId: z.string().min(1).max(100),
  unitId: z.string().max(100).nullable().default(null),
  fromDate: day.optional(),
  toDate: day.nullable().default(null),
  isPrimary: z.boolean().default(false),
});

/** The unit a role is given for, checked against the role. */
function unitFor(org: Org, role: OrgRole, unitId: string | null): OrgUnit | null {
  if (role.scope !== 'unit') return null;
  const unit = unitId ? org.units.get(unitId) : undefined;
  if (!unit) throw new HttpError(400, `نقش «${role.name}» برای یک واحد است؛ واحد آن را انتخاب کنید.`);
  if (role.id === 'deputy' && unit.kind !== 'deputyship') throw new HttpError(400, `«${unit.name}» معاونت نیست.`);
  if (HEAD_ROLES.includes(role.id) && headRoleOf(unit) !== role.id) {
    throw new HttpError(400, `«${unit.name}» ${unit.kind === 'branch' ? 'شعبه است و مسئولش «مدیر شعبه»' : 'شعبه نیست و مسئولش «مدیر واحد»'} است.`);
  }
  return unit;
}
const dayBefore = (jalali: string) => toJalali(new Date(jalaliToDate(jalali, '12:00')!.getTime() - 86_400_000));

/**
 * Gives a role to one or more colleagues, from today or a later day. A role with one holder passes on: the one
 * who has it keeps it until the day before.
 */
orgRouter.post(
  '/org/assignments',
  route(async (req, res) => {
    const viewer = currentUser(req);
    requireAssigner(viewer);
    const body = parse(assignSchema, req.body);
    const today = toJalali(new Date());
    const from = body.fromDate ?? today;
    if (from < today) throw new HttpError(400, 'تاریخ شروع نمی‌تواند گذشته باشد.');
    if (body.toDate && body.toDate < from) throw new HttpError(400, 'تاریخ پایان پیش از شروع است.');
    const ids = [...new Set(body.personIds)];
    const { before, role, unit, names } = await db.transaction(async (tx) => {
      await lockOrg(tx);
      const org = await loadOrg(new Date(), tx);
      const role = roleNamed(org, body.roleId);
      const unit = unitFor(org, role, body.unitId);
      if (role.single && ids.length > 1) throw new HttpError(400, `«${role.name}» یک نفر است.`);
      if (body.isPrimary && role.kind !== 'job') throw new HttpError(400, 'نقش اصلی از شغل‌هاست، نه از مسئولیت‌ها.');
      const people = new Map((await tx.select().from(employees)).map((e) => [e.id, e]));
      for (const id of ids) {
        const p = people.get(id);
        if (!p?.isActive) throw new HttpError(400, 'یکی از همکاران انتخاب‌شده فعال نیست.');
        if (needsAccount(role) && !p.hasAccount) throw new HttpError(400, `${fullName(p)} حساب پرتال ندارد و نمی‌تواند «${role.name}» باشد.`);
        assertMayGive(viewer, role, id);
      }
      const same = org.assignments.filter((a) => a.roleId === role.id && a.unitId === (unit?.id ?? null) && overlaps(a, { fromDate: from, toDate: body.toDate }));
      const already = same.find((a) => ids.includes(a.personId));
      if (already) throw new HttpError(409, `${fullName(people.get(already.personId)!)} این نقش را در این روزها دارد.`);
      if (role.single) {
        for (const a of same) {
          assertMayGive(viewer, role, a.personId);
          // One that begins on or after this one's first day gives way; the rest end the day before.
          if (a.fromDate >= from || from === today) await endAssignments(tx, [a.id]);
          else await tx.update(orgAssignments).set({ toDate: dayBefore(from) }).where(eq(orgAssignments.id, a.id));
        }
      }
      for (const id of ids) {
        if (body.isPrimary) await tx.update(orgAssignments).set({ isPrimary: false }).where(eq(orgAssignments.personId, id));
        await tx.insert(orgAssignments).values({ personId: id, roleId: role.id, unitId: unit?.id ?? null, fromDate: from, toDate: body.toDate, isPrimary: body.isPrimary, createdById: viewer.id });
      }
      return { before: org, role, unit, names: ids.map((id) => fullName(people.get(id)!)) };
    });
    const after = await loadOrg();
    const until = body.toDate ? ` تا ${body.toDate}` : '';
    // One that starts later changes nothing of today, so there is nothing to put back yet.
    if (from > today || (await recordOrg(viewer, before, after, until)) === 0) {
      await audit(viewer, {
        action: 'update',
        entity: 'org',
        id: role.id,
        title: `نقش ${role.name}${unit ? ` (${unit.name})` : ''}`,
        detail: `داده شد به: ${names.join('، ')}${from > today ? ` از ${from}` : ''}${until}`,
      });
    }
    orgChanged();
    res.status(201).json(serializeOrg(after, viewer));
  }),
);

async function loadAssignment(id: string, org: Org) {
  const found = org.assignments.find((a) => a.id === Number(id));
  if (!found) throw new HttpError(404, 'این انتصاب دیگر برقرار نیست.');
  const [person] = await db.select().from(employees).where(eq(employees.id, found.personId));
  return { a: found, role: roleNamed(org, found.roleId), unit: found.unitId ? org.units.get(found.unitId) : undefined, name: person ? fullName(person) : '' };
}

const assignmentSchema = z.object({ toDate: day.nullable(), isPrimary: z.boolean() }).partial();

/** Changes the last day of a role someone holds, or makes it their main one. */
orgRouter.patch(
  '/org/assignments/:id',
  route(async (req, res) => {
    const viewer = currentUser(req);
    requireAssigner(viewer);
    const body = parse(assignmentSchema, req.body);
    const { a, role, unit, name } = await loadAssignment(req.params.id, await loadOrg());
    assertMayGive(viewer, role, a.personId);
    if (body.toDate && (body.toDate < a.fromDate || body.toDate < toJalali(new Date()))) throw new HttpError(400, 'روز پایان نمی‌تواند گذشته یا پیش از شروع باشد؛ برای پایان همین حالا، نقش را بردارید.');
    if (body.isPrimary && role.kind !== 'job') throw new HttpError(400, 'نقش اصلی از شغل‌هاست، نه از مسئولیت‌ها.');
    await db.transaction(async (tx) => {
      await lockOrg(tx);
      if (body.isPrimary) await tx.update(orgAssignments).set({ isPrimary: false }).where(eq(orgAssignments.personId, a.personId));
      if (Object.keys(body).length > 0) await tx.update(orgAssignments).set(body).where(and(eq(orgAssignments.id, a.id), isNull(orgAssignments.endedAt)));
    });
    await audit(viewer, {
      action: 'update',
      entity: 'org',
      id: role.id,
      title: `نقش ${role.name}${unit ? ` (${unit.name})` : ''}`,
      detail: [name, body.toDate !== undefined && `تا ${body.toDate ?? 'اطلاع بعدی'}`, body.isPrimary && 'نقش اصلی شد'].filter(Boolean).join('؛ '),
    });
    orgChanged();
    res.json(serializeOrg(await loadOrg(), viewer));
  }),
);

/** Takes a role away now. */
orgRouter.delete(
  '/org/assignments/:id',
  route(async (req, res) => {
    const viewer = currentUser(req);
    requireAssigner(viewer);
    const before = await loadOrg();
    const { a, role, unit, name } = await loadAssignment(req.params.id, before);
    assertMayGive(viewer, role, a.personId);
    await db.transaction((tx) => endAssignments(tx, [a.id]));
    const after = await loadOrg();
    if ((await recordOrg(viewer, before, after)) === 0) {
      await audit(viewer, { action: 'update', entity: 'org', id: role.id, title: `نقش ${role.name}${unit ? ` (${unit.name})` : ''}`, detail: `گرفته شد از: ${name}` });
    }
    orgChanged();
    res.json(serializeOrg(after, viewer));
  }),
);

/** Who held a role before, the newest first. */
orgRouter.get(
  '/org/roles/:id/history',
  route(async (req, res) => {
    const viewer = currentUser(req);
    requireAssigner(viewer);
    const rows = await db
      .select({ a: orgAssignments, firstName: employees.firstName, lastName: employees.lastName, unitName: orgUnits.name })
      .from(orgAssignments)
      .innerJoin(employees, eq(employees.id, orgAssignments.personId))
      .leftJoin(orgUnits, eq(orgUnits.id, orgAssignments.unitId))
      .where(eq(orgAssignments.roleId, req.params.id))
      .orderBy(desc(orgAssignments.id))
      .limit(200);
    const today = toJalali(new Date());
    res.json(rows.filter(({ a }) => a.endedAt || (a.toDate && a.toDate < today)).map((r) => ({ id: r.a.id, name: fullName(r), unitName: r.unitName ?? '', fromDate: r.a.fromDate, toDate: r.a.toDate })));
  }),
);

// ——— Units ———

const unitFields = {
  name: requiredText(100),
  kind: z.enum(UNIT_KINDS.map((k) => k.id) as ['deputyship', 'unit', 'branch']),
  parentId: z.string().max(100).nullable(),
};

/** A unit joins the list colleagues are placed in; a deputyship only groups others unless it is asked for. */
orgRouter.post(
  '/org/units',
  requirePermission('settings.manage'),
  route(async (req, res) => {
    const viewer = currentUser(req);
    const body = parse(z.object({ ...unitFields, parentId: unitFields.parentId.default(null), listed: z.boolean().default(true) }), req.body);
    const before = await loadOrg();
    const same = [...before.units.values()].find((u) => departmentKey(u.name) === departmentKey(body.name));
    if (same) throw new HttpError(409, `«${same.name}» از قبل هست.`);
    let id: string;
    if (body.listed || body.kind !== 'deputyship') {
      const name = (await addDepartments([body.name])).get(body.name)!;
      id = (await loadOrg()).unitNamed(name)!.id;
    } else {
      id = newId('unit');
      await db.insert(orgUnits).values({ id, name: body.name, kind: 'deputyship', listed: false, position: 1000 + before.units.size });
    }
    await changeUnit(viewer, id, { kind: body.kind, parentId: body.parentId });
    await audit(viewer, { action: 'create', entity: 'org', id, title: unitTitle(body) });
    orgChanged();
    res.status(201).json(serializeOrg(await loadOrg(), viewer));
  }),
);

/** What a unit is and what it belongs to. A listed unit's name is changed where the list is (POST /settings/departments/rename). */
orgRouter.patch(
  '/org/units/:id',
  requirePermission('settings.manage'),
  route(async (req, res) => {
    const viewer = currentUser(req);
    const body = parse(z.object(unitFields).partial(), req.body);
    const before = await loadOrg();
    if (!before.units.has(req.params.id)) throw new HttpError(404, 'این واحد پیدا نشد.');
    await changeUnit(viewer, req.params.id, body);
    const org = await loadOrg();
    await recordOrg(viewer, before, org);
    orgChanged();
    res.json(serializeOrg(org, viewer));
  }),
);

/** Puts away a deputyship that only groups units; a listed unit is dropped from the list instead. */
orgRouter.delete(
  '/org/units/:id',
  requirePermission('settings.manage'),
  route(async (req, res) => {
    const viewer = currentUser(req);
    const org = await loadOrg();
    const unit = org.units.get(req.params.id);
    if (!unit) throw new HttpError(404, 'این واحد پیدا نشد.');
    if (unit.listed) throw new HttpError(400, `«${unit.name}» در فهرست واحدهاست؛ از همان فهرست حذف یا ادغام می‌شود.`);
    await db.transaction(async (tx) => {
      await lockOrg(tx);
      await endAssignments(tx, org.assignments.filter((a) => a.unitId === unit.id).map((a) => a.id));
      await tx.update(orgUnits).set({ parentId: unit.parentId }).where(eq(orgUnits.parentId, unit.id));
      await tx.update(orgUnits).set({ archivedAt: new Date(), parentId: null }).where(eq(orgUnits.id, unit.id));
    });
    await audit(viewer, { action: 'delete', entity: 'org', id: unit.id, title: unitTitle(unit) });
    orgChanged();
    res.json(serializeOrg(await loadOrg(), viewer));
  }),
);

// ——— «فهرست بررسی»: what still needs a person's eye ———

orgRouter.get(
  '/org/review',
  route(async (req, res) => {
    const viewer = currentUser(req);
    requireAssigner(viewer);
    const [org, people, places, [row]] = await Promise.all([
      loadOrg(),
      db.select().from(employees).where(eq(employees.isActive, true)),
      departmentNamesUsed(),
      db.select({ adoption: settings.orgAdoption }).from(settings).where(eq(settings.id, 'global')),
    ]);
    const jobs = new Set(org.current.filter((a) => org.roles.get(a.roleId)!.kind === 'job').map((a) => a.personId));
    res.json({
      // Names written in records that are no unit's, present or former.
      names: [...places].filter(([name]) => !org.unitNamed(name)).map(([name, count]) => ({ name, count })),
      // Colleagues whose job the portal does not know, with a guess from their title and unit for someone to confirm.
      people: people
        .filter((p) => !jobs.has(p.id))
        .map((p) => ({ id: p.id, name: fullName(p), position: p.position, department: p.department, suggestion: suggestJob(p.position, p.department, [...org.roles.values()]) }))
        .sort((a, b) => a.department.localeCompare(b.department, 'fa') || a.name.localeCompare(b.name, 'fa')),
      vacant: await vacancies(org),
      missing: (row?.adoption?.missing ?? []).filter((m) => org.roles.has(m.roleId)).map((m) => ({ role: org.roles.get(m.roleId)!.name, unit: m.unit })),
    });
  }),
);

/** The old lists' people who are not in the portal any more were seen; they leave the list. */
orgRouter.post(
  '/org/review/missing',
  route(async (req, res) => {
    requireAssigner(currentUser(req));
    await db.execute(sql`update settings set org_adoption = jsonb_set(org_adoption, '{missing}', '[]'::jsonb) where id = 'global' and org_adoption is not null`);
    res.json({ success: true });
  }),
);

/** Says which unit an unknown name means, or makes it a unit of its own. */
orgRouter.post(
  '/org/review/names',
  requirePermission('settings.manage'),
  route(async (req, res) => {
    const viewer = currentUser(req);
    const { name, unit } = parse(z.object({ name: z.string().min(1).max(200), unit: requiredText(100).nullable() }), req.body);
    if (unit === null) await addDepartments([name]);
    else {
      if (!(await departmentList()).includes(unit)) throw new HttpError(400, `واحد «${unit}» در فهرست نیست.`);
      await linkDepartmentName(name, unit);
    }
    await audit(viewer, { action: 'update', entity: 'org', title: `نام واحد «${name}»`, detail: unit === null ? 'واحد تازه شد' : `همان «${unit}» است` });
    orgChanged();
    res.json({ success: true });
  }),
);
