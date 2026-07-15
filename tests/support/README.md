# tests/support/

Shared Playwright helpers, built up over time as the qa-loop skill encounters
new field/interaction patterns in your app. This is what keeps many similar
CMS panels (listing pages, add/edit forms) from each accumulating their own
slightly-different, slightly-brittle interaction code.

## What ships vs. what's per-app

This directory ships with only **framework-level, app-agnostic** pieces:

- `fixtures.ts` — the shared `test`/`expect` export every generated spec
  imports (not directly from `@playwright/test`). It's a thin wrapper that
  adds an optional watch-mode pass/fail banner (`npm run test:watch`), a no-op
  otherwise.
- `app-notes.example.md` — a template for per-app quirk notes (see below).

Everything **app-specific** — field helpers, listing helpers, and the
discovered-quirks log — lives in a per-app subfolder:

```
tests/support/
├── fixtures.ts              ← ships (generic)
├── app-notes.example.md     ← ships (template)
├── README.md                ← ships (this file)
└── <your-app>/              ← gitignored, one per target app
    ├── app-notes.md         ← copied from app-notes.example.md on first run
    ├── field-helpers.ts     ← added on first need
    └── listing-helpers.ts   ← added on first need
```

The `<your-app>/` subfolder is **gitignored** (`tests/support/*/`) — it's
built up fresh against whatever app this clone targets and is never carried
over from a different app or shared as if universal. This is what keeps the
distributed repo a clean, reusable tool rather than tied to one team's CMS.

## The per-app files

- **`app-notes.md`** — not code: a running log of app-specific quirks
  discovered while writing tests (timing, auth, missing ARIA roles,
  framework-specific selector gotchas, common test-authoring bugs, real
  unfixed app bugs a test surfaced). Read it *before* writing a new spec or
  helper, and add to it whenever a test reveals something the next story would
  otherwise have to rediscover. Start it by copying `app-notes.example.md`.

- **`field-helpers.ts`** — one function per field type: text, rich text
  (iframe vs contenteditable — check which your editor uses before assuming),
  number, radio, checkbox, search-and-select (react-select vs custom). If your
  app locates fields via a shared class-prefix convention (e.g. BEM-style
  `<app>-field` / `<app>-select`), consider a small `app-config.ts` exporting
  that prefix (overridable via an env var) so the helpers aren't hardcoded to
  one app's naming.

- **`listing-helpers.ts`** — filter/search/checkbox helpers for listing pages:
  apply a filter, clear all filters, count visible rows, assert row content.

Added on first need, not up front — when Claude Code (via the qa-loop skill)
needs to interact with a field type or listing pattern, it checks the per-app
folder first and reuses what exists, only adding a new helper for a genuinely
new interaction pattern.
