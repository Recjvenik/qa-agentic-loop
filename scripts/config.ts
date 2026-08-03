/**
 * scripts/config.ts
 *
 * Single source of truth for per-clone configuration. Everything that used to
 * be hardcoded to one CMS -- the app's dev-server URL, its login form
 * selectors, which env vars hold credentials -- now comes from here, read
 * from qa.config.json (gitignored, copied from qa.config.example.json and
 * edited by hand per clone).
 *
 * Design goals:
 *  - Zero-config still works: with no qa.config.json at all, defaults match
 *    the tool's original behavior (localhost:3000, /login, APP_QA_* creds),
 *    so a fresh clone runs the shipped example specs out of the box.
 *  - Runtime override preserved: QA_BASE_URL always wins over the file, same
 *    as before, for one-off `QA_BASE_URL=... npm test` runs.
 *  - Backward compatible: the old CMS_QA_USERNAME/PASSWORD env-var names are
 *    honored as a fallback so existing .env files don't break.
 *
 * Both playwright.config.ts and the scripts import from here, so there's one
 * place the config shape is defined and validated.
 */

import fs from 'fs';
import path from 'path';

if (fs.existsSync('.env')) process.loadEnvFile('.env');

const ROOT = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(ROOT, 'qa.config.json');

export interface QaAuthConfig {
  enabled: boolean;
  loginPath: string;
  usernameEnv: string;
  passwordEnv: string;
  usernameLabel?: string;
  passwordLabel?: string;
  submitLabel?: string;
  successHeading?: string;
}

export interface QaConfig {
  app: {
    name: string;
    path: string;
    baseURL: string;
  };
  auth: QaAuthConfig;
  jira: {
    enabled: boolean;
  };
}

const DEFAULTS: QaConfig = {
  app: {
    name: 'app',
    path: '',
    baseURL: 'http://localhost:3000',
  },
  auth: {
    enabled: true,
    loginPath: '/login',
    usernameEnv: 'APP_QA_USERNAME',
    passwordEnv: 'APP_QA_PASSWORD',
  },
  jira: {
    enabled: false,
  },
};

// True when a qa.config.json exists on disk (vs. running on pure defaults).
export function configExists(): boolean {
  return fs.existsSync(CONFIG_PATH);
}

export function configPath(): string {
  return CONFIG_PATH;
}

let cached: QaConfig | null = null;

/**
 * Load qa.config.json merged over defaults. Missing file -> pure defaults
 * (zero-config). A malformed file is a hard error (better to fail loudly than
 * silently run against the wrong app). QA_BASE_URL always overrides the file.
 */
export function loadConfig(): QaConfig {
  if (cached) return cached;

  let fileConfig: Partial<QaConfig> = {};
  if (fs.existsSync(CONFIG_PATH)) {
    try {
      fileConfig = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    } catch (e) {
      throw new Error(
        `qa.config.json is not valid JSON: ${(e as Error).message}\n` +
        `Fix it, or delete it and copy qa.config.example.json again.`
      );
    }
  }

  const merged: QaConfig = {
    app: { ...DEFAULTS.app, ...(fileConfig.app || {}) },
    auth: { ...DEFAULTS.auth, ...(fileConfig.auth || {}) },
    jira: { ...DEFAULTS.jira, ...(fileConfig.jira || {}) },
  };

  // Runtime override, preserved from the original playwright.config.ts.
  if (process.env.QA_BASE_URL) merged.app.baseURL = process.env.QA_BASE_URL;

  cached = merged;
  return merged;
}

/**
 * Resolve login credentials from the env-var names the config points at,
 * falling back to the legacy CMS_QA_* names so pre-existing .env files keep
 * working. Returns undefined for a value that isn't set anywhere -- callers
 * decide whether that's fatal (it is for a real run, not for typechecking).
 */
export function resolveCredentials(auth: QaAuthConfig): {
  username: string | undefined;
  password: string | undefined;
} {
  const username =
    process.env[auth.usernameEnv] ?? process.env.CMS_QA_USERNAME;
  const password =
    process.env[auth.passwordEnv] ?? process.env.CMS_QA_PASSWORD;
  return { username, password };
}
