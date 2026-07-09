const playwright = require('eslint-plugin-playwright');
const tsParser = require('@typescript-eslint/parser');

module.exports = [
  {
    files: ['tests/**/*.ts'],
    ...playwright.configs['flat/recommended'],
    languageOptions: {
      ...playwright.configs['flat/recommended'].languageOptions,
      parser: tsParser,
    },
  },
  {
    // Playwright's *.setup.ts `setup(...)` callback runs exactly like
    // test() but eslint-plugin-playwright's recommended config doesn't
    // recognize the `test as setup` alias -- known plugin limitation, not
    // a real anti-pattern. Scoped narrowly to setup files only.
    files: ['tests/setup/*.setup.ts'],
    rules: {
      'playwright/no-standalone-expect': 'off',
    },
  },
];
