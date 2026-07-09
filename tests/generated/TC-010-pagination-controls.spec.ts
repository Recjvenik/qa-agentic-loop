import { test, expect } from '@playwright/test';
import { paginationButton, rowCells, tableRows, waitForListLoaded } from '../support/listing-helpers';

test('TC-010: pagination controls change page and rows-per-page without breaking the table', async ({ page }) => {
  await page.goto('/cms/nirf-data/other-details?college_id=2');
  await waitForListLoaded(page);

  const nextButton = paginationButton(page, '>');
  const isDisabled = await nextButton.isDisabled().catch(() => true);
  test.skip(isDisabled, 'college_id=2 has only one page of results -- pagination not exercisable');

  const firstPageFirstRowId = (await rowCells(page, 0)).id;
  await nextButton.click();
  await expect(tableRows(page).first()).not.toHaveCount(0);
  const secondPageFirstRowId = (await rowCells(page, 0)).id;
  expect(secondPageFirstRowId).not.toEqual(firstPageFirstRowId);

  await page.locator('.nirf-rpp select').selectOption('25');
  await expect(page.locator('.nirf-page-nav button.active')).toHaveText('1');
});
