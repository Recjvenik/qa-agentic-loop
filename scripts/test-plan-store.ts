/**
 * scripts/test-plan-store.ts
 *
 * Each story's test plan lives inside that story's own folder,
 * qa-artifacts/<storyId>/test-plan.json -- not a flat
 * qa-artifacts/<storyId>-test-plan.json, and definitely not one shared file
 * holding every story at once. The folder is the unit of isolation: a story's
 * plan, its run results, its summary and its report all sit together under
 * qa-artifacts/<storyId>/, so generating or running one story never sweeps in
 * another's files. See scripts/story-paths.ts for the full layout.
 *
 * All cases in a given file share that file's storyId; validateTestCases
 * (schema shape + per-story id/specFile uniqueness) still runs on load and
 * save.
 */

import fs from 'fs';
import type { TestCase } from './types';
import { validateTestCases } from './validate-test-cases';
import { artifactsDir, discoverStoryIds, ensureDir, testPlanPath } from './story-paths';

export function loadTestPlan(storyId: string): TestCase[] {
  const p = testPlanPath(storyId);
  if (!fs.existsSync(p)) return [];
  const raw = JSON.parse(fs.readFileSync(p, 'utf8'));
  return validateTestCases(raw);
}

export function saveTestPlan(storyId: string, cases: TestCase[]): void {
  validateTestCases(cases); // fail fast on a bad edit before it hits disk
  const mismatched = cases.find((c) => c.storyId !== storyId);
  if (mismatched) {
    throw new Error(
      `Refusing to save ${testPlanPath(storyId)}: case "${mismatched.id}" has storyId ` +
      `"${mismatched.storyId}", not "${storyId}" -- each story's cases must stay in that story's own folder.`
    );
  }
  ensureDir(artifactsDir(storyId));
  fs.writeFileSync(testPlanPath(storyId), JSON.stringify(cases, null, 2) + '\n', 'utf8');
}

// All stories' cases, concatenated -- for cross-story views only
// (`review -- --list` with no --story). Report generation is per-story now, so
// it does NOT use this. Re-running validateTestCases on the merged result (as
// callers should) catches a specFile reused across two different stories.
export function loadAllTestPlans(): TestCase[] {
  return discoverStoryIds().flatMap((storyId) => loadTestPlan(storyId));
}
