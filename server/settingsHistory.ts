import { AsyncLocalStorage } from 'async_hooks';
import { inArray } from 'drizzle-orm';
import type { AuditEntity } from '../shared/audit.js';
import { CRM_MODULE_LABELS, CRM_MODULES, type CrmSettings } from '../shared/crm.js';
import { toPersianDigits } from '../shared/jalali.js';
import { sameSetting, settingField, type SettingsScopeId, settingText } from '../shared/settingsCentre.js';
import { fromTo } from './audit.js';
import type { SessionUser } from './auth.js';
import { db } from './db/index.js';
import { auditLog, employees } from './db/schema.js';
import { fullName } from './serializers.js';

// Every change of a setting goes into the change history with its key and its value before and after, so
// «سابقهٔ تغییرها» can say what it was and put it back.

/** Set while an entry is being taken back, so the entry written for it points at the one it undid. */
const undoing = new AsyncLocalStorage<number>();
export const whileUndoing = <T>(entryId: number, fn: () => Promise<T>) => undoing.run(entryId, fn);

/** «اضافه: … ؛ حذف: …» for a list of names; «ترتیب» when only the order changed. */
export function listChange(was: readonly string[], now: readonly string[]) {
  const added = now.filter((n) => !was.includes(n));
  const removed = was.filter((n) => !now.includes(n));
  return [added.length ? `اضافه: ${added.join('، ')}` : '', removed.length ? `حذف: ${removed.join('، ')}` : ''].filter(Boolean).join('؛ ') || 'ترتیب';
}

const isNames = (value: unknown): value is string[] => Array.isArray(value) && value.every((v) => typeof v === 'string');

/** The ids of colleagues a value mentions, for their names in the wording. */
function idsIn(key: string, value: unknown): string[] {
  const field = settingField(key);
  if (field?.kind === 'people') return value as string[];
  if (key === 'crm.links') return Object.values(value as Record<string, string>);
  if (key === 'sales.managers') return Object.values(value as Record<string, string[]>).flat();
  return [];
}

/** What changed, in words. */
function wording(key: string, was: unknown, now: unknown, nameOf: (id: string) => string): string {
  if (key === 'recruitment.onboardingTemplate') return listChange((was as { title: string }[]).map((t) => t.title), (now as { title: string }[]).map((t) => t.title)).replace(/^ترتیب$/, 'ویرایش آیتم‌ها');
  if (key === 'sales.managers') {
    const lists = [was, now] as Record<string, string[]>[];
    return [...new Set(lists.flatMap(Object.keys))]
      .filter((unit) => !sameSetting(lists[0][unit] ?? [], lists[1][unit] ?? []))
      .map((unit) => `واحد ${unit}: ${listChange((lists[0][unit] ?? []).map(nameOf), (lists[1][unit] ?? []).map(nameOf))}`)
      .join('؛ ');
  }
  if (key === 'crm.links') return listChange(Object.values(was as Record<string, string>).map(nameOf), Object.values(now as Record<string, string>).map(nameOf)).replace(/^ترتیب$/, 'جابه‌جایی کاربرهای CRM');
  if (key === 'crm.sources') {
    const names = CRM_MODULES.filter((m) => !sameSetting((was as CrmSettings['sources'])[m], (now as CrmSettings['sources'])[m])).map((m) => CRM_MODULE_LABELS[m].many);
    return `فیلدهای ${names.join('، ')}`;
  }
  const field = settingField(key);
  if (!field) return '';
  if (field.kind === 'people') return listChange((was as string[]).map(nameOf), (now as string[]).map(nameOf));
  if ((field.kind === 'lines' || field.kind === 'custom') && isNames(was) && isNames(now)) return listChange(was, now);
  return fromTo(settingText(field, was, nameOf), settingText(field, now, nameOf));
}

export interface SettingChange {
  /** The whole key, e.g. «hr.maxPerMonth». */
  key: string;
  before: unknown;
  after: unknown;
  /** What the history calls it, and the change in words, where the setting's own label and the usual wording do not do. */
  title?: string;
  detail?: string;
  entity?: AuditEntity;
  entityId?: string;
}

/** Writes the changes; like audit(), a failure is logged and never undoes the change itself. */
export async function recordChanges(actor: SessionUser, changes: SettingChange[]) {
  const real = changes.filter((c) => !sameSetting(c.before, c.after));
  if (real.length === 0) return;
  try {
    const ids = [...new Set(real.flatMap((c) => [...idsIn(c.key, c.before), ...idsIn(c.key, c.after)]))];
    const people = ids.length ? await db.select({ id: employees.id, firstName: employees.firstName, lastName: employees.lastName }).from(employees).where(inArray(employees.id, ids)) : [];
    const names = new Map(people.map((p) => [p.id, fullName(p)]));
    const nameOf = (id: string) => names.get(id) ?? 'همکار حذف‌شده';
    const undoOf = undoing.getStore() ?? null;
    await db.insert(auditLog).values(
      real.map((c) => ({
        actorId: actor.id,
        actorName: fullName(actor),
        action: 'update' as const,
        entity: c.entity ?? ('settings' as const),
        entityId: c.entityId ?? null,
        title: (c.title ?? settingField(c.key)?.label ?? c.key).slice(0, 300),
        detail: toPersianDigits(c.detail ?? wording(c.key, c.before, c.after, nameOf)).slice(0, 1000),
        settingKey: c.key,
        before: { value: c.before },
        after: { value: c.after },
        undoOf,
      })),
    );
  } catch (err) {
    console.error('Audit log error:', err);
  }
}

/** Records every setting of a scope that differs between two states of it. */
export const recordScope = <T extends object>(actor: SessionUser, scope: SettingsScopeId, before: T, after: T) =>
  recordChanges(actor, (Object.keys(after) as (keyof T & string)[]).filter((k) => settingField(`${scope}.${k}`)).map((k) => ({ key: `${scope}.${k}`, before: before[k], after: after[k] })));

