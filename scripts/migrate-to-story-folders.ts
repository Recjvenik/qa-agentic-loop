#!/usr/bin/env node
/**
 * scripts/migrate-to-story-folders.ts
 *
 * One-time migration from the old flat layout to per-story folders.
 *
 *   qa-artifacts/CAR-123-test-plan.json      -> qa-artifacts/CAR-123/test-plan.json
 *   qa-artifacts/_non-prd/CAR-9-test-plan.json -> qa-artifacts/CAR-9/test-plan.json
 *   inputs/CAR-123.md                        -> inputs/CAR-123/CAR-123.md
 *   tests/generated/CAR-123-foo.spec.ts      -> tests/generated/CAR-123/CAR-123-foo.spec.ts
 *
 * Each moved test plan also has its cases' `specFile` paths rewritten to the
 * spec's new location, so Stage 4's plan/results join keeps working. Moved
 * specs sit one directory deeper than before, so their `../support/...`
 * imports are rewritten to `../../support/...` as well -- without that, every
 * migrated spec fails to resolve its helpers at collection time.
 *
 * Spec files that don't start with a known storyId are left alone and
 * reported -- guessing which story an unprefixed spec belongs to would be
 * worse than saying so. Same for shared inputs (e.g. a PRD covering several
 * stories): they stay at the inputs/ root and get listed at the end so you can
 * copy or symlink them into whichever story folders need them.
 *
 * Usage:
 *   npx tsx scripts/migrate-to-story-folders.ts --dry-run   # show the plan
 *   npx tsx scripts/migrate-to-story-folders.ts             # do it
 */

import fs from 'fs';
import path from 'path';
import type { TestCase } from './types';
import {
  GENERATED_ROOT,
  INPUTS_ROOT,
  QA_ARTIFACTS_ROOT,
  ROOT,
  TEST_PLAN_FILE,
  ensureDir,
} from './story-paths';

const OLD_PLAN_SUFFIX = '-test-plan.json';
const dryRun = process.argv.includes('--dry-run');

interface Move {
  from: string;
  to: string;
}

const moves: Move[] = [];
const notes: string[] = [];

function rel(p: string): string {
  return path.relative(ROOT, p);
}

/**
 * Old flat test plans, including any inside grouping subfolders like
 * `_non-prd/` (those were an earlier attempt at exactly the isolation this
 * migration makes first-class -- the storyId in the filename is what matters,
 * not which bucket it sat in).
 */
function findOldPlans(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const found: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      // Only recurse into non-story grouping folders (they start with _ or .),
      // never into an already-migrated story folder.
      if (entry.name.startsWith('_')) found.push(...findOldPlans(full));
      continue;
    }
    if (entry.name.endsWith(OLD_PLAN_SUFFIX)) found.push(full);
  }
  return found;
}

const oldPlans = findOldPlans(QA_ARTIFACTS_ROOT);
const storyIds: string[] = [];

for (const planPath of oldPlans) {
  const storyId = path.basename(planPath).slice(0, -OLD_PLAN_SUFFIX.length);
  storyIds.push(storyId);
  moves.push({ from: planPath, to: path.join(QA_ARTIFACTS_ROOT, storyId, TEST_PLAN_FILE) });
}

// Longest first, so "CAR-1234" wins over "CAR-123" when both exist.
const byLengthDesc = [...storyIds].sort((a, b) => b.length - a.length);

function storyForFile(name: string): string | null {
  return byLengthDesc.find((id) => name === id || name.startsWith(`${id}-`) || name.startsWith(`${id}.`)) || null;
}

// --- inputs/<KEY>.md -> inputs/<KEY>/<KEY>.md ---
if (fs.existsSync(INPUTS_ROOT)) {
  for (const entry of fs.readdirSync(INPUTS_ROOT, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const storyId = storyForFile(path.parse(entry.name).name);
    if (!storyId) {
      notes.push(
        `inputs/${entry.name} isn't tied to one story -- left at the inputs/ root. ` +
        `Copy it into each inputs/<storyId>/ that needs it.`
      );
      continue;
    }
    moves.push({
      from: path.join(INPUTS_ROOT, entry.name),
      to: path.join(INPUTS_ROOT, storyId, entry.name),
    });
  }
}

// --- tests/generated/<KEY>-foo.spec.ts -> tests/generated/<KEY>/<KEY>-foo.spec.ts ---
const specMoves = new Map<string, string>(); // old repo-relative -> new repo-relative
if (fs.existsSync(GENERATED_ROOT)) {
  for (const entry of fs.readdirSync(GENERATED_ROOT, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.spec.ts')) continue;
    const storyId = storyForFile(entry.name);
    if (!storyId) {
      notes.push(
        `tests/generated/${entry.name} has no storyId prefix -- left in place. ` +
        `Move it into the right tests/generated/<storyId>/ by hand.`
      );
      continue;
    }
    const from = path.join(GENERATED_ROOT, entry.name);
    const to = path.join(GENERATED_ROOT, storyId, entry.name);
    moves.push({ from, to });
    specMoves.set(rel(from), rel(to));
  }
}

// --- report ---
console.log(dryRun ? 'DRY RUN -- nothing will be written.\n' : 'Migrating to per-story folders...\n');

if (moves.length === 0) {
  console.log('Nothing to migrate -- the layout already looks per-story.');
} else {
  for (const m of moves) {
    console.log(`  ${rel(m.from)}\n    -> ${rel(m.to)}`);
  }
}

if (!dryRun) {
  for (const m of moves) {
    if (!fs.existsSync(m.from)) continue;
    if (fs.existsSync(m.to)) {
      console.error(`\nSkipped ${rel(m.from)}: ${rel(m.to)} already exists.`);
      continue;
    }
    ensureDir(path.dirname(m.to));
    fs.renameSync(m.from, m.to);
  }

  // A moved spec is one directory deeper, so every `../support/...` import in
  // it now points one level too high. Rewrite to `../../support/...`.
  for (const newRelPath of specMoves.values()) {
    const full = path.join(ROOT, newRelPath);
    if (!fs.existsSync(full)) continue;
    const src = fs.readFileSync(full, 'utf8');
    const fixed = src.replace(/(['"])\.\.\/support\//g, '$1../../support/');
    if (fixed !== src) {
      fs.writeFileSync(full, fixed, 'utf8');
      console.log(`  fixed support imports in ${newRelPath}`);
    }
  }

  // Rewrite specFile paths inside each migrated plan to the spec's new home.
  for (const storyId of storyIds) {
    const planPath = path.join(QA_ARTIFACTS_ROOT, storyId, TEST_PLAN_FILE);
    if (!fs.existsSync(planPath)) continue;
    const cases: TestCase[] = JSON.parse(fs.readFileSync(planPath, 'utf8'));
    let changed = false;
    for (const tc of cases) {
      if (!tc.specFile) continue;
      const moved = specMoves.get(tc.specFile);
      if (moved) {
        tc.specFile = moved;
        changed = true;
      } else if (path.posix.dirname(tc.specFile.split(path.sep).join('/')) === 'tests/generated') {
        // Recorded flat but no such file to move -- a spec generated by an
        // earlier run and since deleted. Re-point it at where it belongs so the
        // plan still satisfies the specFile-placement check on load; the file
        // itself gets regenerated by Stage 2.
        tc.specFile = `tests/generated/${storyId}/${path.basename(tc.specFile)}`;
        changed = true;
      }
    }
    if (changed) {
      fs.writeFileSync(planPath, JSON.stringify(cases, null, 2) + '\n', 'utf8');
      console.log(`  rewrote specFile paths in ${rel(planPath)}`);
    }
  }

  // Drop now-empty grouping folders (e.g. _non-prd/).
  for (const entry of fs.readdirSync(QA_ARTIFACTS_ROOT, { withFileTypes: true })) {
    if (entry.isDirectory() && entry.name.startsWith('_')) {
      const full = path.join(QA_ARTIFACTS_ROOT, entry.name);
      if (fs.readdirSync(full).length === 0) {
        fs.rmdirSync(full);
        console.log(`  removed empty ${rel(full)}`);
      }
    }
  }

  // Stale shared run output: these were merged across every story, so they
  // describe a mix of stories and can't be split retroactively. Per-story
  // versions get written on the next run.
  for (const stale of ['summary.json', 'report.html', 'playwright-results.json']) {
    const p = path.join(QA_ARTIFACTS_ROOT, stale);
    if (fs.existsSync(p)) {
      fs.rmSync(p);
      console.log(`  removed stale cross-story ${rel(p)} (regenerated per story on the next run)`);
    }
  }
}

if (notes.length) {
  console.log('\nNeeds your attention:');
  for (const n of notes) console.log(`  - ${n}`);
}

if (!dryRun && moves.length) {
  console.log('\nDone. Verify with: npm run review -- --list');
}
