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

```
qa.config.json  ─┐  (app path, baseURL, login — read first, see scripts/config.ts)
                 │
inputs/<ticket>.md + PRD + the target app's real source (+ optional Postman/test-data)
                 │
                 ▼  Stage 1 — Test Planner  (agent)
qa-artifacts/<storyId>-test-plan.json   reviewStatus: "pending_review"
                 │   └── validated against qa-artifacts/test-cases.schema.json (ajv)
                 │
                 ▼  Stage 1.5 — Human Review Gate  (BLOCKING — npm run review)
qa-artifacts/<storyId>-test-plan.json   reviewStatus: "approved" (per case)
                 │
                 ▼  Stage 2 — Test Writer  (agent, approved cases only)
tests/generated/<id>-<slug>.spec.ts     + Stage 2.5: dry-run each spec in isolation
                 │
                 ▼  Stage 3 — Run  (Playwright, local, against qa.config baseURL)
qa-artifacts/playwright-results.json  +  playwright-report/  +  test-results/
                 │
                 ▼  Stage 4 — Report + Triage  (agent classifies failures, may fix + rerun)
qa-artifacts/summary.json  +  qa-artifacts/report.html   →   READY FOR QA / NOT READY
```

Each stage reads the previous stage's output file, so partial re-runs are
cheap: if only the app code changed, you often only re-run Stage 3 onward.

## Why the human review gate exists (and is enforced in code, not just docs)

Stage 1.5 is the load-bearing wall. A test plan written by an agent from a
misread acceptance criterion will produce specs that pass — and a passing test
written from a wrong assumption is worse than no test, because it *looks* like
evidence. So the gate is enforced two ways:

- The skill tells the agent to stop after Stage 1 and refuse to self-approve.
- `scripts/generate-report.ts` refuses a `READY FOR QA` verdict if any P0/P1
  case is still `pending_review`, **even if its test passed**. This is the part
  that can't be talked out of it — it's plain code.

## Component map

| Path | Role |
|---|---|
| `.claude/skills/qa-loop/SKILL.md` | The agent's stage-by-stage instructions. The "brain." |
| `qa.config.json` | Per-clone config: app path, baseURL, login details. Gitignored; made by `npm run init`. |
| `scripts/config.ts` | Single source of truth for reading `qa.config.json` (with defaults + env fallback). Imported by both `playwright.config.ts` and the scripts. |
| `scripts/init.ts` / `doctor.ts` / `checks.ts` | Onboarding wizard, health check, and their shared check logic. |
| `scripts/fetch-jira-story.ts` | Pulls a Jira issue live → `inputs/<KEY>.md` (ADF → Markdown). |
| `scripts/review-test-plan.ts` | Stage 1.5 interactive per-case approve/edit/reject CLI. |
| `scripts/test-plan-store.ts` | Load/save/discover per-story `<storyId>-test-plan.json` files. |
| `scripts/validate-test-cases.ts` | ajv validation of a test-plan array against the schema. |
| `scripts/generate-report.ts` | Stage 4: merge Playwright results + all test plans → `summary.json` + `report.html` + the verdict + non-zero exit on NOT READY. |
| `scripts/types.ts` | Shared `TestCase` type + priority/review/status enums. |
| `qa-artifacts/test-cases.schema.json` | The Stage 1 → Stage 2 contract every test-plan file conforms to. |
| `playwright.config.ts` | The runner: projects (setup/chromium/unauthenticated), reporters, timeouts, `baseURL` from config. |
| `tests/support/fixtures.ts` | Every generated spec imports `test`/`expect` from here (adds the watch-mode banner). |
| `tests/support/<app>/` | Per-app, gitignored: `field-helpers.ts`, `listing-helpers.ts`, `app-notes.md`. Built up by the agent per target app. |

## Key design decisions

- **Per-story test-plan files**, not one shared file. Each
  `qa-artifacts/<storyId>-test-plan.json` is that story's durable "what we've
  verified" record; `TC-xxx` ids only need to be unique within a story.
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
  skill's Stage 2 already reaches for helpers before raw selectors.
- **Different verdict rules** (e.g. gate on P0 only): edit the `readyForQa`
  logic in `scripts/generate-report.ts`.
- **Backend coverage**: the intended shape is a parallel `qa-loop-backend`
  skill that writes pytest/DRF tests and reuses the same per-story schema, so
  one combined report can eventually show a single verdict across FE + BE. See
  [LIMITS.md](LIMITS.md) for why this matters to the "replace QA" goal.
