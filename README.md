# QA Agentic Loop

A small, local, agent-driven system that:

1. Reads a **Jira story** + **PRD** + your actual **React source code** +
   (optionally) a **Postman collection** for exact field values and seed data
2. Generates a structured **test plan** (`qa-artifacts/test-cases.json`)
3. Generates real **Playwright** end-to-end tests from that plan
4. Runs them locally against your dev server
5. Produces a **severity-triaged HTML report** with a `READY FOR QA` / `NOT READY` verdict

No cloud dependency, no external test platform — everything runs on your
machine, driven by Claude Code (or any coding agent that can read a
`SKILL.md`-style instruction file and run shell commands).

## How it works

```
inputs/jira-story.md + inputs/prd.md + your React source
        │
        ▼  Stage 1 — Test Planner (agent reads everything, decides what to test)
qa-artifacts/test-cases.json   (reviewStatus: "pending_review")
        │
        ▼  Stage 1.5 — Human Review Gate  (npm run review — BLOCKING)
        │     engineer approves / requests changes / rejects each case
        ▼
qa-artifacts/test-cases.json   (reviewStatus: "approved" for cases moving on)
        │
        ▼  Stage 2 — Test Writer (agent writes real specs, approved cases only)
tests/generated/*.spec.ts
        │
        ▼  Stage 3 — Run (Playwright, local)
qa-artifacts/playwright-results.json + playwright-report/
        │
        ▼  Stage 4 — Report + Triage (agent classifies failures, may fix + rerun)
qa-artifacts/report.html   →  READY FOR QA / NOT READY
```

The review gate is not optional and not cosmetic: `scripts/generate-report.js`
will refuse a `READY FOR QA` verdict if any P0/P1 case is still
`pending_review`, even if its test happens to pass — a passing test written
from an unreviewed assumption isn't evidence of anything.

The full instructions for each stage live in
[`.claude/skills/qa-loop/SKILL.md`](.claude/skills/qa-loop/SKILL.md) — that
file is what Claude Code actually reads and follows. Everything else in this
repo is plumbing: config, schema, and the report generator.

## Setup

```bash
npm install
npm run install:browsers   # installs Playwright's Chromium
```

Start your React app's dev server separately (e.g. `npm run dev` in your app
repo), and note the URL — default assumed is `http://localhost:3000`.

## Running the loop with Claude Code

From this repo, with your frontend dev server already running:

```
claude "run qa-loop for the story in inputs/jira-story.example.md, using inputs/prd.example.md as the PRD, against the app in ../my-react-app"
```

Claude Code will pick up the `qa-loop` skill automatically (skills are
auto-discovered from `.claude/skills/`), generate the test plan, then **stop
and wait for you** — it will not write any test code until you've reviewed
the plan:

```bash
npm run review          # walk through each proposed test case interactively
npm run review -- --list   # just check current review status, no prompts
```

For each case you can:
- **approve** it as-is
- **edit** it first — title, priority, expected result, or a single step
  (add one, delete step N, or change step N) — then decide. This is how you
  fix one wrong assumption without throwing away an otherwise-good case.
- mark **needs changes** with a note the agent will read and act on
- **reject** it outright
- **skip** it for now and come back later

Decisions are per-case, so a 5-case plan can end up 3 approved, 1 edited-
then-approved, 1 rejected — there's no all-or-nothing gate on the whole
batch. Once you tell Claude to continue, it resumes at Stage 2 and only
generates specs for cases marked `approved`, using your edited steps where
you made any.

To re-run just the execution + report (e.g. after you've hand-edited a spec):

```bash
QA_BASE_URL=http://localhost:3000 npm test
npm run report:generate
```

## Running it manually (no agent, just to see the mechanics)

The repo ships with a **worked example** (checkout address validation) so you
can see the full shape end-to-end before wiring in your real app:

- `inputs/jira-story.example.md` — the ticket
- `inputs/prd.example.md` — the PRD excerpt
- `qa-artifacts/test-cases.json` — Stage 1 output for that ticket
- `tests/generated/TC-001-empty-required-fields.spec.ts` — Stage 2 output for one case

To try it against a real app, point `QA_BASE_URL` at it and adjust the
selectors in the example spec to match your actual markup. The example
test-cases.json ships already marked `approved` so you can run the pipeline
end-to-end immediately; try `npm run review -- --list` to see what that
looks like, then:

```bash
npm test
npm run report:generate
open qa-artifacts/report.html   # or: npm run report:open

npm run test:headed  → playwright test --headed — opens a real, visible browser window for each test, running normal speed.

npm run test:ui → playwright test --ui — Playwright's UI Mode: a dedicated app showing a timeline of every test, live DOM snapshots per action, network log, console log, and pick/replay individual tests. This is usually the better one for actually watching/debugging what's happening.

```

## Severity model

Priority (`P0` / `P1` / `P2`) is carried from the Jira ticket where possible,
otherwise inferred by the planner from business criticality:

| Priority | Meaning | Gate behavior |
|---|---|---|
| P0 | Critical path — auth, payment, data loss | Any failure ⇒ `NOT READY FOR QA` |
| P1 | Core feature flow | Any failure ⇒ `NOT READY FOR QA` |
| P2 | Cosmetic / rare edge case | Failure noted, does not block the verdict |

This mapping lives in `qa-artifacts/test-cases.schema.json` and is enforced
in the wording of the skill (Stage 1) and in `scripts/generate-report.js`
(the verdict logic). Adjust the P0/P1 gating logic in
`scripts/generate-report.js` (`readyForQa`) if your team wants different
rules — e.g. gate on P0 only, or allow N flaky P1 retries.

## Wiring this into a pre-PR / pre-push check

Because `generate-report.js` exits non-zero when the verdict is `NOT READY`,
you can gate on it directly:

```bash
npm run verify && npm test && npm run report:generate
```

in a pre-push git hook, or as a CI job step, failing the pipeline the same
way a normal test runner would — the difference is the report it leaves
behind is already severity-triaged for whoever looks at it next (QA, or the
next engineer).

## Extending to the Django backend later

This scaffold is deliberately frontend-first. To add backend coverage later,
add a parallel `qa-loop-backend` skill that:
- Stage 1: reads the same ticket/PRD plus Django views/serializers/urls
- Stage 2: writes pytest/DRF `APITestCase` tests instead of Playwright specs
- Stage 3: runs `pytest --json-report`
- Stage 4: reuses the same `test-cases.json` shape and a backend variant of
  `generate-report.js` (or extend the existing one to merge both JSON shapes
  into one combined report)

Keeping the `test-cases.json` schema shared across FE/BE means one report can
eventually show a single "ready for QA" verdict across both layers.

## File map

```
.claude/skills/qa-loop/SKILL.md     ← the agent's instructions (the real "brain")
playwright.config.ts                ← local runner config
package.json                        ← scripts: test, report:generate, ...
scripts/generate-report.js          ← merges results + test-cases → report.html
scripts/review-test-plan.js         ← Stage 1.5: engineer approves/rejects the test plan
qa-artifacts/test-cases.schema.json ← contract between Stage 1 and Stage 2
qa-artifacts/test-cases.json        ← Stage 1 output (example included)
qa-artifacts/playwright-results.json← Stage 3 output (generated on test run)
qa-artifacts/report.html            ← Stage 4 output (generated on report run)
tests/generated/*.spec.ts           ← Stage 2 output (example included)
tests/setup/auth.setup.ts.example   ← copy to auth.setup.ts to enable storageState reuse
tests/support/README.md             ← convention for shared field/listing helpers
inputs/*.example.md                 ← example ticket + PRD
inputs/postman-collection.example.json ← example collection shape (auth, seed data, enums)
inputs/test-data.example.json       ← example seed data / test accounts (env:VAR_NAME secrets)
playwright-report/                  ← Playwright's own trace/screenshot viewer
```

## Auth + shared helpers (pulled in from the CMS-focused iteration of this loop)

- `tests/setup/auth.setup.ts.example` — copy to `tests/setup/auth.setup.ts` (or
  let the agent do it in Stage 2) to log in once and reuse `storageState`
  across specs instead of logging in per-test. `playwright.config.ts` wires
  this as a `setup` project automatically once the real file exists — until
  then, tests run unauthenticated exactly as before, nothing breaks.
- `tests/support/` — shared Playwright helpers (`field-helpers.ts`,
  `listing-helpers.ts`) for field types and listing/filter interactions that
  repeat across similar CMS panels. See `tests/support/README.md`.




claude "run qa-loop for the story in /Users/himanshu/Desktop/prd.txt,  as the PRD, against the app in function OtherDetailsListing in file - /Users/himanshu/Documents/frontend_projects/cnext-frontend-cms/src/client/components/cms/NIRF_Data/otherDetailsPages.js and url is - http://localhost:3000/cms/nirf-data/other-details?college_id=2"
