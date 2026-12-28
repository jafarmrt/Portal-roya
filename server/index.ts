import express from 'express';
import path from 'path';
import { createApp } from './app.js';
import { setSessionDays } from './auth.js';
import { config } from './config.js';
import { runMigrations } from './db/index.js';
import { reconcileDepartments, reconcileLocations } from './departments.js';
import { keepServerErrors } from './errorLog.js';
import { describeDirectoryUser } from './ldap.js';
import { describeRahkaran } from './rahkaran.js';
import { describeCrm } from './crm/describe.js';
import { describeSales } from './sales/describe.js';
import { isMailEnabled } from './mailer.js';
import { ensureSampleQuestions } from './dayQuestions.js';
import { adoptOrg } from './org.js';
import { ensureRoles } from './roles.js';
import { moveLegacyMeetingFiles } from './meetingFiles.js';
import { ensureSettings } from './settings.js';
import { startScheduler } from './scheduler.js';
import { startPresenceSweep } from './presence.js';

// The last errors are shown in «سابقهٔ خطاهای سرور» of the settings.
keepServerErrors();

// A promise that fails outside a request (a timer, a background job) is logged instead of stopping
// the portal for everyone; request errors already reach the error handler.
process.on('unhandledRejection', (err) => console.error('Unhandled error:', err));

const NO_CACHE_FILES = new Set(['sw.js', 'manifest.webmanifest', 'offline.html', 'appearance.js']);

async function main() {
  await runMigrations();
  await ensureRoles();
  setSessionDays((await ensureSettings()).sessionDays);
  // «پرسش روز» starts with the sample questions; a failure must not keep the portal down.
  try {
    const added = await ensureSampleQuestions();
    if (added > 0) console.log(`Sample questions added to «پرسش روز»: ${added}`);
  } catch (err) {
    console.error('Could not add the sample questions:', err);
  }
  // Brings departments typed before the list was enforced into the list; a failure must not keep the portal down.
  try {
    const departments = await reconcileDepartments();
    if (departments.added.length > 0) console.log(`Departments added to the list from existing data: ${departments.added.join(', ')}`);
    for (const r of departments.renamed) console.log(`Department "${r.from}" now written as "${r.to}"`);
  } catch (err) {
    console.error('Could not reconcile departments:', err);
  }
  // Once: the approvers and unit heads named in the older settings become holders of roles. Without it nobody
  // would hold one, so a failure stops the start-up (and update.sh goes back to the version before).
  const adopted = await adoptOrg();
  if (adopted) console.log(`Organisational roles taken over from the settings; people not found: ${adopted.missing.length}`);
  // The same for the locations colleagues typed in their profiles before the list existed.
  try {
    const locations = await reconcileLocations();
    if (locations.added.length > 0) console.log(`Locations added to the list from existing data: ${locations.added.join(', ')}`);
    for (const r of locations.renamed) console.log(`Location "${r.from}" now written as "${r.to}"`);
  } catch (err) {
    console.error('Could not reconcile locations:', err);
  }
  // Files of «صورت‌جلسات» attached while they still sat in the open /uploads folder move to the private one.
  try {
    await moveLegacyMeetingFiles();
  } catch (err) {
    console.error('Could not move meeting files to the private folder:', err);
  }
  const app = createApp();

  if (config.isProduction) {
    const distPath = path.resolve('dist');
    app.use(
      express.static(distPath, {
        index: false,
        maxAge: '7d',
        immutable: true,
        // Files without a hash in their name that installed apps check for changes: the service worker,
        // the app manifest and the offline page must never come from a week-old copy.
        setHeaders: (res, filePath) => {
          if (NO_CACHE_FILES.has(path.basename(filePath))) res.setHeader('Cache-Control', 'no-cache');
        },
      }),
    );
    // A missing file (e.g. a code chunk from the previous release requested by a page opened before
    // an update) must be a real 404: answering with index.html makes the browser fail to run it.
    app.get(/\.[a-z0-9]+$/i, (_req, res) => {
      res.status(404).end();
    });
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer } = await import('vite');
    const vite = await createServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  }

  startScheduler();
  startPresenceSweep();
  app.listen(config.port, config.host, () => {
    console.log(`Portal running on http://${config.host}:${config.port}`);
    console.log(`E-mail notifications: ${isMailEnabled() ? 'enabled' : 'disabled (SMTP_HOST not set)'}`);
  });
}

/** `node server-dist/index.cjs ldap-test <username>` checks the AD settings in .env without starting the portal. */
async function ldapTest(username: string | undefined) {
  if (!username) throw new Error('Usage: ldap-test <username>');
  console.log(JSON.stringify(await describeDirectoryUser(username), null, 2));
}

/** `node server-dist/index.cjs rahkaran-test` checks the Rahkaran settings in .env without starting the portal. */
async function rahkaranTest() {
  console.log(JSON.stringify(await describeRahkaran(), null, 2));
}

if (process.argv[2] === 'rahkaran-test') {
  rahkaranTest().then(
    () => process.exit(0),
    (err) => {
      console.error('Rahkaran test failed:', err instanceof Error ? err.message : err);
      process.exit(1);
    },
  );
} else if (process.argv[2] === 'sales-test') {
  // `node server-dist/index.cjs sales-test` reads the sales views and prints what came, without storing it.
  describeSales().then(
    (found) => {
      console.log(JSON.stringify(found, null, 2));
      process.exit(0);
    },
    (err) => {
      console.error('Sales views test failed:', err instanceof Error ? err.message : err);
      process.exit(1);
    },
  );
} else if (process.argv[2] === 'crm-test') {
  // `node server-dist/index.cjs crm-test` signs in to the CRM and prints what the account may read, without any record.
  describeCrm().then(
    ({ ok, ...found }) => {
      console.log(JSON.stringify(found, null, 2));
      if (!ok) console.error('CRM test failed: the sign-in worked, but the CRM lets this account read none of these modules.');
      process.exit(ok ? 0 : 1);
    },
    (err) => {
      console.error('CRM test failed:', err instanceof Error ? err.message : err);
      process.exit(1);
    },
  );
} else if (process.argv[2] === 'ldap-test') {
  ldapTest(process.argv[3]).then(
    () => process.exit(0),
    (err) => {
      console.error('LDAP test failed:', err instanceof Error ? err.message : err);
      process.exit(1);
    },
  );
} else {
  main().catch((err) => {
    console.error('Failed to start the portal:', err);
    process.exit(1);
  });
}
