import { test as base, expect } from '@playwright/test';

// Thin wrapper around the base Playwright test object -- every generated
// spec imports test/expect from here instead of '@playwright/test' directly,
// so there's one place to hook cross-cutting run behavior.
//
// Currently: an optional "watch mode" (QA_WATCH=1, set by `npm run
// test:watch`) that shows a full-screen PASSED/FAILED banner on the page for
// 3.5s right before Playwright's own teardown closes it, so a human
// watching a headed, single-worker, slowed-down (see playwright.config.ts's
// slowMo) run can actually see each test's outcome before its tab closes and
// the next one opens. This is a no-op (near-zero overhead) when QA_WATCH
// isn't set, so it's safe to import in every spec, not just watch-mode runs.
//
// Implemented as an auto fixture (auto: true) rather than test.afterEach --
// afterEach registers to whichever file's suite calls it, so it wouldn't
// reliably apply across every spec file that merely imports this module.
// An auto fixture runs for every test using this `test` object regardless
// of which file defines it; the code after `await use()` runs during
// teardown, once testInfo.status is already set.
export const test = base.extend<{ qaWatchOverlay: void }>({
  qaWatchOverlay: [
    async ({ page }, use, testInfo) => {
      await use();
      if (!process.env.QA_WATCH) return;

      const passed = testInfo.status === testInfo.expectedStatus;
      const label = passed ? 'TEST PASSED' : 'TEST FAILED';
      const color = passed ? '#1a7f37' : '#cf222e';
      try {
        await page.evaluate(
          ({ label, color }) => {
            const overlay = document.createElement('div');
            overlay.textContent = label;
            overlay.style.cssText =
              'position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;' +
              `justify-content:center;font:bold 56px -apple-system,sans-serif;color:#fff;background:${color};`;
            document.body.appendChild(overlay);
          },
          { label, color }
        );
        await page.waitForTimeout(3_500);
      } catch {
        // page/context may already be gone (e.g. a crash) -- nothing to
        // show, and not worth failing the test over.
      }
    },
    { auto: true },
  ],
});

export { expect };
