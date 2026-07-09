import { test, expect } from '@playwright/test';
import { emptyState } from '../support/listing-helpers';

// A filter combination guaranteed to return zero records depends on live
// backend seed data we don't control, so the empty state is exercised by
// intercepting the list API response instead of hunting for a real
// zero-match filter combo -- deterministic either way, and this is exactly
// the response shape the component already renders from (rows = data.results).
test('TC-004: empty state shown when filters produce no matching records', async ({ page }) => {
  await page.route('**/api/1/cms/nirf-rankings/**', async (route) => {
    const url = new URL(route.request().url());
    // Only the list endpoint, not the sibling filter-options endpoint
    // (.../nirf-rankings/filters) which returns a different response shape.
    if (route.request().method() !== 'GET' || url.pathname.endsWith('/filters')) {
      return route.continue();
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ result: true, data: { results: [], current: 1, lastPage: 1, itemsOnPage: 10, total: 0 } }),
    });
  });

  await page.goto('/cms/nirf-data/other-details?college_id=2');

  await expect(page.locator('.nirf-table')).toHaveCount(0);
  await expect(emptyState(page)).toBeVisible();
  await expect(emptyState(page)).toContainText('No Records Available');
  await expect(emptyState(page)).toContainText('No NIRF data found for the selected filters.');
});
