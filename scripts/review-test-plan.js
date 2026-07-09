#!/usr/bin/env node
/**
 * scripts/review-test-plan.js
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
 * "approved" here. This is what stands between "the agent guessed at
 * acceptance criteria" and "an actual engineer signed off on the plan"
 * before any test code — let alone a READY FOR QA verdict — exists.
 *
 * Usage:
 *   npm run review                 # interactive, only shows pending_review cases
 *   npm run review -- --all        # re-review every case, including already-decided ones
 *   npm run review -- --list       # non-interactive: just print current review status and exit
 */

const fs = require('fs');
const path = require('path');
const readline = require('readline');

const ROOT = path.resolve(__dirname, '..');
const CASES_PATH = path.join(ROOT, 'qa-artifacts', 'test-cases.json');

function loadCases() {
  if (!fs.existsSync(CASES_PATH)) {
    console.error(`No test-cases.json found at ${CASES_PATH}. Run Stage 1 first.`);
    process.exit(1);
  }
  return JSON.parse(fs.readFileSync(CASES_PATH, 'utf8'));
}

function saveCases(cases) {
  fs.writeFileSync(CASES_PATH, JSON.stringify(cases, null, 2) + '\n', 'utf8');
}

function printCase(tc) {
  console.log('');
  console.log(`  ${tc.id}  [${tc.priority}]  ${tc.title}`);
  console.log(`    source:   ${tc.source}`);
  console.log(`    steps:`);
  tc.steps.forEach((s, i) => console.log(`      ${i + 1}. ${s}`));
  console.log(`    expected: ${tc.expected}`);
  if (tc.reviewStatus && tc.reviewStatus !== 'pending_review') {
    console.log(`    [current status: ${tc.reviewStatus}${tc.reviewedBy ? ' by ' + tc.reviewedBy : ''}]`);
  }
  if (tc._edited) {
    console.log(`    [edited this session]`);
  }
}

function printStatusTable(cases) {
  const width = Math.max(...cases.map((c) => c.id.length), 4);
  console.log('\nCurrent review status:\n');
  for (const c of cases) {
    const status = c.reviewStatus || 'pending_review';
    console.log(`  ${c.id.padEnd(width)}  ${(c.priority || '').padEnd(3)}  ${status.padEnd(14)}  ${c.title}`);
  }
  console.log('');
}

function ask(rl, question) {
  return new Promise((resolve) => rl.question(question, resolve));
}

/**
 * Edit sub-menu for a single test case. Supports whole-field edits (title,
 * priority, expected) and per-step edits (add one, remove one by index,
 * change one by index) — so an engineer can fix a single wrong step without
 * discarding the rest of an otherwise-good case.
 */
async function editCase(rl, tc) {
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
      tc._edited = true;
    } else if (choice === '2') {
      const val = (await ask(rl, `  New priority P0/P1/P2 (blank = keep ${tc.priority}): `)).trim().toUpperCase();
      if (['P0', 'P1', 'P2'].includes(val)) tc.priority = val;
      else if (val) console.log('  (not a valid priority, ignored)');
      tc._edited = true;
    } else if (choice === '3') {
      await editSteps(rl, tc);
    } else if (choice === '4') {
      const val = (await ask(rl, `  New expected result (blank = keep current): `)).trim();
      if (val) tc.expected = val;
      tc._edited = true;
    } else if (choice === '5' || choice === '') {
      editing = false;
    } else {
      console.log('  (not recognized)');
    }
  }
}

async function editSteps(rl, tc) {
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
      tc._edited = true;
    } else if (/^d\s+\d+$/.test(cmd)) {
      const n = parseInt(cmd.split(/\s+/)[1], 10);
      if (n >= 1 && n <= tc.steps.length) {
        const removed = tc.steps.splice(n - 1, 1);
        console.log(`    removed: "${removed[0]}"`);
        tc._edited = true;
      } else {
        console.log('    (no such step number)');
      }
    } else if (/^c\s+\d+$/.test(cmd)) {
      const n = parseInt(cmd.split(/\s+/)[1], 10);
      if (n >= 1 && n <= tc.steps.length) {
        const val = (await ask(rl, `    Replace step ${n} ("${tc.steps[n - 1]}") with: `)).trim();
        if (val) tc.steps[n - 1] = val;
        tc._edited = true;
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

async function main() {
  const args = process.argv.slice(2);
  const cases = loadCases();

  if (args.includes('--list')) {
    printStatusTable(cases);
    process.exit(0);
  }

  const reviewAll = args.includes('--all');
  const toReview = cases.filter((c) => reviewAll || !c.reviewStatus || c.reviewStatus === 'pending_review');

  if (toReview.length === 0) {
    console.log('Nothing pending review. Run with --all to re-review everything, or --list to see current status.');
    printStatusTable(cases);
    process.exit(0);
  }

  console.log(`\n${toReview.length} test case(s) awaiting review.\n`);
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
        decided = true; // move to next case, no decision recorded
        break;
      }
      if (answer === 'e') {
        await editCase(rl, tc);
        saveCases(cases); // persist edits immediately, even if reviewer quits before deciding
        continue; // re-show the (possibly changed) case and ask again
      }

      const statusMap = { a: 'approved', n: 'needs_changes', r: 'rejected' };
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
      if (tc._edited) {
        editedCount += 1;
        delete tc._edited; // internal marker only, don't persist to the JSON file
      }

      if (statusMap[answer] === 'approved') approvedCount += 1;
      if (statusMap[answer] === 'needs_changes') changesCount += 1;
      if (statusMap[answer] === 'rejected') rejectedCount += 1;

      saveCases(cases); // save after every decision — don't lose progress on a crash/Ctrl-C
      decided = true;
    }
  }

  rl.close();

  console.log(
    `\nDone. approved: ${approvedCount}, needs_changes: ${changesCount}, rejected: ${rejectedCount}, edited: ${editedCount}`
  );
  printStatusTable(cases);

  const stillPending = cases.filter((c) => !c.reviewStatus || c.reviewStatus === 'pending_review').length;
  const needsChanges = cases.filter((c) => c.reviewStatus === 'needs_changes').length;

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

