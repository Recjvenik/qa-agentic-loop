import fs from 'fs';
import { defineConfig, devices } from '@playwright/test';
import { loadConfig } from './scripts/config';
import {
  assertValidStoryId,
  discoverStoryIds,
  generatedDir,
  relHtmlReportDir,
  relPlaywrightResults,
  relTestResultsDir,
  storySpecGlob,
} from './scripts/story-paths';

// loadConfig() reads qa.config.json (or falls back to defaults), loads .env,
// and applies the QA_BASE_URL runtime override -- one source of truth shared
// with the scripts. See scripts/config.ts.
const qaConfig = loadConfig();

/**
 * Story scoping. Generated specs live in tests/generated/<storyId>/, so a run
 * can be limited to one story's suite by pointing testMatch at that folder --
 * this is what stops `npx playwright test` from running every story ever
 * generated (the old flat tests/generated/*.spec.ts layout had no way to say
 * "just this one").
 *
 * QA_STORY is the channel (Playwright has no hook for a custom CLI flag), and
 * `npm test -- --story X` sets it via scripts/run-tests.ts. With QA_STORY
 * unset, all stories run -- the deliberate "full regression" mode.
 *
 * The JSON reporter output goes into that story's own artifacts folder, so
 * generate-report reads results for the story it was asked about and nothing
 * else.
 */
const storyId = process.env.QA_STORY ? assertValidStoryId(process.env.QA_STORY) : null;

// scripts/run-tests.ts checks this too, and prints it far more nicely; this is
// the backstop for a direct `QA_STORY=... npx playwright test`, which never
// passes through the wrapper.
if (storyId && !fs.existsSync(generatedDir(storyId))) {
  const known = discoverStoryIds();
  throw new Error(
    `QA_STORY="${storyId}" has no generated specs at tests/generated/${storyId}/.\n` +
    (known.length ? `Stories with a test plan: ${known.join(', ')}` : 'No stories found yet.') +
    '\nRun Stage 2 (Test Writer) for it first, or unset QA_STORY to run every story.'
  );
}

const storyGlob = storyId ? storySpecGlob(storyId) : undefined;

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
    ...(storyGlob ? { testMatch: storyGlob } : {}),
    testIgnore: [/auth\.setup\.ts$/, /login\..*\.spec\.ts$/],
  }));

export default defineConfig({
  testDir: './tests',
  // Failure artifacts (traces, screenshots, videos) land under the story's own
  // folder too, so a story-scoped run's output doesn't sit alongside another's.
  outputDir: relTestResultsDir(storyId),
  // This app's local dev server takes ~20s+ to first-render a CMS page even
  // warm (large unminified bundle) -- defaults are bumped accordingly.
  timeout: 60_000,
  fullyParallel: true,
  retries: 1, // one retry to separate real bugs from flakes before they hit the report
  workers: isWatchMode ? 1 : process.env.CI ? 2 : undefined,

  reporter: [
    ['list'],
    ['json', { outputFile: relPlaywrightResults(storyId) }],
    ['html', { outputFolder: relHtmlReportDir(storyId), open: 'never' }],
  ],

  // Visual-regression baselines. Committed per environment (they're the
  // reference images a run diffs against), stored next to the specs under
  // tests/generated/<storyId>/__screenshots__/<spec>/<name>-<project>.png --
  // {testFileDir} keeps them inside the story's own folder, so one story's
  // baselines are never diffed against another's. Opt in from a spec with
  // `await expect(page).toHaveScreenshot('dashboard.png')`; update baselines
  // after an intentional UI change with `npm run test:update-snapshots`.
  // maxDiffPixelRatio tolerates sub-percent anti-aliasing noise so a real
  // layout break trips it but font-hinting jitter doesn't.
  snapshotPathTemplate: '{testFileDir}/__screenshots__/{testFileName}/{arg}-{projectName}{ext}',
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
      // Scoped to one story's folder when QA_STORY is set; otherwise every
      // story's specs run (full regression).
      ...(storyGlob ? { testMatch: storyGlob } : {}),
      testIgnore: [/auth\.setup\.ts$/, /login\..*\.spec\.ts$/],
    },
    // A separate, unauthenticated project for testing the login form itself
    // (wrong password, empty fields) — deliberately does NOT reuse storageState.
    // Login specs are app-level rather than story-level, so a story-scoped run
    // skips this project entirely instead of re-testing login every time.
    ...(storyId ? [] : [{
      name: 'unauthenticated',
      use: { ...devices['Desktop Chrome'] },
      testMatch: /login\..*\.spec\.ts$/,
    }]),
    // Extra browsers, opt-in via QA_BROWSERS (see EXTRA_BROWSERS above).
    ...extraBrowserProjects,
  ],
});
