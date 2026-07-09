# tests/support/

Shared Playwright helpers, built up over time as the qa-loop skill encounters
new field/interaction patterns in your app. This is what keeps many similar
CMS panels (listing pages, add/edit forms) from each accumulating their own
slightly-different, slightly-brittle interaction code.

Expected helpers, added on first need rather than all up front:

- `field-helpers.ts` — one function per field type: text, rich text (iframe
  vs contenteditable — check which your editor uses before assuming),
  number, radio, checkbox, search-and-select (react-select vs custom).
- `listing-helpers.ts` — filter/search/checkbox helpers for listing pages:
  apply a filter, clear all filters, count visible rows, assert row content.
- `app-notes.md` — not code: a running log of app-specific quirks discovered
  while writing tests (timing, auth, missing ARIA roles, framework-specific
  selector gotchas, common test-authoring bugs). Read this *before* writing a
  new spec or helper, and add to it whenever a test reveals something
  surprising that the next story would otherwise have to rediscover.

When Claude Code (via the qa-loop skill) needs to interact with a field type
or listing pattern, it should check here first and reuse what exists, only
adding a new helper for a genuinely new pattern.
