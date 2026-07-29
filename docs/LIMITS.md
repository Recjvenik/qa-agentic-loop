# What this replaces — and what it doesn't

The goal of this tool is to **shrink human QA to as close to zero as honestly
possible** by catching functional and regression defects before a PR is opened.
This page is deliberate about where that line is, because the fastest way to
lose a team's trust in automated QA is to imply "zero QA" and then let one
escaped bug through. A scoped, honest promise is what makes it safe to actually
lean on.

## What it does replace (high confidence)

These are the things e2e tests driven from the ticket + PRD + code do well, and
where this loop is designed to be the primary safety net:

- **Functional correctness of described behavior** — does the feature in the
  ticket actually do what the acceptance criteria say, end to end, in a real
  browser.
- **Regression on existing flows** — each reviewed
  `qa-artifacts/<storyId>/test-plan.json` is a durable manifest of "what we've
  verified"; re-running the suite catches a later change that breaks a
  previously-working flow. Note that this is the case where you *want* the
  un-scoped `npm test` (no `--story`), which runs every story's specs — the
  per-story scoping that makes day-to-day work cheap is the opposite of what a
  regression pass needs.
- **State/branch coverage the PRD often omits** — empty/loading/error states,
  validation rules, conditional rendering by role/permission, boundary values.
  Stage 1 reads the real component code specifically to find these.
- **Navigation, redirects, and access control** — routes gate correctly,
  unauthorized users are blocked, deep links resolve.
- **Data round-trips** — a value entered in a form persists, appears in a
  listing, survives a reload.

For these, the `READY FOR QA` verdict is meaningful: every P0/P1 case was
reviewed by a human and was *observed passing* in a real browser. That second
half is deliberately strict — a case that was skipped, or whose spec was never
generated, or that sat in a run interrupted before reaching it, blocks the
verdict exactly like a failure would (see `notPassingP0P1` in the story's
`summary.json`). The only P0/P1 cases the verdict ignores are ones a human
explicitly rejected at the review gate. So `READY FOR QA` never means "nothing
failed" — it means "the things that matter were checked, and they worked."

## What it does NOT replace (needs a human, or other tooling)

Be explicit about these with your team — they are the residual QA surface:

- **Visual regression** — "it works" is not "it looks right." Pixel-level
  layout/spacing/color/font breakage is only partially covered, and only once
  you opt into screenshot snapshots (see the README's visual-regression
  section). Even then, intentional design changes need a human to re-baseline.
- **Real cross-browser / cross-device rendering** — the suite runs Chromium by
  default. You can enable WebKit and mobile projects (see the cross-browser
  section), but true device/browser-farm coverage (older Safari, specific
  Android WebViews) is out of scope.
- **Exploratory testing** — the "what if I do something weird" testing that
  finds bugs nobody wrote an acceptance criterion for. An agent tests what the
  ticket and code describe; it does not have a human tester's instinct for the
  unspecified edge.
- **Subjective UX and content judgment** — is the flow *confusing*, is the copy
  right, is the animation janky, does this actually solve the user's problem.
- **Accessibility beyond automated checks** — automated `axe-core`-style checks
  (if you add them) catch a fraction of real a11y issues; keyboard-only and
  screen-reader UX still needs a person.
- **Non-deterministic / integration-heavy behavior** — third-party widgets,
  payment sandboxes, email/SMS delivery, and anything depending on external
  systems' live state are flaky to assert on and often better tested elsewhere.
- **Backend/business-logic correctness** — this scaffold is frontend-first. API
  contract and server logic need the backend loop (below) or separate tests.

## How to close the gap over time

In rough order of leverage toward "replace QA":

1. **Visual regression snapshots** — biggest single reduction in "looks wrong"
   escapes. Opt in per suite once selectors are stable.
2. **Accessibility checks** — fold `axe-core` into specs so a11y regressions
   also block the verdict.
3. **Cross-browser matrix** — enable WebKit + mobile projects once suites are
   stable.
4. **Backend loop** — a parallel `qa-loop-backend` skill (pytest/DRF) reusing
   the same per-story schema, so one combined report shows a single verdict
   across frontend + backend. This is the piece that makes "skip QA" a
   full-stack claim rather than a frontend-only one.

## The honest summary

Used well, this tool means a human tester goes from *"test everything on this
ticket"* to *"spot-check the visual/exploratory surface this loop can't reach."*
That is a large, real reduction in QA load — not a literal elimination of the
role. Set the expectation there and the tool earns trust instead of eroding it.
