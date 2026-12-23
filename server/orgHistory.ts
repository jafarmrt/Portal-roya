import { inArray } from 'drizzle-orm';
import { HEAD_ROLES, UNIT_KINDS, unitTitle, type OrgRole, type OrgUnit, type UnitKind } from '../shared/org.js';
import type { SessionUser } from './auth.js';
import { db } from './db/index.js';
import { employees } from './db/schema.js';
import { HttpError } from './http.js';
import { changeUnit, loadOrg, lockOrg, type Org, setHead, setHolders } from './org.js';
import { fullName } from './serializers.js';
import { listChange, recordChanges, type SettingChange } from './settingsHistory.js';

// Units and roles in «سابقهٔ تغییرها»: who held a role before and after a change, and where a unit stood, each
// under a key of its own so it can be put back like any other setting.

/** A unit's head is one seat, whichever of the two roles its kind gives it. */
const HEAD = 'head';

interface Seat {
  title: string;
  roleId: string;
  holders: string[];
}

/** Who holds each role today, by «role» or, for a role held per unit, «role@unit». */
export function seatsOf(org: Org): Map<string, Seat> {
  const seats = new Map<string, Seat>();
  const units = [...org.units.values()];
  for (const role of org.roles.values()) {
    if (role.scope === 'company') seats.set(role.id, { title: `نقش ${role.name}`, roleId: role.id, holders: org.holders(role.id) });
    else if (!HEAD_ROLES.includes(role.id)) for (const u of units) seats.set(`${role.id}@${u.id}`, { title: `نقش ${role.name} (${u.name})`, roleId: role.id, holders: org.holders(role.id, u.id) });
  }
  for (const u of units) {
    const head = org.headOf(u.name);
    seats.set(`${HEAD}@${u.id}`, { title: `مسئول واحد ${u.name}`, roleId: HEAD_ROLES[0], holders: head ? [head] : [] });
  }
  return seats;
}

export interface UnitPlace {
  kind: UnitKind;
  parentId: string | null;
  /** Only of a deputyship outside the list of units; a listed unit's name is changed with the list. */
  name?: string;
}
export const placeOf = (u: OrgUnit): UnitPlace => ({ kind: u.kind, parentId: u.parentId, ...(u.listed ? {} : { name: u.name }) });

const kindName = (kind: UnitKind) => UNIT_KINDS.find((k) => k.id === kind)!.label;

/** Writes what differs between two states of the organisation; `note` is added to who got or lost a role. Returns how many. */
export async function recordOrg(actor: SessionUser, before: Org, after: Org, note = '') {
  const changes: SettingChange[] = [];
  const [was, now] = [seatsOf(before), seatsOf(after)];
  const moved = [...now].flatMap(([key, seat]) => {
    const old = was.get(key)?.holders ?? [];
    const same = old.length === seat.holders.length && old.every((id) => seat.holders.includes(id));
    return same ? [] : [{ key, seat, old }];
  });
  const ids = [...new Set(moved.flatMap((m) => [...m.old, ...m.seat.holders]))];
  const people = ids.length ? await db.select({ id: employees.id, firstName: employees.firstName, lastName: employees.lastName }).from(employees).where(inArray(employees.id, ids)) : [];
  const names = new Map(people.map((p) => [p.id, fullName(p)]));
  const named = (list: string[]) => list.map((id) => names.get(id) ?? 'همکار حذف‌شده');
  for (const { key, seat, old } of moved) {
    changes.push({ key: `holder.${key}`, before: old, after: seat.holders, title: seat.title, detail: `${listChange(named(old), named(seat.holders))}${note}`, entity: 'org', entityId: seat.roleId });
  }
  for (const unit of after.units.values()) {
    const old = before.units.get(unit.id);
    if (!old || old.listed !== unit.listed) continue;
    const detail = [
      !unit.listed && old.name !== unit.name && `نام قبلی: ${old.name}`,
      old.kind !== unit.kind && `نوع: از ${kindName(old.kind)} به ${kindName(unit.kind)}`,
      old.parentId !== unit.parentId && `زیر نظر: از ${(old.parentId && before.units.get(old.parentId)?.name) ?? 'هیچ واحدی'} به ${(unit.parentId && after.units.get(unit.parentId)?.name) ?? 'هیچ واحدی'}`,
    ].filter(Boolean);
    if (detail.length > 0) changes.push({ key: `unit.${unit.id}`, before: placeOf(old), after: placeOf(unit), title: unitTitle(unit), detail: detail.join('؛ '), entity: 'org', entityId: unit.id });
  }
  await recordChanges(actor, changes);
  return changes.length;
}

/** Gives a seat back to those who held it, through the checks of any other change of holders. */
export async function saveSeat(viewer: SessionUser, key: string, personIds: string[]) {
  const [roleId, unitId = null] = key.split('@');
  const active = personIds.length ? await db.select({ id: employees.id, isActive: employees.isActive }).from(employees).where(inArray(employees.id, personIds)) : [];
  if (personIds.some((id) => !active.some((p) => p.id === id && p.isActive))) throw new HttpError(409, 'یکی از دارندگان پیشین این نقش دیگر در پرتال فعال نیست؛ نقش را از صفحهٔ «نقش‌ها» بدهید.');
  const before = await loadOrg();
  const unit = unitId ? before.units.get(unitId) : undefined;
  if (unitId && !unit) throw new HttpError(409, 'واحد این نقش دیگر در پرتال نیست.');
  await db.transaction(async (tx) => {
    if (roleId === HEAD) await setHead(tx, viewer, unit!.name, personIds[0] ?? null);
    else {
      await lockOrg(tx);
      await setHolders(tx, viewer, await loadOrg(new Date(), tx), roleId, personIds, unitId);
    }
  });
  await recordOrg(viewer, before, await loadOrg());
}

export async function savePlace(viewer: SessionUser, unitId: string, place: UnitPlace) {
  const before = await loadOrg();
  await changeUnit(viewer, unitId, place);
  await recordOrg(viewer, before, await loadOrg());
}

export const orgRoleValue = (r: OrgRole) => ({ name: r.name, description: r.description, desk: r.desk, permissions: r.permissions, single: r.single });
