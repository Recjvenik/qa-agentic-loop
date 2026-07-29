# Architecture

This document explains how the QA agentic loop is put together — for someone
extending it, debugging it, or deciding whether it fits their workflow. For
day-to-day usage, see the [README](../README.md); for first-time setup, see
[SETUP.md](SETUP.md).

## The one-paragraph version

This is not an app with a UI. It's a set of instructions (a "skill" file) plus
deterministic plumbing (TypeScript scripts + a Playwright config) that a coding
agent — Claude Code — follows to turn a **ticket + PRD + real source code**
into **reviewed, executed, severity-triaged end-to-end tests**. The intelligence
(deciding what to test, writing the specs, triaging failures) lives in the
agent following [`.claude/skills/qa-loop/SKILL.md`](../.claude/skills/qa-loop/SKILL.md);
the scripts are the parts that must be exact and repeatable (schema validation,
the human-review CLI, the report/verdict generator).

## The pipeline

Every stage's input and output is scoped to a single story's folder:

```
qa.config.json  ─┐  (app path, baseURL, login — read first, see scripts/config.ts)
                 │
inputs/<storyId>/  (ticket .md + PRD + optional Postman/test-data)
                 │   + the target app's real source
                 ▼  Stage 1 — Test Planner  (agent)
qa-artifacts/<storyId>/test-plan.json   reviewStatus: "pending_review"
                 │   └── validated against qa-artifacts/test-cases.schema.json (ajv)
                 │
                 ▼  Stage 1.5 — Human Review Gate  (BLOCKING — npm run review -- --story <storyId>)
qa-artifacts/<storyId>/test-plan.json   reviewStatus: "approved" (per case)
                 │
                 ▼  Stage 2 — Test Writer  (agent, approved cases only)
tests/generated/<storyId>/<storyId>-<slug>.spec.ts   + Stage 2.5: dry-run each spec in isolation
                 │
                 ▼  Stage 3 — Run  (npm test -- --story <storyId>, against qa.config baseURL)
qa-artifacts/<storyId>/playwright-results.json
                 │      +  playwright-report/<storyId>/  +  test-results/<storyId>/
                 │
                 ▼  Stage 4 — Report + Triage  (agent classifies failures, may fix + rerun)
qa-artifacts/<storyId>/summary.json  +  qa-artifacts/<storyId>/report.html
                                              →   READY FOR QA / NOT READY  (that story only)
```

Each stage reads the previous stage's output file, so partial re-runs are
cheap: if only the app code changed, you often only re-run Stage 3 onward.

## Why everything is nested per story

The layout above replaced a flat one, and the flat version broke isolation at
all three stages at once. `inputs/` held every story's ticket side by side, so
"read the inputs" for a new story dragged in every previous ticket and PRD.
`tests/generated/*.spec.ts` was one undifferentiated pile, so `npx playwright
test` had no way to say "just this story" and ran the entire accumulated
history. And Stage 4 merged every story's plan against one shared results file,
so a run for story B reported story A's cases as `not_run` and pulled B's
verdict down with them — the single most misleading failure mode of the three,
because the report *looked* authoritative.

Nesting by storyId fixes all three with the same mechanism: `--story X` (or
`QA_STORY=X`) selects one folder and every stage reads and writes only inside
it. The paths themselves live in one place, `scripts/story-paths.ts`, rather
than being re-derived by each script — and because a storyId is used directly
as a directory name under three different roots, that module validates it as a
safe single path segment (no separators, no `..`, no leading dot) so no caller
has to sanitize it again.

A bare `npm test` with no story deliberately still runs everything: that's
full-regression mode, and the useful default for a pre-push hook or CI. The
distinction is the point — scoped is cheap and the common case, full is
explicit.

`tests/support/` is the deliberate exception and stays keyed by *app*
(`tests/support/<app>/`), not story. Helpers for an app's field types and
listing interactions are meant to be reused across all of that app's stories;
nesting them per story would mean regenerating the same helper for every
ticket. The only consequence is depth: generated specs now sit one directory
lower, so they import helpers as `../../support/fixtures` rather than
`../support/fixtures`.

## Why the human review gate exists (and is enforced in code, not just docs)

Stage 1.5 is the load-bearing wall. A test plan written by an agent from a
misread acceptance criterion will produce specs that pass — and a passing test
written from a wrong assumption is worse than no test, because it *looks* like
evidence. So the gate is enforced two ways:

- The skill tells the agent to stop after Stage 1 and refuse to self-approve.
- `scripts/generate-report.ts` refuses a `READY FOR QA` verdict if any P0/P1
  case is still `pending_review`, **even if its test passed**. This is the part
  that can't be talked out of it — it's plain code.

The verdict has a second, symmetrical rule for the same reason: a P0/P1 case
clears the gate only by being **observed passing**. The earlier logic checked
only for `failed`/`timedOut`, which quietly treated "skipped" and "never ran"
as acceptable — so a case whose spec was never generated, or a suite that was
interrupted before reaching it, or in the worst case a run that executed nothing
at all, could report `READY FOR QA`. That's a false negative in the direction
that costs the most trust. Now `readyForQa` requires every non-`rejected` P0/P1
case to have a `passed` result; `rejected` is excluded because the engineer
decided at the gate that the case shouldn't be tested at all.

The reporting surfaces this rather than just acting on it: `summary.json` gains
`notPassingP0P1` (each entry an `id` plus the `result` that blocked it —
`skipped`, `not_run`, and so on), the console prints a `WARNING: N P0/P1
case(s) never passed` line, and the HTML banner lists them under "P0/P1 never
passed" next to the outright failures. "Nothing ran" and "nothing broke" should
never look alike.

## Component map

| Path | Role |
|---|---|
| `.claude/skills/qa-loop/SKILL.md` | The agent's stage-by-stage instructions. The "brain." |
| `qa.config.json` | Per-clone config: app path, baseURL, login details. Gitignored; made by `npm run init`. |
| `scripts/config.ts` | Single source of truth for reading `qa.config.json` (with defaults + env fallback). Imported by both `playwright.config.ts` and the scripts. |
| `scripts/init.ts` / `doctor.ts` / `checks.ts` | Onboarding wizard, health check, and their shared check logic. |
| `scripts/story-paths.ts` | Single source of truth for every per-story path (`inputs/`, `qa-artifacts/`, `tests/generated/`), plus storyId validation and story discovery. Imported by the scripts *and* `playwright.config.ts`. |
| `scripts/run-tests.ts` | What `npm test` actually runs: converts `--story X` into `QA_STORY` and forwards all other flags to `playwright test`. |
| `scripts/fetch-jira-story.ts` | Pulls a Jira issue live → `inputs/<KEY>/<KEY>.md` (ADF → Markdown). |
| `scripts/review-test-plan.ts` | Stage 1.5 interactive per-case approve/edit/reject CLI (`--story` required; `--list` alone spans every story). |
| `scripts/test-plan-store.ts` | Load/save/discover per-story `qa-artifacts/<storyId>/test-plan.json` files. |
| `scripts/validate-test-cases.ts` | ajv validation of a test-plan array against the schema. |
| `scripts/generate-report.ts` | Stage 4: merge **one** story's Playwright results + its test plan → that story's `summary.json` + `report.html` + the verdict + non-zero exit on NOT READY. `--all` loops every story. |
| `scripts/migrate-to-story-folders.ts` | One-time flat → per-story migration: moves plans/inputs/specs, rewrites `specFile` fields, fixes `../support/` → `../../support/` imports. |
| `scripts/types.ts` | Shared `TestCase` type + priority/review/status enums. |
| `qa-artifacts/test-cases.schema.json` | The Stage 1 → Stage 2 contract every test-plan file conforms to. |
| `playwright.config.ts` | The runner: projects (setup/chromium/unauthenticated), reporters, timeouts, `baseURL` from config, and the `QA_STORY` → `testMatch` scoping that limits a run to one story's folder. |
| `tests/support/fixtures.ts` | Every generated spec imports `test`/`expect` from here (adds the watch-mode banner), as `../../support/fixtures`. |
| `tests/support/<app>/` | Per-**app**, gitignored: `field-helpers.ts`, `listing-helpers.ts`, `app-notes.md`. Built up by the agent per target app and shared across that app's stories — the one thing not nested per story. |

## Key design decisions

- **Per-story folders**, not one shared pile. Each
  `qa-artifacts/<storyId>/test-plan.json` is that story's durable "what we've
  verified" record, and its inputs, specs, results, and report sit beside it
  under the same storyId. `TC-xxx` ids only need to be unique within a story,
  which is also why the Stage 4 join needs no cross-story disambiguation: only
  one story's plan is ever loaded at a time.
- **Scoped by default, full regression on request.** `--story X` is the cheap
  common case; a bare `npm test` runs everything. The scoping travels as the
  `QA_STORY` env var because Playwright owns its CLI and offers no hook for a
  custom flag — `scripts/run-tests.ts` exists purely so users don't have to
  remember that.
- **Config over hardcoding.** Nothing about one specific app is baked into the
  shipped tool — the app path, URL, and login all come from `qa.config.json`
  (see [config.ts](../scripts/config.ts)), so one clone can target any app and
  the repo stays a reusable template.
- **Generated artifacts are not committed.** Specs, `storageState`, run output,
  and per-app helpers are all gitignored; each environment regenerates its own.
  What ships is code, the schema, and the examples.
- **The report generator is the gate.** It exits non-zero on `NOT READY`, so it
  drops straight into a pre-push hook or CI step (see the CI workflow under
  `.github/workflows/`).

## Extending it

- **New field/interaction types**: add a helper to `tests/support/<app>/` — the
  skill's Stage 2 already reaches for helpers before raw selectors. Because that
  folder is per-app rather than per-story, the next story against the same app
  picks it up for free.
- **Different verdict rules** (e.g. gate on P0 only, or tolerate a skipped P1):
  edit the `readyForQa` logic in `scripts/generate-report.ts` — both the
  `notPassing` and `unreviewedGating` filters feed it.
- **New per-story artifacts**: add the path to `scripts/story-paths.ts` rather
  than joining it inline somewhere, so story scoping and storyId validation keep
  working from one place.
- **Backend coverage**: the intended shape is a parallel `qa-loop-backend`
  skill that writes pytest/DRF tests and reuses the same per-story schema, so
  one combined report can eventually show a single verdict across FE + BE. See
  [LIMITS.md](LIMITS.md) for why this matters to the "replace QA" goal.
