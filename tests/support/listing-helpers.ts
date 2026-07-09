import { Page, Locator, expect } from '@playwright/test';
import { APP_PREFIX } from './app-config';

// Helpers for the NIRF Other Details listing page (otherDetailsPages.js).
// Table has no data-testid/aria attributes beyond icon-button `title`s, so
// rows/cells are located structurally; the delete modal and toast have no
// role="dialog"/"alert" (verified against nirfModals.js / nirfShared.js), so
// they're targeted by class + text rather than getByRole.

export function tableRows(page: Page): Locator {
  return page.locator(`.${APP_PREFIX}-table tbody tr`);
}

// The list's first fetch briefly renders as 0 rows while nirfOtherDetailListLoading
// is true -- callers that snapshot a "before" row count must wait past this,
// or they'll capture 0 instead of the real baseline. Polls for a positive
// signal (rows or the real empty state) rather than "Loading..." being
// hidden -- that element doesn't exist at all before React's first render,
// so toBeHidden() on it passes trivially before the fetch even starts.
export async function waitForListLoaded(page: Page) {
  await expect(async () => {
    const hasRows = await tableRows(page).count();
    const hasRealEmptyState = await emptyState(page).count();
    expect(hasRows > 0 || hasRealEmptyState > 0).toBe(true);
  }).toPass({ timeout: 25_000 });
}

export async function rowCount(page: Page): Promise<number> {
  return tableRows(page).count();
}

export function row(page: Page, index: number): Locator {
  return tableRows(page).nth(index);
}

export async function rowCells(page: Page, index: number) {
  const cells = row(page, index).locator('td');
  const [id, year, domain, created, updated, status] = await cells.allInnerTexts();
  return { id, year, domain, created, updated, status };
}

// All first-column (id) cells across every visible row -- used by tests
// that need to assert a specific row's id is gone/present after a mutation
// without re-deriving the `.${APP_PREFIX}-table` selector themselves.
export function idCells(page: Page): Locator {
  return tableRows(page).locator('td:first-child');
}

export async function clickEditIcon(page: Page, index: number) {
  await row(page, index).getByRole('button', { name: 'Edit' }).click();
}

export async function clickDeleteIcon(page: Page, index: number) {
  await row(page, index).getByRole('button', { name: 'Delete' }).click();
}

export function emptyState(page: Page): Locator {
  return page.locator(`.${APP_PREFIX}-empty`, { hasText: 'No Records Available' });
}

export function deleteModal(page: Page): Locator {
  return page.locator(`.${APP_PREFIX}-modal-box`, { hasText: 'Delete Record' });
}

export async function confirmDelete(page: Page) {
  await deleteModal(page).getByRole('button', { name: 'Delete', exact: true }).click();
}

export async function cancelDelete(page: Page) {
  await deleteModal(page).getByRole('button', { name: 'Cancel' }).click();
}

export async function expectToast(page: Page, message: string) {
  await expect(page.locator(`.${APP_PREFIX}-toast`, { hasText: message })).toBeVisible();
}

// Pagination buttons render symbol-only text ("|<", "<", ">", ">|") with no
// aria-label -- match on the exact symbol, not a semantic name.
export function paginationButton(page: Page, symbol: '|<' | '<' | '>' | '>|') {
  return page.locator(`.${APP_PREFIX}-table-wrap`).getByRole('button', { name: symbol, exact: true });
}

export async function clickSearch(page: Page) {
  await page.getByRole('button', { name: 'Search', exact: true }).click();
}

export async function clickClear(page: Page) {
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
}

// Parses "MMM D, YYYY" (formatDisplayDate's toLocaleDateString output) back
// into a Date for descending-sort assertions.
export function parseDisplayDate(text: string): Date {
  return new Date(text);
}
