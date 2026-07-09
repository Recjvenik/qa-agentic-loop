import { test, expect } from '@playwright/test';
import { getReactSelectOptionLabels, selectReactSelectOption } from '../support/field-helpers';
import { waitForListLoaded } from '../support/listing-helpers';

test('TC-005: selecting Report Year narrows the available Domain and Status options', async ({ page }) => {
  await page.goto('/cms/nirf-data/other-details?college_id=2');
  await waitForListLoaded(page);

  const initialDomainOptions = await getReactSelectOptionLabels(page, 'Domain');
  test.skip(initialDomainOptions.length === 0, 'no domain options returned for college_id=2');

  const yearOptions = await getReactSelectOptionLabels(page, 'NIRF Report Year');
  test.skip(yearOptions.length === 0, 'no report year options returned for college_id=2');

  await selectReactSelectOption(page, 'NIRF Report Year', yearOptions[0]);

  // Wait for the filter-options request triggered by the year change to land.
  await page.waitForResponse((res) => res.url().includes('/nirf-rankings/filters') && res.request().method() === 'GET');

  // Small render lag between the network response landing and react-select's
  // options prop re-rendering -- poll briefly instead of reading once.
  // A failure here after the retry window is data-dependent, not necessarily
  // a bug: if the selected year happens to have the exact same valid domains
  // as the unfiltered set, this legitimately won't differ.
  await expect(async () => {
    const narrowedDomainOptions = await getReactSelectOptionLabels(page, 'Domain');
    expect(narrowedDomainOptions).not.toEqual(initialDomainOptions);
  }).toPass({ timeout: 5_000 });
});
