import { test, expect } from '@playwright/test';

test("TC-011: 'Add NIRF Data +' link navigates to the Add form for the same college", async ({ page }) => {
  await page.goto('/cms/nirf-data/other-details?college_id=2');

  await page.getByRole('link', { name: 'Add NIRF Data +' }).click();

  await expect(page).toHaveURL(/\/cms\/nirf-data\/other-details-form/);
  await expect(page).toHaveURL(/college_id=2/);
  await expect(page).not.toHaveURL(/mode=edit/);
  await expect(page).not.toHaveURL(/record_id=/);
});
