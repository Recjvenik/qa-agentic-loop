import { test, expect } from '@playwright/test';
import {
  tableRows,
  rowCells,
  idCells,
  clickDeleteIcon,
  deleteModal,
  cancelDelete,
  confirmDelete,
  expectToast,
  waitForListLoaded,
} from '../support/listing-helpers';

// This test permanently deletes a real record, so it targets a configurable
// sandbox college id rather than whatever college_id other specs happen to
// use -- see TEST_DATA_STRATEGY.md for what "sandbox" means here and why.
const SANDBOX_COLLEGE_ID = process.env.QA_NIRF_SANDBOX_COLLEGE_ID || '2';

test('TC-002: delete confirmation modal cancel/confirm flow removes the record', async ({ page }) => {
  await page.goto(`/cms/nirf-data/other-details?college_id=${SANDBOX_COLLEGE_ID}`);
  await waitForListLoaded(page);

  const count = await tableRows(page).count();
  // Require 2+, not 1+: this test deletes one row every time it runs, so a
  // 1-row minimum would let it drain the sandbox to 0 and then permanently
  // skip on every future run instead of ever failing loudly. See
  // TEST_DATA_STRATEGY.md for the reseeding story.
  test.skip(
    count < 2,
    `need at least 2 existing records at college_id=${SANDBOX_COLLEGE_ID} to safely exercise delete -- see TEST_DATA_STRATEGY.md`
  );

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

  const remainingIds = await idCells(page).allInnerTexts();
  expect(remainingIds).not.toContain(targetId);
});
