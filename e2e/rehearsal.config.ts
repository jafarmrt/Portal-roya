import { defineConfig, devices } from '@playwright/test';

// The full rehearsal of a Yalda night (e2e/rehearsal-yalda.spec.ts) on the real calendar: the portal and its
// database run under libfaketime, and the test moves their clock from the day the event is made to the day
// after the program. It is not part of the usual run. See the comment at the top of the spec for how to run it.
process.env.TZ = 'Asia/Tehran';
const port = Number(process.env.E2E_PORT ?? 4174);
const clock = process.env.REHEARSAL_CLOCK_FILE ?? '/tmp/rehearsal-clock.rc';
const lib = process.env.FAKETIME_LIB ?? '/usr/lib/x86_64-linux-gnu/faketime/libfaketimeMT.so.1';

export default defineConfig({
  testDir: '.',
  testMatch: /rehearsal-yalda\.spec\.ts/,
  globalSetup: './global-setup.ts',
  workers: 1,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    locale: 'fa-IR',
    timezoneId: 'Asia/Tehran',
    serviceWorkers: 'block',
    trace: 'off',
  },
  projects: [{ name: 'rehearsal', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    // Only the portal's clock is moved (not the test's, nor the browser's, which the test sets itself).
    command: `env LD_PRELOAD=${lib} FAKETIME_TIMESTAMP_FILE=${clock} FAKETIME_NO_CACHE=1 DONT_FAKE_MONOTONIC=1 E2E_PORT=${port} node e2e/server.mjs`,
    cwd: process.cwd(),
    url: `http://127.0.0.1:${port}/healthz`,
    reuseExistingServer: false,
    timeout: 90_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
