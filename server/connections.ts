import { desc, eq, sql } from 'drizzle-orm';
import { config } from './config.js';
import { db } from './db/index.js';
import { connectionChecks, rahkaranSyncs, settings } from './db/schema.js';
import { withoutSecrets } from './errorLog.js';
import { meetingSettings } from '../shared/meetings.js';
import { toPersianDigits } from '../shared/jalali.js';

// «اتصال‌ها» in the settings: every outside service the portal talks to, whether it is set up, when it last
// answered and last failed. What each service needs stays in .env on the server; nothing of it but the
// server's name is ever sent to the page.

export const CONNECTIONS = [
  { id: 'rahkaran', label: 'راهکاران', use: 'نام، تاریخ استخدام و کد پرسنلی همکاران از راهکاران خوانده می‌شود (فقط خواندن).', setup: 'RAHKARAN_SQL_SERVER' },
  { id: 'sales', label: 'تارگت و فروش راهکاران', use: 'تارگت ماهانه، فروش روزانه و اعضای واحدهای فروش از ویوهای راهکاران خوانده می‌شود (فقط خواندن).', setup: 'RAHKARAN_SALES_VIEWS' },
  { id: 'crm', label: 'CRM (سرو)', use: 'پیگیری‌های باز فروشنده‌ها از وب‌سرویس CRM خوانده می‌شود (فقط خواندن).', setup: 'SARV_API_URL' },
  { id: 'directory', label: 'حساب شبکه (اکتیو دایرکتوری)', use: 'همکاران با نام کاربری و رمز ویندوز وارد پرتال می‌شوند.', setup: 'LDAP_URL' },
  { id: 'mail', label: 'ایمیل', use: 'اعلان‌هایی که ایمیل هم می‌شوند با سرور ایمیل شرکت فرستاده می‌شوند.', setup: 'SMTP_HOST' },
  { id: 'push', label: 'اعلان روی گوشی و رایانه', use: 'اعلان‌ها با سرویس مرورگر به گوشی همکاران می‌رسند؛ سرور باید به اینترنت راه داشته باشد.', setup: '' },
  { id: 'ocr', label: 'خواندن متن اسکن‌ها', use: 'Tesseract روی همین سرور متن صورت‌جلسه‌های اسکن‌شده را برای جست‌وجو می‌خواند.', setup: '' },
] as const;
export type ConnectionId = (typeof CONNECTIONS)[number]['id'];
export const isConnection = (id: string): id is ConnectionId => CONNECTIONS.some((c) => c.id === id);

export type ConnectionState = 'ok' | 'error' | 'unknown' | 'off';

export interface ConnectionStatus {
  id: ConnectionId;
  label: string;
  use: string;
  state: ConnectionState;
  /** Where it goes: the server's name, never a user or a password. */
  target: string;
  /** What to set in .env to use it, while it is not set up. */
  setup: string;
  lastOkAt: string | null;
  lastErrorAt: string | null;
  lastError: string;
}

/** A success is written at most this often, so a morning of sign-ins is not a morning of writes. */
const OK_EVERY_MS = 10 * 60 * 1000;
const lastWritten = new Map<ConnectionId, { at: number; ok: boolean }>();

async function note(id: ConnectionId, error: string | null, now = new Date()) {
  const last = lastWritten.get(id);
  if (error === null && last?.ok && now.getTime() - last.at < OK_EVERY_MS) return;
  lastWritten.set(id, { at: now.getTime(), ok: error === null });
  const values = error === null ? { lastOkAt: now } : { lastErrorAt: now, lastError: withoutSecrets(error).slice(0, 300) };
  try {
    await db
      .insert(connectionChecks)
      .values({ id, ...values })
      .onConflictDoUpdate({ target: connectionChecks.id, set: values });
  } catch (err) {
    console.error('Connection check error:', err);
  }
}

/** The service answered. Never throws and never holds up what it is called from. */
export const connectionWorked = (id: ConnectionId) => void note(id, null);
/** The service failed. */
export const connectionFailed = (id: ConnectionId, err: unknown) => void note(id, err instanceof Error ? err.message : String(err));

/** Why a connection failed, for someone who does not read error codes; the message itself follows it. */
export function connectionProblem(message: string): string {
  const m = message.toLowerCase();
  if (/enotfound|eai_again|getaddrinfo/.test(m)) return 'نام سرور پیدا نشد. نشانی آن در فایل .env یا DNS شبکه را بررسی کنید.';
  if (/econnrefused/.test(m)) return 'سرور پیدا شد، ولی اتصال را نپذیرفت. سرویس روشن نیست یا شمارهٔ پورت درست نیست.';
  if (/etimedout|timeout|timed out|ehostunreach|enetunreach/.test(m)) return 'سرور در زمان مقرر جواب نداد. شبکه یا دیوار آتش را بررسی کنید.';
  if (/login failed|invalid credentials|data 52e|code: 0x31|eauth|535/.test(m)) return 'نام کاربری یا رمز پذیرفته نشد. مقدار آن در فایل .env روی سرور را بررسی کنید.';
  if (/certificate|self.signed|tls|ssl/.test(m)) return 'گواهی امنیتی سرور پذیرفته نشد.';
  if (/invalid object name|invalid column/.test(m)) return 'به سرور وصل شد، ولی view یا یکی از ستون‌هایش پیدا نشد.';
  return 'اتصال برقرار نشد.';
}

function targetOf(id: ConnectionId): string | null {
  switch (id) {
    case 'rahkaran':
      return config.rahkaran && `${config.rahkaran.server}${config.rahkaran.instance ? `\\${config.rahkaran.instance}` : ''} · ${config.rahkaran.view}`;
    case 'sales':
      return config.rahkaran && config.rahkaran.salesViews.length > 0 ? `${config.rahkaran.server} · ${config.rahkaran.salesViews.join('، ')}` : null;
    case 'crm':
      return config.crm && new URL(config.crm.url).host;
    case 'directory':
      return config.ldap && config.ldap.url;
    case 'mail':
      return config.smtp && `${config.smtp.host}:${config.smtp.port}`;
    case 'push':
      return 'سرویس اعلان مرورگرها';
    case 'ocr':
      return 'Tesseract روی همین سرور';
  }
}

export async function connectionStatuses(): Promise<ConnectionStatus[]> {
  const [checks, [settingsRow], [synced], [failed]] = await Promise.all([
    db.select().from(connectionChecks),
    db.select({ meetings: settings.meetings }).from(settings).where(eq(settings.id, 'global')),
    // Rahkaran keeps a history of its own: every sync, with what went wrong.
    db.select({ at: rahkaranSyncs.startedAt }).from(rahkaranSyncs).where(eq(rahkaranSyncs.ok, true)).orderBy(desc(rahkaranSyncs.startedAt)).limit(1),
    db.select({ at: rahkaranSyncs.startedAt, error: rahkaranSyncs.error }).from(rahkaranSyncs).where(eq(rahkaranSyncs.ok, false)).orderBy(desc(rahkaranSyncs.startedAt)).limit(1),
  ]);
  const later = (a: Date | null | undefined, b: Date | null | undefined) => (!a ? (b ?? null) : !b || a >= b ? a : b);
  return CONNECTIONS.map((c) => {
    const row = checks.find((x) => x.id === c.id);
    let okAt = row?.lastOkAt ?? null;
    let errorAt = row?.lastErrorAt ?? null;
    let error = row?.lastError ?? '';
    if (c.id === 'rahkaran') {
      okAt = later(okAt, synced?.at);
      if (failed && (!errorAt || failed.at > errorAt)) [errorAt, error] = [failed.at, withoutSecrets(failed.error)];
    }
    const target = c.id === 'ocr' && !meetingSettings(settingsRow?.meetings).ocr ? null : targetOf(c.id);
    const state: ConnectionState = !target ? 'off' : errorAt && (!okAt || errorAt > okAt) ? 'error' : okAt ? 'ok' : 'unknown';
    return {
      id: c.id,
      label: c.label,
      use: c.use,
      state,
      target: target ?? '',
      setup: target ? '' : c.setup,
      lastOkAt: okAt?.toISOString() ?? null,
      lastErrorAt: errorAt?.toISOString() ?? null,
      lastError: error,
    };
  });
}

/** Tries a service now, changing nothing on it. Returns one line about what it found. */
async function tryConnection(id: ConnectionId): Promise<string> {
  switch (id) {
    case 'rahkaran': {
      const { readRahkaranRows } = await import('./rahkaran.js');
      const rows = await readRahkaranRows();
      if (rows.length === 0) throw new Error('The view has no rows');
      return `${toPersianDigits(rows.length)} ردیف خوانده شد.`;
    }
    case 'sales': {
      const { readSalesViews } = await import('./sales/views.js');
      const { targets, daily, members, skipped } = await readSalesViews();
      if (targets.length + daily.length === 0) throw new Error('The views have no rows');
      const bad = skipped ? ` ${toPersianDigits(skipped)} ردیف ناقص بود و کنار گذاشته شد.` : '';
      return `${toPersianDigits(targets.length)} تارگت، ${toPersianDigits(daily.length)} روزفروش و ${toPersianDigits(members.length)} عضویت خوانده شد.${bad}`;
    }
    case 'crm': {
      const [{ crmFields, crmSignIn }, { CRM_MODULE_LABELS, CRM_MODULES }] = await Promise.all([import('./crm/sarv.js'), import('../shared/crm.js')]);
      await crmSignIn();
      const found: string[] = [];
      const refused: { label: string; err: unknown }[] = [];
      for (const m of CRM_MODULES) {
        const label = CRM_MODULE_LABELS[m].many;
        await crmFields(m).then((f) => found.push(`${label} ${toPersianDigits(f.length)}`), (err: unknown) => refused.push({ label, err }));
      }
      if (found.length === 0) throw refused[0].err;
      return `ورود انجام شد. تعداد فیلدها: ${found.join('، ')}.${refused.length ? ` این بخش‌ها برای این کاربر CRM باز نشد: ${refused.map((r) => r.label).join('، ')}.` : ''}`;
    }
    case 'directory': {
      const { pingDirectory } = await import('./ldap.js');
      return (await pingDirectory()) ? 'سرور جواب داد و حساب سرویس پذیرفته شد.' : 'سرور جواب داد.';
    }
    case 'mail': {
      const { pingMail } = await import('./mailer.js');
      await pingMail();
      return 'سرور ایمیل جواب داد.';
    }
    case 'push': {
      // Any answer means the server reaches the service; it has nothing to say to an empty request.
      await fetch('https://fcm.googleapis.com/', { method: 'HEAD', signal: AbortSignal.timeout(8000) });
      return 'سرور به سرویس اعلان راه دارد.';
    }
    case 'ocr': {
      const { engineProblem, ocrEngine } = await import('./ocr.js');
      const [row] = await db.select({ meetings: settings.meetings }).from(settings).where(eq(settings.id, 'global'));
      const engine = await ocrEngine(true);
      const problem = engineProblem(engine, meetingSettings(row?.meetings).ocrLanguages, true);
      if (problem) throw new OcrProblem(problem);
      return `Tesseract ${engine.tesseract ?? ''} آماده است.`;
    }
  }
}
/** Already worded for the person. */
class OcrProblem extends Error {}

export async function testConnection(id: ConnectionId): Promise<{ ok: boolean; message: string }> {
  try {
    const message = await tryConnection(id);
    lastWritten.delete(id);
    await note(id, null);
    return { ok: true, message };
  } catch (err) {
    const raw = err instanceof Error ? (err.cause instanceof Error ? `${err.message}: ${err.cause.message}` : err.message) : String(err);
    await note(id, raw);
    return { ok: false, message: err instanceof OcrProblem ? err.message : connectionProblem(raw) };
  }
}

/** For tests. */
export const forgetConnectionChecks = async () => {
  lastWritten.clear();
  await db.execute(sql`truncate connection_checks`);
};
