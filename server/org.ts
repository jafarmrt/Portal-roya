import { and, asc, eq, inArray, isNull, or, gte, sql } from 'drizzle-orm';
import { departmentKey } from '../shared/departments.js';
import { caseRoles } from '../shared/hrCases.js';
import { orgStructure } from '../shared/hrServices.js';
import { toJalali } from '../shared/jalali.js';
import {
  HEAD_ROLES,
  headRoleOf,
  type HeldRole,
  inForce,
  isBranchName,
  isBuiltInOrgRole,
  type OrgAdoption,
  type OrgAssignment,
  type OrgRole,
  type OrgUnit,
  sortHeld,
  type UnitKind,
} from '../shared/org.js';
import { CASE_ROLE_IDS, STRUCTURE_ROLES } from '../shared/orgPaths.js';
import { ADMIN_ROLE_ID, isPermission, type Permission } from '../shared/permissions.js';
import { type Deputyship, recruitmentSettings } from '../shared/recruitment.js';
import type { SessionUser } from './auth.js';
import { db } from './db/index.js';
import { departmentPages, employees, orgAssignments, orgRoles, orgUnits, processRoles, settings } from './db/schema.js';
import { HttpError, newId } from './http.js';

// «سازمان و نقش‌ها» (shared/org.ts): the one place that says who heads a unit, who its deputy is, who signs for
// HR or finance and who sits on a committee. The older settings pages keep their shapes and read and write it
// through the functions here.

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Reader = Pick<Tx, 'select'>;
/** Who makes a change: a colleague, or the portal itself (a sync, the first adoption). */
export type OrgActor = Pick<SessionUser, 'id' | 'role' | 'permissions'> | null;

const toUnit = (u: typeof orgUnits.$inferSelect): OrgUnit => ({
  id: u.id,
  name: u.name,
  parentId: u.parentId,
  kind: u.kind,
  listed: u.listed,
  aliases: u.aliases,
  position: u.position,
});
const toRole = (r: typeof orgRoles.$inferSelect): OrgRole => ({
  id: r.id,
  name: r.name,
  description: r.description,
  kind: r.kind,
  scope: r.scope,
  single: r.single,
  desk: r.desk,
  permissions: r.permissions.filter(isPermission),
  position: r.position,
  builtIn: isBuiltInOrgRole(r.id),
});

/** The organisation as it is on one day. */
export class Org {
  readonly units: Map<string, OrgUnit>;
  readonly roles: Map<string, OrgRole>;
  /** In force that day, oldest first. */
  readonly current: OrgAssignment[];
  private readonly byKey = new Map<string, OrgUnit>();

  constructor(
    units: OrgUnit[],
    roles: OrgRole[],
    /** In force, or starting later. */
    readonly assignments: OrgAssignment[],
  ) {
    this.units = new Map(units.map((u) => [u.id, u]));
    this.roles = new Map(roles.map((r) => [r.id, r]));
    this.current = assignments.filter((a) => a.current && this.roles.has(a.roleId) && (a.unitId === null || this.units.has(a.unitId)));
    // A unit's own name comes before a name another one used to have.
    for (const u of units) for (const alias of u.aliases) this.byKey.set(departmentKey(alias), u);
    for (const u of units) this.byKey.set(departmentKey(u.name), u);
  }

  /** The unit a name means, by its present or a former name. */
  unitNamed(name: string): OrgUnit | undefined {
    return name ? this.byKey.get(departmentKey(name)) : undefined;
  }

  /** A unit and everything it belongs to, nearest first. */
  above(unit: OrgUnit | undefined): OrgUnit[] {
    const out: OrgUnit[] = [];
    for (let u = unit; u && !out.includes(u); u = u.parentId ? this.units.get(u.parentId) : undefined) out.push(u);
    return out;
  }

  /** Who holds a role (for one unit, when given). */
  holders(roleId: string, unitId?: string): string[] {
    return [...new Set(this.current.filter((a) => a.roleId === roleId && (unitId === undefined || a.unitId === unitId)).map((a) => a.personId))];
  }

  /** Who holds a role for something of a unit: everyone, or for a role held per unit those of this unit or one above it. */
  holdersFor(roleId: string, department: string): string[] {
    if (this.roles.get(roleId)?.scope !== 'unit') return this.holders(roleId);
    const units = this.above(this.unitNamed(department)).map((u) => u.id);
    const near = units.find((id) => this.holders(roleId, id).length > 0);
    return near ? this.holders(roleId, near) : [];
  }

  headOf(department: string): string | null {
    const unit = this.unitNamed(department);
    return (unit && this.current.find((a) => HEAD_ROLES.includes(a.roleId) && a.unitId === unit.id)?.personId) ?? null;
  }

  /** Every unit's head, by the unit's name. */
  heads(): Map<string, string> {
    const out = new Map<string, string>();
    for (const a of this.current) if (HEAD_ROLES.includes(a.roleId) && a.unitId) out.set(this.units.get(a.unitId)!.name, a.personId);
    return out;
  }

  /** The units this person heads, by name. */
  headedBy(personId: string): string[] {
    return this.current.filter((a) => HEAD_ROLES.includes(a.roleId) && a.unitId && a.personId === personId).map((a) => this.units.get(a.unitId!)!.name);
  }

  /** The deputyships as the settings pages show them: a title, the deputy, and the units whose nearest deputyship it is. */
  deputyships(): Deputyship[] {
    const listed = [...this.units.values()].filter((u) => u.listed);
    return [...this.units.values()]
      .filter((u) => u.kind === 'deputyship')
      .map((d) => ({
        id: d.id,
        title: d.name,
        personId: this.holders('deputy', d.id)[0] ?? null,
        departments: listed.filter((u) => this.above(u).find((x) => x.kind === 'deputyship') === d).map((u) => u.name),
      }));
  }

  /** A person's roles that day, the main one first. */
  heldBy(personId: string): HeldRole[] {
    return sortHeld(
      this.current
        .filter((a) => a.personId === personId)
        .map((a) => {
          const role = this.roles.get(a.roleId)!;
          return { roleId: role.id, name: role.name, kind: role.kind, desk: role.desk, position: role.position, unitId: a.unitId, unitName: a.unitId ? this.units.get(a.unitId)!.name : '', isPrimary: a.isPrimary };
        }),
    );
  }

  /** What a person's roles let them do, on top of their access level. */
  permissionsOf(personId: string): Permission[] {
    return [...new Set(this.current.filter((a) => a.personId === personId).flatMap((a) => this.roles.get(a.roleId)!.permissions))];
  }
}

export async function loadOrg(now = new Date(), reader: Reader = db): Promise<Org> {
  const today = toJalali(now);
  // One after another: inside a transaction they share a connection anyway.
  const units = await reader.select().from(orgUnits).where(isNull(orgUnits.archivedAt)).orderBy(asc(orgUnits.position), asc(orgUnits.createdAt), asc(orgUnits.id));
  const roles = await reader.select().from(orgRoles).where(isNull(orgRoles.archivedAt)).orderBy(asc(orgRoles.position), asc(orgRoles.createdAt), asc(orgRoles.id));
  const rows = await reader
    .select()
    .from(orgAssignments)
    .where(and(isNull(orgAssignments.endedAt), or(isNull(orgAssignments.toDate), gte(orgAssignments.toDate, today))))
    .orderBy(asc(orgAssignments.id));
  return new Org(
    units.map(toUnit),
    roles.map(toRole),
    rows.map((a) => ({ id: a.id, personId: a.personId, roleId: a.roleId, unitId: a.unitId, fromDate: a.fromDate, toDate: a.toDate, isPrimary: a.isPrimary, current: inForce(a, today) })),
  );
}

/** One person's roles and what these let them do; read on every request, so only their own rows. */
export async function rolesHeld(personId: string, now = new Date()): Promise<{ held: HeldRole[]; permissions: Permission[] }> {
  const today = toJalali(now);
  const rows = await db
    .select({ a: orgAssignments, role: orgRoles, unitName: orgUnits.name, unitArchived: orgUnits.archivedAt })
    .from(orgAssignments)
    .innerJoin(orgRoles, eq(orgRoles.id, orgAssignments.roleId))
    .leftJoin(orgUnits, eq(orgUnits.id, orgAssignments.unitId))
    .where(and(eq(orgAssignments.personId, personId), isNull(orgAssignments.endedAt), isNull(orgRoles.archivedAt)))
    .orderBy(asc(orgAssignments.id));
  const mine = rows.filter((r) => inForce(r.a, today) && !r.unitArchived);
  return {
    held: sortHeld(
      mine.map(({ a, role, unitName }) => ({ roleId: role.id, name: role.name, kind: role.kind, desk: role.desk, position: role.position, unitId: a.unitId, unitName: unitName ?? '', isPrimary: a.isPrimary })),
    ),
    permissions: [...new Set(mine.flatMap((r) => r.role.permissions.filter(isPermission)))],
  };
}

/** Everyone's role ids today, for audiences. */
export async function roleIdsByPerson(now = new Date()): Promise<Map<string, string[]>> {
  const today = toJalali(now);
  const rows = await db
    .select({ personId: orgAssignments.personId, roleId: orgAssignments.roleId, fromDate: orgAssignments.fromDate, toDate: orgAssignments.toDate })
    .from(orgAssignments)
    .innerJoin(orgRoles, eq(orgRoles.id, orgAssignments.roleId))
    .where(and(isNull(orgAssignments.endedAt), isNull(orgRoles.archivedAt)));
  const out = new Map<string, string[]>();
  for (const r of rows) if (inForce(r, today)) out.set(r.personId, [...(out.get(r.personId) ?? []), r.roleId]);
  return out;
}

// ——— Changes ———

/** Changes to units, roles and holders run one at a time, with the list of units they go together with. */
export async function lockOrg(tx: Tx) {
  await tx.select({ id: settings.id }).from(settings).where(eq(settings.id, 'global')).for('update');
}

/**
 * Nobody hands out through a role what they may not do themselves: a role with permissions is given only by
 * an admin or someone who holds all of them, and not to oneself.
 */
export function assertMayGive(actor: OrgActor, role: Pick<OrgRole, 'name' | 'permissions'>, personId?: string) {
  if (!actor || actor.role === ADMIN_ROLE_ID || role.permissions.length === 0) return;
  if (personId === actor.id) throw new HttpError(403, `نقش «${role.name}» دسترسی مدیریتی دارد و نمی‌توانید آن را به خودتان بدهید؛ این کار با ادمین پرتال است.`);
  if (!role.permissions.every((p) => actor.permissions.includes(p))) {
    throw new HttpError(403, `نقش «${role.name}» دسترسی‌هایی دارد که خودتان ندارید؛ فقط ادمین پرتال می‌تواند آن را بدهد یا بگیرد.`);
  }
}

const actorId = (actor: OrgActor) => actor?.id ?? null;

/** Ends assignments now. One that had not begun leaves no trace. */
export async function endAssignments(tx: Tx, ids: number[], now = new Date()) {
  if (ids.length === 0) return;
  const today = toJalali(now);
  await tx.delete(orgAssignments).where(and(inArray(orgAssignments.id, ids), sql`${orgAssignments.fromDate} > ${today}`));
  await tx.update(orgAssignments).set({ endedAt: now, toDate: today }).where(inArray(orgAssignments.id, ids));
}

/** Makes these people, and nobody else, the holders of a role today (for a unit, for a unit's role). */
export async function setHolders(tx: Tx, actor: OrgActor, org: Org, roleId: string, personIds: string[], unitId: string | null = null, now = new Date()) {
  const wanted = [...new Set(personIds)];
  const held = org.current.filter((a) => a.roleId === roleId && a.unitId === unitId);
  const gone = held.filter((a) => !wanted.includes(a.personId));
  const added = wanted.filter((id) => !held.some((a) => a.personId === id));
  if (gone.length === 0 && added.length === 0) return false;
  const role = org.roles.get(roleId);
  if (!role) throw new HttpError(400, 'این نقش دیگر در پرتال نیست.');
  for (const id of [...gone.map((a) => a.personId), ...added]) assertMayGive(actor, role, id);
  await endAssignments(tx, gone.map((a) => a.id), now);
  if (added.length) await tx.insert(orgAssignments).values(added.map((personId) => ({ personId, roleId, unitId, fromDate: toJalali(now), createdById: actorId(actor) })));
  return true;
}

/** `setHolders` for several roles of the whole company at once. */
export async function saveHolders(actor: OrgActor, changes: Record<string, string[] | undefined>) {
  await db.transaction(async (tx) => {
    await lockOrg(tx);
    const org = await loadOrg(new Date(), tx);
    for (const [roleId, ids] of Object.entries(changes)) if (ids) await setHolders(tx, actor, org, roleId, ids);
  });
}

/** Makes someone (or nobody) the head of a unit. */
export async function setHead(tx: Tx, actor: OrgActor, department: string, headId: string | null) {
  await lockOrg(tx);
  const org = await loadOrg(new Date(), tx);
  const unit = org.unitNamed(department);
  if (!unit) throw new HttpError(400, `واحد «${department}» در فهرست واحدهای سازمان نیست.`);
  const role = headRoleOf(unit);
  for (const other of HEAD_ROLES) if (other !== role) await setHolders(tx, actor, org, other, [], unit.id);
  await setHolders(tx, actor, org, role, headId ? [headId] : [], unit.id);
}

/**
 * Saves the deputyships as a settings page sends them. A deputyship is a unit of its own kind; when its title is
 * a listed unit's name, it is that unit.
 */
export async function saveDeputyships(tx: Tx, actor: OrgActor, deputies: Deputyship[], now = new Date()) {
  const kept = new Set<string>();
  const place = new Map<string, string>();
  let org = await loadOrg(now, tx);
  for (const d of deputies) {
    const byId = org.units.get(d.id);
    const known = byId?.kind === 'deputyship' ? byId : undefined;
    const named = org.unitNamed(d.title);
    let unit = known;
    if (known && known.name !== d.title) {
      if (known.listed) throw new HttpError(400, `«${known.name}» یکی از واحدهای سازمان هم هست؛ نام آن در فهرست واحدها عوض می‌شود.`);
      if (named && named !== known && departmentKey(named.name) === departmentKey(d.title)) throw new HttpError(400, `نام «${d.title}» از آن یک واحد دیگر است.`);
      await tx.update(orgUnits).set({ name: d.title, aliases: withAlias(known.aliases, known.name, d.title) }).where(eq(orgUnits.id, known.id));
    } else if (!known && named && departmentKey(named.name) === departmentKey(d.title)) {
      if (kept.has(named.id)) throw new HttpError(400, `دو معاونت با نام «${d.title}» ثبت شده است.`);
      await tx.update(orgUnits).set({ kind: 'deputyship' }).where(eq(orgUnits.id, named.id));
      unit = named;
    } else if (!known) {
      const id = byId ? newId('unit') : d.id;
      const values = { name: d.title, kind: 'deputyship' as const, listed: false, position: 1000 + kept.size };
      // One put away before comes back as itself.
      const [made] = await tx
        .insert(orgUnits)
        .values({ id, ...values })
        .onConflictDoUpdate({ target: orgUnits.id, set: { ...values, archivedAt: null } })
        .returning();
      unit = toUnit(made);
    }
    kept.add(unit!.id);
    for (const name of d.departments) place.set(name, unit!.id);
    org = await loadOrg(now, tx);
  }
  // Those taken off the list: a listed unit stays a unit, the others are put away.
  for (const u of [...org.units.values()].filter((x) => x.kind === 'deputyship' && !kept.has(x.id))) {
    await setHolders(tx, actor, org, 'deputy', [], u.id, now);
    await tx.update(orgUnits).set(u.listed ? { kind: 'unit' } : { archivedAt: now, parentId: null }).where(eq(orgUnits.id, u.id));
    if (!u.listed) await tx.update(orgUnits).set({ parentId: null }).where(eq(orgUnits.parentId, u.id));
  }
  // From the top down, so a unit that moves takes those under it along.
  org = await loadOrg(now, tx);
  const byDepth = [...org.units.values()].filter((u) => u.listed && u.kind !== 'deputyship').sort((a, b) => org.above(a).length - org.above(b).length);
  for (const u of byDepth) {
    const nearest = org.above(org.units.get(u.id)).find((x) => x.kind === 'deputyship')?.id ?? null;
    const wanted = place.get(u.name) ?? null;
    if (nearest === wanted) continue;
    await tx.update(orgUnits).set({ parentId: wanted }).where(eq(orgUnits.id, u.id));
    org = await loadOrg(now, tx);
  }
  for (const d of deputies) {
    const unit = org.units.get(d.id)?.kind === 'deputyship' ? org.units.get(d.id)! : org.unitNamed(d.title)!;
    await setHolders(tx, actor, org, 'deputy', d.personId ? [d.personId] : [], unit.id, now);
  }
}

const withAlias = (aliases: string[], old: string, name: string) => [
  ...new Set([...aliases, old].filter((a) => departmentKey(a) !== departmentKey(name))),
];

/** Whether two holdings share a day. */
export const overlaps = (a: { fromDate: string; toDate: string | null }, b: { fromDate: string; toDate: string | null }) =>
  (a.toDate === null || a.toDate >= b.fromDate) && (b.toDate === null || b.toDate >= a.fromDate);

/** Changes what a unit is or what it is under, and its name when it is not in the list of units. */
export async function changeUnit(actor: OrgActor, id: string, change: { name?: string; kind?: UnitKind; parentId?: string | null }) {
  await db.transaction(async (tx) => {
    await lockOrg(tx);
    const org = await loadOrg(new Date(), tx);
    const unit = org.units.get(id);
    if (!unit) throw new HttpError(404, 'این واحد پیدا نشد.');
    const { name = unit.name, kind = unit.kind, parentId = unit.parentId } = change;
    if (name !== unit.name) {
      if (unit.listed) throw new HttpError(400, 'نام این واحد در فهرست واحدها عوض می‌شود.');
      const other = [...org.units.values()].find((u) => u !== unit && departmentKey(u.name) === departmentKey(name));
      if (other) throw new HttpError(409, `«${other.name}» از قبل هست.`);
    }
    if (parentId !== null) {
      const parent = org.units.get(parentId);
      if (!parent) throw new HttpError(400, 'واحد بالادست پیدا نشد.');
      if (org.above(parent).some((u) => u.id === id)) throw new HttpError(400, `«${parent.name}» خودش زیر «${unit.name}» است.`);
    }
    if (kind !== 'deputyship' && !unit.listed) throw new HttpError(400, 'این معاونت در فهرست واحدها نیست و نمی‌تواند واحد شود.');
    await tx
      .update(orgUnits)
      .set({ name, kind, parentId, ...(name === unit.name ? {} : { aliases: withAlias(unit.aliases, unit.name, name) }) })
      .where(eq(orgUnits.id, id));
    if (kind === unit.kind) return;
    if (unit.kind === 'deputyship') {
      const held = org.assignments.filter((a) => a.roleId === 'deputy' && a.unitId === id);
      for (const a of held) assertMayGive(actor, org.roles.get('deputy')!, a.personId);
      await endAssignments(tx, held.map((a) => a.id));
    }
    // A branch's head is its «مدیر شعبه», any other unit's its «مدیر واحد»: the same people, for the same days.
    await tx.update(orgAssignments).set({ roleId: headRoleOf({ kind }) }).where(and(eq(orgAssignments.unitId, id), inArray(orgAssignments.roleId, HEAD_ROLES), isNull(orgAssignments.endedAt)));
  });
}

// ——— The list of units (server/departments.ts) ———

/** Makes the units agree with the list of names: new ones are made (or brought back), dropped ones put away. */
export async function syncUnits(tx: Tx, names: string[], now = new Date()) {
  const rows = await tx.select().from(orgUnits);
  const active = rows.filter((u) => !u.archivedAt);
  for (const [position, name] of names.entries()) {
    const unit = active.find((u) => departmentKey(u.name) === departmentKey(name));
    if (unit) {
      if (unit.name !== name || unit.position !== position || !unit.listed) await tx.update(orgUnits).set({ name, position, listed: true }).where(eq(orgUnits.id, unit.id));
      continue;
    }
    // A name written in the list again is its own unit, no longer the former name of another.
    for (const u of active.filter((x) => x.aliases.some((a) => departmentKey(a) === departmentKey(name)))) {
      await tx.update(orgUnits).set({ aliases: u.aliases.filter((a) => departmentKey(a) !== departmentKey(name)) }).where(eq(orgUnits.id, u.id));
    }
    const before = rows.filter((u) => u.archivedAt && departmentKey(u.name) === departmentKey(name)).sort((a, b) => b.archivedAt!.getTime() - a.archivedAt!.getTime())[0];
    if (before) await tx.update(orgUnits).set({ name, position, listed: true, archivedAt: null }).where(eq(orgUnits.id, before.id));
    else await tx.insert(orgUnits).values({ id: newId('unit'), name, position, kind: isBranchName(name) ? 'branch' : 'unit' });
  }
  const dropped = active.filter((u) => u.listed && !names.some((n) => departmentKey(n) === departmentKey(u.name)));
  for (const u of dropped) {
    // A deputyship that groups others stays, out of the list.
    if (u.kind === 'deputyship') await tx.update(orgUnits).set({ listed: false }).where(eq(orgUnits.id, u.id));
    else {
      await endAssignments(tx, (await openAssignments(tx, u.id)).map((a) => a.id), now);
      await tx.update(orgUnits).set({ parentId: u.parentId }).where(eq(orgUnits.parentId, u.id));
      await tx.update(orgUnits).set({ archivedAt: now }).where(eq(orgUnits.id, u.id));
    }
  }
}

const openAssignments = (tx: Tx, unitId: string) => tx.select().from(orgAssignments).where(and(eq(orgAssignments.unitId, unitId), isNull(orgAssignments.endedAt)));

/** Another name records may call a unit by. */
export async function addUnitAlias(tx: Tx, name: string, alias: string) {
  const unit = (await loadOrg(new Date(), tx)).unitNamed(name);
  if (unit) await tx.update(orgUnits).set({ aliases: withAlias(unit.aliases, alias, unit.name) }).where(eq(orgUnits.id, unit.id));
}

/** A unit got a new name, or was merged into the unit that already has it. */
export async function renameUnit(tx: Tx, from: string, to: string, now = new Date()) {
  const org = await loadOrg(now, tx);
  const unit = [...org.units.values()].find((u) => u.name === from);
  if (!unit) return;
  const target = [...org.units.values()].find((u) => u.id !== unit.id && departmentKey(u.name) === departmentKey(to));
  if (!target) {
    await tx.update(orgUnits).set({ name: to, aliases: withAlias(unit.aliases, from, to) }).where(eq(orgUnits.id, unit.id));
    return;
  }
  // The unit that stays keeps its own head and deputy; whatever else was held for the other one comes along.
  const theirs = await openAssignments(tx, target.id);
  const taken = (a: { roleId: string; personId: string }) =>
    theirs.some((t) => (org.roles.get(a.roleId)?.single ? t.roleId === a.roleId || (HEAD_ROLES.includes(a.roleId) && HEAD_ROLES.includes(t.roleId)) : t.roleId === a.roleId && t.personId === a.personId));
  const [leave, move] = (await openAssignments(tx, unit.id)).reduce<[number[], number[]]>((out, a) => (out[taken(a) ? 0 : 1].push(a.id), out), [[], []]);
  await endAssignments(tx, leave, now);
  if (move.length) {
    await tx.update(orgAssignments).set({ unitId: target.id }).where(inArray(orgAssignments.id, move));
    await tx.update(orgAssignments).set({ roleId: headRoleOf(target) }).where(and(inArray(orgAssignments.id, move), inArray(orgAssignments.roleId, HEAD_ROLES)));
  }
  await tx.update(orgUnits).set({ parentId: target.id }).where(and(eq(orgUnits.parentId, unit.id), sql`${orgUnits.id} <> ${target.id}`));
  await tx.update(orgUnits).set({ archivedAt: now, parentId: null }).where(eq(orgUnits.id, unit.id));
  // One that was under nothing takes the other's place, so its requests keep the deputy's step.
  const takesPlace = org.above(target).includes(unit) || (target.parentId === null && !org.above(unit).includes(target));
  await tx
    .update(orgUnits)
    .set({
      aliases: [...unit.aliases, ...target.aliases].reduce((all, a) => withAlias(all, a, target.name), withAlias([], unit.name, target.name)),
      ...(unit.kind === 'deputyship' ? { kind: 'deputyship' as const } : {}),
      ...(takesPlace ? { parentId: unit.parentId } : {}),
    })
    .where(eq(orgUnits.id, target.id));
}

// ——— Taking over the older lists, once ———

/**
 * The first start on this version: whoever the older settings name gets the role as an assignment, so every
 * request goes on to the same people as before. Whoever is not in the portal any more is noted for the review
 * list. Runs once, in one transaction; a failure stops the start-up, since without it nobody would hold a role.
 */
export async function adoptOrg(now = new Date()): Promise<OrgAdoption | null> {
  return db.transaction(async (tx) => {
    await lockOrg(tx);
    const [row] = await tx.select().from(settings).where(eq(settings.id, 'global'));
    if (!row || row.orgAdoption) return null;
    await syncUnits(tx, row.departments, now);
    const structure = orgStructure(row.orgStructure, row.recruitment);
    const cases = caseRoles(row.hrCaseRoles);
    const recruitment = recruitmentSettings(row.recruitment);
    const known = new Set((await tx.select({ id: employees.id }).from(employees)).map((e) => e.id));
    const missing: OrgAdoption['missing'] = [];
    const there = (roleId: string, unit: string, ids: (string | null)[]) =>
      ids.filter((id): id is string => {
        if (id && !known.has(id)) missing.push({ roleId, unit, personId: id });
        return Boolean(id && known.has(id));
      });

    const made = await tx.select().from(processRoles).orderBy(asc(processRoles.createdAt), asc(processRoles.id));
    if (made.length) {
      await tx
        .insert(orgRoles)
        .values(made.map((r, i) => ({ id: r.id, name: r.label, kind: 'duty' as const, position: 500 + i, createdAt: r.createdAt })))
        .onConflictDoNothing();
    }

    // The first deputyship with a deputy is the one a unit's requests went to; keep to it when two name the unit.
    const seen = new Set<string>();
    const deputies = [...structure.deputies]
      .sort((a, b) => Number(Boolean(b.personId)) - Number(Boolean(a.personId)))
      .map((d) => ({ ...d, personId: there('deputy', d.title, [d.personId])[0] ?? null, departments: d.departments.filter((x) => !seen.has(x) && Boolean(seen.add(x))) }));
    await saveDeputyships(tx, null, deputies, now);

    const org = await loadOrg(now, tx);
    const give = (roleId: string, ids: (string | null)[]) => setHolders(tx, null, org, roleId, there(roleId, '', ids), null, now);
    for (const [key, roleId] of Object.entries(STRUCTURE_ROLES)) await give(roleId, structure[key as keyof typeof STRUCTURE_ROLES]);
    for (const [key, roleId] of Object.entries(CASE_ROLE_IDS)) await give(roleId, cases[key as keyof typeof CASE_ROLE_IDS]);
    for (const id of ['technical', 'high'] as const) {
      const c = recruitment.committees[id];
      await give(`${id}-chair`, [c.chairId]);
      await give(`${id}-secretary`, [c.secretaryId]);
      await give(`${id}-member`, c.memberIds);
    }
    await give('onboarding-it', [recruitment.itPersonId]);
    for (const r of made) await give(r.id, r.personIds);
    for (const page of await tx.select().from(departmentPages)) {
      const unit = org.unitNamed(page.department);
      if (page.headId && unit) await setHolders(tx, null, org, headRoleOf(unit), [page.headId], unit.id, now);
    }
    const adoption: OrgAdoption = { at: now.toISOString(), missing };
    await tx.update(settings).set({ orgAdoption: adoption }).where(eq(settings.id, 'global'));
    return adoption;
  });
}
