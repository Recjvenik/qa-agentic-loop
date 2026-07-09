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

function saveCases(cases: TestCase[]): boolean {
  for (const tc of cases) {
    delete (tc as any)._edited;
  }
  try {
    validateTestCases(cases);
  } catch (e) {
    console.error(`\nCannot save: ${(e as Error).message}`);
    console.error('Fix the case before continuing -- this change was not persisted to disk.');
    return false;
  }
  fs.writeFileSync(CASES_PATH, JSON.stringify(cases, null, 2) + '\n', 'utf8');
  return true;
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
  const editedThisSession = new Set<TestCase>();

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
        editedThisSession.add(tc);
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
      if (editedThisSession.has(tc)) {
        editedCount += 1;
      }

      const saved = saveCases(cases);
      if (!saved) {
        continue; // invalid state (e.g. zero steps) -- let them fix it before deciding again
      }

      if (statusMap[answer] === 'approved') approvedCount += 1;
      if (statusMap[answer] === 'needs_changes') changesCount += 1;
      if (statusMap[answer] === 'rejected') rejectedCount += 1;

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
