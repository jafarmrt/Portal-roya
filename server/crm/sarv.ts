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

// Sarv has two services with the same users. The newer one (…/API.php) takes the session in a header; the older one
// (…/service2/v4_1/rest.php, https://app.sarvcrm.com/webservice/old/) takes it inside the question. An account may be
// let in to one of them only, so the address says which one is meant.
const isOlder = () => new URL(settingsOf().url).pathname.endsWith('/rest.php');
const OLDER_METHOD = { Login: 'login', GetModuleFields: 'get_module_fields', Retrieve: 'get_entry_list' } as const satisfies Record<Method, string>;

/** What the sign-in set besides the session. Sarv runs on several servers, and a cookie names one. */
const cookies = new Map<string, string>();

function newerQuestion(method: Method, module: CrmModule | null, body: Record<string, unknown> | null, bearer: string) {
  const url = new URL(settingsOf().url);
  url.searchParams.set('method', method);
  if (module) url.searchParams.set('module', module);
  return {
    url,
    init: {
      method: body ? 'POST' : 'GET',
      headers: { ...(body && { 'Content-Type': 'application/json' }), ...(bearer && { Authorization: `Bearer ${bearer}` }) } as Record<string, string>,
      ...(body && { body: JSON.stringify(body) }),
    },
  };
}

/** Always a POST of four form fields; the question itself is JSON in `rest_data`, and the company is in the address. */
function olderQuestion(method: Method, module: CrmModule | null, body: Record<string, unknown> | null, session: string) {
  const url = new URL(settingsOf().url);
  url.searchParams.set('utype', settingsOf().utype);
  const about = { session, module_name: module };
  const data = {
    Login: () => ({ user_auth: { user_name: body?.user_name, password: body?.password }, name_value_list: { language: { name: 'language', value: body?.language } }, meta_data: false }),
    GetModuleFields: () => ({ ...about, fields: [] }),
    Retrieve: () => ({
      ...about,
      query: body?.query,
      order_by: body?.order_by ?? '',
      offset: body?.offset,
      select_fields: body?.select_fields,
      link_name_to_fields_array: [],
      max_results: body?.limit,
      deleted: 0,
      favorites: false,
      meta_data: false,
    }),
  }[method]();
  const form = new URLSearchParams({ method: OLDER_METHOD[method], input_type: 'JSON', response_type: 'JSON', rest_data: JSON.stringify(data) });
  return { url, init: { method: 'POST', headers: {} as Record<string, string>, body: form } };
}

/** The numbers its documentation gives to refusals, with the statuses beside them. A refusal does not always hold a status. */
const OLDER_REFUSALS: Record<number, number> = { 10: 401, 11: 401, 12: 401, 40: 403, 51: 404, 60: 401, 70: 401, 1008: 401, 1009: 401 };

/** Puts an answer of the older service in the form of the newer one, so that nothing below has to know the difference. */
function olderAnswer(res: Response, method: Method, json: Record<string, unknown>): Answer {
  const told = res.ok ? Number(json.server_response_status ?? res.status) : res.status;
  const number = Number(json.number ?? 0);
  // A number is a refusal, also where the status beside it is missing or says that all is well.
  const status = told === 200 && number > 0 ? (OLDER_REFUSALS[number] ?? 400) : told;
  const message = said([json.name, json.description].filter((part) => typeof part === 'string' && part).join(': '));
  const data = { Login: { token: json.id }, GetModuleFields: json.module_fields, Retrieve: Array.isArray(json.entry_list) ? json.entry_list.map(plainRecord) : json.entry_list }[method];
  return { status, message, data };
}

/** A record comes flat, or with each field as {name, value} under `name_value_list`. */
function plainRecord(entry: Record<string, unknown>): Record<string, unknown> {
  const list = entry.name_value_list;
  if (!list || typeof list !== 'object') return entry;
  return { id: entry.id, ...Object.fromEntries(Object.entries(list).map(([name, field]) => [name, field && typeof field === 'object' && 'value' in field ? (field as { value: unknown }).value : field])) };
}

async function send(method: Method, module: CrmModule | null, body: Record<string, unknown> | null, session: string): Promise<Answer> {
  const older = isOlder();
  if (method === 'Login') cookies.clear();
  const { url, init } = (older ? olderQuestion : newerQuestion)(method, module, body, session);
  let res: Response;
  let text: string;
  try {
    res = await fetch(url, {
      ...init,
      headers: { Accept: 'application/json', ...init.headers, ...(cookies.size > 0 && { Cookie: [...cookies].map((pair) => pair.join('=')).join('; ') }) },
      // A redirect could carry the sign-in to another place.
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    for (const line of res.headers.getSetCookie()) {
      const [, name, value] = /^\s*([^=;\s]+)=([^;]*)/.exec(line) ?? [];
      if (!name || value === undefined) continue;
      // A cookie is taken back by one that has already run out.
      const until = /;\s*expires=([^;]+)/i.exec(line)?.[1];
      if (/;\s*max-age=(0|-\d+)\s*(;|$)/i.test(line) || (until && Date.parse(until) < Date.now())) cookies.delete(name);
      else cookies.set(name, value);
    }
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
  if (older) return olderAnswer(res, method, json as Record<string, unknown>);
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

/** The stored values of a list field with their labels. The older service gives {name: stored, value: label} for each. */
function optionsOf(options: unknown): CrmField['options'] {
  if (!options || typeof options !== 'object') return [];
  return Object.entries(options)
    .map(([key, option]: [string, unknown]) => {
      if (!option || typeof option !== 'object') return { value: Array.isArray(options) ? String(option ?? '') : key, label: String(option ?? '') };
      const { name, value } = option as { name?: unknown; value?: unknown };
      const stored = String(name ?? key);
      return { value: stored, label: String(value || stored) };
    })
    .filter((o) => o.value !== '');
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
      options: optionsOf(f?.options),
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
