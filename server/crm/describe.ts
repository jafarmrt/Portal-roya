import { CRM_MODULES, type CrmField, type CrmModule } from '../../shared/crm.js';
import { config } from '../config.js';
import { crmFields, crmReadable, crmSignIn } from './sarv.js';

const reason = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * Signs in and tells, for `crm-test`, which kinds of record this account may read, and the fields of each. No
 * record is read, so nobody is named. `ok` is false when it may read none of them.
 */
export async function describeCrm() {
  // Once and first: a wrong password tried again for every module could lock the account.
  await crmSignIn();
  const access: Partial<Record<CrmModule, { fields: string; records: string }>> = {};
  const modules: Partial<Record<CrmModule, unknown>> = {};
  for (const module of CRM_MODULES) {
    // A module the account may not see is worth knowing, not a reason to stop.
    const [fields, records] = [await crmFields(module).catch(reason), await crmReadable(module).then(() => 'OK', reason)];
    access[module] = { fields: typeof fields === 'string' ? fields : `OK (${fields.length})`, records };
    if (typeof fields !== 'string') modules[module] = fields.map(describeField);
  }
  const ok = Object.values(access).some((a) => a.records === 'OK');
  return { ok, address: config.crm?.url, access, modules };
}

const describeField = (f: CrmField) => ({ name: f.name, label: f.label, type: f.type, ...(f.options.length > 0 && f.options.length <= 30 && { options: Object.fromEntries(f.options.map((o) => [o.value, o.label])) }) });
