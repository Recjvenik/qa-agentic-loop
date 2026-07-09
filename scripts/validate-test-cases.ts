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
