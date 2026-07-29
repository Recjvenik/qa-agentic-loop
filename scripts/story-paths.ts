/**
 * scripts/story-paths.ts
 *
 * Single source of truth for where a story's files live on disk.
 *
 * Every artifact of a story is nested under a folder named after its
 * storyId, so one story's run never picks up another's:
 *
 *   inputs/<storyId>/            ticket .md, PRD, postman collection, test-data
 *   qa-artifacts/<storyId>/      test-plan.json, summary.json, report.html,
 *                                playwright-results.json
 *   tests/generated/<storyId>/   that story's Playwright specs
 *
 * Before this, all three were flat (inputs/CAR-123.md,
 * qa-artifacts/CAR-123-test-plan.json, tests/generated/CAR-123-foo.spec.ts),
 * which meant "read the inputs" pulled in every story's ticket at once,
 * report generation merged every story's plan, and a plain `npx playwright
 * test` ran every story's specs. Scoping by folder makes "just this story"
 * the cheap default: pass --story, or set QA_STORY, and every stage reads and
 * writes only that story's folder.
 *
 * Story ids are used directly as directory names, so they're validated here
 * (no separators, no traversal) rather than trusting CLI/env input.
 */

import fs from 'fs';
import path from 'path';

export const ROOT = path.resolve(__dirname, '..');
export const INPUTS_ROOT = path.join(ROOT, 'inputs');
export const QA_ARTIFACTS_ROOT = path.join(ROOT, 'qa-artifacts');
export const GENERATED_ROOT = path.join(ROOT, 'tests', 'generated');

// Playwright writes these two itself, from paths given in playwright.config.ts.
// They're modeled here anyway so the config and the HTML report (which tells
// the user where to find traces) derive them from one place instead of two
// string templates that agree only by coincidence. Playwright resolves these
// relative to cwd, so these are repo-relative, unlike the absolute paths above.
export const TEST_RESULTS_ROOT_REL = 'test-results';
export const PLAYWRIGHT_REPORT_ROOT_REL = 'playwright-report';

// Fixed filenames inside a story folder. The storyId is already the folder
// name, so it isn't repeated in the file name.
export const TEST_PLAN_FILE = 'test-plan.json';
export const SUMMARY_FILE = 'summary.json';
export const REPORT_FILE = 'report.html';
export const PLAYWRIGHT_RESULTS_FILE = 'playwright-results.json';

// Folders under qa-artifacts/ that are tool-level, not a story: the shipped
// schema lives at qa-artifacts/test-cases.schema.json, and discovery must not
// mistake a stray dotfile/dir for a story.
const NON_STORY_DIRS = new Set(['__screenshots__', 'node_modules']);

/**
 * A storyId has to be safe to use as a single path segment -- it names a
 * directory under three different roots. Rejecting separators and `..` here
 * means no caller has to sanitize it again.
 */
export function assertValidStoryId(storyId: string): string {
  if (!storyId || !storyId.trim()) {
    throw new Error('storyId is empty.');
  }
  // Trailing whitespace from a shell arg is tolerated, but the trimmed form
  // is what gets used as the folder name everywhere.
  const id = storyId.trim();
  // Separators and `..` are the cases that actually matter (they'd escape the
  // intended parent directory); requiring an alphanumeric first character and a
  // conservative character set thereafter rules those out along with anything
  // else awkward as a folder name, in one check.
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id)) {
    throw new Error(
      `Invalid storyId "${storyId}": must be a single folder name starting with a letter or digit, ` +
      `using only letters, digits, dot, dash or underscore (e.g. "CAR-17312" or "NIRF-OTHER-DETAILS").`
    );
  }
  return id;
}

export function inputsDir(storyId: string): string {
  return path.join(INPUTS_ROOT, assertValidStoryId(storyId));
}

export function artifactsDir(storyId: string): string {
  return path.join(QA_ARTIFACTS_ROOT, assertValidStoryId(storyId));
}

export function generatedDir(storyId: string): string {
  return path.join(GENERATED_ROOT, assertValidStoryId(storyId));
}

export function testPlanPath(storyId: string): string {
  return path.join(artifactsDir(storyId), TEST_PLAN_FILE);
}

export function summaryPath(storyId: string): string {
  return path.join(artifactsDir(storyId), SUMMARY_FILE);
}

export function reportPath(storyId: string): string {
  return path.join(artifactsDir(storyId), REPORT_FILE);
}

export function playwrightResultsPath(storyId: string): string {
  return path.join(artifactsDir(storyId), PLAYWRIGHT_RESULTS_FILE);
}

/**
 * Repo-relative locations Playwright needs in its config. A null storyId means
 * an unscoped (all-stories) run, which keeps the un-suffixed root.
 *
 * `relPlaywrightResults` is the same file `playwrightResultsPath()` returns,
 * expressed relative to the repo root -- Playwright's reporter resolves
 * `outputFile` against cwd, while the scripts reading it want an absolute path.
 */
export function relPlaywrightResults(storyId: string | null): string {
  return storyId
    ? path.posix.join('qa-artifacts', storyId, PLAYWRIGHT_RESULTS_FILE)
    : path.posix.join('qa-artifacts', PLAYWRIGHT_RESULTS_FILE);
}

export function relTestResultsDir(storyId: string | null): string {
  return storyId ? path.posix.join(TEST_RESULTS_ROOT_REL, storyId) : TEST_RESULTS_ROOT_REL;
}

export function relHtmlReportDir(storyId: string | null): string {
  return storyId ? path.posix.join(PLAYWRIGHT_REPORT_ROOT_REL, storyId) : PLAYWRIGHT_REPORT_ROOT_REL;
}

/**
 * Playwright `testMatch` glob selecting one story's specs. Relative to
 * testDir ('./tests'), which is how Playwright resolves testMatch.
 */
export function storySpecGlob(storyId: string): string {
  return `generated/${assertValidStoryId(storyId)}/**/*.spec.ts`;
}

export function ensureDir(dir: string): void {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

/**
 * Every storyId that has an artifacts folder with a test plan in it. Used by
 * cross-story views (`review -- --list` with no --story) and as the "did you
 * mean" list in error messages.
 */
export function discoverStoryIds(): string[] {
  if (!fs.existsSync(QA_ARTIFACTS_ROOT)) return [];
  return fs
    .readdirSync(QA_ARTIFACTS_ROOT, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !NON_STORY_DIRS.has(e.name))
    .map((e) => e.name)
    .filter((name) => fs.existsSync(path.join(QA_ARTIFACTS_ROOT, name, TEST_PLAN_FILE)))
    .sort();
}

/**
 * Pull `--story <id>` / `--story=<id>` out of an argv list, returning the id
 * (validated) plus every other argument untouched. One grammar for the flag,
 * shared by the CLIs that read it and the wrapper that has to forward the rest
 * of the args to Playwright.
 *
 * Deliberately does NOT fall back to the QA_STORY env var. QA_STORY means one
 * thing only -- "the scope playwright.config.ts should apply to this run" --
 * and is set by scripts/run-tests.ts. If it also silently answered "which
 * story is this command about?", then an exported QA_STORY left over from an
 * earlier run would quietly re-target later commands, including
 * `npm run review`, which stamps approvals onto whichever story it picks. A
 * command that acts on one story should say which one on its command line.
 */
export function extractStoryId(argv: string[]): { storyId: string | null; rest: string[] } {
  const rest: string[] = [];
  let storyId: string | null = null;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--story') {
      const value = argv[i + 1];
      if (!value || value.startsWith('--')) {
        throw new Error(`--story needs a story id, e.g. "--story CAR-17312".\n${knownStoriesHint()}`);
      }
      storyId = assertValidStoryId(value);
      i += 1; // consume the value too
    } else if (arg.startsWith('--story=')) {
      storyId = assertValidStoryId(arg.slice('--story='.length));
    } else {
      rest.push(arg);
    }
  }

  return { storyId, rest };
}

/**
 * The story a command should act on, or null if none was given -- callers
 * decide whether that means "all stories" or an error.
 */
export function resolveStoryId(argv: string[] = process.argv.slice(2)): string | null {
  return extractStoryId(argv).storyId;
}

/**
 * Human-facing hint listing the known stories, for "which story?" errors.
 */
export function knownStoriesHint(): string {
  const known = discoverStoryIds();
  return known.length
    ? `Known stories: ${known.join(', ')}`
    : 'No stories found yet -- run Stage 1 for one first.';
}
