/**
 * scripts/checks.ts
 *
 * Environment health checks shared by `npm run init` (final validation step)
 * and `npm run doctor` (standalone, re-runnable). Each check returns a plain
 * result so both callers can render the same green/red checklist -- the whole
 * point is to fail loudly at setup time instead of at first test run, which is
 * where new users otherwise give up.
 */

import fs from 'fs';
import path from 'path';
import { loadConfig, resolveCredentials, configExists } from './config';

export type CheckLevel = 'ok' | 'warn' | 'fail';

export interface CheckResult {
  label: string;
  level: CheckLevel;
  detail: string;
}

const ROOT = path.resolve(__dirname, '..');

// Node's built-in fetch (Node 18+) with a timeout, so an unreachable URL
// doesn't hang the whole check for the default TCP timeout.
async function fetchWithTimeout(url: string, ms: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function runChecks(): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  const cfg = loadConfig();

  // 1. qa.config.json present?
  results.push(
    configExists()
      ? { label: 'qa.config.json', level: 'ok', detail: 'found' }
      : {
          label: 'qa.config.json',
          level: 'warn',
          detail: 'not found -- running on defaults; run "npm run init" to configure',
        }
  );

  // 2. .env present?
  const hasEnv = fs.existsSync(path.join(ROOT, '.env'));
  results.push(
    hasEnv
      ? { label: '.env file', level: 'ok', detail: 'found' }
      : { label: '.env file', level: 'warn', detail: 'not found -- credentials unavailable until created' }
  );

  // 3. Playwright browser installed?
  const chromiumInstalled = (() => {
    const cacheDirs = [
      path.join(process.env.HOME || '', '.cache', 'ms-playwright'),
      path.join(process.env.LOCALAPPDATA || '', 'ms-playwright'),
    ];
    return cacheDirs.some(
      (d) => d && fs.existsSync(d) && fs.readdirSync(d).some((f) => f.startsWith('chromium'))
    );
  })();
  results.push(
    chromiumInstalled
      ? { label: 'Playwright Chromium', level: 'ok', detail: 'installed' }
      : { label: 'Playwright Chromium', level: 'fail', detail: 'not installed -- run "npm run install:browsers"' }
  );

  // 4. App source path exists (if configured)?
  if (cfg.app.path) {
    const abs = path.resolve(ROOT, cfg.app.path);
    results.push(
      fs.existsSync(abs)
        ? { label: 'App source path', level: 'ok', detail: cfg.app.path }
        : { label: 'App source path', level: 'fail', detail: `"${cfg.app.path}" does not exist (relative to this repo)` }
    );
  } else {
    results.push({ label: 'App source path', level: 'warn', detail: 'not set in qa.config.json' });
  }

  // 5. App dev server reachable at baseURL?
  try {
    const res = await fetchWithTimeout(cfg.app.baseURL, 4000);
    results.push({
      label: 'App dev server',
      level: 'ok',
      detail: `${cfg.app.baseURL} responded (${res.status})`,
    });
  } catch {
    results.push({
      label: 'App dev server',
      level: 'fail',
      detail: `${cfg.app.baseURL} not reachable -- start the app's dev server (or fix baseURL)`,
    });
  }

  // 6. Login credentials present (if auth enabled)?
  if (cfg.auth.enabled) {
    const { username, password } = resolveCredentials(cfg.auth);
    results.push(
      username && password
        ? { label: 'Login credentials', level: 'ok', detail: `${cfg.auth.usernameEnv} / ${cfg.auth.passwordEnv} set` }
        : {
            label: 'Login credentials',
            level: 'fail',
            detail: `${cfg.auth.usernameEnv} / ${cfg.auth.passwordEnv} not set in .env`,
          }
    );
  }

  // 7. Jira credentials (only if Jira enabled)?
  if (cfg.jira.enabled) {
    const haveJira = !!(process.env.JIRA_BASE_URL && process.env.JIRA_EMAIL && process.env.JIRA_API_TOKEN);
    results.push(
      haveJira
        ? { label: 'Jira credentials', level: 'ok', detail: 'JIRA_BASE_URL / JIRA_EMAIL / JIRA_API_TOKEN set' }
        : {
            label: 'Jira credentials',
            level: 'fail',
            detail: 'Jira enabled but JIRA_BASE_URL/JIRA_EMAIL/JIRA_API_TOKEN missing in .env',
          }
    );
  }

  return results;
}

const ICON: Record<CheckLevel, string> = { ok: '✓', warn: '!', fail: '✗' };

export function printChecks(results: CheckResult[]): void {
  console.log('');
  for (const r of results) {
    console.log(`  ${ICON[r.level]}  ${r.label.padEnd(22)} ${r.detail}`);
  }
  console.log('');
}

// True when nothing is at 'fail' level (warnings are fine to proceed past).
export function checksPass(results: CheckResult[]): boolean {
  return !results.some((r) => r.level === 'fail');
}
