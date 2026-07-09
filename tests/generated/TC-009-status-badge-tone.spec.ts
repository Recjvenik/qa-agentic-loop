import { test, expect } from '@playwright/test';
import { row, tableRows, waitForListLoaded } from '../support/listing-helpers';

test('TC-009: status badge tone matches publishing status (Published=green, Unpublished=amber)', async ({ page }) => {
  await page.goto('/cms/nirf-data/other-details?college_id=2');
  await waitForListLoaded(page);

  const count = await tableRows(page).count();
  test.skip(count === 0, 'no records available for college_id=2 to check badge tone against');

  const badgeClassByStatus: Record<string, string> = {
    Published: 'nirf-badge-green',
    Unpublished: 'nirf-badge-amber',
  };

  for (let i = 0; i < count; i++) {
    const badge = row(page, i).locator('.nirf-badge');
    const text = (await badge.innerText()).trim();
    const classAttr = (await badge.getAttribute('class')) || '';
    const expectedClass = badgeClassByStatus[text];
    expect(expectedClass, `unexpected status badge text "${text}"`).toBeTruthy();
    expect(classAttr).toContain(expectedClass);
  }
});
