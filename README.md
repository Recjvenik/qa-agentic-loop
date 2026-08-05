# QA Agentic Loop

> **New to this project?** Start with **[docs/SETUP.md](docs/SETUP.md)** — a
> step-by-step guide to getting this running on your own computer for the
> first time. Come back to this file afterward for day-to-day usage.
>
> **Other docs:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (how it's built,
> for contributors) · [docs/LIMITS.md](docs/LIMITS.md) (what QA this does and
> doesn't replace — read before promising your team "no more QA").

A small, local, agent-driven system that:

1. Reads a **Jira story** + **PRD** + your actual **React source code** +
   (optionally) a **Postman collection** for exact field values and seed data
2. Generates a structured **test plan** (`qa-artifacts/<storyId>/test-plan.json`,
   one folder per story)
3. Generates real **Playwright** end-to-end tests from that plan
4. Runs them locally against your dev server
5. Produces a **severity-triaged HTML report** with a `READY FOR QA` / `NOT READY` verdict

No cloud dependency, no external test platform — everything runs on your
machine, driven by Claude Code (or any coding agent that can read a
`SKILL.md`-style instruction file and run shell commands).

## How it works

Everything for one story lives in that story's own folder, at every stage:

```
inputs/<storyId>/  (ticket .md + PRD + optional Postman/test-data) + your React source
        │
        ▼  Stage 1 — Test Planner (agent reads everything, decides what to test)
qa-artifacts/<storyId>/test-plan.json   (reviewStatus: "pending_review")
        │
        ▼  Stage 1.5 — Human Review Gate  (npm run review -- --story <storyId> — BLOCKING)
        │     engineer approves / requests changes / rejects each case
        ▼
qa-artifacts/<storyId>/test-plan.json   (reviewStatus: "approved" for cases moving on)
        │
        ▼  Stage 2 — Test Writer (agent writes real specs, approved cases only)
tests/generated/<storyId>/<storyId>-<slug>.spec.ts
        │
        ▼  Stage 3 — Run (npm test -- --story <storyId>)
qa-artifacts/<storyId>/playwright-results.json + playwright-report/<storyId>/
        │
        ▼  Stage 4 — Report + Triage (agent classifies failures, may fix + rerun)
qa-artifacts/<storyId>/summary.json + qa-artifacts/<storyId>/report.html
        →  READY FOR QA / NOT READY  (for that story, and only that story)
```

### Why per-story folders

This layout replaced a flat one (`qa-artifacts/<storyId>-test-plan.json`,
`tests/generated/<slug>.spec.ts`, a single merged `summary.json`), and the flat
version leaked across stories in three separate ways: "read the inputs" for a
second story pulled in every previous story's ticket and PRD, a plain test run
executed every story's specs, and the report merged every story's plan so one
story's verdict was dragged down by unrelated cases sitting at `not_run`.
Nesting each story under its own folder makes "just this story" the cheap
default — pass `--story <storyId>` and every stage reads and writes only that
folder — while a bare `npm test` stays the full-regression escape hatch.

The one deliberate exception is `tests/support/`, which stays shared per app
(`tests/support/<app>/`) rather than per story: helpers for a given app's field
types and listings are meant to be reused across that app's stories. Generated
specs now sit one directory deeper, so they import them two levels up
(`../../support/fixtures`).

The review gate is not optional and not cosmetic: `scripts/generate-report.ts`
will refuse a `READY FOR QA` verdict if any P0/P1 case is still
`pending_review`, even if its test happens to pass — a passing test written
from an unreviewed assumption isn't evidence of anything. It also refuses if a
P0/P1 case isn't *observed passing* — see [Severity model](#severity-model).

The full instructions for each stage live in
[`.claude/skills/qa-loop/SKILL.md`](.claude/skills/qa-loop/SKILL.md) — that
file is what the agent actually reads and follows (see [AGENTS.md](AGENTS.md)
for driving it with something other than Claude Code). Everything else in this
repo is plumbing: config, schema, and the report generator — plain TypeScript
with no AI involved.

## Setup

```bash
npm install
npm run install:browsers   # installs Playwright's Chromium
cp qa.config.example.json qa.config.json   # then edit: app path, baseURL, login
```

Edit `qa.config.json` with where your app lives, its dev-server URL, and
(optionally) login details, and create a `.env` (gitignored) with your
credentials (and, optionally, Jira credentials). Then run `npm run doctor`
to re-check the environment and surface anything missing now rather than at
first test run. See [SETUP.md](docs/SETUP.md) for the full walkthrough.

Start your app's dev server separately (e.g. `npm run dev` in your app repo).
The URL you set is stored as `qa.config.json`'s `baseURL` (default
`http://localhost:3000`); a one-off `QA_BASE_URL=... npm test` still overrides
it.

## Running the loop with a coding agent

From this repo, with your frontend dev server already running:

```
claude "run qa-loop for the story in inputs/jira-story.example.md, using inputs/prd.example.md as the PRD, against the app in ../my-react-app"
```

Or, with live Jira access configured (see "Connecting to Jira" below), just
give a ticket key and skip the manual export entirely:

```
claude "run qa-loop for CAR-17366 against the app in ../my-react-app"
```

Claude Code picks up the `qa-loop` skill automatically (skills are
auto-discovered from `.claude/skills/`). The instructions themselves are plain
Markdown, so **other agent CLIs work too** — they just need the file named
explicitly, since they won't auto-discover it:

```
Read .claude/skills/qa-loop/SKILL.md and follow it for CAR-17366 against the app in ../my-react-app
```

See [AGENTS.md](AGENTS.md) for using a different agent, including the
`QA_AGENT_CMD` override for the non-interactive `npm run qa:plan` script.

Either way, the agent generates the test plan, then **stops and waits for
you** — it will not write any test code until you've reviewed the plan:

```bash
npm run review -- --story CAR-17366           # walk through that story's cases interactively
npm run review -- --story CAR-17366 --list    # just check that story's review status, no prompts
npm run review -- --list                       # status across every story at once, no prompts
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

To re-run just the execution + report for that story (e.g. after you've
hand-edited a spec):

```bash
QA_BASE_URL=http://localhost:3000 npm test -- --story CAR-17366
npm run report:generate -- --story CAR-17366
```

`npm test` goes through `scripts/run-tests.ts`, which turns `--story CAR-17366`
into the `QA_STORY` env var that `playwright.config.ts` reads to scope
`testMatch` to `tests/generated/CAR-17366/` (Playwright owns its own CLI and has
no hook for a custom flag, hence the env var — `QA_STORY=CAR-17366 npx
playwright test` works just as well). Any other flags pass straight through, so
`npm test -- --story CAR-17366 --headed` does what you'd expect. Leave `--story`
off and every story's specs run: that's the full-regression pass, and it's the
right default for a pre-push hook but almost never what you want right after
generating one story's tests.

## Connecting to Jira

By default, Stage 1 reads a pasted ticket or a file under `inputs/`. To skip
the manual export and fetch a ticket live by key instead:

1. Generate a Jira Cloud API token at
   `https://id.atlassian.com/manage-profile/security/api-tokens` (prefer
   "create token with scopes" and grant only `read:jira-work` if your org
   offers it — this only ever needs read access).
2. Add three lines to `.env` (already gitignored):
   ```
   JIRA_BASE_URL=https://your-org.atlassian.net
   JIRA_EMAIL=your-atlassian-login-email
   JIRA_API_TOKEN=<the token>
   ```
3. Fetch a ticket:
   ```bash
   npm run fetch:jira -- CAR-17366
   ```
   This writes `inputs/CAR-17366/CAR-17366.md` (title, status, priority,
   assignee, description, linked issues) via `scripts/fetch-jira-story.ts` — the
   same shape Stage 1 already reads from a manual export, so the rest of the
   loop is unaffected by where the ticket came from. That folder is the story's
   input sandbox: drop its PRD, Postman collection, and test-data in beside the
   ticket, and Stage 1 reads only what's in there.

If your organization instead has the Atlassian MCP connector available in
Claude Code (`/mcp`), Stage 1 prefers that over the token-based script when
both are present — one less credential to manage, at the cost of needing an
interactive login rather than working unattended.

## Running it manually (no agent, just to see the mechanics)

Once at least one story has been through the loop, its
`qa-artifacts/<storyId>/test-plan.json` and the matching
`tests/generated/<storyId>/*.spec.ts` files are a real, runnable worked example
of the full shape end-to-end — one folder per story, so you can read a single
story's plan, specs, and report without any of its neighbours in the way.

To try it against a real app, point `QA_BASE_URL` at it and adjust the
selectors in the example specs to match your actual markup; try
`npm run review -- --list` to see which stories exist and how far each one got,
then (substituting a real story id):

```bash
npm test -- --story CAR-17366
npm run report:generate -- --story CAR-17366
open qa-artifacts/CAR-17366/report.html   # or: npm run report:open -- --story CAR-17366

npm run test:headed  → playwright test --headed — opens a real, visible browser window for each test, running normal speed (still parallel across workers).

npm run test:watch → one test at a time, slowed down, with a brief PASSED/FAILED banner shown on the page before each tab closes and the next opens — meant to actually watch a run happen from start to finish, not to debug a specific failure.

npm run test:ui → playwright test --ui — Playwright's UI Mode: a dedicated app showing a timeline of every test, live DOM snapshots per action, network log, console log, and pick/replay individual tests. This is usually the better one for actually debugging what's happening in one specific test.

```

All three of those go through the same `run-tests.ts` wrapper, so they take
`--story` as well (`npm run test:headed -- --story CAR-17366`) — worth doing,
since watching or stepping through *every* story's suite is rarely the point.

## Severity model

Priority (`P0` / `P1` / `P2`) is carried from the Jira ticket where possible,
otherwise inferred by the planner from business criticality:

| Priority | Meaning | Gate behavior |
|---|---|---|
| P0 | Critical path — auth, payment, data loss | Anything short of a pass ⇒ `NOT READY FOR QA` |
| P1 | Core feature flow | Anything short of a pass ⇒ `NOT READY FOR QA` |
| P2 | Cosmetic / rare edge case | Failure noted, does not block the verdict |

Note the wording: a P0/P1 case clears the gate only by actually **passing**.
Earlier versions only looked for `failed`/`timedOut`, which meant a case that
was skipped — or whose spec was never generated, or whose suite was interrupted
before reaching it — counted as acceptable, and a suite that never executed at
all could cheerfully report `READY FOR QA`. That's precisely the false
confidence this report exists to prevent, so any P0/P1 case not observed
passing now blocks the verdict. The single exception is a case explicitly
**rejected** during review: the engineer decided it shouldn't be tested, so it
isn't held against the story.

`summary.json` records these in a `notPassingP0P1` field (each entry an `id`
plus its `result`, e.g. `skipped` or `not_run`), the console prints a
`WARNING: N P0/P1 case(s) never passed` line, and the HTML report's red banner
lists them under "P0/P1 never passed" alongside the outright failures — so
"nothing ran" is impossible to mistake for "nothing broke."

This mapping lives in `qa-artifacts/test-cases.schema.json` and is enforced
in the wording of the skill (Stage 1) and in `scripts/generate-report.ts`
(the verdict logic). Adjust the P0/P1 gating logic in
`scripts/generate-report.ts` (`readyForQa`) if your team wants different
rules — e.g. gate on P0 only, or allow N flaky P1 retries.

## Wiring this into a pre-PR / pre-push check

Because `generate-report.ts` exits non-zero when the verdict is `NOT READY`,
you can gate on it directly:

```bash
npm run verify && npm test && npm run report:generate -- --all
```

`--all` builds one report per story and exits non-zero if *any* story isn't
ready — the right shape for a full-regression gate. To gate on only the story
you're actually shipping, scope both halves instead:

```bash
npm run verify && npm test -- --story CAR-17366 && npm run report:generate -- --story CAR-17366
```

in a pre-push git hook, or as a CI job step, failing the pipeline the same
way a normal test runner would — the difference is the report it leaves
behind is already severity-triaged for whoever looks at it next (QA, or the
next engineer).

A ready-made GitHub Actions workflow ships at
[`.github/workflows/qa-loop.yml`](.github/workflows/qa-loop.yml). Out of the box
it typechecks + lints on every push/PR; it also includes a disabled-by-default
`e2e-gate` job that runs the suite and enforces the verdict once you wire in how
your app boots in CI (see the comments in that file).

## Cross-browser testing

Runs use Chromium only by default. Once a suite is stable, opt into more
browsers per run with `QA_BROWSERS` (comma-separated):

```bash
npm run install:browsers:all                                  # once: adds webkit + firefox
QA_BROWSERS=chromium,webkit,mobile-chrome npm test -- --story CAR-17366
```

Supported values: `chromium` (always on), `webkit`, `firefox`, `mobile-chrome`,
`mobile-safari`. Each extra browser reuses the same login `storageState`. Keep
it chromium-only until the core suite is trustworthy — enabling all browsers
triples run time and surfaces browser-specific flakiness.

## Visual regression

Functional tests check behavior, not appearance. Opt into screenshot snapshots
per spec with `await expect(page).toHaveScreenshot('name.png')`, then refresh
baselines after an intentional UI change with
`npm run test:update-snapshots -- --story <storyId>`. Baselines live inside the
story's own folder, at
`tests/generated/<storyId>/__screenshots__/<spec>/<name>-<project>.png`.
Full guide, including how to commit baselines for CI in your own fork:
[docs/VISUAL-REGRESSION.md](docs/VISUAL-REGRESSION.md).

## What this does and doesn't replace

This loop is built to shrink human QA as far as honestly possible — but an
e2e-only loop can't cover visual regressions, exploratory testing, subjective
UX, or backend logic. Before telling your team "no more QA," read
[docs/LIMITS.md](docs/LIMITS.md): it's explicit about the residual QA surface
and how to close it (visual regression → a11y → cross-browser → a backend loop).

The backend loop in particular — a parallel `qa-loop-backend` skill writing
pytest/DRF tests and reusing the same per-story schema, so one report shows a
single verdict across frontend + backend — is sketched in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#extending-it) and
[docs/LIMITS.md](docs/LIMITS.md).

## File map

```
.claude/skills/qa-loop/SKILL.md     ← the agent's instructions (the real "brain")
AGENTS.md                           ← how to drive the loop with a non-Claude agent CLI
.github/workflows/qa-loop.yml       ← CI: typecheck+lint on PRs; opt-in e2e verdict gate
docs/SETUP.md                       ← first-time setup walkthrough
docs/ARCHITECTURE.md                ← how it's built, for contributors
docs/LIMITS.md                      ← what QA this does / doesn't replace
docs/VISUAL-REGRESSION.md           ← screenshot snapshot guide
qa.config.json                      ← per-clone config (app path, baseURL, login) — gitignored, copy qa.config.example.json and edit by hand
qa.config.example.json              ← template for the above (ships)
qa.config.schema.json               ← JSON Schema / editor validation for qa.config.json (ships)
playwright.config.ts                ← local runner config (reads qa.config.json + QA_STORY; QA_BROWSERS matrix; snapshot baselines)
package.json                        ← scripts: doctor, test, test:update-snapshots, report:generate, ...
scripts/doctor.ts                   ← `npm run doctor`: re-runnable environment health check
scripts/config.ts                   ← single source of truth for reading qa.config.json (used by config + scripts)
scripts/story-paths.ts              ← single source of truth for every per-story path; validates storyIds are safe folder names
scripts/run-tests.ts                ← `npm test`: turns `--story X` into QA_STORY, forwards other flags to playwright
scripts/generate-report.ts          ← one story's results + its test plan → that story's summary.json + report.html
scripts/review-test-plan.ts         ← Stage 1.5: engineer approves/rejects one story's test plan
scripts/test-plan-store.ts          ← shared load/save/discover for per-story test-plan files
scripts/fetch-jira-story.ts         ← pulls a Jira ticket live into inputs/<KEY>/<KEY>.md (see "Connecting to Jira")
scripts/migrate-to-story-folders.ts ← one-time flat → per-story migration (see "Migrating an existing flat checkout")
qa-artifacts/test-cases.schema.json ← contract between Stage 1 and Stage 2 (shared by every story's plan)
qa-artifacts/<storyId>/test-plan.json          ← Stage 1 output, one per story
qa-artifacts/<storyId>/playwright-results.json ← Stage 3 output (Playwright's raw JSON reporter -- machine input, don't read directly)
qa-artifacts/<storyId>/summary.json            ← Stage 4 output: clean, flat -- the file to actually read
qa-artifacts/<storyId>/report.html             ← Stage 4 output: the same data as a browsable page
tests/generated/<storyId>/<storyId>-<slug>.spec.ts ← Stage 2 output, one folder per story
tests/support/fixtures.ts           ← every spec imports test/expect from here (adds test:watch's overlay)
tests/support/app-notes.example.md  ← template copied to tests/support/<app>/app-notes.md on first run
tests/support/<app>/                ← gitignored per-app helpers + notes (per APP, not per story — shared across its stories)
tests/setup/auth.setup.ts.example   ← copy to auth.setup.ts to enable storageState reuse
tests/support/README.md             ← convention for shared field/listing helpers
inputs/<storyId>/                   ← that story's ticket .md + PRD + optional Postman/test-data
inputs/*.example.md                 ← example ticket + PRD
inputs/postman-collection.example.json ← example collection shape (auth, seed data, enums)
inputs/test-data.example.json       ← example seed data / test accounts (env:VAR_NAME secrets)
playwright-report/<storyId>/        ← Playwright's own trace/screenshot viewer (story-scoped run)
test-results/<storyId>/             ← failure artifacts: traces, screenshots, videos (story-scoped run)
```

A story-scoped run nests its own Playwright output too, so
`playwright-report/<storyId>/` and `test-results/<storyId>/` never mix two
stories' traces. A bare `npm test` (no `--story`) writes to the un-nested
`playwright-report/` and `test-results/` instead, since it covers everything.

## Migrating an existing flat checkout

If your clone predates per-story folders — flat `qa-artifacts/<storyId>-test-plan.json`,
`inputs/<KEY>.md`, and `tests/generated/<slug>.spec.ts` — there's a one-time
migration:

```bash
npx tsx scripts/migrate-to-story-folders.ts --dry-run   # print the moves, change nothing
npx tsx scripts/migrate-to-story-folders.ts             # do it
```

It moves each story's plan, inputs, and specs into their folders, rewrites the
`specFile` paths inside every moved test plan so Stage 4's plan/results join
keeps working, and fixes the moved specs' `../support/` imports to
`../../support/` (without that they'd fail to resolve their helpers at
collection time). Files it can't attribute to a single story — a PRD covering
several tickets, a spec with no storyId prefix — are left where they are and
listed at the end for you to place by hand, since guessing would be worse than
saying so. The old merged `summary.json` / `report.html` /
`playwright-results.json` are deleted, because they describe a mix of stories
and can't be split retroactively; per-story versions appear on the next run.
Verify with `npm run review -- --list`.

## Auth + shared helpers (pulled in from the CMS-focused iteration of this loop)

- `tests/setup/auth.setup.ts.example` — copy to `tests/setup/auth.setup.ts` (or
  let the agent do it in Stage 2) to log in once and reuse `storageState`
  across specs instead of logging in per-test. `playwright.config.ts` wires
  this as a `setup` project automatically once the real file exists — until
  then, tests run unauthenticated exactly as before, nothing breaks.
- `tests/support/<app>/` — a gitignored, per-app folder of Playwright helpers
  for field types and listing/filter interactions that repeat across similar
  panels (`field-helpers.ts`, `listing-helpers.ts`, `app-notes.md` — created on
  first need, not shipped up front). Only generic scaffolding (`fixtures.ts`,
  `app-notes.example.md`) ships in `tests/support/` itself, so this stays a
  reusable tool template rather than tied to one team's app. See
  `tests/support/README.md`. Note this is the one thing *not* nested per story:
  helpers are deliberately shared across a given app's stories, so specs reach
  them two levels up — `import { test, expect } from '../../support/fixtures'`
  and `../../support/<app>/listing-helpers`.
