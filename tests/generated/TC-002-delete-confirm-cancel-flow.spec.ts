import { test, expect } from '@playwright/test';
import {
  tableRows,
  rowCells,
  clickDeleteIcon,
  deleteModal,
  cancelDelete,
  confirmDelete,
  expectToast,
  waitForListLoaded,
} from '../support/listing-helpers';

test('TC-002: delete confirmation modal cancel/confirm flow removes the record', async ({ page }) => {
  await page.goto('/cms/nirf-data/other-details?college_id=2');
  await waitForListLoaded(page);

  const count = await tableRows(page).count();
  test.skip(count === 0, 'no records available for college_id=2 to exercise delete against');

  const { id: targetId } = await rowCells(page, 0);

  // Cancel path: modal opens, cancel closes it, row untouched.
  await clickDeleteIcon(page, 0);
  await expect(deleteModal(page)).toBeVisible();
  await expect(deleteModal(page)).toContainText('Are you sure you want to delete this record? This action cannot be undone.');
  await cancelDelete(page);
  await expect(deleteModal(page)).toBeHidden();
  await expect(tableRows(page)).toHaveCount(count);

  // Confirm path: same row deleted, toast shown, row removed.
  await clickDeleteIcon(page, 0);
  await confirmDelete(page);
  await expectToast(page, 'Record deleted successfully');
  await expect(deleteModal(page)).toBeHidden();

  const remainingIds = await page.locator('.nirf-table tbody tr td:first-child').allInnerTexts();
  expect(remainingIds).not.toContain(targetId);
});
