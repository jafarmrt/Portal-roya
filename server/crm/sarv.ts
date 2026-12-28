import { createHash } from 'crypto';
import type { CrmField, CrmModule } from '../../shared/crm.js';
import { config } from '../config.js';

// The CRM's web service (Sarv, https://app.sarvcrm.com/webservice/). Only its three reading methods are known here,
// so nothing the portal does can change a record.

type Method = 'Login' | 'GetModuleFields' | 'Retrieve';

export class CrmUnavailableError extends Error {}

const TIMEOUT_MS = 30_000;
/** Records asked for at a time, and at most in one reading of a module. */
const PAGE = 200;
const MAX_RECORDS = 10_000;

const settingsOf = () => {
  if (!config.crm) throw new CrmUnavailableError('SARV_API_URL is not set.');
  return config.crm;
};

let token = '';
let signedInAt = 0;
/** A session this young has not run out: a refusal is about the account, and signing in again only uses up sessions. */
const FRESH_MS = 60_000;
export const forgetCrmSession = () => {
  token = '';
};

const hashed = (password: string) => createHash('md5').update(password).digest('hex');
/** What the CRM said, without anything of the sign-in it may have repeated. */
const said = (message: unknown) => {
  const { user, password } = settingsOf();
  return [token, hashed(password), password, user].filter(Boolean).reduce((text, secret) => text.replaceAll(secret, '***'), String(message ?? ''));
};

type Answer = { status: number; message: string; data: unknown };

async function send(method: Method, module: CrmModule | null, body: Record<string, unknown> | null, bearer: string): Promise<Answer> {
  const url = new URL(settingsOf().url);
  url.searchParams.set('method', method);
  if (module) url.searchParams.set('module', module);
  let res: Response;
  let text: string;
  try {
    res = await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers: { Accept: 'application/json', ...(body && { 'Content-Type': 'application/json' }), ...(bearer && { Authorization: `Bearer ${bearer}` }) },
      ...(body && { body: JSON.stringify(body) }),
      // A redirect could carry the sign-in to another place.
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (err) {
    const cause = err instanceof Error && err.cause instanceof Error ? `: ${err.cause.message}` : '';
    throw new CrmUnavailableError(`${err instanceof Error ? err.message : String(err)}${cause}`);
  }
  let json: Partial<Answer> | null = null;
  try {
    json = JSON.parse(text) as Partial<Answer>;
  } catch {
    // Told below: a page instead of an answer.
  }
  if (!json || typeof json !== 'object') throw new CrmUnavailableError(`The CRM did not answer with JSON (HTTP ${res.status}).`);
  // The status is in the answer too; the worse of the two counts.
  return { status: res.ok ? Number(json.status ?? res.status) : res.status, message: said(json.message), data: json.data };
}

const failed = (what: string, a: Answer) => new CrmUnavailableError(`${what}: ${a.message || 'no message'} (${a.status})`);

/** Starts a session of its own; the methods below do it by themselves when there is none. */
export async function crmSignIn() {
  const { utype, user, password } = settingsOf();
  const answer = await send('Login', null, { utype, user_name: user, password: hashed(password), language: 'fa_IR' }, '');
  const got = (answer.data as { token?: unknown } | null)?.token;
  if (answer.status !== 200 || typeof got !== 'string' || !got) throw failed('Login failed', answer);
  token = got;
  signedInAt = Date.now();
}

/** Signs in when there is no session, or once more when the CRM has ended it. */
async function ask(method: Exclude<Method, 'Login'>, module: CrmModule, body: Record<string, unknown> | null): Promise<Answer> {
  const had = token !== '';
  if (!had) await crmSignIn();
  let answer = await send(method, module, body, token);
  if (had && Date.now() - signedInAt > FRESH_MS && [401, 403].includes(answer.status)) {
    token = '';
    await crmSignIn();
    answer = await send(method, module, body, token);
  }
  return answer;
}

/** The fields of a module with the CRM's own labels, for choosing them in the settings. */
export async function crmFields(module: CrmModule): Promise<CrmField[]> {
  const answer = await ask('GetModuleFields', module, null);
  if (answer.status !== 200 || !answer.data || typeof answer.data !== 'object') throw failed(`Fields of ${module}`, answer);
  return Object.entries(answer.data as Record<string, { name?: unknown; label?: unknown; type?: unknown; options?: unknown }>)
    .map(([key, f]) => ({
      name: String(f?.name ?? key),
      label: String(f?.label ?? ''),
      type: String(f?.type ?? ''),
      options: f?.options && typeof f.options === 'object' && !Array.isArray(f.options) ? Object.entries(f.options).filter(([value]) => value !== '').map(([value, label]) => ({ value, label: String(label) })) : [],
    }))
    .filter((f) => FIELD_NAME.test(f.name));
}

/** Whether the account is let in to a module's records. It asks for one with an empty id, so none ever comes. */
export async function crmReadable(module: CrmModule): Promise<void> {
  const answer = await ask('Retrieve', module, { query: `${module.toLowerCase()}.id = ''`, selected_fields: ['id'], select_fields: ['id'], limit: 1, offset: 0 });
  if (![200, 404].includes(answer.status)) throw failed(`Reading ${module}`, answer);
}

/** Names of fields go into the CRM's query as they are, so nothing but a plain name is let through. */
export const FIELD_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The records of a module whose `date` field is between two days (YYYY-MM-DD, both included). */
export async function crmRecords(module: CrmModule, { fields, date, from, to }: { fields: string[]; date: string; from: string; to: string }): Promise<Record<string, unknown>[]> {
  if (![date, ...fields].every((f) => FIELD_NAME.test(f)) || !DAY.test(from) || !DAY.test(to)) throw new CrmUnavailableError('The chosen fields are not plain names.');
  const column = `${module.toLowerCase()}.${date}`;
  const wanted = ['id', ...fields];
  const seen = new Map<string, Record<string, unknown>>();
  let offset = 0;
  while (seen.size < MAX_RECORDS) {
    const answer = await ask('Retrieve', module, {
      query: `${column} >= '${from} 00:00:00' AND ${column} <= '${to} 23:59:59'`,
      order_by: column,
      // The documentation names it one way in the table and the other in the example.
      selected_fields: wanted,
      select_fields: wanted,
      limit: PAGE,
      offset,
    });
    // «No Records» is an error of its own there.
    if (answer.status === 404) break;
    if (answer.status !== 200 || !Array.isArray(answer.data)) throw failed(`Reading ${module}`, answer);
    const before = seen.size;
    for (const r of answer.data as Record<string, unknown>[]) if (r && typeof r === 'object' && r.id) seen.set(String(r.id), r);
    // A server that gives fewer at a time than asked for is asked on until nothing new comes.
    if (seen.size === before) break;
    offset += answer.data.length;
  }
  return [...seen.values()];
}
