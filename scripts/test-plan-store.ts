/**
 * scripts/test-plan-store.ts
 *
 * Each story's test plan lives in its own file,
 * qa-artifacts/<storyId>-test-plan.json, instead of one shared
 * qa-artifacts/test-cases.json holding every story at once -- keeps a
 * single ticket's plan easy to find and review on its own, and a clean
 * per-story diff in version control. All cases in a given file share that
 * file's storyId; validateTestCases (schema shape + per-story id/specFile
 * uniqueness) still runs on load and save.
 */

import fs from 'fs';
import path from 'path';
import type { TestCase } from './types';
import { validateTestCases } from './validate-test-cases';

const ROOT = path.resolve(__dirname, '..');
export const QA_ARTIFACTS_DIR = path.join(ROOT, 'qa-artifacts');
const SUFFIX = '-test-plan.json';

export function testPlanPath(storyId: string): string {
  return path.join(QA_ARTIFACTS_DIR, `${storyId}${SUFFIX}`);
}

// Every storyId that currently has a test plan file on disk.
export function discoverStoryIds(): string[] {
  if (!fs.existsSync(QA_ARTIFACTS_DIR)) return [];
  return fs
    .readdirSync(QA_ARTIFACTS_DIR)
    .filter((f) => f.endsWith(SUFFIX))
    .map((f) => f.slice(0, -SUFFIX.length))
    .sort();
}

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
      `"${mismatched.storyId}", not "${storyId}" -- each story's cases must stay in that story's own file.`
    );
  }
  if (!fs.existsSync(QA_ARTIFACTS_DIR)) fs.mkdirSync(QA_ARTIFACTS_DIR, { recursive: true });
  fs.writeFileSync(testPlanPath(storyId), JSON.stringify(cases, null, 2) + '\n', 'utf8');
}

// All stories' cases, concatenated -- for cross-story views (generate-report,
// or `review -- --list` with no --story). Re-running validateTestCases on
// the merged result (as callers should) catches a specFile reused across
// two different stories' files, which per-file validation alone can't see.
export function loadAllTestPlans(): TestCase[] {
  return discoverStoryIds().flatMap((storyId) => loadTestPlan(storyId));
}
