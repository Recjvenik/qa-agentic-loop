import { test, expect } from '@playwright/test';
import { tableRows, rowCells, parseDisplayDate, waitForListLoaded } from '../support/listing-helpers';

test('TC-001: listing loads with correct columns, header, and default sort (Updated desc)', async ({ page }) => {
  await page.goto('/cms/nirf-data/other-details?college_id=2');
  await waitForListLoaded(page);

  await expect(page.locator('.nirf-title')).toHaveText('NIRF Other Details');
  await expect(page.locator('.nirf-table-title')).toContainText('NIRF Other Details');

  const headers = await page.locator('.nirf-table thead th').allInnerTexts();
  expect(headers).toEqual(['ID', 'NIRF Report Year', 'Domain', 'Created', 'Updated', 'Status', 'Action']);

  const count = await tableRows(page).count();
  if (count < 2) {
    test.info().annotations.push({ type: 'note', description: `only ${count} row(s) returned for college_id=2 -- sort order not verifiable` });
    return;
  }

  const updatedDates: Date[] = [];
  for (let i = 0; i < count; i++) {
    const cells = await rowCells(page, i);
    updatedDates.push(parseDisplayDate(cells.updated));
  }
  for (let i = 0; i < updatedDates.length - 1; i++) {
    expect(updatedDates[i].getTime()).toBeGreaterThanOrEqual(updatedDates[i + 1].getTime());
  }
});
