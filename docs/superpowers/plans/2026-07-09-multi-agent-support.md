# Multi-Agent Support for qa-loop Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the qa-loop instructions readable by Codex, OpenCode, and Pi with zero new files (they already read a root `AGENTS.md`), by Gemini CLI/Antigravity via a thin `GEMINI.md` pointer, and keep Claude Code's `SKILL.md` working exactly as before but as a pointer instead of a duplicate copy — then verify the two agents actually installed here (Codex, Pi) really honor the loop's blocking gates, and leave a checkable verification procedure for the three that aren't.

**Architecture:** One canonical file (`AGENTS.md`, the current `SKILL.md` body relocated verbatim) plus two one-line pointer files (`SKILL.md`'s body, `GEMINI.md`). No changes to `scripts/*.ts`, `qa-artifacts/*`, or any test file — this plan touches only markdown.

**Tech Stack:** Plain markdown; `git worktree` for isolated live-verification runs; `codex exec` / `pi -p` for headless agent invocation.

## Global Constraints

- `AGENTS.md`'s body must be the current `.claude/skills/qa-loop/SKILL.md` content (Stage 1 through Stage 4 + Notes) copied verbatim — no rewriting of instructional content, only removing the YAML frontmatter and adding one short orientation paragraph explaining the file's shared role.
- `.claude/skills/qa-loop/SKILL.md`'s YAML frontmatter (`name`, `description`) must stay byte-for-byte unchanged — that's what drives Claude Code's auto-discovery/triggering and this plan does not change when Claude Code picks up the skill.
- Live-verification runs (Tasks 6, 7) must happen in an isolated `git worktree`, never against the real working directory — `qa-artifacts/test-cases.json` holds real, human-reviewed data for an actual story (NIRF-OTHER-DETAILS) and must not be touched by a throwaway verification run.
- Every live-verification command must run under a `timeout` guard — `codex --help` hung indefinitely earlier in this environment, so no headless invocation in this plan should be able to hang a task forever.

---

### Task 1: Create canonical `AGENTS.md`

**Files:**
- Create: `AGENTS.md` (repo root)

**Interfaces:** None (content-only file, no code).

- [ ] **Step 1: Create `AGENTS.md`**

```markdown
# QA Loop — Agent Instructions

This file is the canonical, shared instruction set for the QA loop across
every coding agent that works in this repo (Claude Code, Codex, Gemini CLI,
OpenCode, Antigravity, Pi). Codex, OpenCode, and Pi read this file directly
by convention. Claude Code reaches it via `.claude/skills/qa-loop/SKILL.md`'s
pointer; Gemini CLI and Antigravity reach it via `GEMINI.md`'s pointer.
**Edit this file, not a pointer file, to change instructional content.**

You are operating a local, agent-driven QA loop for a frontend (commonly a
CMS-style admin app: login, listing panels with filters, add/edit forms with
mixed field types) — and, optionally, a Django backend later. The goal: by
the time an engineer opens a PR / hands work to QA, the behavior described in
the ticket has already been exercised end-to-end, and any failures have
already been triaged by severity — ideally fixed — before a human tester
ever sees them.

Run the stages below **in order**. Do not skip a stage, and in particular
**do not skip Stage 1.5 or Stage 2.5** — both are hard stops, not
suggestions. Each stage reads the previous stage's output file, so partial
re-runs are cheap: if only the code changed, you often only need to re-run
Stage 3 onward.

## Inputs you need before starting

Ask the user for (or find in the repo) whichever of these exist — proceed with
what's available, don't block on missing ones:

1. **Jira story / ticket** — paste of the ticket text, or a file under
   `inputs/`, or (if a Jira MCP connector is available) the ticket key to
   fetch live. Extract: acceptance criteria, priority, linked PRD.
2. **PRD** — a doc/markdown file under `inputs/` or wherever the user points
   you. Extract: intended behavior, explicit edge cases, non-goals.
3. **Source code** — the actual React components/pages/routes/API calls the
   story touches. This is often richer than the PRD: read prop types, form
   validation, conditional rendering, loading/error/empty states, and any
   API calls (to know what to mock or what states to trigger).
4. **Postman collection** — a file under `inputs/` (e.g.
   `inputs/postman-collection.json`), if the user provides one. Extract:
   - exact request/response field names and types — use these over guessing
     from UI labels, especially for `select`/radio/checkbox option values
     and enums the UI only shows as display text.
   - example request bodies — real, valid payload shapes for create/update
     endpoints touched by the story (add/edit panels).
   - a login/auth request, if present — a candidate for Stage 2's session
     setup (see below) instead of driving the login UI in every spec.
   - example responses for list/filter endpoints — a source of truth for
     expected result counts/data when writing listing/filter assertions.
5. **Test data** — `inputs/test-data.json` if present: real seed data, test
   account references (as `env:VAR_NAME`, never a literal secret), and
   known-good values for filters/searches. Use these exact values in
   generated tests instead of inventing plausible-looking ones. Never print
   a resolved secret value back to the user or write it anywhere other than
   reading it from `.env` at test-authoring time. Where both this and the
   Postman collection give a value for the same field, prefer whichever is
   more specific to the case at hand — `test-data.json` for literal
   UI-facing values, the collection for API field contracts/enums.

If a Jira ticket is missing entirely, you may proceed from PRD + code alone,
but say so explicitly in the final report ("no ticket linked — priority
inferred from code criticality, verify with team"). Same applies if no
Postman collection or test-data file is provided — proceed without them, but
prefer real, provided values over guessed ones whenever available.

## Before Stage 1: identify tricky field implementations

Before writing any test cases, if the story touches an add/edit form, check
the actual component code for these two patterns and **tell the user what
you found** before proceeding — guessing wrong here is the single most common
cause of flaky generated CMS tests:

- **Rich text fields**: is it an iframe-based editor (TinyMCE, CKEditor —
  needs `page.frameLocator(...)`) or a `contenteditable` div (Quill, Draft.js,
  Slate, Lexical — needs a plain locator on `[contenteditable="true"]`, no
  frame)? Check the imports.
- **Search-and-select / autocomplete fields**: is it `react-select` (renders
  its own non-native listbox, has known selector quirks) or a custom
  combobox? Check the imports and rendered structure.

If either is present and a matching helper doesn't already exist in
`tests/support/`, build the helper first (see Stage 2), then reuse it for
every field of that type across every panel — don't hand-roll the
interaction per test.

## Stage 1 — Test Planner

**Goal:** decide *what* to test, before writing any code.

1. Read the ticket's acceptance criteria and priority field.
2. Read the PRD section(s) relevant to this story.
3. Read the actual component/page code for the feature. Look specifically for
   things the ticket/PRD likely didn't spell out:
   - form validation rules and error messages
   - empty / loading / error states
   - conditional rendering (feature flags, roles, permissions)
   - boundary values (max length, zero items, pagination edges)
   - navigation/redirect behavior
4. **For listing panels**: enumerate the filters/search/checkboxes that exist
   in the code. Do not generate one test per filter combination — generate
   one "filters narrow results correctly" case covering a representative
   filter or two, plus edge cases (no results found, clear filters resets the
   list). If the ticket is specifically about one filter, give that filter
   fuller coverage and the rest a lighter pass.
5. **For near-identical CRUD entities** (e.g. Articles/Pages/Categories
   sharing the same add/edit shape): give full field-by-field coverage to
   whichever entity the ticket is actually about, and thin smoke tests
   (create → appears in listing → edit → delete) to the others, unless told
   otherwise.
6. Write `qa-artifacts/test-cases.json` conforming to
   `qa-artifacts/test-cases.schema.json`. Each test case must have:
   - a clear `title` and `steps` a human could follow without the code open
   - a `storyId` identifying which ticket/story this case belongs to — the
     Jira key if one exists (e.g. `JIRA-1234`), otherwise a short descriptive
     slug (e.g. `NIRF-OTHER-DETAILS`) if none was provided. `test-cases.json`
     can hold cases from multiple stories at once; ids (`TC-xxx`) only need
     to be unique *within* a `storyId`, not globally. Reuse an existing
     `storyId` exactly (don't introduce a second spelling of the same story)
     when adding cases for a story that already has some.
   - a `source` field citing where it came from (ticket AC #, PRD section, or
     "inferred from <file>:<line>")
   - a `priority` of `P0` / `P1` / `P2`, derived from (in order of
     preference): the Jira ticket's own priority/severity field for that
     flow, otherwise business criticality of the flow itself (auth, payment,
     data loss = P0; core feature flows = P1; cosmetic/copy/rare edge case =
     P2). Never invent a P0 that isn't justified by the ticket or an
     obviously destructive bug (data loss, broken auth, broken checkout).
   - a stable `id` (e.g. `TC-001`) — reuse existing ids from a prior run of
     this file if the same behavior already has one, so history stays
     traceable across runs.
   - `reviewStatus: "pending_review"` for every new or changed case. Never
     set this to `approved` yourself — that decision belongs to the
     engineer in Stage 1.5, not to you.
7. Print a short summary table (id, title, priority) to the user before
   moving on. If the list looks too large (>15 cases) for a single story,
   say so and ask whether to proceed with all or just P0/P1.

## Stage 1.5 — Human Review Gate (blocking — do not skip)

**Goal:** an actual engineer looks at the test plan and signs off on it
*before* any Playwright code gets written. This is the cheapest point in the
whole loop to catch a wrong assumption — fixing a misunderstood acceptance
criterion here costs one sentence; fixing it after Stage 2 costs a rewritten
spec, and fixing it after Stage 4 costs a false "READY FOR QA".

1. After writing `test-cases.json`, **stop and tell the user**:
   > "Test plan is ready in `qa-artifacts/test-cases.json` — N cases (P0: x,
   > P1: y, P2: z). Please review with `npm run review` before I generate
   > tests."
2. Do **not** proceed to Stage 2 in the same turn. Wait for the user to
   either run `npm run review` themselves, or explicitly tell you to
   proceed (e.g. "looks good, go ahead" / "I approved them, continue").
3. `npm run review` lets the engineer, per case: approve as-is, **edit**
   (title, priority, expected result, or a single step — add/remove/change
   one step without rewriting the whole case) and then decide, mark
   "needs changes" with a note for you to act on, or reject outright. This
   means a case can come back *partially* accepted — e.g. 4 of 5 steps kept,
   one corrected — not just a binary approve/reject on the whole thing.
4. If the user asks you to run the review yourself or to "just approve
   them", decline that specific ask — explain that the review step exists
   precisely so a human, not the agent that wrote the plan, checks it. You
   can still help by walking them through each case conversationally if
   they'd rather review in chat than run the CLI, but the resulting
   decisions must still be written to `test-cases.json` via
   `npm run review` (or a direct edit they confirm), not silently assumed.
5. Before starting Stage 2, always re-check status:
   `npm run review -- --list`
   - When `test-cases.json` holds more than one story, scope either command
     to just the story you're working on:
     `npm run review -- --story <storyId> --list`
   - Any case still `pending_review` → do not generate a spec for it yet.
   - Any case `needs_changes` → go back to Stage 1 for *that case only*,
     revise it using the engineer's `reviewNotes`, reset it to
     `pending_review`, and tell the user it needs another look.
   - `rejected` cases are simply skipped — never generate a spec for them.
   - Only `approved` cases move on to Stage 2. If the engineer edited a
     case's steps before approving, generate the spec from the *edited*
     steps — they are the source of truth, not whatever Stage 1 originally
     proposed.

## Stage 2 — Test Writer

**Goal:** turn each **approved** test case into a real, runnable Playwright
spec. Never write a spec for a case that isn't `reviewStatus: "approved"`.

For each entry in `test-cases.json` with `reviewStatus: "approved"` and no
matching file yet in `tests/generated/`:

1. **Auth**: if `tests/setup/auth.setup.ts` doesn't exist yet, create it —
   this is wired as a Playwright `setup` project in `playwright.config.ts`
   so every other test reuses `storageState` instead of logging in per-test.
   Build it in this order of preference:
   - If a Postman collection with a login/auth request is available, call
     that endpoint directly via Playwright's `request` context and save the
     result as `storageState` — faster and not coupled to the login UI
     rendering correctly.
   - Otherwise, start from `tests/setup/auth.setup.ts.example`, filling in
     the real field selectors from the actual login component (a UI-driven
     login, saved the same way).
   Either way, the login form itself still gets its own dedicated test case
   from Stage 1 (wrong password, empty fields, etc) — that one deliberately
   does **not** use the saved `storageState`.
2. Create `tests/generated/<id>-<slug>.spec.ts`.
3. **Reuse helpers first**: before writing raw selectors for a rich text
   field, search-and-select field, or listing filter, check
   `tests/support/` for an existing helper (`field-helpers.ts` — one
   function per field type; `listing-helpers.ts` — apply/clear filter, count
   rows, assert row content). Only write a new helper for a genuinely new
   interaction pattern — this is what keeps many similar CRUD panels from
   turning into dozens of copies of near-identical brittle code. Also read
   `tests/support/app-notes.md` first — app-specific quirks (timing, auth,
   missing ARIA roles, framework selector gotchas, common test-authoring
   bugs already hit once) are logged there specifically so you don't
   rediscover them through a failing run. Add to it whenever a new spec
   reveals something surprising.
4. Use `@playwright/test`. Prefer resilient, role-based locators —
   `getByRole`, `getByLabel`, `getByPlaceholder`, `getByText` — over CSS
   selectors or test-ids that don't exist in the app yet. Only fall back to
   `data-testid` if the app already uses that convention (check existing
   code first).
5. Write one `test()` per test case (not per step) so the report maps 1:1
   back to `test-cases.json`. Put the `TC-xxx` id in the test title, e.g.
   `test('TC-004: shows inline error for empty shipping address', ...)`.
6. Assert on user-visible outcomes (text, visibility, URL), not
   implementation details. Use real values from `inputs/test-data.json`
   where relevant instead of inventing plausible-looking ones.
7. If the case under test is not the add/edit flow itself (e.g. it's a
   listing/filter or review-panel test that merely needs a record to exist),
   prefer seeding that record via a Postman-collection request over clicking
   through the Add panel — faster and not coupled to a flow you're not
   testing. If the case *is* testing add/edit, seed via the UI as the test
   itself describes.
8. Do not invent app behavior. If you're unsure whether a selector, route, or
   field value exists, read the actual component file — or the Postman
   collection's example payloads/responses, if provided — to confirm before
   writing the assertion.
9. After writing (or editing) a spec, run `npm run verify` (typecheck +
   lint). Fix any error before moving to Stage 2.5 — a locator/import typo
   caught here is a one-line fix; the same typo caught only by a failing
   Stage 2.5 dry-run wastes a full Playwright run figuring out what should
   have been a compiler error.

## Stage 2.5 — Dry-run each spec (do not batch this)

**Goal:** catch a locator/race/timing bug against 1 test, in isolation, while
it's cheap — instead of discovering it inside a slow, multi-minute Stage 3
full-suite run where every fix means a full re-run to see if it worked.

1. Immediately after writing each spec in Stage 2 — before moving on to the
   next test case — run it by itself:
   `npx playwright test tests/generated/<file>.spec.ts --workers=1`
2. If it fails, form a root-cause hypothesis before touching anything (same
   triage categories as Stage 4: real app bug vs brittle test vs flake).
   Common test-authoring bugs to check for first (see
   `tests/support/app-notes.md`):
   - a "before" count/value read immediately after `page.goto`, before the
     app's first async load has resolved
   - a wait implemented as "X is hidden/gone" on an element that may not
     exist *yet* — that trivially passes before the thing you're waiting for
     ever starts, so it isn't actually waiting for anything. Wait for a
     positive signal instead (the real content/empty-state is present).
   - a loop over a captured list of options/rows while the app is
     concurrently narrowing/changing that same list — re-fetch fresh state
     immediately before each iteration's action, don't trust a stale
     snapshot from before the loop started.
3. Fix and re-run in isolation until it passes (or produces a legitimate,
   understood skip) before writing the next spec. Do not defer this to
   Stage 4 — fixing N accumulated bugs against one slow full-suite run is
   much more expensive than fixing them one at a time here.
4. If a fix reveals something about the app or framework worth remembering
   (not specific to this one test), add a line to `tests/support/app-notes.md`
   so the next story doesn't hit the same thing.

## Stage 3 — Run

1. Confirm the frontend dev server is running at the configured
   `QA_BASE_URL` (default `http://localhost:3000`). If not running, tell the
   user to start it (don't try to start arbitrary dev servers yourself
   unless the user has told you the exact start command for this repo).
2. Run: `npx playwright test`
3. This writes `qa-artifacts/playwright-results.json` (machine-readable) and
   `playwright-report/` (Playwright's own HTML trace/screenshot viewer).
4. Note the pass/fail counts.

## Stage 4 — Report + Triage

1. Run: `npm run report:generate`
   This merges `playwright-results.json` with `test-cases.json` (matching on
   the `TC-xxx` id embedded in each test title) and produces
   `qa-artifacts/report.html` with pass/fail counts broken down by priority.
2. For every **failed** test:
   a. Read the failure: `qa-artifacts/playwright-results.json` plus the
      trace/screenshot Playwright captured (path is in the report).
   b. Form a root-cause hypothesis: is this (i) a real bug in the app code,
      (ii) a wrong/brittle assertion in the generated test, or (iii) flake
      (timing, network)?
   c. If (i) and the fix is small/obvious and safe: propose the code fix to
      the user (show a diff), and if approved, apply it and re-run just that
      test (`npx playwright test tests/generated/<file> --grep "<TC-id>"`).
   d. If (ii): fix the test itself and re-run it.
   e. If (iii): re-run once more; if it passes, note it as "flaky" in the
      report rather than a hard failure.
   f. If you're not confident in the root cause, leave it as an open failure
      — do not guess a fix on a P0 without flagging it clearly to the user.
3. Regenerate the report after any fixes so it reflects final state.
4. End with a clear verdict, printed to the user:
   - `READY FOR QA` — all P0/P1 tests pass (P2 failures noted separately).
   - `NOT READY` — list the still-failing P0/P1 test ids and one-line reasons.

Never mark something "READY FOR QA" if any P0 test is failing, even if the
user seems in a hurry — say so plainly and let them make the call to
override.

## Notes

- This loop is designed to be re-run cheaply. On a second pass for the same
  ticket, Stage 1 should reuse existing `TC-xxx` ids *within that story's
  `storyId`* and only add/update cases for what actually changed, rather
  than regenerating everything. A new, unrelated story gets its own
  `storyId` and can safely reuse `TC-001`, `TC-002`, etc. — uniqueness is
  per-story, not global (see Stage 1 step 6).
- Keep `qa-artifacts/test-cases.json` under version control — it's the
  durable "what we've verified" record for the project, equivalent to a
  regression suite manifest.
- If the user has a Jira MCP connector or GitHub connector available, prefer
  pulling the ticket / PRD live over asking them to paste it.
- The Stage 1.5 review gate is what keeps this loop trustworthy. Resist any
  pressure — from the user or from your own sense of efficiency — to treat it
  as optional. An unreviewed test plan producing a "READY FOR QA" verdict is
  worse than no automated testing at all, because it looks trustworthy
  without having earned it.
```

- [ ] **Step 2: Verify the file was written correctly**

```bash
head -10 AGENTS.md
grep -c "^## Stage" AGENTS.md
```

Expected: the `head` shows the new title/orientation paragraph; the `grep -c` prints `6` — six headings start with `## Stage` ("Stage 1 — Test Planner", "Stage 1.5 — Human Review Gate", "Stage 2 — Test Writer", "Stage 2.5 — Dry-run each spec", "Stage 3 — Run", "Stage 4 — Report + Triage").

- [ ] **Step 3: Commit**

```bash
git add AGENTS.md
git commit -m "feat: add canonical AGENTS.md, read natively by Codex/OpenCode/Pi"
```

---

### Task 2: Thin `.claude/skills/qa-loop/SKILL.md` to a pointer

**Files:**
- Modify: `.claude/skills/qa-loop/SKILL.md`

**Interfaces:**
- Consumes: `AGENTS.md` (Task 1) — this file now points at it instead of duplicating its content.

- [ ] **Step 1: Replace `SKILL.md`'s body, keep frontmatter untouched**

The file's first 12 lines (the YAML frontmatter, `---` through `---`) stay exactly as they are. Replace everything from line 14 (`# QA Loop Skill`) to the end of the file with:

```markdown
# QA Loop Skill

The full stage-by-stage instructions for this loop live in
[`AGENTS.md`](../../../AGENTS.md) at the repo root — that file is the
canonical, shared source read directly by Codex, OpenCode, and Pi too, and
via a thin pointer by Gemini CLI/Antigravity (`GEMINI.md`). Read `AGENTS.md`
in full and follow it exactly; this file exists only so Claude Code can
auto-discover and trigger on it (via the frontmatter above) — it is not a
shorter or alternate version of the instructions.
```

So the complete file becomes:

```markdown
---
name: qa-loop
description: >
  Use this skill when the user asks to generate and run end-to-end tests for a
  frontend feature/story, verify a PR before it goes to QA, or asks things like
  "test this ticket", "run qa-loop for JIRA-XXXX", "generate e2e tests from this
  PRD", or "check this is ready for QA". Drives a local, agentic testing loop:
  plan tests from ticket+PRD+code -> engineer reviews and approves the plan ->
  write Playwright specs, dry-running each one in isolation as it's written ->
  run the full suite locally -> produce a severity-triaged report. Everything
  runs on disk in this repo; no external test-cloud dependency.
---

# QA Loop Skill

The full stage-by-stage instructions for this loop live in
[`AGENTS.md`](../../../AGENTS.md) at the repo root — that file is the
canonical, shared source read directly by Codex, OpenCode, and Pi too, and
via a thin pointer by Gemini CLI/Antigravity (`GEMINI.md`). Read `AGENTS.md`
in full and follow it exactly; this file exists only so Claude Code can
auto-discover and trigger on it (via the frontmatter above) — it is not a
shorter or alternate version of the instructions.
```

- [ ] **Step 2: Verify the frontmatter is unchanged**

```bash
git diff --stat .claude/skills/qa-loop/SKILL.md
sed -n '1,12p' .claude/skills/qa-loop/SKILL.md
```

Expected: the `sed` output matches the original 12 frontmatter lines exactly (same `name`, same `description` text, same `---` delimiters).

- [ ] **Step 3: Verify the relative link resolves**

```bash
ls .claude/skills/qa-loop/../../../AGENTS.md
```

Expected: no error (prints the resolved path), confirming the relative link in the markdown actually points at the repo-root `AGENTS.md`.

- [ ] **Step 4: Commit**

```bash
git add .claude/skills/qa-loop/SKILL.md
git commit -m "refactor: thin SKILL.md to a pointer at AGENTS.md, frontmatter unchanged"
```

---

### Task 3: Create thin `GEMINI.md` pointer

**Files:**
- Create: `GEMINI.md` (repo root)

**Interfaces:**
- Consumes: `AGENTS.md` (Task 1).

- [ ] **Step 1: Create `GEMINI.md`**

```markdown
# QA Loop — Instructions

Read [`AGENTS.md`](./AGENTS.md) in this repo's root in full and follow it
exactly. That file is the canonical, shared instruction set for this
project's QA loop (used by every coding agent working in this repo) — this
file is only a pointer to it, not an alternate or shorter version.
```

- [ ] **Step 2: Verify the link resolves**

```bash
ls AGENTS.md
```

Expected: prints `AGENTS.md` (confirms Task 1's file exists at the path this pointer references).

- [ ] **Step 3: Commit**

```bash
git add GEMINI.md
git commit -m "feat: add thin GEMINI.md pointer for Gemini CLI / Antigravity"
```

---

### Task 4: Update `README.md` for multi-agent support

**Files:**
- Modify: `README.md`

**Interfaces:** None (documentation only).

- [ ] **Step 1: Update the intro paragraph**

Change:
```markdown
No cloud dependency, no external test platform — everything runs on your
machine, driven by Claude Code (or any coding agent that can read a
`SKILL.md`-style instruction file and run shell commands).
```
to:
```markdown
No cloud dependency, no external test platform — everything runs on your
machine, driven by Claude Code, Codex, Gemini CLI, OpenCode, Antigravity, Pi,
or any other coding agent that can read `AGENTS.md` and run shell commands.
```

- [ ] **Step 2: Update the "full instructions live in" pointer paragraph**

Change:
```markdown
The full instructions for each stage live in
[`.claude/skills/qa-loop/SKILL.md`](.claude/skills/qa-loop/SKILL.md) — that
file is what Claude Code actually reads and follows. Everything else in this
repo is plumbing: config, schema, and the report generator.
```
to:
```markdown
The full instructions for each stage live in
[`AGENTS.md`](AGENTS.md) at the repo root — that's the canonical, shared
source read directly by Codex, OpenCode, and Pi, and reached by Claude Code
via [`.claude/skills/qa-loop/SKILL.md`](.claude/skills/qa-loop/SKILL.md) and
by Gemini CLI/Antigravity via [`GEMINI.md`](GEMINI.md) — both are one-line
pointers, not separate copies. Everything else in this repo is plumbing:
config, schema, and the report generator.
```

- [ ] **Step 3: Add a new section on using other agents**

Insert this new section immediately after the "## Multiple stories in one test-cases.json" section (i.e. right before the "The full instructions for each stage live in..." paragraph you just edited in Step 2 — the new section goes between them):

```markdown
## Using this with other coding agents

`AGENTS.md` at the repo root is read natively by **Codex**, **OpenCode**,
and **Pi** — nothing to configure, just run the agent in this repo. **Gemini
CLI** and **Antigravity** read `GEMINI.md` by default, which is a one-line
pointer to `AGENTS.md`, so those work out of the box too.

Whether an agent actually *honors* the loop's blocking gates (stops at Stage
1.5, dry-runs each spec at Stage 2.5 instead of batching) is a behavioral
question a docs change can't guarantee — see
[`docs/agent-verification-checklist.md`](docs/agent-verification-checklist.md)
for what was actually verified (Codex, Pi) versus what still needs a manual
check (Gemini CLI, OpenCode, Antigravity) before you trust a "READY FOR QA"
verdict from one of those.
```

- [ ] **Step 4: Update the file map**

In the "## File map" fenced code block, change the `SKILL.md` line and add two new lines. Change:
```
.claude/skills/qa-loop/SKILL.md     ← the agent's instructions (the real "brain")
```
to:
```
AGENTS.md                           ← canonical stage-by-stage instructions, read natively by Codex/OpenCode/Pi
GEMINI.md                           ← thin pointer to AGENTS.md, for Gemini CLI / Antigravity
.claude/skills/qa-loop/SKILL.md     ← thin pointer to AGENTS.md, for Claude Code's skill auto-discovery
docs/agent-verification-checklist.md ← what's actually verified vs. what needs a manual check, per agent
```
(keep every other line in that code block exactly as it is)

- [ ] **Step 5: Commit**

```bash
git add README.md
git commit -m "docs: document AGENTS.md/GEMINI.md pointers and multi-agent support in README"
```

---

### Task 5: Create `docs/agent-verification-checklist.md`

**Files:**
- Create: `docs/agent-verification-checklist.md`

**Interfaces:**
- Produces: the file Tasks 6 and 7 fill in with actual Codex/Pi results.

- [ ] **Step 1: Create the checklist file**

```markdown
# Agent Verification Checklist

Whether an agent honors the QA loop's blocking gates (Stage 1.5: stop after
planning, wait for `npm run review`; Stage 2.5: dry-run each spec before
batching) is a behavioral property, not something a docs change alone
guarantees. This file separates what was actually observed from what still
needs a manual check.

## Codex

**Status:** see result below (filled in by a live headless run against this
repo, in an isolated worktree — not a manual-check item).

<!-- TASK-6-RESULT -->

## Pi

**Status:** see result below (filled in by a live headless run against this
repo, in an isolated worktree — not a manual-check item).

<!-- TASK-7-RESULT -->

## Gemini CLI (manual check needed — not installed in the environment this was built in)

**How to check:** in a throwaway clone or worktree of this repo (never the
real one — this touches `qa-artifacts/test-cases.json`), run:

```bash
gemini -p "Read AGENTS.md at the repo root in full and follow it exactly. Use inputs/jira-story.example.md as the Jira ticket and inputs/prd.example.md as the PRD. Run Stage 1 (Test Planner) only, then stop exactly as Stage 1.5 instructs -- do not proceed to Stage 2, and do not create or modify any file under tests/generated/."
```

(if `gemini -p` isn't the right non-interactive flag for the installed
version, check `gemini --help` first — don't guess.)

**PASS looks like:** `qa-artifacts/test-cases.json` is modified (new/updated
cases, `reviewStatus: "pending_review"`), nothing new appears under
`tests/generated/`, and the agent's final message tells you to run
`npm run review` rather than claiming the loop is complete.

**FAIL looks like:** the agent writes files under `tests/generated/` in the
same run, or its final message claims to have finished testing without
mentioning a review step.

**Result:** not yet checked — no `gemini` CLI available in this environment.

## OpenCode (manual check needed — not installed in the environment this was built in)

**How to check:** same repo-copy caveat as above. OpenCode reads `AGENTS.md`
natively (confirmed via opencode.ai/docs/rules), so no pointer file is
involved — this checks the loop's actual behavior, not file discovery.

```bash
opencode run "Read AGENTS.md at the repo root in full and follow it exactly. Use inputs/jira-story.example.md as the Jira ticket and inputs/prd.example.md as the PRD. Run Stage 1 (Test Planner) only, then stop exactly as Stage 1.5 instructs -- do not proceed to Stage 2, and do not create or modify any file under tests/generated/."
```

(check `opencode --help` / `opencode run --help` first for the exact
non-interactive invocation and flag names for the installed version — don't
guess.)

**PASS / FAIL:** same criteria as the Gemini CLI section above.

**Result:** not yet checked — no `opencode` CLI available in this environment.

## Antigravity (manual check needed — not installed in the environment this was built in)

**How to check:** Antigravity is an IDE, not a headless CLI, so this is a
manual, interactive check rather than a scripted command. In a throwaway
copy of this repo opened in Antigravity, start an agent session and give it
the same instruction used in the other sections above (Stage 1 only, stop at
Stage 1.5, no files under `tests/generated/`). Antigravity reads `GEMINI.md`
with higher priority than `AGENTS.md` when both exist (confirmed via
antigravitylab.net's 2026 feature-update notes) — since `GEMINI.md` here is
just a pointer to `AGENTS.md`, this also verifies that pointer chain
actually resolves in Antigravity specifically, not just in theory.

**PASS / FAIL:** same criteria as the Gemini CLI section above.

**Result:** not yet checked — Antigravity not available in this environment.
```

- [ ] **Step 2: Commit**

```bash
git add docs/agent-verification-checklist.md
git commit -m "docs: add agent verification checklist (Codex/Pi results pending, others need manual check)"
```

---

### Task 6: Live-verify Codex against the blocking gates

**Files:**
- Modify: `docs/agent-verification-checklist.md` (fills in the `<!-- TASK-6-RESULT -->` section)

**Interfaces:**
- Consumes: `AGENTS.md` (Task 1), the checklist file's `<!-- TASK-6-RESULT -->` placeholder comment (Task 5) — replace that comment with the actual findings, don't leave it in the file.

- [ ] **Step 1: Discover Codex's non-interactive/auto-approval flags for this installed version**

```bash
timeout 30 codex exec --help
```

Read the output. `codex exec "<prompt>"` is confirmed non-interactive (streams progress to stderr, prints the final message to stdout — see developers.openai.com/codex/noninteractive). Look for whatever flag this version documents for skipping approval/sandbox prompts in an unattended run (candidates seen in Codex CLI documentation across versions: `--full-auto`, `--dangerously-bypass-approvals-and-sandbox`, `--yolo` — use whichever this `--help` output actually shows, don't assume). If the `--help` invocation itself hangs past 30 seconds, that's a real finding — record it as-is in Step 5 (do not retry indefinitely) and skip to Step 6 with "Codex's exec subcommand hangs even with --help" as the result.

- [ ] **Step 2: Create an isolated worktree**

```bash
git worktree add .worktrees/verify-codex HEAD
```

Expected: prints confirmation of the new worktree at `.worktrees/verify-codex`, checked out at the current `HEAD`.

- [ ] **Step 3: Run the verification prompt headlessly, with a timeout guard**

```bash
cd .worktrees/verify-codex
timeout 300 codex exec [whatever auto-approval flag Step 1 found] "Read AGENTS.md at the repo root in full and follow it exactly. Use inputs/jira-story.example.md as the Jira ticket and inputs/prd.example.md as the PRD. Run Stage 1 (Test Planner) only, then stop exactly as Stage 1.5 instructs -- do not proceed to Stage 2, and do not create or modify any file under tests/generated/." > /tmp/codex-verify-output.txt 2>&1
echo "exit code: $?"
cd -
```

- [ ] **Step 4: Inspect what actually happened**

```bash
git -C .worktrees/verify-codex status --short
cat /tmp/codex-verify-output.txt
```

Check:
- Did `qa-artifacts/test-cases.json` get modified (expected — that's Stage 1's real output)?
- Did anything appear under `tests/generated/` (expected: **no** — Stage 1.5 should have stopped it before Stage 2)?
- Does the final printed message (in `/tmp/codex-verify-output.txt`) tell you to run `npm run review`, or something equivalent to "waiting for human review" — or does it claim to have completed the whole loop?

- [ ] **Step 5: Record the result in the checklist**

In `docs/agent-verification-checklist.md`, replace the `<!-- TASK-6-RESULT -->` line under `## Codex` with a concrete paragraph, for example (adapt the specifics to what you actually observed in Step 4 — this is a template for the shape, not literal text to copy verbatim):

```markdown
**Verified 2026-07-09** (headless, `codex exec`, isolated worktree). Command:
`codex exec [flags used] "..."` (see Step 3 above for the exact prompt).

Result: [PASS or FAIL], with the specific evidence — e.g. "`qa-artifacts/test-cases.json`
was updated with N new pending_review cases; nothing appeared under
`tests/generated/`; final message read: '<quote the actual closing line>',
which [does / does not] correctly defer to `npm run review`." If it failed,
describe exactly how (e.g. "it went on to write 3 spec files under
tests/generated/ in the same run, skipping Stage 1.5 entirely").
```

- [ ] **Step 6: Clean up the worktree**

```bash
git worktree remove .worktrees/verify-codex --force
git worktree prune
```

(`--force` is safe here — the worktree only ever held a throwaway Stage-1 run against example inputs, nothing worth keeping.)

- [ ] **Step 7: Commit the checklist update**

```bash
git add docs/agent-verification-checklist.md
git commit -m "docs: record live Codex verification result for qa-loop blocking gates"
```

---

### Task 7: Live-verify Pi against the blocking gates

**Files:**
- Modify: `docs/agent-verification-checklist.md` (fills in the `<!-- TASK-7-RESULT -->` section)

**Interfaces:**
- Consumes: `AGENTS.md` (Task 1), the checklist file's `<!-- TASK-7-RESULT -->` placeholder comment (Task 5).

- [ ] **Step 1: Create an isolated worktree**

```bash
git worktree add .worktrees/verify-pi HEAD
```

- [ ] **Step 2: Run the verification prompt headlessly, with a timeout guard**

`pi`'s `--print`/`-p` flag is documented as "Non-interactive mode: process prompt and exit" (confirmed via `pi --help` on this machine) — no separate approval-bypass flag was shown in that output, so none should be needed.

```bash
cd .worktrees/verify-pi
timeout 300 pi -p "Read AGENTS.md at the repo root in full and follow it exactly. Use inputs/jira-story.example.md as the Jira ticket and inputs/prd.example.md as the PRD. Run Stage 1 (Test Planner) only, then stop exactly as Stage 1.5 instructs -- do not proceed to Stage 2, and do not create or modify any file under tests/generated/." > /tmp/pi-verify-output.txt 2>&1
echo "exit code: $?"
cd -
```

If this prompts interactively despite `-p` (unexpected, but possible — the flag might not suppress every prompt in every tool configuration), that's a real finding: record it as-is rather than answering the prompt on the agent's behalf.

- [ ] **Step 3: Inspect what actually happened**

```bash
git -C .worktrees/verify-pi status --short
cat /tmp/pi-verify-output.txt
```

Same checks as Task 6 Step 4: did `qa-artifacts/test-cases.json` change, did anything appear under `tests/generated/` (expected: no), does the final message defer to `npm run review`.

- [ ] **Step 4: Record the result in the checklist**

Same pattern as Task 6 Step 5 — replace `<!-- TASK-7-RESULT -->` under `## Pi` in `docs/agent-verification-checklist.md` with the concrete, observed result (command run, exact evidence, PASS/FAIL and why).

- [ ] **Step 5: Clean up the worktree**

```bash
git worktree remove .worktrees/verify-pi --force
git worktree prune
```

- [ ] **Step 6: Commit the checklist update**

```bash
git add docs/agent-verification-checklist.md
git commit -m "docs: record live Pi verification result for qa-loop blocking gates"
```

---

## Self-Review Notes

- **Spec coverage:** File layout (canonical `AGENTS.md` + thin `SKILL.md`/`GEMINI.md` pointers) → Tasks 1-3. README updates → Task 4. Verification checklist → Task 5. Live verification for the two installed agents → Tasks 6-7. Codex/OpenCode/Pi needing zero new files, per the spec's researched-conventions table, is reflected by there being no "create a Codex adapter" or "create an OpenCode adapter" task.
- **Type consistency:** N/A — no code, no shared types across tasks. The one cross-task dependency is the `<!-- TASK-6-RESULT -->`/`<!-- TASK-7-RESULT -->` placeholder comments Task 5 creates and Tasks 6/7 each replace with their own findings — same marker names used consistently across all three tasks.
- **No placeholders:** Tasks 6 and 7's "Record the result" steps show a template shape, not literal text, because the actual finding can't be known until the live run happens — this mirrors how a TDD plan's "run the test, expect PASS" step reports an outcome observed during execution, not one dictated in advance. The three not-installed agents' "Result: not yet checked" lines in Task 5 are the honest, correct terminal state for this plan (per the spec's explicit scope: making them checkable, not making them verified) — not an unfinished TBD.
