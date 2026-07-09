import { test, expect } from '@playwright/test';
import { tableRows, rowCells, clickEditIcon, waitForListLoaded } from '../support/listing-helpers';

test('TC-003: edit icon navigates to the Edit form in edit mode for the correct record', async ({ page }) => {
  await page.goto('/cms/nirf-data/other-details?college_id=2');
  await waitForListLoaded(page);

  const count = await tableRows(page).count();
  test.skip(count === 0, 'no records available for college_id=2 to exercise edit against');

  const { id } = await rowCells(page, 0);
  await clickEditIcon(page, 0);

  await expect(page).toHaveURL(new RegExp(`/cms/nirf-data/other-details-form\\?mode=edit&record_id=${id}(&|$)`));
  await expect(page).toHaveURL(/college_id=2/);
});
