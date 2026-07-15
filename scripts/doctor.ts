#!/usr/bin/env node
/**
 * scripts/doctor.ts  --  `npm run doctor`
 *
 * Re-runnable environment health check. Prints the same green/red checklist
 * `npm run init` ends with, without asking any questions -- run it any time
 * something isn't working to see, at a glance, what's missing (browsers not
 * installed, app server not running, credentials absent, wrong baseURL, ...).
 *
 * Exits non-zero if any check is at 'fail' level, so it can gate a pre-run
 * script or CI step.
 */

import { runChecks, printChecks, checksPass } from './checks';

async function main() {
  console.log('\nQA Agentic Loop -- environment check');
  const results = await runChecks();
  printChecks(results);

  if (checksPass(results)) {
    console.log('All required checks passed.\n');
    process.exit(0);
  }
  console.log('One or more checks failed (see ✗ above). Fix them, or run "npm run init" to reconfigure.\n');
  process.exit(1);
}

main();
