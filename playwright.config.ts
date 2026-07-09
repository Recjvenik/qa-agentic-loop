import fs from 'fs';
import { defineConfig, devices } from '@playwright/test';

if (fs.existsSync('.env')) process.loadEnvFile('.env');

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

export default defineConfig({
  testDir: './tests',
  // This app's local dev server takes ~20s+ to first-render a CMS page even
  // warm (large unminified bundle) -- defaults are bumped accordingly.
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  retries: 1, // one retry to separate real bugs from flakes before they hit the report
  workers: process.env.CI ? 2 : undefined,

  reporter: [
    ['list'],
    ['json', { outputFile: 'qa-artifacts/playwright-results.json' }],
    ['html', { outputFolder: 'playwright-report', open: 'never' }],
  ],

  use: {
    baseURL: process.env.QA_BASE_URL || 'http://localhost:3000',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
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
    // Add more browsers once the suite is stable:
    // { name: 'webkit', use: { ...devices['Desktop Safari'] } },
    // { name: 'mobile-chrome', use: { ...devices['Pixel 7'] } },
  ],
});
