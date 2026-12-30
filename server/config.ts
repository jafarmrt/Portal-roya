import 'dotenv/config';
import path from 'path';
import packageJson from '../package.json';

const isProduction = process.env.NODE_ENV === 'production';
const isTest = process.env.NODE_ENV === 'test';

function required(name: string, devFallback?: string): string {
  const value = process.env[name];
  if (value) return value;
  if (!isProduction && devFallback !== undefined) return devFallback;
  throw new Error(`متغیر محیطی ${name} تنظیم نشده است.`);
}

const databaseUrl = isTest
  ? required('TEST_DATABASE_URL', 'postgresql://portal:portal@localhost:5432/portal_test')
  : required('DATABASE_URL', 'postgresql://portal:portal@localhost:5432/portal');

const sessionSecret = required('SESSION_SECRET', 'dev-only-secret-change-me');
if (isProduction && sessionSecret.length < 32) {
  throw new Error('SESSION_SECRET باید حداقل ۳۲ کاراکتر باشد.');
}

// Active Directory / LDAP sign-in is on when LDAP_URL is set. Local portal accounts keep working alongside it.
const ldap = process.env.LDAP_URL
  ? {
      url: process.env.LDAP_URL,
      // Read-only service account used to look users up. Without it, the user's own
      // credentials (username@LDAP_DOMAIN) are used for the lookup.
      bindDn: process.env.LDAP_BIND_DN || '',
      bindPassword: process.env.LDAP_BIND_PASSWORD || '',
      domain: process.env.LDAP_DOMAIN || '',
      baseDn: required('LDAP_BASE_DN', ''),
      userFilter: process.env.LDAP_USER_FILTER || '(&(objectCategory=person)(objectClass=user)(sAMAccountName={{username}}))',
      // Optional group DNs (nested membership counts).
      allowedGroup: process.env.LDAP_ALLOWED_GROUP || '',
      adminGroup: process.env.LDAP_ADMIN_GROUP || '',
      startTls: process.env.LDAP_STARTTLS === 'true',
      caFile: process.env.LDAP_CA_FILE || '',
      tlsRejectUnauthorized: process.env.LDAP_TLS_REJECT_UNAUTHORIZED !== 'false',
      timeoutMs: Number(process.env.LDAP_TIMEOUT_MS || 8000),
    }
  : null;
if (ldap && !ldap.bindDn && !ldap.domain) {
  throw new Error('برای ورود با اکتیو دایرکتوری یکی از LDAP_BIND_DN یا LDAP_DOMAIN را تنظیم کنید.');
}

// Read-only connection to the SQL Server database of Rahkaran (the company's ERP), whose view lists
// the staff. On when RAHKARAN_SQL_SERVER is set; see deploy/RAHKARAN.md.
const RAHKARAN_VIEW_RE = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)?$/;
const rahkaran = process.env.RAHKARAN_SQL_SERVER
  ? {
      server: process.env.RAHKARAN_SQL_SERVER,
      // A named instance (e.g. RAHKARAN) is found through SQL Server Browser; a port wins over it.
      instance: process.env.RAHKARAN_SQL_INSTANCE || '',
      port: process.env.RAHKARAN_SQL_PORT ? Number(process.env.RAHKARAN_SQL_PORT) : undefined,
      database: required('RAHKARAN_SQL_DATABASE', ''),
      user: required('RAHKARAN_SQL_USER', ''),
      password: process.env.RAHKARAN_SQL_PASSWORD || '',
      view: process.env.RAHKARAN_SQL_VIEW || 'dbo.ZVwEmployeeInfoForPortal',
      encrypt: process.env.RAHKARAN_SQL_ENCRYPT !== 'false',
      // Company SQL Servers usually have a certificate of their own that Windows does not trust.
      trustServerCertificate: process.env.RAHKARAN_SQL_TRUST_CERT !== 'false',
      // The daily sync starts at this hour (server local time).
      syncHour: Number(process.env.RAHKARAN_SYNC_HOUR || 4),
      // The sales views: three names (targets, daily sales, unit members) or the one view that holds all
      // three kinds of row. Empty = «تارگت فروش» has nothing to read.
      salesViews: (process.env.RAHKARAN_SALES_VIEWS || '').split(',').map((v) => v.trim()).filter(Boolean),
      timeoutMs: Number(process.env.RAHKARAN_TIMEOUT_MS || 15000),
    }
  : null;
if (rahkaran && !RAHKARAN_VIEW_RE.test(rahkaran.view)) {
  throw new Error('RAHKARAN_SQL_VIEW باید به شکل schema.ViewName باشد، مثلاً dbo.ZVwEmployeeInfoForPortal');
}
if (rahkaran && (![0, 1, 3].includes(rahkaran.salesViews.length) || !rahkaran.salesViews.every((v) => RAHKARAN_VIEW_RE.test(v)))) {
  throw new Error('RAHKARAN_SALES_VIEWS باید سه ویو (تارگت، فروش روزانه، اعضای واحد) یا یک ویو باشد، مثلاً portal.SalesTarget,portal.SalesDaily,portal.SalesUnitMember');
}
if (rahkaran && (!Number.isInteger(rahkaran.syncHour) || rahkaran.syncHour < 0 || rahkaran.syncHour > 23)) {
  throw new Error('RAHKARAN_SYNC_HOUR باید عددی بین ۰ تا ۲۳ باشد.');
}

// The CRM's web service («سرو»), read only; see deploy/CRM.md. Off while SARV_API_URL is empty.
const crm = process.env.SARV_API_URL
  ? { url: process.env.SARV_API_URL.trim(), utype: process.env.SARV_UTYPE || '', user: required('SARV_USER', ''), password: process.env.SARV_PASSWORD || '' }
  : null;
if (crm && !(URL.canParse(crm.url) && /^https?:$/.test(new URL(crm.url).protocol))) {
  throw new Error('SARV_API_URL باید آدرس کامل وب‌سرویس باشد، مثلاً https://app.sarvcrm.com/service2/v4_1/rest.php');
}

export const config = {
  isProduction,
  isTest,
  port: Number(process.env.PORT || 3000),
  host: process.env.HOST || '0.0.0.0',
  databaseUrl,
  sessionSecret,
  // A session is renewed while it is used, so this is how long a colleague stays signed in without opening the portal.
  sessionDays: Number(process.env.SESSION_DAYS || 30),
  // Set to true only when the portal is served over HTTPS.
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  trustProxy: process.env.TRUST_PROXY === 'true',
  // Company addresses that internet visitors arrive from, e.g. a router that rewrites their source
  // address to its own (192.168.0.100). Comma-separated addresses or ranges (192.168.5.0/24).
  outsideAddresses: (process.env.OUTSIDE_ADDRESSES || '').split(',').map((a) => a.trim()).filter(Boolean),
  version: packageJson.version,
  uploadDir: path.resolve(process.env.UPLOAD_DIR || 'uploads'),
  // Files that must not be public (candidates' resumes): next to the uploads folder, never served as it is.
  privateDir: path.resolve(process.env.PRIVATE_DIR || path.join(path.dirname(path.resolve(process.env.UPLOAD_DIR || 'uploads')), 'private')),
  // Nightly backups; next to the uploads folder unless set (e.g. a mounted network share).
  backupDir: path.resolve(process.env.BACKUP_DIR || path.join(path.dirname(path.resolve(process.env.UPLOAD_DIR || 'uploads')), 'backups')),
  // An encrypted copy of the backups outside this server; see deploy/BACKUP.md. Off while OFFSITE_BACKUP_TO is
  // empty. A wrong setting shows on the server page instead of stopping the portal.
  offsite: {
    to: (process.env.OFFSITE_BACKUP_TO || '').trim(),
    key: process.env.OFFSITE_BACKUP_KEY || '',
    keepDb: Number(process.env.OFFSITE_BACKUP_KEEP_DB || 30),
    keepFiles: Number(process.env.OFFSITE_BACKUP_KEEP_FILES || 7),
    testDays: Number(process.env.OFFSITE_BACKUP_TEST_DAYS || 30),
  },
  maxUploadMb: Number(process.env.MAX_UPLOAD_MB || 10),
  appUrl: process.env.APP_URL || `http://localhost:${process.env.PORT || 3000}`,
  ldap,
  rahkaran,
  crm,
  smtp: process.env.SMTP_HOST
    ? {
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT || 25),
        secure: process.env.SMTP_SECURE === 'true',
        user: process.env.SMTP_USER || undefined,
        pass: process.env.SMTP_PASSWORD || undefined,
        from: process.env.SMTP_FROM || 'portal@localhost',
      }
    : null,
};
