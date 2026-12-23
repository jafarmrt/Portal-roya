import { CRM_MODULES, type CrmModule } from '../../shared/crm.js';
import { config } from '../config.js';
import { crmFields } from './sarv.js';

/** Signs in and lists the fields of each kind of record, for `crm-test`. No record is read, so nobody is named. */
export async function describeCrm() {
  const modules: Partial<Record<CrmModule, unknown>> = {};
  for (const module of CRM_MODULES) {
    try {
      modules[module] = (await crmFields(module)).map((f) => ({ name: f.name, label: f.label, type: f.type, ...(f.options.length > 0 && f.options.length <= 30 && { options: Object.fromEntries(f.options.map((o) => [o.value, o.label])) }) }));
    } catch (err) {
      // A user who may not see one module is worth knowing, not a reason to stop.
      modules[module] = `Error: ${err instanceof Error ? err.message : err}`;
    }
  }
  if (Object.values(modules).every((m) => typeof m === 'string')) throw new Error(String(modules.Tasks));
  return { address: config.crm?.url, modules };
}
