import { spawn } from 'child_process';
import { createReadStream, createWriteStream } from 'fs';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { PassThrough, type Readable, Transform, type Writable } from 'stream';
import { pipeline } from 'stream/promises';
import { createGunzip } from 'zlib';
import pg from 'pg';
import { toJalali, toPersianDigits } from '../shared/jalali.js';
import type { OffsiteStatus } from '../shared/offsite.js';
import { config } from './config.js';
import { pool } from './db/index.js';

// A copy of the backups outside the server, encrypted before it leaves: a failed disk, a stolen server or
// ransomware takes the portal and the backups next to it together. The files are plain GnuPG ones, so they
// open anywhere with the key, without the portal. Once a month the newest copy is fetched back and restored
// into a scratch database: a backup nobody has ever restored is only a hope.

export interface OffsiteOptions {
  /** A folder on another machine (a mounted share), or «rclone:remote:path». Empty for none. */
  to: string;
  key: string;
  keepDb: number;
  keepFiles: number;
  testDays: number;
  /** Only for tests: a folder on the portal's own disk is refused otherwise. */
  allowSameDisk?: boolean;
}

export const OFFSITE_KEY_MIN = 20;
const DB_FILE = /^portal-db-\d{4}-\d{2}-\d{2}\.sql\.gz\.gpg$/;
const FILES_FILE = /^portal-files-\d{4}-\d{2}-\d{2}\.tar\.gz\.gpg$/;
const PARTIAL = /^portal-(db|files)-.*\.partial$/;
const RCLONE = 'rclone:';
const TEST_SUFFIX = '_restore_test';

// ——— Programs and streams ———

interface Program {
  stdin: Writable;
  stdout: Readable;
  done: Promise<void>;
}

/** Starts a program; `secret` is handed over on descriptor 3, so it never shows in the process list. */
function start(command: string, args: string[], { secret, okCodes = [0] }: { secret?: string; okCodes?: number[] } = {}): Program {
  const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe', ...(secret === undefined ? [] : ['pipe' as const])] });
  let stderr = '';
  child.stderr!.on('data', (d) => (stderr = (stderr + d).slice(-2000)));
  if (secret !== undefined) {
    const channel = child.stdio[3] as Writable;
    channel.on('error', () => undefined);
    channel.end(secret);
  }
  const done = new Promise<void>((resolve, reject) => {
    child.on('error', (err: NodeJS.ErrnoException) => reject(new Error(err.code === 'ENOENT' ? `برنامهٔ ${command} روی سرور نصب نیست.` : err.message)));
    child.on('close', (code) => (okCodes.includes(code ?? -1) ? resolve() : reject(new Error(stderr.trim() || `${command} با خطا تمام شد (کد ${code}).`))));
  });
  return { stdin: child.stdin!, stdout: child.stdout!, done };
}

/** Waits for all of it. The program that failed first is the cause; the others fail for want of its data. */
async function finish(programs: Promise<void>[], pipes: Promise<void>[]) {
  const causes: unknown[] = [];
  const results = await Promise.allSettled([
    ...programs.map((p) => p.catch((err) => {
      causes.push(err);
      throw err;
    })),
    ...pipes,
  ]);
  const failed = results.find((r) => r.status === 'rejected');
  if (failed) throw causes[0] ?? failed.reason;
}

const discard = (stream: Readable) => void stream.resume();

async function output(command: string, args: string[]) {
  const program = start(command, args);
  program.stdin.end();
  let text = '';
  program.stdout.on('data', (d) => (text += d));
  await program.done;
  return text;
}

// ——— Where the copies are kept ———

interface Store {
  list: () => Promise<string[]>;
  /** Writes under a temporary name; it gets its own only once `commit` is called. */
  write: (name: string) => { sink: Writable; done: Promise<void>; commit: () => Promise<number> };
  read: (name: string) => { source: Readable; done: Promise<void> };
  remove: (name: string) => Promise<void>;
}

async function folderStore(dir: string, backupDir: string, allowSameDisk: boolean): Promise<Store> {
  const stat = await fs.stat(dir).catch(() => null);
  if (!stat?.isDirectory()) throw new Error(`پوشهٔ پشتیبان بیرونی (${dir}) پیدا نشد؛ شاید اتصال پوشهٔ شبکه قطع است.`);
  // An unmounted share leaves its empty folder behind, and the copy would quietly land on the portal's own disk.
  await fs.mkdir(backupDir, { recursive: true });
  if (!allowSameDisk && stat.dev === (await fs.stat(backupDir)).dev) {
    throw new Error(`پوشهٔ پشتیبان بیرونی (${dir}) روی همان دیسک پرتال است؛ شاید اتصال پوشهٔ شبکه قطع است.`);
  }
  return {
    list: () => fs.readdir(dir),
    write: (name) => ({
      sink: createWriteStream(path.join(dir, `${name}.partial`), { mode: 0o600 }),
      done: Promise.resolve(),
      commit: async () => {
        await fs.rename(path.join(dir, `${name}.partial`), path.join(dir, name));
        return (await fs.stat(path.join(dir, name))).size;
      },
    }),
    read: (name) => ({ source: createReadStream(path.join(dir, name)), done: Promise.resolve() }),
    remove: (name) => fs.unlink(path.join(dir, name)),
  };
}

function rcloneStore(remote: string): Store {
  const at = (name: string) => (remote.endsWith(':') || remote.endsWith('/') ? `${remote}${name}` : `${remote}/${name}`);
  return {
    list: async () => (await output('rclone', ['lsf', '--files-only', remote])).split('\n').filter(Boolean),
    write: (name) => {
      const program = start('rclone', ['rcat', at(`${name}.partial`)]);
      discard(program.stdout);
      return {
        sink: program.stdin,
        done: program.done,
        commit: async () => {
          await output('rclone', ['moveto', at(`${name}.partial`), at(name)]);
          return Number((JSON.parse(await output('rclone', ['lsjson', at(name)])) as { Size: number }[])[0]?.Size ?? 0);
        },
      };
    },
    read: (name) => {
      const program = start('rclone', ['cat', at(name)]);
      program.stdin.end();
      return { source: program.stdout, done: program.done };
    },
    remove: async (name) => void (await output('rclone', ['deletefile', at(name)])),
  };
}

const openStore = async (o: OffsiteOptions, backupDir: string) => (o.to.startsWith(RCLONE) ? rcloneStore(o.to.slice(RCLONE.length)) : folderStore(o.to, backupDir, Boolean(o.allowSameDisk)));

// ——— Encryption ———

/** Runs with a throwaway GnuPG home, so nothing of the key stays on the server's disk. */
async function withGpg<T>(key: string, fn: (gpg: (args: string[]) => Program) => Promise<T>): Promise<T> {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'portal-gpg-'));
  try {
    return await fn((args) =>
      start('gpg', ['--homedir', home, '--batch', '--quiet', '--no-tty', '--no-symkey-cache', '--pinentry-mode', 'loopback', '--passphrase-fd', '3', ...args], { secret: key }),
    );
  } finally {
    await output('gpgconf', ['--homedir', home, '--kill', 'all']).catch(() => undefined);
    await fs.rm(home, { recursive: true, force: true });
  }
}
const ENCRYPT = ['--symmetric', '--cipher-algo', 'AES256', '--s2k-digest-algo', 'SHA512', '--s2k-count', '65011712', '--compress-algo', 'none', '--output', '-'];

/** Encrypts a stream into the store and returns the size of what was written. */
function put(store: Store, key: string, name: string, source: Readable, sourceDone: Promise<void> = Promise.resolve()) {
  return withGpg(key, async (gpg) => {
    const enc = gpg(ENCRYPT);
    const target = store.write(name);
    await finish([sourceDone, enc.done, target.done], [pipeline(source, enc.stdin), pipeline(enc.stdout, target.sink)]);
    return target.commit();
  });
}

/** Fetches a copy and decrypts it into `into`; a wrong key or a damaged file fails. */
function take(store: Store, key: string, name: string, into: Writable[], programs: Promise<void>[]) {
  return withGpg(key, async (gpg) => {
    const dec = gpg(['--decrypt']);
    const copy = store.read(name);
    const opened = dec.done.catch((err: Error) => {
      throw /decrypt|session key/i.test(err.message) ? new Error(`${name} با کلید فعلی باز نشد؛ یا OFFSITE_BACKUP_KEY عوض شده یا فایل خراب است.`, { cause: err }) : err;
    });
    await finish([copy.done, opened, ...programs], [pipeline(copy.source, dec.stdin), pipeline([dec.stdout, ...into] as [Readable, ...Transform[], Writable])]);
  });
}

// ——— Settings and state ———

/** Why these settings cannot be used, or null. */
export function offsiteProblem(o: OffsiteOptions): string | null {
  if (!o.to) return null;
  if (!o.to.startsWith(RCLONE) && !path.isAbsolute(o.to)) return 'OFFSITE_BACKUP_TO باید مسیر کامل یک پوشه یا rclone:نام:مسیر باشد.';
  if (o.key.length < OFFSITE_KEY_MIN) return `OFFSITE_BACKUP_KEY باید حداقل ${toPersianDigits(OFFSITE_KEY_MIN)} نویسه باشد.`;
  if (![o.keepDb, o.keepFiles, o.testDays].every((n) => Number.isInteger(n) && n >= 1)) return 'تعداد نسخه‌ها و فاصلهٔ آزمون پشتیبان بیرونی باید عدد صحیح و حداقل ۱ باشد.';
  return null;
}
const usable = (o: OffsiteOptions) => Boolean(o.to) && !offsiteProblem(o);

type Stored = Pick<OffsiteStatus, 'lastCopy' | 'lastError' | 'lastTest'>;
const stateFile = (backupDir: string) => path.join(backupDir, 'offsite-status.json');

/** Kept in a file next to the backups, so a restart does not forget when the last copy was made. */
async function readState(backupDir: string): Promise<Stored> {
  const empty: Stored = { lastCopy: null, lastError: null, lastTest: null };
  try {
    return { ...empty, ...(JSON.parse(await fs.readFile(stateFile(backupDir), 'utf8')) as Partial<Stored>) };
  } catch {
    return empty;
  }
}
async function saveState(backupDir: string, changes: Partial<Stored>) {
  await fs.mkdir(backupDir, { recursive: true });
  await fs.writeFile(stateFile(backupDir), JSON.stringify({ ...(await readState(backupDir)), ...changes }));
}

let running: OffsiteStatus['running'] = null;
export const offsiteBusy = () => running !== null;

/** One at a time: a test must not read what a copy is just replacing. */
async function exclusively<T>(what: 'copy' | 'test', fn: () => Promise<T>): Promise<T> {
  if (running) throw new Error(running === 'copy' ? 'کپی پشتیبان همین حالا در جریان است.' : 'آزمون بازیابی همین حالا در جریان است.');
  running = what;
  try {
    return await fn();
  } finally {
    running = null;
  }
}
const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

export async function offsiteStatus(o: OffsiteOptions = config.offsite, backupDir = config.backupDir): Promise<OffsiteStatus> {
  return {
    configured: Boolean(o.to),
    place: o.to.startsWith(RCLONE) ? o.to.slice(RCLONE.length) : o.to,
    problem: offsiteProblem(o),
    running,
    ...(await readState(backupDir)),
    keepDb: o.keepDb,
    keepFiles: o.keepFiles,
    testDays: o.testDays,
  };
}

// ——— The nightly copy ———

const dayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const newest = (names: string[], pattern: RegExp) => names.filter((n) => pattern.test(n)).sort().reverse();

export interface CopySources {
  backupDir: string;
  uploadDir: string;
  privateDir: string;
}
const SOURCES: CopySources = { backupDir: config.backupDir, uploadDir: config.uploadDir, privateDir: config.privateDir };

/**
 * Sends a database dump and all the uploaded files, encrypted, and drops the copies past the number kept.
 * The files are packed straight into the copy, without a temporary archive on the server's small disk.
 */
export function copyOffsite(dumpName: string, now = new Date(), o: OffsiteOptions = config.offsite, from: CopySources = SOURCES) {
  return exclusively('copy', async () => {
    try {
      const problem = offsiteProblem(o);
      if (problem) throw new Error(problem);
      const store = await openStore(o, from.backupDir);
      for (const name of (await store.list()).filter((n) => PARTIAL.test(n))) await store.remove(name);
      const dbBytes = await put(store, o.key, `portal-db-${dayOf(now)}.sql.gz.gpg`, createReadStream(path.join(from.backupDir, dumpName)));

      const folders: string[] = [];
      for (const dir of [from.uploadDir, from.privateDir]) if (await fs.stat(dir).catch(() => null)) folders.push('-C', path.dirname(dir), path.basename(dir));
      let filesBytes = 0;
      if (folders.length > 0) {
        // Code 1: a file changed or went while it was read, e.g. an upload in progress.
        const tar = start('tar', ['-czf', '-', ...folders], { okCodes: [0, 1] });
        tar.stdin.end();
        filesBytes = await put(store, o.key, `portal-files-${dayOf(now)}.tar.gz.gpg`, tar.stdout, tar.done);
      }
      const names = await store.list();
      for (const old of [...newest(names, DB_FILE).slice(o.keepDb), ...newest(names, FILES_FILE).slice(o.keepFiles)]) await store.remove(old);
      const lastCopy = { at: now.toISOString(), dbBytes, filesBytes };
      await saveState(from.backupDir, { lastCopy, lastError: null });
      return lastCopy;
    } catch (err) {
      await saveState(from.backupDir, { lastError: { at: now.toISOString(), message: messageOf(err) } }).catch(() => undefined);
      throw err;
    }
  });
}

// ——— The monthly restore ———

const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;

const DUMP_HEADER_BYTES = 4096;
/**
 * A pg_dump newer than the server opens the dump with a setting the server does not know; it changes nothing
 * for the data, but would stop a restore that stops at the first error. Only the head of the dump is looked at.
 */
function withoutNewerSettings() {
  let head: Buffer | null = Buffer.alloc(0);
  const clean = (b: Buffer) => Buffer.from(b.toString('latin1').replace(/^SET transaction_timeout = .*$/m, ''), 'latin1');
  return new Transform({
    transform(chunk: Buffer, _encoding, done) {
      if (!head) return done(null, chunk);
      head = Buffer.concat([head, chunk]);
      if (head.length < DUMP_HEADER_BYTES) return done();
      const out = clean(head);
      head = null;
      done(null, out);
    },
    flush(done) {
      done(null, head ? clean(head) : undefined);
    },
  });
}

/** An empty database next to the portal's, never the portal's own: its name always ends in `_restore_test`. */
async function scratchDatabase(databaseUrl: string) {
  const url = new URL(databaseUrl);
  const name = `${decodeURIComponent(url.pathname.slice(1))}${TEST_SUFFIX}`;
  url.pathname = `/${encodeURIComponent(name)}`;
  const { rowCount } = await pool.query('select 1 from pg_database where datname = $1', [name]);
  const created = rowCount === 0;
  if (created) {
    try {
      await pool.query(`create database ${quoted(name)}`);
    } catch (err) {
      if ((err as { code?: string }).code !== '42501') throw err;
      throw new Error(`کاربر پایگاه داده اجازهٔ ساختن پایگاه آزمایشی ندارد. یک بار روی سرور اجرا کنید: sudo -u postgres createdb -O ${decodeURIComponent(url.username)} ${name}`, { cause: err });
    }
  }
  const query = async <T extends pg.QueryResultRow>(text: string) => {
    const client = new pg.Client({ connectionString: url.toString() });
    await client.connect();
    try {
      return (await client.query<T>(text)).rows;
    } finally {
      await client.end();
    }
  };
  const empty = () => query('drop schema if exists drizzle cascade; drop schema if exists public cascade; create schema public');
  return {
    url: url.toString(),
    query,
    empty,
    /** Made by hand for this (no right to create one): emptied and kept, to give its disk space back. */
    leave: async () => void (created ? await pool.query(`drop database if exists ${quoted(name)}`) : await empty()),
  };
}

/** Fetches the newest copy, restores its database into a scratch one and reads its files to the end. */
export function testRestore(now = new Date(), o: OffsiteOptions = config.offsite, backupDir = config.backupDir, reserveBytes = 0) {
  return exclusively('test', async () => {
    try {
      const problem = offsiteProblem(o);
      if (problem) throw new Error(problem);
      const store = await openStore(o, backupDir);
      const names = await store.list();
      const [dump] = newest(names, DB_FILE);
      const [files] = newest(names, FILES_FILE);
      if (!dump) throw new Error('هنوز نسخه‌ای در پشتیبان بیرونی نیست.');

      const { rows: [{ size }] } = await pool.query<{ size: string }>('select pg_database_size(current_database()) as size');
      const disk = await fs.statfs(backupDir).catch(() => null);
      if (disk && disk.bavail * disk.bsize < Number(size) + reserveBytes) throw new Error('فضای خالی دیسک برای آزمون بازیابی کافی نیست.');

      const scratch = await scratchDatabase(config.databaseUrl);
      let tables: number;
      let people: number;
      try {
        await scratch.empty();
        const psql = start('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-d', scratch.url]);
        discard(psql.stdout);
        await take(store, o.key, dump, [createGunzip(), withoutNewerSettings(), psql.stdin], [psql.done]);
        [{ tables }] = await scratch.query<{ tables: number }>(`select count(*)::int as tables from information_schema.tables where table_schema = 'public'`);
        [{ people }] = await scratch.query<{ people: number }>('select count(*)::int as people from employees');
      } finally {
        await scratch.leave().catch((err) => console.error('Restore test cleanup failed:', err));
      }
      if (people === 0) throw new Error('پایگاه دادهٔ برگردانده‌شده خالی است.');

      let fileCount = 0;
      if (files) {
        const tar = start('tar', ['-tzf', '-']);
        const count = new PassThrough();
        count.on('data', (d: Buffer) => {
          for (const byte of d) if (byte === 10) fileCount++;
        });
        await take(store, o.key, files, [tar.stdin], [tar.done, pipeline(tar.stdout, count)]);
      }
      const fa = toPersianDigits;
      const lastTest = { at: now.toISOString(), ok: true, message: `نسخهٔ ${fa(toJalali(new Date(`${dump.slice(10, 20)}T12:00:00`)))}: ${fa(tables)} جدول، ${fa(people)} همکار و ${fa(fileCount)} فایل و پوشه درست برگشت.` };
      await saveState(backupDir, { lastTest });
      return lastTest;
    } catch (err) {
      await saveState(backupDir, { lastTest: { at: now.toISOString(), ok: false, message: messageOf(err) } }).catch(() => undefined);
      throw err;
    }
  });
}

/** What is due now: today's copy, and a restore test when the last good one is old enough (tried once a day). */
export async function offsiteDue(now = new Date(), o: OffsiteOptions = config.offsite, backupDir = config.backupDir) {
  if (!o.to) return { copy: false, test: false };
  const { lastCopy, lastTest } = await readState(backupDir);
  const copied = Boolean(lastCopy && dayOf(new Date(lastCopy.at)) === dayOf(now));
  const age = lastTest ? (now.getTime() - new Date(lastTest.at).getTime()) / 86_400_000 : Infinity;
  const triedToday = Boolean(lastTest && dayOf(new Date(lastTest.at)) === dayOf(now));
  const test = !triedToday && (lastTest?.ok ? age >= o.testDays : true);
  return { copy: !copied, test: usable(o) && test };
}
