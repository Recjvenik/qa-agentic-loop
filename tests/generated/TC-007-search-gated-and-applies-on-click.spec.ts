import { test, expect } from '@playwright/test';
import { getReactSelectOptionLabels, isSearchButtonDisabled, selectReactSelectOption } from '../support/field-helpers';
import { clickSearch, tableRows, waitForListLoaded } from '../support/listing-helpers';

test('TC-007: Search button is gated on filter selection and applies AND filtering only on click', async ({ page }) => {
  await page.goto('/cms/nirf-data/other-details?college_id=2');
  await waitForListLoaded(page);

  expect(await isSearchButtonDisabled(page)).toBe(true);

  const initialRowCount = await tableRows(page).count();

  const yearOptions = await getReactSelectOptionLabels(page, 'NIRF Report Year');
  test.skip(yearOptions.length === 0, 'no report year options returned for college_id=2');
  await selectReactSelectOption(page, 'NIRF Report Year', yearOptions[0]);

  // Selecting alone must not refetch/change the list -- only update options.
  expect(await isSearchButtonDisabled(page)).toBe(false);
  await expect(tableRows(page)).toHaveCount(initialRowCount);

  const domainOptions = await getReactSelectOptionLabels(page, 'Domain');
  test.skip(domainOptions.length === 0, 'no domain options returned for college_id=2');
  await selectReactSelectOption(page, 'Domain', domainOptions[0]);
  await expect(tableRows(page)).toHaveCount(initialRowCount);

  const [listResponse] = await Promise.all([
    page.waitForResponse((res) => res.url().includes('/nirf-rankings') && !res.url().includes('/filters') && res.request().method() === 'GET'),
    clickSearch(page),
  ]);
  const requestUrl = new URL(listResponse.url());
  expect(requestUrl.searchParams.get('ranking_year')).toBeTruthy();
  expect(requestUrl.searchParams.get('domain_id')).toBeTruthy();
});
