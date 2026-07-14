# tests/support/

Shared Playwright helpers, built up over time as the qa-loop skill encounters
new field/interaction patterns in your app. This is what keeps many similar
CMS panels (listing pages, add/edit forms) from each accumulating their own
slightly-different, slightly-brittle interaction code.

This directory ships with just the framework-level pieces below — everything
app-specific (field helpers, listing helpers, discovered quirks) is meant to
be built up fresh per app/project, not carried over from a different one.

## Test/expect import

Every generated spec imports `test`/`expect` from `fixtures.ts` here, not
directly from `@playwright/test` — it's a thin wrapper that adds an optional
watch-mode pass/fail banner (`npm run test:watch`), a no-op otherwise.

Ships today:

- `fixtures.ts` — the shared `test`/`expect` export every spec imports.
- `app-notes.md` — not code: a running log of app-specific quirks discovered
  while writing tests (timing, auth, missing ARIA roles, framework-specific
  selector gotchas, common test-authoring bugs). Read this *before* writing a
  new spec or helper, and add to it whenever a test reveals something
  surprising that the next story would otherwise have to rediscover. Starts
  empty for a new app.

Added on first need, not up front — check here before writing a raw
selector, and only add a new helper for a genuinely new interaction pattern:

- `field-helpers.ts` — one function per field type: text, rich text (iframe
  vs contenteditable — check which your editor uses before assuming),
  number, radio, checkbox, search-and-select (react-select vs custom). If
  your app locates fields via a shared class-prefix convention (e.g.
  BEM-style `<app>-field` / `<app>-select`), consider a small
  `app-config.ts` exporting that prefix (overridable via an env var) so the
  helpers aren't hardcoded to one app's naming.
- `listing-helpers.ts` — filter/search/checkbox helpers for listing pages:
  apply a filter, clear all filters, count visible rows, assert row content.

When Claude Code (via the qa-loop skill) needs to interact with a field type
or listing pattern, it should check here first and reuse what exists, only
adding a new helper for a genuinely new pattern.
