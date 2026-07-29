#!/usr/bin/env node
/**
 * scripts/run-tests.ts
 *
 * Thin wrapper around `playwright test` that turns `--story <storyId>` into
 * the QA_STORY env var playwright.config.ts reads, then forwards every other
 * argument through untouched.
 *
 * Why a wrapper: Playwright owns its CLI and has no hook for a custom flag, so
 * scoping a run to one story has to arrive as an env var. Rather than making
 * everyone remember `QA_STORY=CAR-17312 npx playwright test`, this gives the
 * same shape as the other commands:
 *
 *   npm test -- --story CAR-17312            # only that story's specs
 *   npm test -- --story CAR-17312 --headed   # extra flags pass through
 *   npm test                                 # every story (full regression)
 *
 * Without a story, nothing is scoped and the whole suite runs -- which is the
 * behavior you want for a regression pass, and the behavior you do NOT want
 * when you've just generated a second story's tests and only care about those.
 */

import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { GENERATED_ROOT, extractStoryId, knownStoriesHint } from './story-paths';

function main() {
  // One shared grammar for --story (see story-paths.ts); `rest` is everything
  // Playwright should still see.
  let storyId: string | null;
  let rest: string[];
  try {
    ({ storyId, rest } = extractStoryId(process.argv.slice(2)));
  } catch (e) {
    console.error((e as Error).message);
    return process.exit(1);
  }

  const env = { ...process.env };
  if (storyId) {
    // Checked here so a typo'd story gets a clean one-line error instead of the
    // stack trace a throw from inside playwright.config.ts produces. That
    // config-level check stays as the backstop for direct `npx playwright test`
    // invocations, which never come through this wrapper.
    if (!fs.existsSync(path.join(GENERATED_ROOT, storyId))) {
      console.error(
        `No generated specs for "${storyId}" at tests/generated/${storyId}/.\n` +
        `${knownStoriesHint()}\n` +
        'Run Stage 2 (Test Writer) for it first, or drop --story to run every story.'
      );
      return process.exit(1);
    }
    env.QA_STORY = storyId;
    console.log(`Running only ${storyId}'s specs (tests/generated/${storyId}/).`);
  } else {
    // QA_STORY is this wrapper's channel to the config; don't let a stale one
    // from the surrounding shell silently narrow a run the user didn't scope.
    delete env.QA_STORY;
    console.log("No --story given: running every story's specs. Pass --story <id> to scope to one.");
  }

  const result = spawnSync('npx', ['playwright', 'test', ...rest], {
    stdio: 'inherit',
    env,
  });

  process.exit(result.status ?? 1);
}

main();
