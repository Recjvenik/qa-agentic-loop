import fs from 'fs';
import path from 'path';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import type { TestCase } from './types';

const SCHEMA_PATH = path.resolve(__dirname, '../qa-artifacts/test-cases.schema.json');

// Reading and ajv-compiling the schema costs ~8ms; memoized because validation
// runs once per story loaded, so an 11-story `review -- --list` was paying it
// eleven times over for a schema that can't change mid-process. Same `cached`
// pattern as loadConfig() in scripts/config.ts.
let cachedValidateFn: ReturnType<Ajv['compile']> | null = null;

function schemaValidator() {
  if (cachedValidateFn) return cachedValidateFn;
  const schema = JSON.parse(fs.readFileSync(SCHEMA_PATH, 'utf8'));
  const ajv = new Ajv({ allErrors: true });
  addFormats(ajv);
  cachedValidateFn = ajv.compile(schema);
  return cachedValidateFn;
}

export function validateTestCases(cases: unknown): TestCase[] {
  const validateFn = schemaValidator();

  if (!validateFn(cases)) {
    const messages = (validateFn.errors || [])
      .map((e) => `  ${e.instancePath || '/'} ${e.message}`)
      .join('\n');
    throw new Error(`Test plan failed schema validation:\n${messages}`);
  }

  const typed = cases as TestCase[];
  const seenKeys = new Map<string, number>();
  // Track which story owns each specFile. A spec file is legitimately shared by
  // multiple cases OF THE SAME STORY (one spec file per story, one test() per
  // case); one file claimed by two DIFFERENT stories means a story's scoped run
  // would execute another story's cases, so that's the thing to forbid.
  const specFileStory = new Map<string, { storyId: string; index: number }>();

  typed.forEach((tc, index) => {
    const key = `${tc.storyId}::${tc.id}`;
    if (seenKeys.has(key)) {
      throw new Error(
        `Duplicate case id "${tc.id}" within story "${tc.storyId}" (indices ${seenKeys.get(key)} and ${index})`
      );
    }
    seenKeys.set(key, index);

    if (tc.specFile) {
      // Story scoping is a filesystem fact: `npm test -- --story X` matches
      // tests/generated/X/**. A spec recorded (or written) anywhere else is
      // invisible to its own story's run while still executing in a bare
      // `npm test` -- and the report just shows the case as never-run, which
      // looks like a test failure rather than a misfiled file. Checking the
      // path here turns that silent mismatch into a loud one.
      const expectedDir = `tests/generated/${tc.storyId}`;
      const normalized = tc.specFile.split(path.sep).join('/');
      if (path.posix.dirname(normalized) !== expectedDir) {
        throw new Error(
          `Case "${tc.id}" (story "${tc.storyId}") has specFile "${tc.specFile}", which is not in ` +
          `"${expectedDir}/". Each story's specs must live in that story's own folder, or ` +
          `"npm test -- --story ${tc.storyId}" will not run them.`
        );
      }

      const prior = specFileStory.get(tc.specFile);
      if (prior && prior.storyId !== tc.storyId) {
        throw new Error(
          `specFile "${tc.specFile}" is referenced by two different stories ("${prior.storyId}" at index ${prior.index} and "${tc.storyId}" at index ${index})`
        );
      }
      if (!prior) specFileStory.set(tc.specFile, { storyId: tc.storyId, index });
    }
  });

  return typed;
}
