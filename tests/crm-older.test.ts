import { createHash } from 'crypto';
import { createServer, type Server } from 'http';
import type { AddressInfo } from 'net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { config } from '../server/config';
import { crmFields, crmReadable, crmRecords, forgetCrmSession } from '../server/crm/sarv';

// Sarv's older web service, answering as https://app.sarvcrm.com/webservice/old/ describes it.
const PASSWORD = 'crm-secret-1';
const TASKS = Array.from({ length: 450 }, (_, i) => ({ id: `t${i}`, name: `کار ${i}`, date_due: '2026-12-15T09:30:00+03:30' }));
const crm = {
  server: null as Server | null,
  calls: [] as { http: string; address: string; method: string; data: Record<string, unknown> }[],
  /** Each field as {name, value}, as it comes with `meta_data`. */
  named: false,
};
const WEEKS = { fields: ['name', 'date_due'], date: 'date_due', from: '2026-12-01', to: '2026-12-20' };

beforeAll(async () => {
  crm.server = createServer((req, res) => {
    void (async () => {
      let text = '';
      for await (const part of req) text += part;
      const form = new URLSearchParams(text);
      const [method, data] = [form.get('method') ?? '', JSON.parse(form.get('rest_data') ?? '{}') as Record<string, unknown>];
      crm.calls.push({ http: req.method!, address: req.url!, method, data });
      // Refusals come with HTTP 200, and not all of them with a status inside.
      const say = (answer: unknown, headers = {}) => void res.writeHead(200, headers).end(JSON.stringify(answer));
      if (method === 'login') {
        const { password } = data.user_auth as { password: string };
        return password === createHash('md5').update(PASSWORD).digest('hex')
          ? say({ server_response_status: 200, id: 's1' }, { 'Set-Cookie': ['old=1; path=/', 'appNode=3; path=/; HttpOnly', 'old=deleted; expires=Thu, 01-Jan-1970 00:00:01 GMT; path=/'] })
          : say({ name: 'Invalid Login', number: 10, description: `Login attempt failed for ${password}` });
      }
      if (data.session !== 's1' || req.headers.cookie !== 'appNode=3') return say({ name: 'Invalid Session ID', number: 11, description: '' });
      if (data.module_name === 'Calls') return say({ server_response_status: 403, name: 'Access Denied', number: 40, description: '' });
      if (data.module_name === 'Meetings') return say({ server_response_status: 200, name: 'Access Denied', number: 40, description: '' });
      if (method === 'get_module_fields') return say({ server_response_status: 200, module_fields: { status: { name: 'status', type: 'enum', label: 'وضعیت', options: { '': { name: '', value: '' }, Completed: { name: 'Completed', value: 'انجام شد' }, Cancel: { name: 'Cancel', value: '' } } } } });
      if (String(data.query).endsWith("id = ''")) return say({ server_response_status: 200, result_count: 0, entry_list: [] });
      const [offset, most] = [Number(data.offset), Math.min(Number(data.max_results), 150)];
      const entries = TASKS.slice(offset, offset + most).map((t) => (crm.named ? { id: t.id, module_name: 'Tasks', name_value_list: Object.fromEntries(Object.entries(t).map(([name, value]) => [name, { name, value }])) } : t));
      return say({ server_response_status: 200, result_count: entries.length, entry_list: entries });
    })();
  });
  await new Promise<void>((done) => crm.server!.listen(0, '127.0.0.1', done));
});
beforeEach(() => {
  Object.assign(crm, { calls: [], named: false });
  forgetCrmSession();
  config.crm = { url: `http://127.0.0.1:${(crm.server!.address() as AddressInfo).port}/service2/v4_1/rest.php`, utype: 'company', user: 'portal-user', password: PASSWORD };
});
afterAll(async () => {
  config.crm = null;
  await new Promise((done) => crm.server!.close(done));
});

describe('the older web service', () => {
  it('signs in once, keeps the cookie, and only ever reads', async () => {
    expect(await crmFields('Tasks')).toEqual([{ name: 'status', label: 'وضعیت', type: 'enum', options: [{ value: 'Completed', label: 'انجام شد' }, { value: 'Cancel', label: 'Cancel' }] }]);
    await crmReadable('Tasks');
    expect(crm.calls.map((c) => c.method)).toEqual(['login', 'get_module_fields', 'get_entry_list']);
    expect(crm.calls.every((c) => c.http === 'POST' && c.address === '/service2/v4_1/rest.php?utype=company')).toBe(true);
    expect(JSON.stringify(crm.calls)).not.toContain(PASSWORD);
  });

  it.each([false, true])('reads all pages of records (fields named: %s)', async (named) => {
    crm.named = named;
    const records = await crmRecords('Tasks', WEEKS);
    expect(records).toHaveLength(450);
    expect(records[449]).toEqual(TASKS[449]);
    expect(crm.calls[1].data).toMatchObject({ module_name: 'Tasks', select_fields: ['id', 'name', 'date_due'], max_results: 200, query: "tasks.date_due >= '2026-12-01 00:00:00' AND tasks.date_due <= '2026-12-20 23:59:59'" });
  });

  it('tells a closed module and a wrong password apart, tries each once, and repeats no secret', async () => {
    await expect(crmRecords('Calls', WEEKS)).rejects.toThrow('Reading Calls: Access Denied (403)');
    await expect(crmReadable('Meetings')).rejects.toThrow('Reading Meetings: Access Denied (403)');
    config.crm!.password = 'wrong';
    forgetCrmSession();
    crm.calls = [];
    await expect(crmFields('Tasks')).rejects.toThrow('Login failed: Invalid Login: Login attempt failed for *** (401)');
    expect(crm.calls).toHaveLength(1);
  });
});
