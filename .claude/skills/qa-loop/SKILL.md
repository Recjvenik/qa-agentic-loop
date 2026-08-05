---
name: qa-loop
description: >
  Use this skill when the user asks to generate and run end-to-end tests for a
  frontend feature/story, verify a PR before it goes to QA, or asks things like
  "test this ticket", "run qa-loop for JIRA-XXXX", "generate e2e tests from this
  PRD", or "check this is ready for QA". Drives a local, agentic testing loop:
  plan tests from ticket+PRD+code across positive/negative, data-integrity,
  API-contract, and accessibility angles -> engineer reviews and approves the
  plan -> write Playwright specs, validating the first in isolation before
  batching the rest -> run the full suite locally -> severity-triaged report.
  Everything runs on disk in this repo; no external test-cloud dependency.
---

# QA Loop Skill

You are operating a local, agent-driven QA loop for a frontend (commonly a
CMS-style admin app: login, listing panels with filters, add/edit forms with
mixed field types) — and, optionally, a Django backend later. The goal: by
the time an engineer opens a PR / hands work to QA, the behavior described in
the ticket has already been exercised end-to-end, and any failures have
already been triaged by severity — ideally fixed — before a human tester
ever sees them.

This loop does not stop at "does the UI do what the ticket says." A CMS save
that reports success but never reaches the public page it's meant to feed is
still a shipped bug; an endpoint that 500s is still a shipped bug even if the
UI happens to swallow the error. So every story's coverage should be
considered across the taxonomy below, not just the obvious UI happy path —
see "Test type taxonomy" after the inputs section.

Run the stages below **in order**. Do not skip a stage, and in particular
**do not skip Stage 1.5 or Stage 2.5** — both are hard stops, not
suggestions. Each stage reads the previous stage's output file, so partial
re-runs are cheap: if only the code changed, you often only need to re-run
Stage 3 onward.

## Everything is scoped to ONE story (read this first)

Every artifact belongs to exactly one story, in a folder named after that
story's id. There is no shared, flat pile of files anywhere in this loop:

```
inputs/<storyId>/            ticket .md, PRD, Postman collection, test-data.json
qa-artifacts/<storyId>/      test-plan.json, playwright-results.json,
                             summary.json, report.html
tests/generated/<storyId>/   that story's Playwright specs
```

This matters because the whole loop is meant to be run repeatedly, once per
story. **When you work on a story, read and write only that story's folders.**
Concretely:

- Stage 1 reads `inputs/<storyId>/` — *not* the whole `inputs/` tree. Another
  story's ticket or PRD sitting in a sibling folder is not your input, and
  pulling it in produces test cases for a story you weren't asked about.
- Stage 1 writes `qa-artifacts/<storyId>/test-plan.json`.
- Stage 2 writes specs into `tests/generated/<storyId>/`, and sets each case's
  `specFile` to that nested path.
- Stage 3 runs `npm test -- --story <storyId>`, which runs *only* that story's
  specs. A bare `npm test` runs every story — that's the full-regression mode,
  not what you want right after generating one story's tests.
- Stage 4 runs `npm run report:generate -- --story <storyId>`, producing a
  report about that story alone.

If a document genuinely covers several stories (a PRD spanning a whole epic),
copy it into each `inputs/<storyId>/` that needs it rather than reaching
outside the folder — an explicit copy per story keeps each story's inputs
self-describing.

Specs live one level deeper than they used to, so imports inside a generated
spec are `../../support/fixtures` and `../../support/<app>/…` (two levels up,
not one).

## Configuration: qa.config.json

Before anything else, read `qa.config.json` (copied from
`qa.config.example.json` and hand-edited per clone; if it's absent, the tool
falls back to defaults — `../my-app`, `http://localhost:3000`, `/login`). It
tells you, per clone:
- `app.path` — where the app's source code lives (read components from here).
  Always a local git clone; the agent reads it from disk, it never fetches
  source from GitHub over the network, and never switches branches on its
  own — it reads whatever branch/commit is already checked out at that path,
  as-is. If the checked-out branch might not match what's deployed at
  `baseURL`, that's on whoever manages the clone to keep in sync; ask the
  user rather than assuming if it matters for a given story.
- `app.name` — the slug for this app's support folder, `tests/support/<name>/`
- `app.baseURL` — the dev-server/admin URL tests run against for CMS/UI flows
- `app.publicBaseURL` — the URL of the **public-facing** site the CMS
  publishes to, if different from `app.baseURL` (e.g. the admin lives at
  `cms.example.com` but content renders at `www.example.com`). Required for
  any data-integrity case (see taxonomy below); if a story needs one and this
  is unset, ask the user rather than guessing a URL.
- `auth.*` — login page path, credential env-var names, and (if the engineer
  filled them in) the login form's field labels / submit text / success signal

Prefer these values over anything hardcoded or guessed. If a needed value is
missing (e.g. `app.path` empty), ask the user or suggest they edit
`qa.config.json`, rather than assuming one app's convention.

## Test type taxonomy — cover all of these, not just the happy path

For every story, actively decide which of these apply — don't default to only
"does the described flow work." Tag each case's `testType` in the test plan
accordingly (see Stage 1 step 6). Not every story needs all six; a
copy-only change may only warrant positive/negative, while a new save flow
into a public page warrants all of them.

1. **Positive (functional)** — the described behavior works as specified,
   happy-path inputs, normal conditions.
2. **Negative** — invalid input, missing required fields, unauthorized
   access, boundary/off-by-one values, and anything the ticket implies
   *shouldn't* be allowed. A feature with no negative cases is under-tested
   almost by definition.
3. **Data integrity (CMS → public page)** — if the story saves data that is
   later rendered on a public-facing page (not just re-displayed inside the
   CMS itself), add a case that saves via the CMS, then loads the actual
   public page (`app.publicBaseURL`) and asserts the saved value/content
   appears there correctly. "The CMS showed a success toast" is not the same
   claim as "the public page is correct" — treat them as two separate
   assertions, because they can and do diverge (caching, serialization
   differences, template bugs, a field that saves but was never wired into
   the public template).
4. **API/backend contract** — for stories that add or change an endpoint,
   add at least one case that calls it directly via Playwright's `request`
   fixture (or the Postman collection) and asserts status code and response
   shape, independent of any UI. This exists because a broken endpoint often
   surfaces in the UI only as a vague timeout or spinner — a direct contract
   check pinpoints it immediately instead of via a confusing UI failure (see
   the CAR-18711 case where a UI dry-run eventually traced back to a backend
   500 that a direct API call would have caught in one request).
5. **Accessibility** — for each *primary* screen a story adds or materially
   changes (not every interaction state), run an automated a11y scan
   (axe-core) and assert no new critical/serious violations. Keep this to a
   small, representative set of screens per story — this is a baseline
   safety net, not a substitute for a real accessibility audit.
6. **Regression** — an adjacent, previously-working flow that shares code
   with this change still behaves correctly (e.g. switching a shared
   dropdown back to its old value, per CAR-18711 TC-016).

Explicitly out of scope for this loop (call this out in the final report if
the user asks for it, rather than attempting a partial version): performance/
load testing (needs separate tooling — Lighthouse CI, k6 — outside
Playwright's e2e model), and full manual security review. Cross-browser/
responsive coverage and SEO/meta assertions are also not automatically
generated by default — mention them as a possible follow-up scope if the
story is public-facing and visually significant, but don't add them unless
asked, since they multiply run time and assertion surface per story.

## Inputs you need before starting

Ask the user for (or find in the repo) whichever of these exist — proceed with
what's available, don't block on missing ones:

1. **Jira story / ticket** — paste of the ticket text, a file under
   `inputs/<storyId>/`, or just a ticket key (e.g. `CAR-17366`). For a bare key
   with no matching folder yet: if a Jira MCP connector is available, prefer
   pulling it live through that; otherwise run
   `npm run fetch:jira -- <KEY>` (requires `JIRA_BASE_URL`/`JIRA_EMAIL`/
   `JIRA_API_TOKEN` in `.env` — see `scripts/fetch-jira-story.ts`), which
   writes `inputs/<KEY>/<KEY>.md` and needs no further setup on repeat runs for
   a different key. Extract: acceptance criteria, priority, linked PRD.
2. **PRD** — a doc/markdown file in `inputs/<storyId>/` or wherever the user
   points you. Extract: intended behavior, explicit edge cases, non-goals.
3. **Source code** — the actual React components/pages/routes/API calls the
   story touches. This is often richer than the PRD: read prop types, form
   validation, conditional rendering, loading/error/empty states, and any
   API calls (to know what to mock or what states to trigger).
4. **Postman collection** — a file in this story's folder (e.g.
   `inputs/<storyId>/postman-collection.json`), if the user provides one.
   Extract:
   - exact request/response field names and types — use these over guessing
     from UI labels, especially for `select`/radio/checkbox option values
     and enums the UI only shows as display text.
   - example request bodies — real, valid payload shapes for create/update
     endpoints touched by the story (add/edit panels).
   - a login/auth request, if present — a candidate for Stage 2's session
     setup (see below) instead of driving the login UI in every spec.
   - example responses for list/filter endpoints — a source of truth for
     expected result counts/data when writing listing/filter assertions.
5. **Test data** — `inputs/<storyId>/test-data.json` if present: real seed data, test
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

If either is present and a matching helper doesn't already exist in the
per-app support folder (`tests/support/<app>/`, see Stage 2), build the helper
first, then reuse it for every field of that type across every panel — don't
hand-roll the interaction per test.

**Per-app support folder convention:** app-specific helpers and the
discovered-quirks log do NOT live directly in `tests/support/` — that folder
ships only generic scaffolding (`fixtures.ts`, `app-notes.example.md`). Each
target app gets its own gitignored subfolder `tests/support/<app>/` (use a
short slug for the app, e.g. the app's repo folder name) holding its
`app-notes.md`, `field-helpers.ts`, and `listing-helpers.ts`. On the first
story against a new app, create that subfolder and copy
`tests/support/app-notes.example.md` to `tests/support/<app>/app-notes.md`.
Generated specs import app helpers from `../../support/<app>/…` and
`test`/`expect` from `../../support/fixtures` (which ships and is shared across
all apps) — two levels up, since each spec lives in
`tests/generated/<storyId>/`. The support folders are per *app*, deliberately
shared across that app's stories: helpers are the one thing worth reusing
between stories, which is why they sit outside the per-story folders.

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
6. **Walk the test type taxonomy explicitly** (see above) rather than only
   writing positive-path cases: for this story, does a save reach a public
   page (→ add a data-integrity case, and while reading source in step 3,
   locate the actual public route/template that renders the saved data, not
   just the CMS's own confirmation view)? Does it touch a new/changed
   endpoint (→ add an API-contract case)? Does it add/materially change a
   primary screen (→ add one accessibility case for that screen)? Does it
   share code with an existing flow (→ add a regression case)? If a category
   genuinely doesn't apply, that's fine — just don't skip the question.
7. Write `qa-artifacts/<storyId>/test-plan.json` — one file per story, not a
   shared file across stories — conforming to
   `qa-artifacts/test-cases.schema.json`. Each test case must have:
   - a clear `title` and `steps` a human could follow without the code open
   - a `storyId` identifying which ticket/story this case belongs to — the
     Jira key if one exists (e.g. `JIRA-1234`), otherwise a short descriptive
     slug (e.g. `NIRF-OTHER-DETAILS`) if none was provided. Every case in a
     given `<storyId>/test-plan.json` file must carry that same `storyId` —
     ids (`TC-xxx`) only need to be unique *within* that file, not globally
     across other stories' files. Reuse an existing `storyId` exactly (don't
     introduce a second spelling of the same story, and don't create a
     second file for it) when adding cases for a story that already has one.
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
   - a `testType` of `positive` / `negative` / `data-integrity` /
     `api-contract` / `accessibility` / `regression` (see the taxonomy
     above). Most stories will be mostly `positive`/`negative` with a handful
     of the others — that's expected, not a shortfall.
   - `reviewStatus: "pending_review"` for every new or changed case. Never
     set this to `approved` yourself — that decision belongs to the
     engineer in Stage 1.5, not to you.
8. Print a short summary table (id, title, priority, testType) to the user
   before moving on. If the list looks too large (>15 cases) for a single story,
   say so and ask whether to proceed with all or just P0/P1.

## Stage 1.5 — Human Review Gate (blocking — do not skip)

**Goal:** an actual engineer looks at the test plan and signs off on it
*before* any Playwright code gets written. This is the cheapest point in the
whole loop to catch a wrong assumption — fixing a misunderstood acceptance
criterion here costs one sentence; fixing it after Stage 2 costs a rewritten
spec, and fixing it after Stage 4 costs a false "READY FOR QA".

1. After writing `qa-artifacts/<storyId>/test-plan.json`, **stop and tell the
   user**:
   > "Test plan is ready in `qa-artifacts/<storyId>/test-plan.json` — N cases
   > (P0: x, P1: y, P2: z). Please review with
   > `npm run review -- --story <storyId>` before I generate tests."
2. Do **not** proceed to Stage 2 in the same turn. Wait for the user to
   either run `npm run review -- --story <storyId>` themselves, or explicitly
   tell you to proceed (e.g. "looks good, go ahead" / "I approved them,
   continue").
3. `npm run review -- --story <storyId>` lets the engineer, per case: approve
   as-is, **edit** (title, priority, testType, expected result, or a single
   step — add/remove/change one step without rewriting the whole case) and
   then decide, mark "needs changes" with a note for you to act on, or
   reject outright. This means a case can come back *partially* accepted —
   e.g. 4 of 5 steps kept, one corrected — not just a binary approve/reject
   on the whole thing. `testType` is shown and editable specifically so a
   mistagged case (e.g. something that's really a regression check tagged
   `positive`) gets caught here, before it silently skews the testType
   breakdown in Stage 4's report.
4. If the user asks you to run the review yourself or to "just approve
   them", decline that specific ask — explain that the review step exists
   precisely so a human, not the agent that wrote the plan, checks it. You
   can still help by walking them through each case conversationally if
   they'd rather review in chat than run the CLI, but the resulting
   decisions must still be written to `qa-artifacts/<storyId>/test-plan.json`
   via `npm run review -- --story <storyId>` (or a direct edit they confirm),
   not silently assumed.
5. Before starting Stage 2, always re-check status:
   `npm run review -- --story <storyId> --list`
   (omit `--story` to see every story's status across all of them at once)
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

For each entry in `qa-artifacts/<storyId>/test-plan.json` with
`reviewStatus: "approved"` and no matching file yet in
`tests/generated/<storyId>/`, apply steps 1–8 below. Write the **first** spec,
then hand off to Stage 2.5 step 1 to validate it before writing the rest —
steps 1–8 are per-spec, but step 9 (`npm run verify`) runs once over the
finished batch, not after each file:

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
2. Create `tests/generated/<storyId>/<storyId>-<slug>.spec.ts`, and record that
   same path in the case's `specFile`. The story folder is what lets Stage 3
   run this story alone — a spec written to the `tests/generated/` root would
   be picked up by every story's run and by none of their scoped runs.
3. **Reuse helpers first**: before writing raw selectors for a rich text
   field, search-and-select field, or listing filter, check the per-app
   folder `tests/support/<app>/` for an existing helper. On a fresh clone
   there won't be any yet — create the `tests/support/<app>/` folder and its
   `field-helpers.ts` (one function per field type) and/or
   `listing-helpers.ts` (apply/clear filter, count rows, assert row content)
   the first time a story needs them, then reuse across every later story
   against the same app. Only write a new helper for a genuinely new
   interaction pattern — this is what keeps many similar CRUD panels from
   turning into dozens of copies of near-identical brittle code. Also read
   `tests/support/<app>/app-notes.md` first (copy it from
   `tests/support/app-notes.example.md` if it doesn't exist yet) — app-specific
   quirks (timing, auth, missing ARIA roles, framework selector gotchas, common
   test-authoring bugs already hit once) are logged there specifically so you
   don't rediscover them through a failing run. Add to it whenever a new spec
   reveals something surprising.
4. Import `test`/`expect` from `../../support/fixtures` (two levels up — the
   spec sits in `tests/generated/<storyId>/`), **not** directly from
   `@playwright/test` — it's a thin wrapper that adds an optional watch-mode
   pass/fail banner (`npm run test:watch`, see the Notes section) with
   near-zero overhead when that mode isn't active, so this must be
   consistent across every generated spec. Prefer resilient, role-based
   locators — `getByRole`, `getByLabel`, `getByPlaceholder`, `getByText` —
   over CSS selectors or test-ids that don't exist in the app yet. Only fall
   back to `data-testid` if the app already uses that convention (check existing
   code first). **Read "Flakiness rules" below before writing the first
   assertion** — they cover waiting, isolation, and test data, and are the
   difference between a suite that holds up in CI and one that doesn't.
5. Write one `test()` per test case (not per step) so the report maps 1:1
   back to the story's test plan. Put the `TC-xxx` id in the test title, e.g.
   `test('TC-004: shows inline error for empty shipping address', ...)`.
6. Assert on user-visible outcomes (text, visibility, URL), not
   implementation details. Use real values from `inputs/<storyId>/test-data.json`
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
9. Run `npm run verify` (typecheck + lint) **once after writing the whole
   batch of specs**, not after each one — `tsc` is a whole-program check, so
   re-running it per spec re-checks every earlier spec for nothing. One pass
   at the end surfaces every locator/import typo together, and they're
   usually the same one-line fix repeated. Fix all of them before Stage 2.5:
   a typo caught by the compiler is cheap; the same typo caught only by a
   failing dry-run wastes a full Playwright run figuring out what should
   have been a compiler error.

### Flakiness rules — every spec, no exceptions

These seven are where generated Playwright tests actually go wrong. They are
not style preferences: each one produces a test that passes on your machine and
fails in CI, or — worse — one that passes while asserting nothing. Check every
spec against this list before Stage 2.5.

**1. Never `expect(await ...)`. Let the assertion do the waiting.**
`expect(locator)` auto-retries until timeout; resolving the value first throws
that away and asserts a single instant.
```ts
expect(await page.getByRole('alert').isVisible()).toBe(true);  // WRONG — no retry
await expect(page.getByRole('alert')).toBeVisible();           // RIGHT
```
`toHaveText`, `toHaveCount`, `toHaveValue`, `toBeEnabled` all retry the same
way. This is the single largest source of flaky generated tests.

**2. Never `page.waitForTimeout()`. Wait for a signal, not a duration.**
A fixed sleep encodes a guess about how fast a machine is. It is too short on
a loaded CI box and wasted time everywhere else.
```ts
await page.waitForTimeout(1000);                        // WRONG — guess
await expect(listbox.getByRole('option')).toHaveCount(3);  // RIGHT — the real signal
await page.waitForResponse(r => r.url().includes('/search'));  // RIGHT — the real event
```
For a debounced search field, wait for the *response* or the rendered options —
never `debounceMs + padding`, which has no margin for a slow round trip. The
one legitimate use is a deliberate human-visible pause (the watch-mode banner
in `tests/support/fixtures.ts`), never synchronization.

**3. Every test must stand alone.** Assume tests run in parallel, in any
order — `fullyParallel: true` is set, and Stage 2.5 step 2 runs the story's
specs concurrently. A test that needs an earlier test's record to exist is not
a test, it's half of one. Each `test()` seeds what it needs (step 7 above),
acts, asserts. Never share mutable state at module scope; never use
`test.describe.serial` to paper over a dependency you could have removed.

**4. Use unique data per test run, and clean up what you create.** Two workers
creating `"Test Article"` collide, and yesterday's leftovers make today's
"no results" case fail. Derive a unique value per test, and delete via API in
`test.afterEach` — UI teardown is slow and fails when the test already left the
page somewhere unexpected.
```ts
const title = `qa-${storyId}-${test.info().testId}`;  // unique per test
let createdId: string | undefined;
test.afterEach(async ({ request }) => {
  // Guard: afterEach still runs when the test failed before creating anything.
  if (createdId) await request.delete(`/api/articles/${createdId}`);
});
```

**5. Do not mock the backend.** Coding agents mock substantially more than
humans do ([Hora & Robbes, MSR 2026](https://arxiv.org/abs/2602.00409)), and in
an e2e suite a mock deletes the exact integration this loop exists to verify —
a mocked save can never catch the CMS→public-page divergence in the
data-integrity taxonomy. Use real requests against the real dev server.
`page.route` is legitimate only to *force a state you cannot otherwise reach*
(a 500 for an error-handling case, an offline condition) — never to make a
passing test easier to write.

**6. Prefer `locator(...)` over page-level shortcuts.** `page.click(sel)`
re-resolves the selector each call and skips the retry semantics that make
locators robust under animation and re-render.
```ts
await page.click('.submit');                    // WRONG
await page.getByRole('button', { name: 'Save' }).click();  // RIGHT
```

**7. Use `expect.soft` when one case checks many independent fields.** A hard
assert on field 1 hides whether fields 2–8 are also broken, turning one CMS
form bug into eight sequential fix-and-rerun cycles. Soft assertions collect
every mismatch in one run; the test still fails.
```ts
await expect.soft(row.getByTestId('status')).toHaveText('Published');
await expect.soft(row.getByTestId('author')).toHaveText('A. Sharma');
```
Use a hard `expect` for the case's central claim, soft for the field-by-field
sweep around it.

### Asserting on network calls — applies to EVERY story, not just `api-contract` cases

This is a standing requirement across all stories, not a CAR-18711-specific
pattern: whenever a test case's expected behavior hinges on a specific
backend call firing — a save, a filtered refetch, a delete — and the spec is
already using `page.waitForResponse` / `page.on('request')` to synchronize
on it (see Stage 2 step 7 and the persistence/selection examples already in
this codebase), go past just the URL and status code and also capture:

- **Request payload**: `request.postDataJSON()` (falls back to
  `request.postData()` for non-JSON bodies) — assert the correct fields and
  values were actually sent, not just that *a* request fired. This is what
  would catch a bug like "the UI shows the right thing but silently sends
  the wrong payload shape" (e.g. CAR-18711's `buildSavePayload` alias gap —
  the UI looked fine, only the outgoing POST body was wrong).
- **Request headers**: `request.headers()` — when the case cares about auth
  (a token/cookie actually being sent), content type, or any other
  header-gated backend behavior.
- **Response status and body**: `response.status()`/`response.ok()` (already
  standard practice here) plus `response.json()`/`response.headers()` when
  the case's expected result depends on response shape or a response header
  (e.g. a redirect Location, a cache-control directive relevant to a
  data-integrity case).

Do **not** apply this reflexively to every request a page happens to make —
only where the test case's own `expected` field specifically depends on what
was sent or received. Asserting payload shape on a request nobody cares
about is brittle over-specification (any harmless backend field reorder
breaks an unrelated test) and adds noise without adding real coverage. Use
judgment the same way as any other assertion: assert on what the case is
actually about.

### Writing `api-contract` cases

Don't drive a browser for these — use Playwright's `request` fixture (from
the same `../../support/fixtures` import, it ships a request context
alongside `page`) to call the endpoint directly and assert on the HTTP
response: status code, response headers, and response body shape/required
fields (use the Postman collection's example response as the shape to check
against, if one exists), and — for POST/PUT/PATCH endpoints — the outgoing
request payload the case sends, since you're constructing it directly. Put
these in `tests/generated/<storyId>/<storyId>-api.spec.ts`. Keep one
`api-helpers.ts` per app in `tests/support/<app>/` for shared request setup
(base URL, auth headers/cookies) the same way `field-helpers.ts` is
shared — build it the first time a story needs it.

### Writing `data-integrity` cases

Require `app.publicBaseURL` to be set (see Configuration) — if it isn't and
this story needs one, stop and ask the user rather than guessing a public
URL. The case should: perform the save (via UI or API per step 7 above),
then `page.goto` the actual public page the saved record renders on, and
assert the saved value is visible there — not just that the CMS's own
listing/detail view reflects it. If the public page needs time to reflect a
just-written save (cache, CDN, async indexing), check the app's actual
invalidation behavior in code before assuming an immediate read is safe;
don't paper over a real propagation delay with an arbitrary retry loop
without understanding why it's needed.

### Writing `accessibility` cases

Use `@axe-core/playwright`'s `AxeBuilder` (add it as a devDependency —
`npm install -D @axe-core/playwright` — if not already present; check
`package.json` first). One case per primary screen the story adds or
materially changes, not per interaction state:

```ts
import AxeBuilder from '@axe-core/playwright';
// ...
const results = await new AxeBuilder({ page }).analyze();
expect(results.violations.filter(v => v.impact === 'critical' || v.impact === 'serious')).toEqual([]);
```

Only fail on `critical`/`serious` impact by default — `moderate`/`minor`
findings are worth noting in the case's failure message or the final report
as follow-up items, but shouldn't block a READY FOR QA verdict on their own
unless the ticket is itself an accessibility fix. If a violation is a known,
accepted issue predating this story (not introduced by it), say so in the
report rather than silently widening the assertion to hide it.

## Stage 2.5 — Dry-run: first spec alone, then the rest in one batch

**Goal:** catch a locator/race/timing bug while it's cheap — instead of
discovering it inside a slow, multi-minute Stage 3 full-suite run where every
fix means a full re-run to see if it worked.

The **first** spec is worth checking alone, because it's what validates the
foundation every later spec inherits: that `auth.setup.ts` produces a usable
`storageState`, that the `tests/support/<app>/` helper selectors match the real
DOM, that the `app-notes.md` quirks hold. A bug there is a bug in all N specs.
Once it passes, specs 2..N are mostly recombinations of validated pieces, so
checking them one at a time buys much less than it costs.

1. **Dry-run the first spec by itself**, before writing any others:
   `npx playwright test tests/generated/<storyId>/<file>.spec.ts --workers=1 --retries=0`
   `--retries=0` overrides the project default here specifically: a retry
   exists to separate real bugs from flakes in the full Stage 3 run, but
   during solo iteration a deterministic bug (wrong locator, bad
   assumption) fails identically both times — the retry just doubles how
   long it takes to see the failure and start fixing it.

   Fix until it passes. **Do not write the remaining specs until it does** —
   writing 10 specs on top of a broken auth setup or a wrong helper selector
   means fixing the same bug 10 times.

2. **Then write the remaining specs and dry-run them as one batch:**
   `npx playwright test tests/generated/<storyId>/ --retries=0`
   Omit `--workers=1` so they run in parallel (`fullyParallel: true` is
   already set in `playwright.config.ts`). Triage every failure from that
   one run together using step 3 below — failures sharing a root cause are
   usually obvious side by side, and fixing them as a group is what makes
   this faster than the one-at-a-time loop.

   Re-run the batch after fixing. If a spec fails twice for reasons you don't
   understand, drop back to running that one alone with `--workers=1` — a
   failure that only appears under parallelism is itself a finding (shared
   test data, an order dependency), and it belongs in `app-notes.md`.
3. If it fails, form a root-cause hypothesis before touching anything (same
   triage categories as Stage 4: real app bug vs brittle test vs flake).
   Re-read the spec against "Flakiness rules" in Stage 2 first — a failure
   that only shows up under parallelism is almost always rule 3 (a hidden
   dependency between tests) or rule 4 (colliding test data). Other common
   test-authoring bugs, in rough order of frequency (see
   `tests/support/<app>/app-notes.md`):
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
4. Fix and re-run until every spec passes (or produces a legitimate,
   understood skip) before moving to Stage 3. Do not defer this to Stage 4 —
   a bug found here is fixed against a targeted re-run of one story's
   folder; the same bug found in Stage 4 costs a full-suite run per fix
   attempt, and a false `READY FOR QA` if it's missed.
5. If a fix reveals something about the app or framework worth remembering
   (not specific to this one test), add a line to
   `tests/support/<app>/app-notes.md` so the next story doesn't hit the same
   thing.

## Stage 3 — Run

1. Confirm the frontend dev server is running at the configured
   `QA_BASE_URL` (default `http://localhost:3000`). If not running, tell the
   user to start it (don't try to start arbitrary dev servers yourself
   unless the user has told you the exact start command for this repo).
2. Run: `npm test -- --story <storyId>`
   This runs **only** that story's specs (`tests/generated/<storyId>/`). Use a
   bare `npm test` only when you deliberately want a full regression across
   every story — not as the default after generating one story's tests.
3. This writes `qa-artifacts/<storyId>/playwright-results.json`
   (machine-readable) and `playwright-report/<storyId>/` (Playwright's own HTML
   trace/screenshot viewer).
4. Note the pass/fail counts.

## Stage 4 — Report + Triage

1. Run: `npm run report:generate -- --story <storyId>`
   This merges that story's `qa-artifacts/<storyId>/playwright-results.json`
   (Playwright's own verbose, ANSI-coded JSON reporter output — not meant to be
   read directly) with `qa-artifacts/<storyId>/test-plan.json` and produces two
   human-facing files beside them:
   - `qa-artifacts/<storyId>/summary.json` — flat, one small object per test
     case (id, title, priority, testType, expected result, review status,
     result, duration, and — only on failure — a short plain-text error plus
     screenshot/trace paths), plus top-level `totals`, `summaryByPriority`,
     and `summaryByTestType` breakdowns. Read this one, not
     `playwright-results.json`.
   - `qa-artifacts/<storyId>/report.html` — the same data as a browsable page:
     a `READY FOR QA` / `NOT READY` verdict banner, an at-a-glance pass/fail
     overview strip, breakdowns by priority and by testType, and one row per
     case (compact by default — title, status, duration — with steps,
     expected result, source citation, full error, and artifact links behind
     a "details" toggle so a large failing suite stays scannable).

   The verdict covers **this story only**. `--all` builds one report per story
   if you want every story's verdict at once. Note that a P0/P1 case only
   clears the gate by actually *passing* — a case that was skipped or never ran
   counts against readiness exactly like a failure, so a suite that didn't
   execute can never report `READY FOR QA`.
2. For every **failed** test:
   a. Read the failure from `qa-artifacts/<storyId>/summary.json` (its `error` field
      is already a clean, ANSI-free message) plus the trace/screenshot at
      the paths it lists.
   b. Form a root-cause hypothesis: is this (i) a real bug in the app code,
      (ii) a wrong/brittle assertion in the generated test, or (iii) flake
      (timing, network)?
   c. If (i) and the fix is small/obvious and safe: propose the code fix to
      the user (show a diff), and if approved, apply it and re-run just that
      test (`npx playwright test tests/generated/<storyId>/<file> --grep "<TC-id>"`).
   d. If (ii): fix the test itself and re-run it.
   e. If (iii): re-run once more; if it passes, note it as "flaky" in the
      report rather than a hard failure.
   f. If you're not confident in the root cause, leave it as an open failure
      — do not guess a fix on a P0 without flagging it clearly to the user.
3. Regenerate the report after any fixes so it reflects final state.
4. Both `summary.json` (`summaryByTestType`) and `report.html` (a "By test
   type" table next to "By priority") already break results down by
   `testType` — read that instead of recomputing it, and echo it in your
   summary to the user, e.g. "positive: 6/6, negative: 3/4, data-integrity:
   1/1, api-contract: 1/1, accessibility: 1/1". If a dimension you expected
   for this story (per the taxonomy) is entirely absent from that breakdown,
   call it out explicitly — a missing row means no case of that type was
   ever written, which is different from one that ran and passed.
5. End with a clear verdict, printed to the user:
   - `READY FOR QA` — all P0/P1 tests pass (P2 failures noted separately).
   - `NOT READY` — list the still-failing P0/P1 test ids and one-line reasons.

A `critical`/`serious` accessibility violation or a failing `api-contract`
case is graded by the case's own `priority` field like any other case — it
does not get a separate pass/fail track. Tag it P0/P1 at Stage 1 if it's
serious enough to actually block shipping.

Never mark something "READY FOR QA" if any P0 test is failing, even if the
user seems in a hurry — say so plainly and let them make the call to
override.

## Notes

- This loop is designed to be re-run cheaply. On a second pass for the same
  ticket, Stage 1 should reuse existing `TC-xxx` ids *within that story's own
  `<storyId>/test-plan.json`* and only add/update cases for what actually
  changed, rather than regenerating everything. A new, unrelated story gets
  its own folder and can safely reuse `TC-001`, `TC-002`, etc. — uniqueness is
  per-story (per file), not global (see Stage 1 step 6).
- Keep every `qa-artifacts/<storyId>/test-plan.json` under version control —
  each is the durable "what we've verified" record for that story, equivalent
  to a regression suite manifest.
- If the user has a Jira MCP connector or GitHub connector available, prefer
  pulling the ticket / PRD live over asking them to paste it.
- `npm run test:watch -- --story <storyId>` runs the suite headed, one test at a time (forces
  `workers: 1`), with every Playwright action slowed down (`slowMo`) and a
  brief full-screen PASSED/FAILED banner shown on the page right before each
  tab closes and the next opens — meant for a human to actually watch a run
  happen, not for Stage 3 (which should stay fast/parallel via plain
  `npm test`). This only works because every generated spec imports
  `test`/`expect` from `tests/support/fixtures.ts` (see Stage 2 step 4).
- The Stage 1.5 review gate is what keeps this loop trustworthy. Resist any
  pressure — from the user or from your own sense of efficiency — to treat it
  as optional. An unreviewed test plan producing a "READY FOR QA" verdict is
  worse than no automated testing at all, because it looks trustworthy
  without having earned it.
