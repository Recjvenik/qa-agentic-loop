# QA-Loop Hardening (Review Items 1-5 + Multi-Story) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the 5 high-priority gaps from the code review (no typecheck/lint gate, scripts not TS, no runtime schema validation, hardcoded app-specific selectors in helpers, no test isolation on the delete test) and add multi-story support to `qa-artifacts/test-cases.json`.

**Architecture:** Convert the two CommonJS scripts to TypeScript run via `tsx`, add an `ajv`-backed schema validator both scripts call on load, add a `typecheck`/`lint` gate wired into `package.json` and the `qa-loop` skill's Stage 2, extract the hardcoded `nirf-*` class prefix into a small config module consumed by both helper files, and add a required `storyId` field to the test-case schema so multiple tickets' cases can coexist without id collisions.

**Tech Stack:** TypeScript 5.x, `tsx` (run TS scripts without a build step), `ajv` + `ajv-formats` (JSON Schema validation), ESLint 9 (flat config) + `eslint-plugin-playwright`, existing `@playwright/test`.

## Global Constraints

- This directory is not yet a git repository — Task 1 initializes it. Every later task's commit step assumes `git` is available and `.gitignore` is already correct.
- Never touch `tests/setup/session-cookies.local.json` or `tests/setup/storageState.json` — both contain live-looking session tokens and are already gitignored. Do not `git add -A`; add files by name.
- The dev server (`QA_BASE_URL`, default `http://localhost:3000`) and a valid `tests/setup/session-cookies.local.json` are required for any step that runs `npx playwright test` against real pages. If the server isn't running, skip that verification step, note it as unverified, and continue — do not attempt to start the CMS dev server yourself.
- Do not fabricate CMS API endpoints or Add-form field selectors that haven't been confirmed by reading the app's actual source — none of the tasks below require guessing them (see Task 10's scope note).
- Keep `qa-artifacts/test-cases.json` and its 11 existing entries intact (`status: "passed"` etc.) — only add the new `storyId` field to each, don't otherwise rewrite them.

---

### Task 1: Initialize git repo, fix `.gitignore` gap, baseline commit

**Files:**
- Modify: `.gitignore`

**Interfaces:** None (no code produced yet).

- [ ] **Step 1: Add the missing `test-results/` entry to `.gitignore`**

Current `.gitignore`:
```
node_modules/
.env
tests/setup/storageState.json
tests/setup/session-cookies.local.json
qa-artifacts/playwright-results.json
qa-artifacts/report.html
playwright-report/
```

New `.gitignore`:
```
node_modules/
.env
tests/setup/storageState.json
tests/setup/session-cookies.local.json
qa-artifacts/playwright-results.json
qa-artifacts/report.html
playwright-report/
test-results/
```

- [ ] **Step 2: Initialize the repo and verify nothing sensitive is staged**

```bash
git init
git add .gitignore README.md package.json package-lock.json tsconfig.json playwright.config.ts scripts inputs tests qa-artifacts .claude
git status
```

Expected: `tests/setup/storageState.json`, `tests/setup/session-cookies.local.json`, `node_modules/`, `qa-artifacts/playwright-results.json`, `qa-artifacts/report.html`, `playwright-report/`, `test-results/` do **not** appear in the staged list.

- [ ] **Step 3: Commit**

```bash
git commit -m "chore: initialize repo, gitignore test-results/"
```

---

### Task 2: Add TypeScript toolchain + `typecheck` script

**Files:**
- Modify: `package.json`

**Interfaces:**
- Produces: `npm run typecheck` (runs `tsc --noEmit` against everything `tsconfig.json` already includes: `tests/**/*.ts`, `playwright.config.ts`, `scripts/**/*.ts`).

- [ ] **Step 1: Add devDependencies and the `typecheck` script**

New `package.json`:
```json
{
  "name": "qa-agentic-loop",
  "version": "0.1.0",
  "private": true,
  "description": "Local agentic QA loop: generate tests from code + Jira story + PRD, run e2e with Playwright, produce a triaged report.",
  "scripts": {
    "test": "playwright test",
    "test:headed": "playwright test --headed",
    "test:ui": "playwright test --ui",
    "review": "node scripts/review-test-plan.js",
    "report:generate": "node scripts/generate-report.js",
    "report:open": "node scripts/generate-report.js --open",
    "install:browsers": "playwright install --with-deps chromium",
    "typecheck": "tsc --noEmit"
  },
  "devDependencies": {
    "@playwright/test": "^1.48.0",
    "@types/node": "^20.14.15",
    "typescript": "^5.5.4",
    "tsx": "^4.16.5"
  }
}
```

(`review`/`report:generate`/`report:open` still point at the `.js` files here — Tasks 6 and 7 repoint them at the converted `.ts` files.)

- [ ] **Step 2: Install and run**

```bash
npm install
npm run typecheck
```

Expected: exits 0. If it doesn't, the error will point at a genuine existing type issue (e.g. a Node global TS couldn't resolve) — fix that issue in place before continuing; don't suppress it with `// @ts-ignore`.

- [ ] **Step 3: Commit**

```bash
git add package.json package-lock.json
git commit -m "chore: add TypeScript toolchain and typecheck script"
```

---

### Task 3: Add ESLint + `eslint-plugin-playwright`, `lint` script

**Files:**
- Create: `eslint.config.js`
- Modify: `package.json`

**Interfaces:**
- Produces: `npm run lint` (runs ESLint's Playwright-anti-pattern rules over `tests/**/*.ts`).

- [ ] **Step 1: Add devDependencies**

Add to `package.json` `devDependencies` (alongside the ones from Task 2):
```json
    "eslint": "^9.9.1",
    "eslint-plugin-playwright": "^1.6.2"
```

- [ ] **Step 2: Add the ESLint flat config**

Create `eslint.config.js`:
```js
const playwright = require('eslint-plugin-playwright');

module.exports = [
  {
    files: ['tests/**/*.ts'],
    ...playwright.configs['flat/recommended'],
  },
];
```

- [ ] **Step 3: Add the `lint` script**

In `package.json` `scripts`, add:
```json
    "lint": "eslint tests"
```

- [ ] **Step 4: Install and run**

```bash
npm install
npm run lint
```

Expected: exits 0 against the current 11 generated specs. If a real rule violation surfaces (e.g. `playwright/no-conditional-in-test` on the `test.skip(count === 0, ...)` calls), fix the flagged spec in place — these rules exist precisely to catch that kind of thing.

- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json eslint.config.js tests
git commit -m "chore: add eslint-plugin-playwright and lint script"
```

---

### Task 4: Add `storyId` to the schema, migrate existing `test-cases.json`

**Files:**
- Modify: `qa-artifacts/test-cases.schema.json`
- Modify: `qa-artifacts/test-cases.json`

**Interfaces:**
- Produces: every test-case object now has a required `storyId: string` field. Task 5's `TestCase` type and Task 6/7's scripts depend on this.

- [ ] **Step 1: Add `storyId` to the schema**

In `qa-artifacts/test-cases.schema.json`, change `"required"` from:
```json
"required": ["id", "title", "source", "priority", "steps", "expected"],
```
to:
```json
"required": ["id", "storyId", "title", "source", "priority", "steps", "expected"],
```

And add a new property (alongside `id`, before `title`):
```json
      "storyId": {
        "type": "string",
        "minLength": 1,
        "description": "Groups cases by originating Jira ticket/story, e.g. 'JIRA-1234' or a descriptive slug when no ticket exists (e.g. 'NIRF-OTHER-DETAILS'). Case ids (TC-xxx) are only unique within a storyId, not globally, once multiple stories share this file."
      },
```

- [ ] **Step 2: Verify the schema file is still valid JSON**

```bash
node -e "JSON.parse(require('fs').readFileSync('qa-artifacts/test-cases.schema.json', 'utf8')); console.log('ok')"
```

Expected: prints `ok`.

- [ ] **Step 3: Migrate the 11 existing cases**

Add `"storyId": "NIRF-OTHER-DETAILS"` as the first property (right after `"id"`) on every one of the 11 entries in `qa-artifacts/test-cases.json`. Example for the first entry (`TC-001`) — same pattern for all 11, only `id` differs:

```json
  {
    "id": "TC-001",
    "storyId": "NIRF-OTHER-DETAILS",
    "title": "Listing loads with correct columns, header, and default sort (Updated desc)",
    "source": "PRD §\"Listing Context\"/\"Table Structure\"/\"Default Sorting\" (lines 110-138)",
    "priority": "P1",
    "steps": [
      "Go to /cms/nirf-data/other-details?college_id=2",
      "Observe the page title 'NIRF Other Details' and the table header '{College Name} — NIRF Other Details'",
      "Observe the table columns: ID, NIRF Report Year, Domain, Created, Updated, Status, Action",
      "Read the 'Updated' column value for each visible row"
    ],
    "expected": "Page title and table header render as specified; all 7 columns are present in order; the 'Updated' dates are sorted descending (most recently updated record first) among the visible rows",
    "status": "passed",
    "reviewStatus": "approved",
    "reviewedBy": "qwerty",
    "reviewedAt": "2026-07-07T06:49:35.804Z",
    "specFile": "tests/generated/TC-001-listing-loads-default-sort.spec.ts"
  },
```

Do this for `TC-002` through `TC-011` too — same `"storyId": "NIRF-OTHER-DETAILS"` line, everything else in each object stays exactly as-is.

- [ ] **Step 4: Verify the migrated file is still valid JSON and has all 11 entries**

```bash
node -e "const c = JSON.parse(require('fs').readFileSync('qa-artifacts/test-cases.json', 'utf8')); console.log(c.length, c.every(x => x.storyId === 'NIRF-OTHER-DETAILS'))"
```

Expected: `11 true`.

- [ ] **Step 5: Commit**

```bash
git add qa-artifacts/test-cases.schema.json qa-artifacts/test-cases.json
git commit -m "feat: add required storyId field to test-case schema, migrate existing cases"
```

---

### Task 5: Hand-author `scripts/types.ts` and `scripts/validate-test-cases.ts`

**Files:**
- Create: `scripts/types.ts`
- Create: `scripts/validate-test-cases.ts`
- Modify: `package.json` (add `ajv`, `ajv-formats`)

**Interfaces:**
- Produces: `export interface TestCase` and its field types from `scripts/types.ts`; `export function validateTestCases(cases: unknown): TestCase[]` from `scripts/validate-test-cases.ts` — throws `Error` with a formatted message on any schema violation or on a duplicate `(storyId, id)` / duplicate `specFile`. Tasks 6 and 7 both import and call this on load.
- Consumes: `qa-artifacts/test-cases.schema.json` (Task 4's version, with `storyId` required).

- [ ] **Step 1: Add devDependencies**

Add to `package.json` `devDependencies`:
```json
    "ajv": "^8.17.1",
    "ajv-formats": "^3.0.1"
```

```bash
npm install
```

- [ ] **Step 2: Write `scripts/types.ts`**

```typescript
export type Priority = 'P0' | 'P1' | 'P2';
export type ReviewStatus = 'pending_review' | 'approved' | 'needs_changes' | 'rejected';
export type CaseStatus = 'not_generated' | 'generated' | 'passed' | 'failed' | 'flaky';

export interface TestCase {
  id: string;
  storyId: string;
  title: string;
  source: string;
  priority: Priority;
  steps: string[];
  expected: string;
  status?: CaseStatus;
  specFile?: string;
  reviewStatus?: ReviewStatus;
  reviewNotes?: string;
  reviewedBy?: string;
  reviewedAt?: string;
}
```

- [ ] **Step 3: Write `scripts/validate-test-cases.ts`**

```typescript
import fs from 'fs';
import path from 'path';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import type { TestCase } from './types';

const SCHEMA_PATH = path.resolve(__dirname, '../qa-artifacts/test-cases.schema.json');

export function validateTestCases(cases: unknown): TestCase[] {
  const schema = JSON.parse(fs.readFileSync(SCHEMA_PATH, 'utf8'));
  const ajv = new Ajv({ allErrors: true });
  addFormats(ajv);
  const validateFn = ajv.compile(schema);

  if (!validateFn(cases)) {
    const messages = (validateFn.errors || [])
      .map((e) => `  ${e.instancePath || '/'} ${e.message}`)
      .join('\n');
    throw new Error(`test-cases.json failed schema validation:\n${messages}`);
  }

  const typed = cases as TestCase[];
  const seenKeys = new Map<string, number>();
  const seenSpecFiles = new Map<string, number>();

  typed.forEach((tc, index) => {
    const key = `${tc.storyId}::${tc.id}`;
    if (seenKeys.has(key)) {
      throw new Error(
        `Duplicate case id "${tc.id}" within story "${tc.storyId}" (indices ${seenKeys.get(key)} and ${index})`
      );
    }
    seenKeys.set(key, index);

    if (tc.specFile) {
      if (seenSpecFiles.has(tc.specFile)) {
        throw new Error(
          `Duplicate specFile "${tc.specFile}" referenced by case at index ${seenSpecFiles.get(tc.specFile)} and index ${index}`
        );
      }
      seenSpecFiles.set(tc.specFile, index);
    }
  });

  return typed;
}
```

- [ ] **Step 4: Typecheck**

```bash
npm run typecheck
```

Expected: exits 0.

- [ ] **Step 5: Smoke-test against the real (migrated) file, and against a broken fixture**

```bash
npx tsx -e "
const { validateTestCases } = require('./scripts/validate-test-cases');
const real = JSON.parse(require('fs').readFileSync('qa-artifacts/test-cases.json', 'utf8'));
console.log('real file valid, count:', validateTestCases(real).length);

try {
  validateTestCases([{ id: 'TC-001', title: 'x', source: 'x', priority: 'P1', steps: ['x'], expected: 'x' }]);
  console.log('FAIL: should have thrown on missing storyId');
} catch (e) {
  console.log('correctly rejected missing storyId:', e.message.split(chr(10))[0]);
}
" 2>&1 | sed "s/chr(10)/'\\\\n'/"
```

If the inline heredoc-style `chr(10)` substitution is awkward in your shell, write the same two checks as a throwaway file instead:

```bash
cat > /tmp/validate-smoke.ts <<'EOF'
import { validateTestCases } from '../Users/himanshu/Downloads/qa-agentic-loop/scripts/validate-test-cases';
EOF
```

Simplest reliable option — run it as a real temp script inside the repo so relative imports resolve normally:

```bash
cat > scripts/__smoke__.ts <<'EOF'
import fs from 'fs';
import { validateTestCases } from './validate-test-cases';

const real = JSON.parse(fs.readFileSync('qa-artifacts/test-cases.json', 'utf8'));
console.log('real file valid, count:', validateTestCases(real).length);

try {
  validateTestCases([{ id: 'TC-001', title: 'x', source: 'x', priority: 'P1', steps: ['x'], expected: 'x' }]);
  console.log('FAIL: should have thrown on missing storyId');
} catch (e) {
  console.log('correctly rejected missing storyId:', (e as Error).message.split('\n')[0]);
}
EOF
npx tsx scripts/__smoke__.ts
rm scripts/__smoke__.ts
```

Expected output:
```
real file valid, count: 11
correctly rejected missing storyId: test-cases.json failed schema validation:
```

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json scripts/types.ts scripts/validate-test-cases.ts
git commit -m "feat: add ajv-backed schema validation for test-cases.json"
```

---

### Task 6: Convert `scripts/review-test-plan.js` to TypeScript, wire validation, add `--story` flag

**Files:**
- Create: `scripts/review-test-plan.ts`
- Delete: `scripts/review-test-plan.js`
- Modify: `package.json` (`review` script now runs the `.ts` file via `tsx`)

**Interfaces:**
- Consumes: `TestCase` from `./types`, `validateTestCases` from `./validate-test-cases` (Task 5).
- Produces: same CLI behavior as before (`[a]pprove/[e]dit/[n]eeds changes/[r]eject/[s]kip/[q]uit`, `--all`, `--list`), plus a new `--story <storyId>` flag that scopes both `--list` and the interactive review loop to a single story, and a `--list` output grouped by `storyId`.

- [ ] **Step 1: Write `scripts/review-test-plan.ts`**

```typescript
#!/usr/bin/env node
/**
 * scripts/review-test-plan.ts
 *
 * The human checkpoint between Stage 1 (Test Planner) and Stage 2 (Test
 * Writer). Walks the engineer through every test case in
 * qa-artifacts/test-cases.json that isn't already reviewed, and lets them:
 *
 *   - approve it as-is
 *   - edit it (title, priority, expected result, or individual steps —
 *     add / remove / change one step without rewriting the whole case),
 *     then decide
 *   - mark it "needs changes" for the agent to revise (with a note)
 *   - reject it outright
 *   - skip it for now
 *
 * Stage 2 (the agent) MUST only generate Playwright specs for cases marked
 * "approved" here.
 *
 * Usage:
 *   npm run review                        # interactive, only pending_review cases, all stories
 *   npm run review -- --all               # re-review every case, including already-decided ones
 *   npm run review -- --list               # non-interactive: print current review status and exit
 *   npm run review -- --story JIRA-1234    # scope to one story (works with --all/--list too)
 */

import fs from 'fs';
import path from 'path';
import readline from 'readline';
import type { TestCase } from './types';
import { validateTestCases } from './validate-test-cases';

const ROOT = path.resolve(__dirname, '..');
const CASES_PATH = path.join(ROOT, 'qa-artifacts', 'test-cases.json');

function loadCases(): TestCase[] {
  if (!fs.existsSync(CASES_PATH)) {
    console.error(`No test-cases.json found at ${CASES_PATH}. Run Stage 1 first.`);
    process.exit(1);
  }
  const raw = JSON.parse(fs.readFileSync(CASES_PATH, 'utf8'));
  try {
    return validateTestCases(raw);
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }
}

function saveCases(cases: TestCase[]) {
  validateTestCases(cases); // fail fast on a bad edit before it hits disk
  fs.writeFileSync(CASES_PATH, JSON.stringify(cases, null, 2) + '\n', 'utf8');
}

function printCase(tc: TestCase) {
  console.log('');
  console.log(`  ${tc.id}  [${tc.priority}]  ${tc.title}`);
  console.log(`    story:    ${tc.storyId}`);
  console.log(`    source:   ${tc.source}`);
  console.log(`    steps:`);
  tc.steps.forEach((s, i) => console.log(`      ${i + 1}. ${s}`));
  console.log(`    expected: ${tc.expected}`);
  if (tc.reviewStatus && tc.reviewStatus !== 'pending_review') {
    console.log(`    [current status: ${tc.reviewStatus}${tc.reviewedBy ? ' by ' + tc.reviewedBy : ''}]`);
  }
  if ((tc as any)._edited) {
    console.log(`    [edited this session]`);
  }
}

function printStatusTable(cases: TestCase[]) {
  const width = Math.max(...cases.map((c) => c.id.length), 4);
  const byStory = new Map<string, TestCase[]>();
  for (const c of cases) {
    const arr = byStory.get(c.storyId) || [];
    arr.push(c);
    byStory.set(c.storyId, arr);
  }
  console.log('\nCurrent review status:\n');
  for (const [storyId, storyCases] of byStory) {
    console.log(`  === ${storyId} (${storyCases.length} case(s)) ===`);
    for (const c of storyCases) {
      const status = c.reviewStatus || 'pending_review';
      console.log(`  ${c.id.padEnd(width)}  ${(c.priority || '').padEnd(3)}  ${status.padEnd(14)}  ${c.title}`);
    }
  }
  console.log('');
}

function ask(rl: readline.Interface, question: string): Promise<string> {
  return new Promise((resolve) => rl.question(question, resolve));
}

async function editSteps(rl: readline.Interface, tc: TestCase) {
  let editingSteps = true;
  while (editingSteps) {
    console.log('\n    steps:');
    tc.steps.forEach((s, i) => console.log(`      ${i + 1}. ${s}`));
    console.log('    [a] add a step   [d <n>] delete step n   [c <n>] change step n   [done]');
    const cmd = (await ask(rl, '    Steps command: ')).trim();

    if (cmd === 'done' || cmd === '') {
      editingSteps = false;
    } else if (cmd === 'a') {
      const val = (await ask(rl, '    New step text: ')).trim();
      if (val) tc.steps.push(val);
      (tc as any)._edited = true;
    } else if (/^d\s+\d+$/.test(cmd)) {
      const n = parseInt(cmd.split(/\s+/)[1], 10);
      if (n >= 1 && n <= tc.steps.length) {
        const removed = tc.steps.splice(n - 1, 1);
        console.log(`    removed: "${removed[0]}"`);
        (tc as any)._edited = true;
      } else {
        console.log('    (no such step number)');
      }
    } else if (/^c\s+\d+$/.test(cmd)) {
      const n = parseInt(cmd.split(/\s+/)[1], 10);
      if (n >= 1 && n <= tc.steps.length) {
        const val = (await ask(rl, `    Replace step ${n} ("${tc.steps[n - 1]}") with: `)).trim();
        if (val) tc.steps[n - 1] = val;
        (tc as any)._edited = true;
      } else {
        console.log('    (no such step number)');
      }
    } else {
      console.log('    (not recognized — use "a", "d <n>", "c <n>", or "done")');
    }

    if (tc.steps.length === 0) {
      console.log('    warning: this case has zero steps — add at least one before approving.');
    }
  }
}

async function editCase(rl: readline.Interface, tc: TestCase) {
  let editing = true;
  while (editing) {
    console.log('\n  --- editing', tc.id, '---');
    console.log(`  [1] Title:    ${tc.title}`);
    console.log(`  [2] Priority: ${tc.priority}`);
    console.log(`  [3] Steps:`);
    tc.steps.forEach((s, i) => console.log(`        ${i + 1}. ${s}`));
    console.log(`  [4] Expected: ${tc.expected}`);
    console.log(`  [5] Done editing`);

    const choice = (await ask(rl, '  Edit which field? [1-5]: ')).trim();

    if (choice === '1') {
      const val = (await ask(rl, `  New title (blank = keep "${tc.title}"): `)).trim();
      if (val) tc.title = val;
      (tc as any)._edited = true;
    } else if (choice === '2') {
      const val = (await ask(rl, `  New priority P0/P1/P2 (blank = keep ${tc.priority}): `)).trim().toUpperCase();
      if (['P0', 'P1', 'P2'].includes(val)) tc.priority = val as TestCase['priority'];
      else if (val) console.log('  (not a valid priority, ignored)');
      (tc as any)._edited = true;
    } else if (choice === '3') {
      await editSteps(rl, tc);
    } else if (choice === '4') {
      const val = (await ask(rl, `  New expected result (blank = keep current): `)).trim();
      if (val) tc.expected = val;
      (tc as any)._edited = true;
    } else if (choice === '5' || choice === '') {
      editing = false;
    } else {
      console.log('  (not recognized)');
    }
  }
}

async function main() {
  const args = process.argv.slice(2);
  const cases = loadCases();

  const storyIdx = args.indexOf('--story');
  const storyFilter = storyIdx !== -1 ? args[storyIdx + 1] : null;
  const scoped = storyFilter ? cases.filter((c) => c.storyId === storyFilter) : cases;

  if (storyFilter && scoped.length === 0) {
    console.error(`No cases found for storyId "${storyFilter}". Known storyIds: ${[...new Set(cases.map((c) => c.storyId))].join(', ')}`);
    process.exit(1);
  }

  if (args.includes('--list')) {
    printStatusTable(scoped);
    process.exit(0);
  }

  const reviewAll = args.includes('--all');
  const toReview = scoped.filter((c) => reviewAll || !c.reviewStatus || c.reviewStatus === 'pending_review');

  if (toReview.length === 0) {
    console.log('Nothing pending review. Run with --all to re-review everything, or --list to see current status.');
    printStatusTable(scoped);
    process.exit(0);
  }

  console.log(`\n${toReview.length} test case(s) awaiting review${storyFilter ? ` for story "${storyFilter}"` : ''}.\n`);
  console.log('For each: [a]pprove, [e]dit, [n]eeds changes, [r]eject, [s]kip for now, [q]uit and save progress.\n');
  console.log('Editing is available before any decision — fix one field or one step without rejecting the whole case.\n');

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const reviewer = (await ask(rl, 'Your name (for the review record): ')).trim() || 'unknown';

  let approvedCount = 0;
  let changesCount = 0;
  let rejectedCount = 0;
  let editedCount = 0;
  let quit = false;

  for (const tc of toReview) {
    if (quit) break;

    let decided = false;
    while (!decided) {
      printCase(tc);
      const answer = (await ask(rl, '  Decision [a/e/n/r/s/q]: ')).trim().toLowerCase();

      if (answer === 'q') {
        console.log('\nStopping. Progress so far has been saved.');
        quit = true;
        decided = true;
        break;
      }
      if (answer === 's' || answer === '') {
        decided = true;
        break;
      }
      if (answer === 'e') {
        await editCase(rl, tc);
        saveCases(cases);
        continue;
      }

      const statusMap: Record<string, TestCase['reviewStatus']> = { a: 'approved', n: 'needs_changes', r: 'rejected' };
      if (!statusMap[answer]) {
        console.log('  (not recognized, try again)');
        continue;
      }

      let notes = '';
      if (answer === 'n' || answer === 'r') {
        notes = (await ask(rl, '  Note (why / what to change): ')).trim();
      }

      if (answer === 'a' && tc.steps.length === 0) {
        console.log('  Cannot approve a case with zero steps — add at least one step first.');
        continue;
      }

      tc.reviewStatus = statusMap[answer];
      tc.reviewedBy = reviewer;
      tc.reviewedAt = new Date().toISOString();
      if (notes) tc.reviewNotes = notes;
      else delete tc.reviewNotes;
      if ((tc as any)._edited) {
        editedCount += 1;
        delete (tc as any)._edited;
      }

      if (statusMap[answer] === 'approved') approvedCount += 1;
      if (statusMap[answer] === 'needs_changes') changesCount += 1;
      if (statusMap[answer] === 'rejected') rejectedCount += 1;

      saveCases(cases);
      decided = true;
    }
  }

  rl.close();

  console.log(
    `\nDone. approved: ${approvedCount}, needs_changes: ${changesCount}, rejected: ${rejectedCount}, edited: ${editedCount}`
  );
  printStatusTable(scoped);

  const stillPending = scoped.filter((c) => !c.reviewStatus || c.reviewStatus === 'pending_review').length;
  const needsChanges = scoped.filter((c) => c.reviewStatus === 'needs_changes').length;

  if (stillPending > 0) {
    console.log(`${stillPending} case(s) still pending review — run "npm run review" again before Stage 2.`);
  }
  if (needsChanges > 0) {
    console.log(`${needsChanges} case(s) marked needs_changes — the agent should revise these (Stage 1) before they can be approved.`);
  }
  if (stillPending === 0 && needsChanges === 0) {
    console.log('All cases are approved or rejected. Safe to proceed to Stage 2 (test generation).');
  }
}

main();
```

- [ ] **Step 2: Delete the old JS file**

```bash
rm scripts/review-test-plan.js
```

- [ ] **Step 3: Point `package.json`'s `review` script at the new file**

Change:
```json
    "review": "node scripts/review-test-plan.js",
```
to:
```json
    "review": "tsx scripts/review-test-plan.ts",
```

- [ ] **Step 4: Typecheck and run**

```bash
npm run typecheck
npm run review -- --list
```

Expected: exits 0, prints a `=== NIRF-OTHER-DETAILS (11 case(s)) ===` header followed by all 11 `TC-xxx` rows showing `approved`.

```bash
npm run review -- --story NIRF-OTHER-DETAILS --list
```

Expected: identical output (only story present).

```bash
npm run review -- --story DOES-NOT-EXIST --list
```

Expected: exits 1 with `No cases found for storyId "DOES-NOT-EXIST". Known storyIds: NIRF-OTHER-DETAILS`.

- [ ] **Step 5: Commit**

```bash
git add package.json scripts/review-test-plan.ts
git rm scripts/review-test-plan.js
git commit -m "feat: convert review-test-plan to TypeScript, add schema validation and --story flag"
```

---

### Task 7: Convert `scripts/generate-report.js` to TypeScript, wire validation, story-aware matching

**Files:**
- Create: `scripts/generate-report.ts`
- Delete: `scripts/generate-report.js`
- Modify: `package.json` (`report:generate`/`report:open` now run the `.ts` file via `tsx`)

**Interfaces:**
- Consumes: `TestCase` from `./types`, `validateTestCases` from `./validate-test-cases` (Task 5).
- Produces: same `qa-artifacts/report.html`, same exit-code gating (`readyForQa`), plus per-story grouping in the "Test cases" table and disambiguation when the same `TC-xxx` id exists under two different `storyId`s.

- [ ] **Step 1: Write `scripts/generate-report.ts`**

```typescript
#!/usr/bin/env node
/**
 * scripts/generate-report.ts
 *
 * Merges qa-artifacts/playwright-results.json (Playwright's JSON reporter
 * output) with qa-artifacts/test-cases.json (Stage 1 output) into a single
 * severity-triaged HTML report at qa-artifacts/report.html.
 *
 * Matching strategy: each generated Playwright test title is expected to
 * contain the test-case id, e.g. "TC-004: shows inline error for empty
 * shipping address". We extract the leading TC-xxx token to join the two
 * files. If that id exists under more than one storyId, we disambiguate
 * using the case's specFile against the Playwright-reported file path.
 * Tests without a recognizable id are still reported, under "Unmatched
 * tests".
 *
 * Usage:
 *   npx tsx scripts/generate-report.ts            # writes qa-artifacts/report.html
 *   npx tsx scripts/generate-report.ts --open      # also tries to open it
 */

import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import type { TestCase } from './types';
import { validateTestCases } from './validate-test-cases';

const ROOT = path.resolve(__dirname, '..');
const RESULTS_PATH = path.join(ROOT, 'qa-artifacts', 'playwright-results.json');
const CASES_PATH = path.join(ROOT, 'qa-artifacts', 'test-cases.json');
const OUT_PATH = path.join(ROOT, 'qa-artifacts', 'report.html');

const TC_ID_RE = /\b(TC-\d{3,})\b/;

interface FlatTest {
  title: string;
  file: string;
  status: string;
  retries: number;
  durationMs: number;
  error: string | null;
  attachments: { name: string; path: string }[];
}

interface ReportRow extends TestCase {
  testTitle: string | null;
  playwright: FlatTest | null;
}

function loadJson<T>(p: string, fallback: T): T {
  if (!fs.existsSync(p)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (e) {
    console.error(`Failed to parse ${p}: ${(e as Error).message}`);
    return fallback;
  }
}

function flattenPlaywrightResults(results: any): FlatTest[] {
  const flat: FlatTest[] = [];
  function walkSuite(suite: any, filePath: string) {
    const file = suite.file || filePath;
    for (const spec of suite.specs || []) {
      for (const test of spec.tests || []) {
        const lastResult = (test.results || [])[test.results.length - 1] || {};
        flat.push({
          title: spec.title,
          file,
          status: lastResult.status || 'unknown',
          retries: (test.results || []).length - 1,
          durationMs: lastResult.duration || 0,
          error: lastResult.error ? lastResult.error.message : null,
          attachments: (lastResult.attachments || []).map((a: any) => ({ name: a.name, path: a.path })),
        });
      }
    }
    for (const child of suite.suites || []) {
      walkSuite(child, file);
    }
  }
  for (const suite of results.suites || []) {
    walkSuite(suite, suite.file);
  }
  return flat;
}

function main() {
  const results = loadJson<any>(RESULTS_PATH, null);
  const rawCases = loadJson<unknown[]>(CASES_PATH, []);

  let cases: TestCase[];
  try {
    cases = validateTestCases(rawCases);
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }

  if (!results) {
    console.error(`No results found at ${RESULTS_PATH}. Run "npx playwright test" first.`);
    process.exit(1);
  }

  const flatTests = flattenPlaywrightResults(results);

  const casesById = new Map<string, TestCase[]>();
  for (const tc of cases) {
    const arr = casesById.get(tc.id) || [];
    arr.push(tc);
    casesById.set(tc.id, arr);
  }

  function resolveCase(matchedId: string, testFile: string): TestCase | undefined {
    const candidates = casesById.get(matchedId) || [];
    if (candidates.length <= 1) return candidates[0];
    const bySpec = candidates.find((c) => c.specFile && testFile.endsWith(c.specFile));
    if (bySpec) return bySpec;
    console.warn(
      `WARNING: ambiguous id "${matchedId}" across stories [${candidates.map((c) => c.storyId).join(', ')}] and no specFile matched file "${testFile}" -- defaulting to first match.`
    );
    return candidates[0];
  }

  const rows: ReportRow[] = [];
  const unmatched: FlatTest[] = [];

  for (const t of flatTests) {
    const match = t.title.match(TC_ID_RE);
    const tc = match ? resolveCase(match[1], t.file) : undefined;
    if (tc) {
      rows.push({ ...tc, testTitle: t.title, playwright: t });
    } else {
      unmatched.push(t);
    }
  }

  const executedKeys = new Set(rows.map((r) => `${r.storyId}::${r.id}`));
  for (const tc of cases) {
    if (!executedKeys.has(`${tc.storyId}::${tc.id}`)) {
      rows.push({ ...tc, testTitle: null, playwright: null });
    }
  }

  const priorityOrder: Record<string, number> = { P0: 0, P1: 1, P2: 2 };
  rows.sort((a, b) => (priorityOrder[a.priority] ?? 9) - (priorityOrder[b.priority] ?? 9));

  const unreviewed = rows.filter((r) => !r.reviewStatus || r.reviewStatus === 'pending_review');

  const summary: Record<string, { pass: number; fail: number; other: number }> = {
    P0: { pass: 0, fail: 0, other: 0 },
    P1: { pass: 0, fail: 0, other: 0 },
    P2: { pass: 0, fail: 0, other: 0 },
  };
  for (const r of rows) {
    const bucket = summary[r.priority] || (summary[r.priority] = { pass: 0, fail: 0, other: 0 });
    const status = r.playwright ? r.playwright.status : 'not_run';
    if (status === 'passed') bucket.pass += 1;
    else if (status === 'failed' || status === 'timedOut') bucket.fail += 1;
    else bucket.other += 1;
  }

  const p0Failing = rows.filter(
    (r) => r.priority === 'P0' && r.playwright && (r.playwright.status === 'failed' || r.playwright.status === 'timedOut')
  );
  const p1Failing = rows.filter(
    (r) => r.priority === 'P1' && r.playwright && (r.playwright.status === 'failed' || r.playwright.status === 'timedOut')
  );
  const unreviewedGating = unreviewed.filter((r) => r.priority === 'P0' || r.priority === 'P1');
  const readyForQa = p0Failing.length === 0 && p1Failing.length === 0 && unreviewedGating.length === 0;

  const rowsByStory = new Map<string, ReportRow[]>();
  for (const r of rows) {
    const arr = rowsByStory.get(r.storyId) || [];
    arr.push(r);
    rowsByStory.set(r.storyId, arr);
  }

  const html = renderHtml({ rowsByStory, unmatched, summary, readyForQa, p0Failing, p1Failing, unreviewedGating });
  fs.writeFileSync(OUT_PATH, html, 'utf8');
  console.log(`Report written to ${path.relative(ROOT, OUT_PATH)}`);
  if (unreviewedGating.length > 0) {
    console.log(
      `WARNING: ${unreviewedGating.length} P0/P1 case(s) have not been reviewed yet (run "npm run review"): ${unreviewedGating.map((r) => r.id).join(', ')}`
    );
  }
  console.log(readyForQa ? 'VERDICT: READY FOR QA' : 'VERDICT: NOT READY FOR QA');

  if (process.argv.includes('--open')) {
    try {
      const opener = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'start' : 'xdg-open';
      execSync(`${opener} "${OUT_PATH}"`);
    } catch {
      // best-effort; not fatal
    }
  }

  process.exit(readyForQa ? 0 : 1);
}

function statusBadge(status: string): string {
  const map: Record<string, [string, string]> = {
    passed: ['PASS', '#1a7f37'],
    failed: ['FAIL', '#cf222e'],
    timedOut: ['TIMEOUT', '#cf222e'],
    skipped: ['SKIPPED', '#9a6700'],
    not_run: ['NOT RUN', '#57606a'],
    unknown: ['UNKNOWN', '#57606a'],
  };
  const [label, color] = map[status] || map.unknown;
  return `<span style="background:${color};color:#fff;padding:2px 8px;border-radius:10px;font-size:12px;font-weight:600;">${label}</span>`;
}

function priorityBadge(priority: string): string {
  const map: Record<string, string> = { P0: '#cf222e', P1: '#bf8700', P2: '#57606a' };
  const color = map[priority] || '#57606a';
  return `<span style="background:${color};color:#fff;padding:2px 8px;border-radius:4px;font-size:12px;font-weight:700;">${priority}</span>`;
}

function reviewBadge(reviewStatus?: string): string {
  const status = reviewStatus || 'pending_review';
  const map: Record<string, [string, string]> = {
    approved: ['approved', '#1a7f37'],
    pending_review: ['pending review', '#9a6700'],
    needs_changes: ['needs changes', '#bf3989'],
    rejected: ['rejected', '#57606a'],
  };
  const [label, color] = map[status] || map.pending_review;
  return `<span style="color:${color};font-size:12px;font-weight:600;">${label}</span>`;
}

function esc(s: unknown): string {
  if (s == null) return '';
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}

function renderCaseRows(rows: ReportRow[]): string {
  return rows
    .map((r) => {
      const status = r.playwright ? r.playwright.status : 'not_run';
      const errorBlock = r.playwright && r.playwright.error
        ? `<pre style="white-space:pre-wrap;background:#f6f8fa;padding:8px;border-radius:6px;font-size:12px;">${esc(r.playwright.error)}</pre>`
        : '';
      const attachments = r.playwright && r.playwright.attachments && r.playwright.attachments.length
        ? `<div style="font-size:12px;color:#57606a;">Artifacts: ${r.playwright.attachments.map((a) => esc(a.name)).join(', ')} (see playwright-report/ for trace/screenshots)</div>`
        : '';
      const reviewNote = r.reviewNotes
        ? `<div style="font-size:12px;color:#57606a;">review note: ${esc(r.reviewNotes)}</div>`
        : '';
      return `
      <tr>
        <td>${esc(r.id)}</td>
        <td>${priorityBadge(r.priority)}</td>
        <td>
          <div style="font-weight:600;">${esc(r.title)}</div>
          <div style="font-size:12px;color:#57606a;">source: ${esc(r.source)}</div>
        </td>
        <td>${reviewBadge(r.reviewStatus)}${reviewNote}</td>
        <td>${statusBadge(status)}</td>
        <td>${errorBlock}${attachments}</td>
      </tr>`;
    })
    .join('\n');
}

function renderHtml({
  rowsByStory,
  unmatched,
  summary,
  readyForQa,
  p0Failing,
  p1Failing,
  unreviewedGating,
}: {
  rowsByStory: Map<string, ReportRow[]>;
  unmatched: FlatTest[];
  summary: Record<string, { pass: number; fail: number; other: number }>;
  readyForQa: boolean;
  p0Failing: ReportRow[];
  p1Failing: ReportRow[];
  unreviewedGating: ReportRow[];
}): string {
  const generatedAt = new Date().toISOString();

  const summaryTable = ['P0', 'P1', 'P2']
    .map((p) => {
      const s = summary[p] || { pass: 0, fail: 0, other: 0 };
      return `<tr><td>${priorityBadge(p)}</td><td>${s.pass}</td><td>${s.fail}</td><td>${s.other}</td></tr>`;
    })
    .join('\n');

  const storySections = [...rowsByStory.entries()]
    .map(
      ([storyId, rows]) => `
  <h3>${esc(storyId)}</h3>
  <table>
    <thead><tr><th>ID</th><th>Priority</th><th>Description</th><th>Review</th><th>Status</th><th>Details</th></tr></thead>
    <tbody>${renderCaseRows(rows) || '<tr><td colspan="6">No test cases found.</td></tr>'}</tbody>
  </table>`
    )
    .join('\n');

  const unmatchedRows = unmatched
    .map((t) => `<tr><td>${esc(t.title)}</td><td>${statusBadge(t.status)}</td><td>${esc(t.file)}</td></tr>`)
    .join('\n');

  const verdictBanner = readyForQa
    ? `<div style="background:#dafbe1;border:1px solid #1a7f37;color:#1a7f37;padding:16px;border-radius:8px;font-weight:700;font-size:16px;">✅ READY FOR QA — all P0/P1 test cases are reviewed and passing.</div>`
    : `<div style="background:#ffebe9;border:1px solid #cf222e;color:#cf222e;padding:16px;border-radius:8px;font-weight:700;font-size:16px;">
        ❌ NOT READY FOR QA
        ${p0Failing.length ? `<div style="margin-top:8px;font-weight:400;">P0 failing: ${p0Failing.map((r) => esc(r.id)).join(', ')}</div>` : ''}
        ${p1Failing.length ? `<div style="margin-top:4px;font-weight:400;">P1 failing: ${p1Failing.map((r) => esc(r.id)).join(', ')}</div>` : ''}
        ${unreviewedGating.length ? `<div style="margin-top:4px;font-weight:400;">P0/P1 not yet reviewed (run "npm run review"): ${unreviewedGating.map((r) => esc(r.id)).join(', ')}</div>` : ''}
      </div>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>QA Loop Report</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif; max-width: 960px; margin: 40px auto; padding: 0 16px; color: #1f2328; }
  table { width: 100%; border-collapse: collapse; margin: 16px 0; }
  th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #d0d7de; vertical-align: top; }
  th { background: #f6f8fa; font-size: 13px; text-transform: uppercase; letter-spacing: 0.03em; color: #57606a; }
  h1 { font-size: 22px; }
  h2 { font-size: 16px; margin-top: 32px; border-bottom: 1px solid #d0d7de; padding-bottom: 6px; }
  h3 { font-size: 14px; margin-top: 24px; color: #57606a; }
  .meta { color: #57606a; font-size: 13px; margin-bottom: 24px; }
</style>
</head>
<body>
  <h1>QA Loop Report</h1>
  <div class="meta">Generated ${esc(generatedAt)}</div>

  ${verdictBanner}

  <h2>Summary by priority</h2>
  <table>
    <thead><tr><th>Priority</th><th>Pass</th><th>Fail</th><th>Other</th></tr></thead>
    <tbody>${summaryTable}</tbody>
  </table>

  <h2>Test cases by story</h2>
  ${storySections}

  ${unmatched.length ? `
  <h2>Unmatched Playwright tests (no TC-xxx id found in title)</h2>
  <table>
    <thead><tr><th>Title</th><th>Status</th><th>File</th></tr></thead>
    <tbody>${unmatchedRows}</tbody>
  </table>` : ''}

  <p class="meta">Full traces, screenshots, and videos for failed tests are in <code>playwright-report/</code> (run <code>npx playwright show-report</code>).</p>
</body>
</html>`;
}

main();
```

- [ ] **Step 2: Delete the old JS file**

```bash
rm scripts/generate-report.js
```

- [ ] **Step 3: Point `package.json`'s report scripts at the new file**

Change:
```json
    "report:generate": "node scripts/generate-report.js",
    "report:open": "node scripts/generate-report.js --open",
```
to:
```json
    "report:generate": "tsx scripts/generate-report.ts",
    "report:open": "tsx scripts/generate-report.ts --open",
```

- [ ] **Step 4: Typecheck and run**

```bash
npm run typecheck
npm run report:generate
```

Expected: prints `Report written to qa-artifacts/report.html`, prints a `VERDICT:` line matching whatever `qa-artifacts/playwright-results.json` currently reflects (unchanged behavior from before this task — only the grouping/matching internals changed). Then confirm the story grouping rendered:

```bash
grep -c "NIRF-OTHER-DETAILS" qa-artifacts/report.html
```

Expected: `1` or more (the `<h3>` section header).

- [ ] **Step 5: Commit**

```bash
git add package.json scripts/generate-report.ts
git rm scripts/generate-report.js
git commit -m "feat: convert generate-report to TypeScript, add schema validation and story-aware matching"
```

---

### Task 8: Configurable selector prefix in `field-helpers.ts` / `listing-helpers.ts`

**Files:**
- Create: `tests/support/app-config.ts`
- Modify: `tests/support/field-helpers.ts`
- Modify: `tests/support/listing-helpers.ts`
- Modify: `tests/generated/TC-002-delete-confirm-cancel-flow.spec.ts`
- Modify: `tests/support/README.md`

**Interfaces:**
- Produces: `export const APP_PREFIX: string` and `export const SELECT_PREFIX: string` from `app-config.ts`, both overridable via the `QA_APP_PREFIX` env var (default `'nirf'`). Adds `export function idCells(page: Page): Locator` to `listing-helpers.ts`.

- [ ] **Step 1: Create `tests/support/app-config.ts`**

```typescript
// Class-prefix conventions for this CMS app (nirfShared.js / otherDetailsPages.js
// use "nirf-*" for structural elements and "nirf-select" as react-select's
// classNamePrefix). Overridable via QA_APP_PREFIX so these helpers can be
// reused against a different panel/app that follows the same BEM-ish
// convention with a different prefix, without editing the helpers themselves.
export const APP_PREFIX = process.env.QA_APP_PREFIX || 'nirf';
export const SELECT_PREFIX = `${APP_PREFIX}-select`;
```

- [ ] **Step 2: Refactor `tests/support/field-helpers.ts`**

```typescript
import { Page, expect } from '@playwright/test';
import { APP_PREFIX, SELECT_PREFIX } from './app-config';

// Helpers for react-select fields rendered via nirfShared.js's `Field` +
// `SelectField` (classNamePrefix=SELECT_PREFIX). The wrapping <label> is not
// wired via htmlFor, so fields are located by their field container (found
// via the visible label text), not getByLabel. The dropdown menu portals to
// document.body (menuPortalTarget), so once opened, menu options are
// searched globally on `page`, not scoped to the field container.

function fieldContainer(page: Page, fieldLabel: string) {
  return page.locator(`.${APP_PREFIX}-field`, { has: page.getByText(fieldLabel, { exact: true }) }).first();
}

export async function selectReactSelectOption(page: Page, fieldLabel: string, optionLabel: string) {
  const field = fieldContainer(page, fieldLabel);
  const menu = page.locator(`.${SELECT_PREFIX}__menu`);
  // Clicking the control toggles the menu -- if a prior interaction left it
  // open, clicking again would close it instead of opening it.
  if (await menu.isVisible().catch(() => false)) {
    await page.keyboard.press('Escape');
  }
  await field.locator(`.${SELECT_PREFIX}__dropdown-indicator`).click();
  await expect(menu).toBeVisible();
  await menu.getByText(optionLabel, { exact: true }).click();
}

export async function clearReactSelect(page: Page, fieldLabel: string) {
  const field = fieldContainer(page, fieldLabel);
  await field.locator(`.${SELECT_PREFIX}__clear-indicator`).click();
}

export async function getReactSelectValue(page: Page, fieldLabel: string): Promise<string | null> {
  const field = fieldContainer(page, fieldLabel);
  const singleValue = field.locator(`.${SELECT_PREFIX}__single-value`);
  if (await singleValue.count()) return singleValue.innerText();
  return null; // placeholder ("Select...") is showing -- no value selected
}

export async function getReactSelectOptionLabels(page: Page, fieldLabel: string): Promise<string[]> {
  const field = fieldContainer(page, fieldLabel);
  await field.locator(`.${SELECT_PREFIX}__control`).click();
  const menu = page.locator(`.${SELECT_PREFIX}__menu`);
  await expect(menu).toBeVisible();
  const labels = await menu.locator(`.${SELECT_PREFIX}__option`).allInnerTexts();
  await page.keyboard.press('Escape');
  return labels;
}

export async function isSearchButtonDisabled(page: Page): Promise<boolean> {
  return page.getByRole('button', { name: 'Search', exact: true }).isDisabled();
}
```

- [ ] **Step 3: Refactor `tests/support/listing-helpers.ts`**

```typescript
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
```

- [ ] **Step 4: Update `tests/generated/TC-002-delete-confirm-cancel-flow.spec.ts` to use `idCells` instead of a hardcoded locator**

Change the import:
```typescript
import {
  tableRows,
  rowCells,
  idCells,
  clickDeleteIcon,
  deleteModal,
  cancelDelete,
  confirmDelete,
  expectToast,
  waitForListLoaded,
} from '../support/listing-helpers';
```

Change the final assertion block from:
```typescript
  const remainingIds = await page.locator('.nirf-table tbody tr td:first-child').allInnerTexts();
  expect(remainingIds).not.toContain(targetId);
```
to:
```typescript
  const remainingIds = await idCells(page).allInnerTexts();
  expect(remainingIds).not.toContain(targetId);
```

- [ ] **Step 5: Document the env var in `tests/support/README.md`**

Add a paragraph (exact placement depends on the file's existing structure — append near the top, after its intro paragraph):
```markdown
## Selector prefix configuration

`field-helpers.ts` and `listing-helpers.ts` locate elements by a shared class
prefix (`app-config.ts`'s `APP_PREFIX`/`SELECT_PREFIX`), defaulting to `nirf`
to match this app's current `nirf-*` / `nirf-select` conventions. Set
`QA_APP_PREFIX` in `.env` to reuse these same helpers against a different
panel or app that follows the same prefix-based class convention with a
different prefix — no helper code changes needed.
```

- [ ] **Step 6: Typecheck, lint, and run TC-002 in isolation**

```bash
npm run typecheck
npm run lint
```

Expected: both exit 0.

```bash
npx playwright test tests/generated/TC-002-delete-confirm-cancel-flow.spec.ts --workers=1
```

Expected: passes, identical behavior to before (default `QA_APP_PREFIX` reproduces the exact same `nirf-*` selectors). **Requires** the dev server running at `QA_BASE_URL` and a valid `tests/setup/session-cookies.local.json` — if either isn't available, skip this specific run and note it as unverified, but still do Step 7.

- [ ] **Step 7: Commit**

```bash
git add tests/support/app-config.ts tests/support/field-helpers.ts tests/support/listing-helpers.ts tests/generated/TC-002-delete-confirm-cancel-flow.spec.ts tests/support/README.md
git commit -m "feat: extract configurable APP_PREFIX/SELECT_PREFIX out of field/listing helpers"
```

---

### Task 9: Wire the typecheck/lint gate into the skill and README

**Files:**
- Modify: `package.json` (add a `verify` composite script)
- Modify: `.claude/skills/qa-loop/SKILL.md`
- Modify: `README.md`

**Interfaces:**
- Produces: `npm run verify` (runs `typecheck` then `lint`, exits non-zero on either failure).

- [ ] **Step 1: Add the `verify` script**

Add to `package.json` `scripts`:
```json
    "verify": "npm run typecheck && npm run lint"
```

- [ ] **Step 2: Insert a gate step into Stage 2 of `SKILL.md`, before Stage 2.5**

In `.claude/skills/qa-loop/SKILL.md`, the current Stage 2 list ends at step 8 ("Do not invent app behavior...") right before the `## Stage 2.5 — Dry-run each spec` heading. Insert a new step 9 there:

```markdown
9. After writing (or editing) a spec, run `npm run verify` (typecheck +
   lint). Fix any error before moving to Stage 2.5 — a locator/import typo
   caught here is a one-line fix; the same typo caught only by a failing
   Stage 2.5 dry-run wastes a full Playwright run figuring out what should
   have been a compiler error.
```

- [ ] **Step 3: Update `README.md`'s CI/pre-push wiring section**

Find the sentence describing the pre-push/CI command (referencing `npm test && npm run report:generate`) and change it to:
```
npm run verify && npm test && npm run report:generate
```
(keep the surrounding prose as-is, only the command chain changes).

- [ ] **Step 4: Verify end-to-end**

```bash
npm run verify
```

Expected: exits 0 on the current codebase (post Tasks 1-8).

- [ ] **Step 5: Commit**

```bash
git add package.json .claude/skills/qa-loop/SKILL.md README.md
git commit -m "feat: add verify (typecheck+lint) gate, wire into qa-loop skill Stage 2 and README CI section"
```

---

### Task 10: Test isolation for TC-002 (sandbox college id + min-row guard) + `TEST_DATA_STRATEGY.md`

**Files:**
- Modify: `tests/generated/TC-002-delete-confirm-cancel-flow.spec.ts`
- Create: `TEST_DATA_STRATEGY.md`
- Modify: `tests/support/app-notes.md`

**Scope note:** the review suggested seeding via a Postman-collection API call and cleaning up in `afterAll`, mirroring the pattern the skill already recommends for other stories. That's not safely doable *for this specific case* yet: there is no Postman collection or documented create endpoint for NIRF Other Details in this repo (only `GET api/1/cms/nirf-rankings/` and its `filters` sibling are known — see `tests/support/app-notes.md`), and the Add form's field selectors (`otherDetailsPages.js`'s form component) haven't been read/captured into `tests/support/` yet. Writing seed/cleanup code against guessed selectors or a guessed endpoint would violate the skill's own "do not invent app behavior" rule and could silently corrupt real data. This task instead makes the destructive test safe to re-run repeatedly and documents the real path to full automation.

**Interfaces:** None new — this only changes one spec file's runtime behavior via an env var.

- [ ] **Step 1: Point TC-002 at a configurable sandbox college id, and require 2+ rows instead of 1+**

Replace the full contents of `tests/generated/TC-002-delete-confirm-cancel-flow.spec.ts`:

```typescript
import { test, expect } from '@playwright/test';
import {
  tableRows,
  rowCells,
  idCells,
  clickDeleteIcon,
  deleteModal,
  cancelDelete,
  confirmDelete,
  expectToast,
  waitForListLoaded,
} from '../support/listing-helpers';

// This test permanently deletes a real record, so it targets a configurable
// sandbox college id rather than whatever college_id other specs happen to
// use -- see TEST_DATA_STRATEGY.md for what "sandbox" means here and why.
const SANDBOX_COLLEGE_ID = process.env.QA_NIRF_SANDBOX_COLLEGE_ID || '2';

test('TC-002: delete confirmation modal cancel/confirm flow removes the record', async ({ page }) => {
  await page.goto(`/cms/nirf-data/other-details?college_id=${SANDBOX_COLLEGE_ID}`);
  await waitForListLoaded(page);

  const count = await tableRows(page).count();
  // Require 2+, not 1+: this test deletes one row every time it runs, so a
  // 1-row minimum would let it drain the sandbox to 0 and then permanently
  // skip on every future run instead of ever failing loudly. See
  // TEST_DATA_STRATEGY.md for the reseeding story.
  test.skip(
    count < 2,
    `need at least 2 existing records at college_id=${SANDBOX_COLLEGE_ID} to safely exercise delete -- see TEST_DATA_STRATEGY.md`
  );

  const { id: targetId } = await rowCells(page, 0);

  // Cancel path: modal opens, cancel closes it, row untouched.
  await clickDeleteIcon(page, 0);
  await expect(deleteModal(page)).toBeVisible();
  await expect(deleteModal(page)).toContainText('Are you sure you want to delete this record? This action cannot be undone.');
  await cancelDelete(page);
  await expect(deleteModal(page)).toBeHidden();
  await expect(tableRows(page)).toHaveCount(count);

  // Confirm path: same row deleted, toast shown, row removed.
  await clickDeleteIcon(page, 0);
  await confirmDelete(page);
  await expectToast(page, 'Record deleted successfully');
  await expect(deleteModal(page)).toBeHidden();

  const remainingIds = await idCells(page).allInnerTexts();
  expect(remainingIds).not.toContain(targetId);
});
```

- [ ] **Step 2: Create `TEST_DATA_STRATEGY.md`** (repo root, alongside `README.md`)

```markdown
# Test data strategy

## TC-002 (delete flow) — current approach

`tests/generated/TC-002-delete-confirm-cancel-flow.spec.ts` permanently
deletes a real record every time it runs. There is no automated
seed/cleanup for it yet (see "why not yet" below), so it currently:

- Targets a **configurable sandbox college id** via `QA_NIRF_SANDBOX_COLLEGE_ID`
  (defaults to `2`, matching what every other generated spec also uses today).
  Point this at a college whose NIRF Other Details rows the team doesn't mind
  losing over time, once one exists, rather than a college with data anyone
  actually relies on.
- **Skips instead of running** if fewer than 2 rows exist for that college,
  so the test can never drain the sandbox to zero and start silently
  skipping forever without anyone noticing — it degrades to "needs
  reseeding," visible in the report as a skip, not a false pass.
- Still consumes one row per run. Someone needs to periodically add rows
  back to the sandbox college via the CMS UI's "Add NIRF Data +" flow.

## Why not full seed-before/cleanup-after yet

The skill's usual pattern (`inputs/postman-collection.json` → seed via API in
a `beforeEach`/`beforeAll`, per `SKILL.md` Stage 2 step 7) isn't available for
this specific flow yet:

- No Postman collection has been provided for the NIRF endpoints. The only
  confirmed endpoints (`tests/support/app-notes.md`) are
  `GET api/1/cms/nirf-rankings/` (list) and its `filters` sibling — no create
  endpoint has been confirmed.
- The Add form's field selectors (the component behind
  `/cms/nirf-data/other-details-form`) haven't been read or captured into
  `tests/support/` — `field-helpers.ts`/`listing-helpers.ts` only cover the
  listing page today.

Guessing either of these would risk writing a seed step against a
nonexistent endpoint or wrong selectors — worse than the current
skip-when-low guard, and against the skill's "do not invent app behavior"
rule.

## Path to full automation

Whichever of these lands first unblocks real seed/cleanup for TC-002:

1. **A Postman collection (or confirmed API docs) for NIRF Other Details**
   including a create endpoint → add a `test.beforeEach` that POSTs a
   throwaway record (tagged with a unique marker, e.g. a report year /
   domain combination reserved for tests) via Playwright's `request`
   fixture, and delete *that* record in the test instead of row 0.
2. **The Add form's real field selectors**, captured into a new
   `tests/support/otherDetailsFormHelpers.ts` the same way `field-helpers.ts`
   covers the listing page's react-select fields → seed via the UI's
   "Add NIRF Data +" flow (slower, but requires no new API knowledge).

Once either exists, replace the `count < 2` skip guard with an explicit
seed-before/assert-and-delete/cleanup-after-on-failure sequence, and remove
the "requires periodic manual reseeding" caveat above.

## General principle for future stories

Per `SKILL.md` Stage 2 step 7: prefer seeding via API when the case under
test is *not* the add/edit flow itself (faster, decoupled from a flow you're
not testing). Only seed via the UI when the case *is* testing add/edit.
```

- [ ] **Step 3: Add a pointer line to `tests/support/app-notes.md`**

In the "NIRF Other Details listing (otherDetailsPages.js) specifics" section, add a final bullet:
```markdown
- TC-002 (delete flow) has no automated seed/cleanup yet -- it runs against
  a configurable sandbox college id and skips if fewer than 2 rows remain.
  See `TEST_DATA_STRATEGY.md` for why and what unblocks full automation.
```

- [ ] **Step 4: Typecheck**

```bash
npm run typecheck
```

Expected: exits 0.

- [ ] **Step 5: Run TC-002 in isolation if the dev server is available**

```bash
npx playwright test tests/generated/TC-002-delete-confirm-cancel-flow.spec.ts --workers=1
```

Expected: same pass/skip behavior as before this task (default `QA_NIRF_SANDBOX_COLLEGE_ID=2` reproduces the prior target; only the skip threshold changed from `count === 0` to `count < 2`). If the dev server isn't running, skip this verification and note it as unverified.

- [ ] **Step 6: Commit**

```bash
git add tests/generated/TC-002-delete-confirm-cancel-flow.spec.ts TEST_DATA_STRATEGY.md tests/support/app-notes.md
git commit -m "fix: isolate TC-002 to a configurable sandbox college id, document test data strategy"
```

---

### Task 11: Multi-story workflow documentation in `SKILL.md`

**Files:**
- Modify: `.claude/skills/qa-loop/SKILL.md`

**Interfaces:** None new — documents how to use the `storyId` field (Task 4) and `--story` flag (Task 6) that already exist by this point.

- [ ] **Step 1: Update Stage 1 step 6 to require `storyId`**

In `.claude/skills/qa-loop/SKILL.md`'s Stage 1 section, step 6 currently reads (in part):
```markdown
6. Write `qa-artifacts/test-cases.json` conforming to
   `qa-artifacts/test-cases.schema.json`. Each test case must have:
   - a clear `title` and `steps` a human could follow without the code open
```

Insert a new bullet immediately after that line (still inside step 6's list):
```markdown
   - a `storyId` identifying which ticket/story this case belongs to — the
     Jira key if one exists (e.g. `JIRA-1234`), otherwise a short descriptive
     slug (e.g. `NIRF-OTHER-DETAILS`) if none was provided. `test-cases.json`
     can hold cases from multiple stories at once; ids (`TC-xxx`) only need
     to be unique *within* a `storyId`, not globally. Reuse an existing
     `storyId` exactly (don't introduce a second spelling of the same story)
     when adding cases for a story that already has some.
```

- [ ] **Step 2: Document the `--story` flag in Stage 1.5**

In Stage 1.5, after the existing bullet about `node scripts/review-test-plan.js --list`, add:
```markdown
   - When `test-cases.json` holds more than one story, scope either command
     to just the story you're working on:
     `npm run review -- --story <storyId> --list`
```

- [ ] **Step 3: Note re-run behavior in "Notes" for the multi-story case**

In the `## Notes` section, the existing first bullet reads:
```markdown
- This loop is designed to be re-run cheaply. On a second pass for the same
  ticket, Stage 1 should reuse existing `TC-xxx` ids and only add/update
  cases for what actually changed, rather than regenerating everything.
```

Change it to:
```markdown
- This loop is designed to be re-run cheaply. On a second pass for the same
  ticket, Stage 1 should reuse existing `TC-xxx` ids *within that story's
  `storyId`* and only add/update cases for what actually changed, rather
  than regenerating everything. A new, unrelated story gets its own
  `storyId` and can safely reuse `TC-001`, `TC-002`, etc. — uniqueness is
  per-story, not global (see Stage 1 step 6).
```

- [ ] **Step 4: Commit**

```bash
git add .claude/skills/qa-loop/SKILL.md
git commit -m "docs: document storyId and --story flag for multi-story test-cases.json"
```

---

## Self-Review Notes

- **Spec coverage:** Item 1 (typecheck/lint gate) → Tasks 2, 3, 9. Item 2 (scripts not TS) → Tasks 5, 6, 7. Item 3 (no runtime schema validation) → Task 5 (validator), wired in Tasks 6/7. Item 4 (hardcoded selectors) → Task 8. Item 5 (no test isolation) → Task 10. Multi-story → Tasks 4, 6, 7, 11.
- **Type consistency:** `TestCase` (Task 5) is the single source of type truth consumed by Task 6 and Task 7; `storyId: string` is required there, matching the schema change in Task 4. `idCells` (added in Task 8) is imported by name in both Task 8 and Task 10's rewrites of the same spec file — same name, same signature (`(page: Page) => Locator`) in both.
- **No placeholders:** Task 10 deliberately does *not* stub out a seed/cleanup function with guessed selectors or a guessed endpoint — see its "Scope note." That's a scoping decision made explicit in the task, not a TBD.
