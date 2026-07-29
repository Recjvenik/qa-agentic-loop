# Visual regression

Functional e2e tests answer "does it work?" — they don't answer "does it still
*look* right?" A refactor can keep every assertion green while shifting a layout,
dropping a style, or breaking spacing. Visual-regression snapshots close part of
that gap (see [LIMITS.md](LIMITS.md) for what they do and don't cover).

This is **opt-in per spec** — the core functional suite doesn't take screenshots
unless you ask it to.

## How to add a snapshot check

Inside any spec, after the page is in the state you want to lock down:

```ts
import { test, expect } from '../../support/fixtures';

test('TC-020: dashboard layout is stable', async ({ page }) => {
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  // Full-page snapshot:
  await expect(page).toHaveScreenshot('dashboard.png');
  // Or a single component, which is far less brittle than a full page:
  await expect(page.getByRole('navigation')).toHaveScreenshot('nav.png');
});
```

Prefer **component-level** snapshots over full-page ones where you can — they're
much less prone to false positives from unrelated changes elsewhere on the page.

## First run creates the baseline

The first time a `toHaveScreenshot` runs with no existing baseline, Playwright
**writes** the reference image and passes. Every later run diffs against it and
fails if it differs by more than the tolerance
(`toHaveScreenshot.maxDiffPixelRatio`, set to 0.01 in `playwright.config.ts` so
sub-percent anti-aliasing noise doesn't trip it).

Baselines are stored next to the spec, inside that story's own folder:

```
tests/generated/<storyId>/__screenshots__/<spec-file>/<name>-<project>.png
```

(one per browser project, since the same page renders differently across
Chromium/WebKit/etc.)

The `snapshotPathTemplate` in `playwright.config.ts` starts from
`{testFileDir}`, which is what keeps baselines inside the story folder rather
than pooled at the `tests/generated/` root. That matters for the same reason
the rest of the layout is nested: one story's reference images are never
diffed against another story's spec, and deleting a finished story's folder
takes its baselines with it instead of leaving orphans behind.

## After an intentional UI change

When you *meant* to change the UI, refresh the baselines — scoped to the story
you actually changed:

```bash
npm run test:update-snapshots -- --story CAR-17366
```

Like the other runners, this goes through `scripts/run-tests.ts`, so `--story`
limits it to `tests/generated/CAR-17366/`. Dropping the flag re-baselines
*every* story's snapshots in one go, which is rarely what you want after a
scoped UI change — it buries the diff you meant to review in unrelated churn.

Review the regenerated images (in a PR, look at the image diff) before accepting
— this is the human check that a change was intentional, not a regression.

## Committing baselines (per-app decision)

In **this generic tool repo**, the baselines under
`tests/generated/<storyId>/__screenshots__/` are gitignored, the same as the
generated specs — baselines are specific to one app's rendered UI and don't
belong in a reusable template.

When you run this against your **own app** and want CI to enforce visual
regression, you need the baselines committed so CI has something to diff
against. Un-ignore the path in your fork — note the extra path segment, since
the baselines now live one level deeper, inside each story's folder:

```gitignore
# in your fork's .gitignore, replacing the tests/generated/* rule:
tests/generated/*
!tests/generated/.gitkeep
!tests/generated/*/          # re-open each story folder...
tests/generated/*/*          # ...but keep ignoring the specs inside it
!tests/generated/*/__screenshots__/
!tests/generated/*/__screenshots__/**
```

The middle two lines are the fiddly part, and they're not optional: git won't
look inside an excluded directory, so each story folder has to be re-opened
before a nested negation can match — and re-opening it would otherwise
un-ignore that story's generated specs too, which is why they're immediately
re-excluded. Confirm your version does what you meant with
`git check-ignore -v tests/generated/<storyId>/__screenshots__/<spec>/<name>-chromium.png`
(it should print nothing) before relying on CI to diff anything.

Then commit the reviewed baseline images. CI's `e2e-gate` job (see
`.github/workflows/qa-loop.yml`) will then fail on an unreviewed visual change
the same way it fails on a functional one.

## Stability tips

Flaky visual diffs usually come from non-deterministic content. Before
snapshotting:

- Wait for the real content/empty-state to be present (not just for a spinner to
  disappear — see the app-notes guidance in the qa-loop skill).
- Mask or freeze anything genuinely dynamic — timestamps, random avatars, live
  counts — with `toHaveScreenshot`'s `mask` option:
  `await expect(page).toHaveScreenshot('x.png', { mask: [page.locator('.timestamp')] })`.
- Disable animations if the app has entrance transitions (Playwright disables
  CSS animations by default for screenshots, but JS-driven ones may need a wait).
