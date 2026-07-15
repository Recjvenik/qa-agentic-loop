import fs from 'fs';
import { defineConfig, devices } from '@playwright/test';
import { loadConfig } from './scripts/config';

// loadConfig() reads qa.config.json (or falls back to defaults), loads .env,
// and applies the QA_BASE_URL runtime override -- one source of truth shared
// with the scripts. See scripts/config.ts.
const qaConfig = loadConfig();

/**
 * Local, agent-driven e2e config.
 * - baseURL points at your local frontend dev server.
 * - JSON reporter output feeds scripts/generate-report.js (severity-aware report).
 * - HTML reporter is Playwright's own trace/screenshot viewer, kept as a secondary artifact.
 * - screenshot/video/trace are captured only on failure to keep the failure bundle small
 *   but complete enough for an agent (or a human) to diagnose without re-running.
 *
 * The "setup" project logs in once (tests/setup/auth.setup.ts) and saves
 * storageState; "chromium" depends on it and reuses that state, so most
 * tests don't each pay the cost (or flakiness risk) of a fresh login. Until
 * tests/setup/auth.setup.ts exists (copy it from auth.setup.ts.example —
 * Stage 2 of the qa-loop skill does this), storageState is omitted so
 * unauthenticated example/non-CMS specs still run out of the box.
 */
const STORAGE_STATE_PATH = 'tests/setup/storageState.json';
const hasAuthSetup = fs.existsSync('tests/setup/auth.setup.ts');

// Set by `npm run test:watch` -- forces one test at a time (so only one tab
// is ever open) and slows down every Playwright action by 1.2s, so a human
// watching a headed run can actually follow what's happening instead of it
// flashing by. tests/support/fixtures.ts also shows a PASSED/FAILED banner
// on the page for 3.5s right before each tab closes. Forced here (not just
// via the --workers=1 CLI flag in the script) so QA_WATCH alone is enough to
// get sequential execution even if someone invokes playwright directly.
const isWatchMode = !!process.env.QA_WATCH;

// Cross-browser matrix. Chromium always runs; enable more once a suite is
// stable via QA_BROWSERS (comma-separated), e.g.:
//   QA_BROWSERS=chromium,webkit,mobile-chrome npm test
// Extra browsers reuse storageState the same way chromium does. Keeping this
// opt-in (chromium-only by default) avoids tripling every run's cost and
// surfacing browser-specific flakiness before the core suite is trustworthy.
const EXTRA_BROWSERS: Record<string, (typeof devices)[string]> = {
  webkit: devices['Desktop Safari'],
  firefox: devices['Desktop Firefox'],
  'mobile-chrome': devices['Pixel 7'],
  'mobile-safari': devices['iPhone 14'],
};
const requestedBrowsers = (process.env.QA_BROWSERS || 'chromium')
  .split(',')
  .map((b) => b.trim())
  .filter(Boolean);

const extraBrowserProjects = requestedBrowsers
  .filter((b) => b !== 'chromium' && EXTRA_BROWSERS[b])
  .map((b) => ({
    name: b,
    use: {
      ...EXTRA_BROWSERS[b],
      ...(hasAuthSetup ? { storageState: STORAGE_STATE_PATH } : {}),
    },
    dependencies: hasAuthSetup ? ['setup'] : [],
    testIgnore: [/auth\.setup\.ts$/, /login\..*\.spec\.ts$/],
  }));

export default defineConfig({
  testDir: './tests',
  // This app's local dev server takes ~20s+ to first-render a CMS page even
  // warm (large unminified bundle) -- defaults are bumped accordingly.
  timeout: 60_000,
  fullyParallel: true,
  retries: 1, // one retry to separate real bugs from flakes before they hit the report
  workers: isWatchMode ? 1 : process.env.CI ? 2 : undefined,

  reporter: [
    ['list'],
    ['json', { outputFile: 'qa-artifacts/playwright-results.json' }],
    ['html', { outputFolder: 'playwright-report', open: 'never' }],
  ],

  // Visual-regression baselines. Committed per environment (they're the
  // reference images a run diffs against), stored next to the specs under
  // tests/generated/__screenshots__/<spec>/<name>-<project>.png. Opt in from a
  // spec with `await expect(page).toHaveScreenshot('dashboard.png')`; update
  // baselines after an intentional UI change with `npm run test:update-snapshots`.
  // maxDiffPixelRatio tolerates sub-percent anti-aliasing noise so a real
  // layout break trips it but font-hinting jitter doesn't.
  snapshotPathTemplate: '{testDir}/generated/__screenshots__/{testFileName}/{arg}-{projectName}{ext}',
  expect: {
    timeout: 15_000,
    toHaveScreenshot: { maxDiffPixelRatio: 0.01 },
  },

  use: {
    baseURL: qaConfig.app.baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    launchOptions: isWatchMode ? { slowMo: 1_200 } : {},
  },

  projects: [
    {
      name: 'setup',
      testMatch: /auth\.setup\.ts$/,
    },
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        ...(hasAuthSetup ? { storageState: STORAGE_STATE_PATH } : {}),
      },
      dependencies: hasAuthSetup ? ['setup'] : [],
      testIgnore: [/auth\.setup\.ts$/, /login\..*\.spec\.ts$/],
    },
    // A separate, unauthenticated project for testing the login form itself
    // (wrong password, empty fields) — deliberately does NOT reuse storageState.
    {
      name: 'unauthenticated',
      use: { ...devices['Desktop Chrome'] },
      testMatch: /login\..*\.spec\.ts$/,
    },
    // Extra browsers, opt-in via QA_BROWSERS (see EXTRA_BROWSERS above).
    ...extraBrowserProjects,
  ],
});
