import { test, expect } from '@playwright/test';
import { getReactSelectOptionLabels, getReactSelectValue, selectReactSelectOption } from '../support/field-helpers';
import { clickClear, clickSearch, tableRows, waitForListLoaded } from '../support/listing-helpers';

test('TC-008: Clear resets all filters, dropdown options, and restores the full dataset', async ({ page }) => {
  await page.goto('/cms/nirf-data/other-details?college_id=2');
  await waitForListLoaded(page);

  const initialRowCount = await tableRows(page).count();
  const initialDomainOptions = await getReactSelectOptionLabels(page, 'Domain');

  const yearOptions = await getReactSelectOptionLabels(page, 'NIRF Report Year');
  test.skip(yearOptions.length === 0, 'no report year options returned for college_id=2');
  await selectReactSelectOption(page, 'NIRF Report Year', yearOptions[0]);

  const domainOptions = await getReactSelectOptionLabels(page, 'Domain');
  test.skip(domainOptions.length === 0, 'no domain options returned for college_id=2');
  await selectReactSelectOption(page, 'Domain', domainOptions[0]);

  await clickSearch(page);

  await Promise.all([
    page.waitForResponse((res) => res.url().includes('/nirf-rankings/filters') && res.request().method() === 'GET'),
    page.waitForResponse((res) => res.url().includes('/nirf-rankings') && !res.url().includes('/filters') && res.request().method() === 'GET'),
    clickClear(page),
  ]);

  expect(await getReactSelectValue(page, 'NIRF Report Year')).toBeNull();
  expect(await getReactSelectValue(page, 'Domain')).toBeNull();
  expect(await getReactSelectValue(page, 'Publishing Status')).toBeNull();

  const resetDomainOptions = await getReactSelectOptionLabels(page, 'Domain');
  expect(resetDomainOptions).toEqual(initialDomainOptions);

  await expect(tableRows(page)).toHaveCount(initialRowCount);
});
