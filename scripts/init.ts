#!/usr/bin/env node
/**
 * scripts/init.ts  --  `npm run init`
 *
 * One interactive command that gets a fresh clone from "just downloaded" to
 * "ready to run its first loop", replacing the hand-edit-.env-and-guess-the-URL
 * flow in SETUP.md. It:
 *
 *   1. Asks about the app under test (path, dev-server URL)
 *   2. Asks about login (selectors, or defer to the agent)
 *   3. Asks about Jira (optional)
 *   4. Writes qa.config.json + .env (both gitignored)
 *   5. Runs the same health checks as `npm run doctor` and prints a checklist
 *   6. Prints the exact first-run command, prefilled with their app path
 *
 * Safe to re-run: it shows current values as defaults and never clobbers a
 * value you keep by pressing Enter. Existing .env keys not managed here are
 * preserved untouched.
 */

import fs from 'fs';
import path from 'path';
import readline from 'readline';
import { runChecks, printChecks, checksPass } from './checks';

const ROOT = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(ROOT, 'qa.config.json');
const ENV_PATH = path.join(ROOT, '.env');

/**
 * A prompter that works both interactively (a real terminal) and with piped
 * stdin (`npm run init < answers.txt`, or a test harness). Interactive TTY uses
 * readline's question(); non-TTY pre-reads the whole stream into a line queue,
 * because readline.question() under a pipe (esp. via tsx) can drop everything
 * after the first answer. Either way, ask()/askDefault()/askYesNo() below are
 * identical, so the call sites don't care which mode they're in.
 */
interface Prompter {
  ask(q: string): Promise<string>;
  close(): void;
}

async function makePrompter(): Promise<Prompter> {
  const isTTY = Boolean(process.stdin.isTTY);
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

  if (isTTY) {
    return {
      ask: (q) => new Promise((resolve) => rl.question(q, (a) => resolve(a.trim()))),
      close: () => rl.close(),
    };
  }

  // Non-TTY: drain every line up front, then hand them out one prompt at a time.
  const queue: string[] = [];
  for await (const line of rl) queue.push(line);
  rl.close();
  let i = 0;
  return {
    ask: async (q) => {
      const a = (queue[i++] ?? '').trim();
      // Echo the prompt + chosen answer so a piped run is still readable.
      process.stdout.write(`${q}${a}\n`);
      return a;
    },
    close: () => { /* queue already drained */ },
  };
}

function ask(p: Prompter, q: string): Promise<string> {
  return p.ask(q);
}

// Ask with a default shown in brackets; empty answer keeps the default.
async function askDefault(p: Prompter, label: string, def: string): Promise<string> {
  const shown = def ? ` [${def}]` : '';
  const ans = await ask(p, `  ${label}${shown}: `);
  return ans || def;
}

async function askYesNo(p: Prompter, label: string, defYes: boolean): Promise<boolean> {
  const ans = (await ask(p, `  ${label} (${defYes ? 'Y/n' : 'y/N'}): `)).toLowerCase();
  if (!ans) return defYes;
  return ans === 'y' || ans === 'yes';
}

// Read an existing qa.config.json (for re-runs), else an empty shell.
function readExistingConfig(): any {
  if (fs.existsSync(CONFIG_PATH)) {
    try {
      return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    } catch {
      console.warn('  (existing qa.config.json is malformed -- starting fresh)');
    }
  }
  return {};
}

// Merge a set of KEY=value pairs into an existing .env, preserving any keys we
// don't manage and updating the ones we do, rather than overwriting the file.
function upsertEnv(updates: Record<string, string>): void {
  const lines = fs.existsSync(ENV_PATH) ? fs.readFileSync(ENV_PATH, 'utf8').split('\n') : [];
  const seen = new Set<string>();
  const out = lines.map((line) => {
    const m = line.match(/^([A-Z0-9_]+)=/);
    if (m && m[1] in updates) {
      seen.add(m[1]);
      return `${m[1]}=${updates[m[1]]}`;
    }
    return line;
  });
  for (const [k, v] of Object.entries(updates)) {
    if (!seen.has(k)) out.push(`${k}=${v}`);
  }
  // Trim trailing blank lines, end with exactly one newline.
  while (out.length && out[out.length - 1] === '') out.pop();
  fs.writeFileSync(ENV_PATH, out.join('\n') + '\n', 'utf8');
}

async function main() {
  console.log('\nQA Agentic Loop -- setup\n');
  console.log('This writes qa.config.json and .env (both gitignored, local to this clone).');
  console.log('Press Enter to accept a [default]. Re-run any time to change answers.\n');

  const existing = readExistingConfig();
  const prompter = await makePrompter();
  const envUpdates: Record<string, string> = {};

  try {
    // --- App ---
    console.log('App under test');
    const appPath = await askDefault(prompter, 'Path to the app you are testing (relative to this repo)', existing.app?.path || '../my-app');
    const defaultName = path.basename(appPath) || 'app';
    const appName = await askDefault(prompter, 'Short name/slug for it (used for tests/support/<name>/)', existing.app?.name || defaultName);
    const baseURL = await askDefault(prompter, "Its dev-server URL", existing.app?.baseURL || 'http://localhost:3000');

    // --- Auth ---
    console.log('\nLogin (skip if the app has no login)');
    const authEnabled = await askYesNo(prompter, 'Does the app require login?', existing.auth?.enabled ?? true);

    const auth: any = { enabled: authEnabled };
    if (authEnabled) {
      auth.loginPath = await askDefault(prompter, 'Login page path', existing.auth?.loginPath || '/login');
      const letAgentDetect = await askYesNo(prompter, "Let the agent detect the login form selectors? (recommended)", true);
      auth.usernameEnv = existing.auth?.usernameEnv || 'APP_QA_USERNAME';
      auth.passwordEnv = existing.auth?.passwordEnv || 'APP_QA_PASSWORD';
      if (!letAgentDetect) {
        auth.usernameLabel = await askDefault(prompter, 'Username field label/placeholder', existing.auth?.usernameLabel || 'Username');
        auth.passwordLabel = await askDefault(prompter, 'Password field label/placeholder', existing.auth?.passwordLabel || 'Password');
        auth.submitLabel = await askDefault(prompter, 'Login button text', existing.auth?.submitLabel || 'Log in');
        auth.successHeading = await askDefault(prompter, 'A heading shown only after login succeeds', existing.auth?.successHeading || 'Dashboard');
      }

      console.log('\nLogin credentials (stored in .env, never in qa.config.json)');
      const user = await ask(prompter, `  ${auth.usernameEnv} (blank = leave as-is): `);
      const pass = await ask(prompter, `  ${auth.passwordEnv} (blank = leave as-is): `);
      if (user) envUpdates[auth.usernameEnv] = user;
      if (pass) envUpdates[auth.passwordEnv] = pass;
    }

    // --- Jira ---
    console.log('\nJira (optional -- fetch tickets live by key)');
    const jiraEnabled = await askYesNo(prompter, 'Enable live Jira fetch?', existing.jira?.enabled ?? false);
    if (jiraEnabled) {
      const jiraUrl = await askDefault(prompter, 'JIRA_BASE_URL', process.env.JIRA_BASE_URL || 'https://your-org.atlassian.net');
      const jiraEmail = await ask(prompter, '  JIRA_EMAIL (blank = leave as-is): ');
      const jiraToken = await ask(prompter, '  JIRA_API_TOKEN (blank = leave as-is): ');
      if (jiraUrl) envUpdates.JIRA_BASE_URL = jiraUrl;
      if (jiraEmail) envUpdates.JIRA_EMAIL = jiraEmail;
      if (jiraToken) envUpdates.JIRA_API_TOKEN = jiraToken;
    }

    // --- Write files ---
    const config = {
      $schema: './qa.config.schema.json',
      app: { name: appName, path: appPath, baseURL },
      auth,
      jira: { enabled: jiraEnabled },
    };
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2) + '\n', 'utf8');
    console.log(`\nWrote ${path.relative(ROOT, CONFIG_PATH)}`);

    if (Object.keys(envUpdates).length) {
      upsertEnv(envUpdates);
      console.log(`Updated ${path.relative(ROOT, ENV_PATH)} (${Object.keys(envUpdates).join(', ')})`);
    }

    prompter.close();

    // --- Validate ---
    // Safe to call runChecks() directly: loadConfig() caches, but this process
    // hasn't called it yet (we only wrote the file above), so the first read
    // inside runChecks() picks up what we just wrote.
    console.log('\nRunning health checks...');
    const results = await runChecks();
    printChecks(results);

    if (checksPass(results)) {
      console.log('Setup looks good.\n');
    } else {
      console.log('Some checks need attention (see ✗ above). Fix them, then re-run "npm run doctor".\n');
    }

    console.log('Next: start your app\'s dev server, then run the loop with a ticket key, e.g.');
    console.log(`\n  claude "run qa-loop for TICKET-123 against the app in ${appPath}"\n`);
  } finally {
    // prompter may already be closed; guard against double-close.
    try { prompter.close(); } catch { /* already closed */ }
  }
}

main();
