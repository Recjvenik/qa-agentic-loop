import fs from 'fs';
import { test as setup, expect } from '@playwright/test';

// Logs in once and saves the session (cookies) to storageState.json so every
// other test starts already authenticated.
//
// CMS auth is cookie-based (ncms_c360_jwt_access, ncms_c360_jwt_refresh,
// ncms_session_cookie, ncms_cloudfront, ncms_sessionid), set client-side via
// JS after the login API responds -- there's no server Set-Cookie header to
// call directly.
//
// Local login is currently broken against the dev server, so this prefers a
// pre-captured session (tests/setup/session-cookies.local.json, gitignored --
// grab it from an authenticated browser session's devtools) and injects
// those cookies straight into the browser context instead of driving the UI.
// Falls back to the real login form once that's fixed locally.

const STORAGE_STATE_PATH = 'tests/setup/storageState.json';
const SESSION_COOKIES_PATH = 'tests/setup/session-cookies.local.json';
const COOKIE_DOMAIN = new URL(process.env.QA_BASE_URL || 'http://localhost:3000').hostname;

setup('authenticate', async ({ page, context }) => {
  if (fs.existsSync(SESSION_COOKIES_PATH)) {
    const cookies = JSON.parse(fs.readFileSync(SESSION_COOKIES_PATH, 'utf8'));
    await context.addCookies(
      Object.entries(cookies).map(([name, value]) => ({
        name,
        value: String(value),
        domain: COOKIE_DOMAIN,
        path: '/',
      }))
    );
    await context.storageState({ path: STORAGE_STATE_PATH });
    return;
  }

  await page.goto('/cms/login');
  await page.getByPlaceholder('User Name').fill(process.env.CMS_QA_USERNAME || '');
  await page.getByPlaceholder('Password').fill(process.env.CMS_QA_PASSWORD || '');
  await page.getByRole('button', { name: 'Log In' }).click();

  // Login triggers a page reload once cookies are set; wait for the CMS
  // shell to be reachable again rather than a specific heading.
  await page.waitForURL(/\/cms(\/|$)/, { timeout: 15_000 });
  await expect(page.locator('body')).not.toContainText('Log In', { timeout: 15_000 });

  await context.storageState({ path: STORAGE_STATE_PATH });
});
