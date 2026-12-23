import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { gunzipSync, gzipSync } from 'zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { config } from '../server/config';
import { pool } from '../server/db/index';
import { backupDatabase } from '../server/maintenance';
import { copyOffsite, offsiteDue, type OffsiteOptions, offsiteProblem, offsiteStatus, testRestore } from '../server/offsite';
import { createEmployee, resetDatabase, setupAdmin } from './helpers';

const DAY = 86_400_000;

// `rclone` with the few commands the portal uses, on a local folder («box:x» is $FAKE_RCLONE/x).
const FAKE_RCLONE = `#!/bin/sh
at() { echo "$FAKE_RCLONE/\${1#box:}"; }
case "$1" in
  lsf) ls "$(at "$3")";;
  rcat) cat > "$(at "$2")";;
  cat) cat "$(at "$2")";;
  moveto) mv "$(at "$2")" "$(at "$3")";;
  lsjson) printf '[{"Size":%s}]' "$(wc -c < "$(at "$2")")";;
  deletefile) rm "$(at "$2")";;
  *) echo "unknown $1" >&2; exit 1;;
esac
`;

describe('the encrypted copy outside the server', () => {
  let tmp: string;
  let from: { backupDir: string; uploadDir: string; privateDir: string };
  let options: OffsiteOptions;
  const at = new Date(2026, 9, 27, 2, 30);
  const scratch = `${new URL(config.databaseUrl).pathname.slice(1)}_restore_test`;
  const copies = () => fs.readdir(options.to).then((l) => l.sort());

  beforeAll(async () => {
    await resetDatabase();
    const admin = await setupAdmin();
    await createEmployee(admin, { username: 'off.site' });
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'portal-offsite-'));
    from = { backupDir: path.join(tmp, 'backups'), uploadDir: path.join(tmp, 'uploads'), privateDir: path.join(tmp, 'private') };
    options = { to: path.join(tmp, 'elsewhere'), key: 'a long enough secret key', keepDb: 2, keepFiles: 1, testDays: 30, allowSameDisk: true };
    for (const dir of [from.uploadDir, from.privateDir, options.to]) await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(from.uploadDir, 'logo.png'), 'picture of the logo');
    await fs.writeFile(path.join(from.privateDir, 'resume.pdf'), 'someone’s resume');
  });
  afterAll(async () => {
    await fs.rm(tmp, { recursive: true, force: true });
    await pool.end();
  });

  it('says what is wrong with the settings', () => {
    expect(offsiteProblem({ ...options, to: '', key: '' })).toBeNull();
    expect(offsiteProblem(options)).toBeNull();
    expect(offsiteProblem({ ...options, key: 'short' })).toContain('OFFSITE_BACKUP_KEY');
    expect(offsiteProblem({ ...options, to: 'backups' })).toContain('OFFSITE_BACKUP_TO');
    expect(offsiteProblem({ ...options, keepDb: Number('x') })).not.toBeNull();
  });

  it('refuses a folder that is missing or on the portal’s own disk', async () => {
    const dump = await backupDatabase(from.backupDir, at);
    await expect(copyOffsite(dump, at, { ...options, to: path.join(tmp, 'not-mounted') }, from)).rejects.toThrow('پیدا نشد');
    await expect(copyOffsite(dump, at, { ...options, allowSameDisk: false }, from)).rejects.toThrow('روی همان دیسک پرتال است');
    expect((await offsiteStatus(options, from.backupDir)).lastError?.message).toContain('روی همان دیسک');
    expect(await offsiteDue(at, options, from.backupDir)).toMatchObject({ copy: true });
  });

  it('copies the database and the files encrypted, and keeps the number asked for', async () => {
    const dump = await backupDatabase(from.backupDir, at);
    await fs.writeFile(path.join(options.to, 'portal-db-2026-10-20.sql.gz.gpg.partial'), 'half');
    await fs.writeFile(path.join(options.to, 'someone-elses.zip'), 'x');
    for (const day of ['24', '25']) for (const kind of ['db', 'files']) await fs.writeFile(path.join(options.to, `portal-${kind}-2026-10-${day}.${kind === 'db' ? 'sql' : 'tar'}.gz.gpg`), 'old');
    const done = await copyOffsite(dump, at, options, from);
    expect(done.dbBytes).toBeGreaterThan(1000);
    expect(await copies()).toEqual(['portal-db-2026-10-25.sql.gz.gpg', 'portal-db-2026-10-27.sql.gz.gpg', 'portal-files-2026-10-27.tar.gz.gpg', 'someone-elses.zip']);
    // Neither gzip nor readable: encrypted before it left.
    const copy = await fs.readFile(path.join(options.to, 'portal-db-2026-10-27.sql.gz.gpg'));
    expect(copy.subarray(0, 2).equals(Buffer.from([0x1f, 0x8b]))).toBe(false);
    const status = await offsiteStatus(options, from.backupDir);
    expect(status).toMatchObject({ configured: true, running: null, lastError: null, lastCopy: { at: at.toISOString() } });
    expect(JSON.stringify(status)).not.toContain(options.key);
    expect(await offsiteDue(at, options, from.backupDir)).toEqual({ copy: false, test: true });
    expect(await offsiteDue(new Date(at.getTime() + DAY), options, from.backupDir)).toMatchObject({ copy: true });
  });

  it('restores the copy into a scratch database and cleans up after itself', async () => {
    const { rows: before } = await pool.query('select count(*)::int as n from employees');
    const result = await testRestore(at, options, from.backupDir);
    expect(result).toMatchObject({ ok: true });
    expect(result.message).toContain('نسخهٔ ۱۴۰۵/۰۸/۰۵: ');
    expect(result.message).toContain('۲ همکار و ۴ فایل و پوشه');
    expect((await pool.query('select 1 from pg_database where datname = $1', [scratch])).rowCount).toBe(0);
    expect((await pool.query('select count(*)::int as n from employees')).rows).toEqual(before);
    const later = (days: number) => offsiteDue(new Date(at.getTime() + days * DAY), options, from.backupDir);
    expect((await later(29)).test).toBe(false);
    expect((await later(30)).test).toBe(true);
  });

  it('restores a dump made by a newer pg_dump than the server', async () => {
    const dump = 'newer.sql.gz';
    const plain = gunzipSync(await fs.readFile(path.join(from.backupDir, await backupDatabase(from.backupDir, at)))).toString();
    const newer = plain.includes('transaction_timeout') ? plain : plain.replace('SET lock_timeout = 0;', 'SET lock_timeout = 0;\nSET transaction_timeout = 0;');
    expect(newer).toContain('SET transaction_timeout = 0;');
    await fs.writeFile(path.join(from.backupDir, dump), gzipSync(newer));
    await copyOffsite(dump, at, options, from);
    expect(await testRestore(at, options, from.backupDir)).toMatchObject({ ok: true });
  });

  it('fails the test with another key or a damaged copy, and tries again the next day', async () => {
    await expect(testRestore(at, { ...options, key: 'a different secret key!!' }, from.backupDir)).rejects.toThrow('با کلید فعلی باز نشد');
    const file = path.join(options.to, 'portal-db-2026-10-27.sql.gz.gpg');
    const whole = await fs.readFile(file);
    await fs.writeFile(file, whole.subarray(0, whole.length - 500));
    await expect(testRestore(at, options, from.backupDir)).rejects.toThrow();
    await fs.writeFile(file, whole);
    expect((await offsiteStatus(options, from.backupDir)).lastTest).toMatchObject({ ok: false });
    expect((await offsiteDue(at, options, from.backupDir)).test).toBe(false);
    expect((await offsiteDue(new Date(at.getTime() + DAY), options, from.backupDir)).test).toBe(true);
    expect((await pool.query('select 1 from pg_database where datname = $1', [scratch])).rowCount).toBe(0);
  });

  it('works the same through rclone', async () => {
    const bin = path.join(tmp, 'bin');
    await fs.mkdir(bin);
    await fs.mkdir(path.join(tmp, 'cloud'));
    await fs.writeFile(path.join(bin, 'rclone'), FAKE_RCLONE, { mode: 0o755 });
    const saved = process.env.PATH;
    process.env.PATH = `${bin}:${saved}`;
    process.env.FAKE_RCLONE = path.join(tmp, 'cloud');
    try {
      const remote = { ...options, to: 'rclone:box:' };
      const dump = await backupDatabase(from.backupDir, at);
      await copyOffsite(dump, at, remote, from);
      expect((await fs.readdir(path.join(tmp, 'cloud'))).sort()).toEqual(['portal-db-2026-10-27.sql.gz.gpg', 'portal-files-2026-10-27.tar.gz.gpg']);
      expect(await testRestore(at, remote, from.backupDir)).toMatchObject({ ok: true });
      expect((await offsiteStatus(remote, from.backupDir)).place).toBe('box:');
    } finally {
      process.env.PATH = saved;
      delete process.env.FAKE_RCLONE;
    }
  });

  it('answers on the server page', async () => {
    const { default: request } = await import('supertest');
    const { app } = await import('./helpers');
    await request(app).post('/api/settings/server-status/offsite').send({ what: 'copy' }).expect(401);
  });
});
