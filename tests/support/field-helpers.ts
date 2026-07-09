import { Page, expect } from '@playwright/test';

// Helpers for react-select fields rendered via nirfShared.js's `Field` +
// `SelectField` (classNamePrefix="nirf-select"). The wrapping <label> is not
// wired via htmlFor, so fields are located by their `.nirf-field` container
// (found via the visible label text), not getByLabel. The dropdown menu
// portals to document.body (menuPortalTarget), so once opened, menu options
// are searched globally on `page`, not scoped to the field container.

function fieldContainer(page: Page, fieldLabel: string) {
  return page.locator('.nirf-field', { has: page.getByText(fieldLabel, { exact: true }) }).first();
}

export async function selectReactSelectOption(page: Page, fieldLabel: string, optionLabel: string) {
  const field = fieldContainer(page, fieldLabel);
  const menu = page.locator('.nirf-select__menu');
  // Clicking the control toggles the menu -- if a prior interaction left it
  // open, clicking again would close it instead of opening it.
  if (await menu.isVisible().catch(() => false)) {
    await page.keyboard.press('Escape');
  }
  await field.locator('.nirf-select__dropdown-indicator').click();
  await expect(menu).toBeVisible();
  await menu.getByText(optionLabel, { exact: true }).click();
}

export async function clearReactSelect(page: Page, fieldLabel: string) {
  const field = fieldContainer(page, fieldLabel);
  await field.locator('.nirf-select__clear-indicator').click();
}

export async function getReactSelectValue(page: Page, fieldLabel: string): Promise<string | null> {
  const field = fieldContainer(page, fieldLabel);
  const singleValue = field.locator('.nirf-select__single-value');
  if (await singleValue.count()) return singleValue.innerText();
  return null; // placeholder ("Select...") is showing -- no value selected
}

export async function getReactSelectOptionLabels(page: Page, fieldLabel: string): Promise<string[]> {
  const field = fieldContainer(page, fieldLabel);
  await field.locator('.nirf-select__control').click();
  const menu = page.locator('.nirf-select__menu');
  await expect(menu).toBeVisible();
  const labels = await menu.locator('.nirf-select__option').allInnerTexts();
  await page.keyboard.press('Escape');
  return labels;
}

export async function isSearchButtonDisabled(page: Page): Promise<boolean> {
  return page.getByRole('button', { name: 'Search', exact: true }).isDisabled();
}
