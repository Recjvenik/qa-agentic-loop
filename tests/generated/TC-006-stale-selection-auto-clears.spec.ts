import { test, expect } from '@playwright/test';
import { getReactSelectOptionLabels, getReactSelectValue, selectReactSelectOption } from '../support/field-helpers';
import { waitForListLoaded } from '../support/listing-helpers';

// PRD AC: "If a selected value becomes invalid due to another filter, it is
// automatically cleared." Code review of otherDetailsPages.js found no such
// clearing logic anywhere (handleReportYearChange/handleDomainChange/
// handleStatusChange only update their own field and refetch options;
// clearFilters -- the Clear button -- is the only place all three are
// reset). This test is written from the AC and is expected to fail against
// current code; a failure here should be triaged as a real product gap,
// not a test bug.
test('TC-006: a selection that becomes invalid due to another filter change is automatically cleared', async ({ page }) => {
  await page.goto('/cms/nirf-data/other-details?college_id=2');
  await waitForListLoaded(page);

  const domainOptions = await getReactSelectOptionLabels(page, 'Domain');
  test.skip(domainOptions.length === 0, 'no domain options returned for college_id=2');
  const chosenDomain = domainOptions[0];
  await selectReactSelectOption(page, 'Domain', chosenDomain);

  const yearOptions = await getReactSelectOptionLabels(page, 'NIRF Report Year');
  test.skip(yearOptions.length === 0, 'no report year options returned for college_id=2');

  // Selecting a year re-narrows the year options themselves (server-driven),
  // so a candidate from the original snapshot can go stale mid-loop -- if we
  // click blindly, we click for text that's no longer in the menu and hang
  // for the full test timeout. Re-check freshness right before each attempt.
  let invalidatingYear: string | null = null;
  const attempts = yearOptions.slice(0, 5);
  for (const year of attempts) {
    const currentYearOptions = await getReactSelectOptionLabels(page, 'NIRF Report Year');
    if (!currentYearOptions.includes(year)) continue;

    await selectReactSelectOption(page, 'NIRF Report Year', year);
    await page.waitForResponse((res) => res.url().includes('/nirf-rankings/filters') && res.request().method() === 'GET');
    const domainOptionsForYear = await getReactSelectOptionLabels(page, 'Domain');
    if (!domainOptionsForYear.includes(chosenDomain)) {
      invalidatingYear = year;
      break;
    }
  }

  test.skip(!invalidatingYear, 'no Report Year in this dataset invalidates the selected Domain -- cannot exercise this AC with current data');

  const domainValueAfter = await getReactSelectValue(page, 'Domain');
  expect(domainValueAfter).toBeNull();
});
