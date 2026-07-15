# App notes — TEMPLATE

> This is the shipped template. On first run against an app, the qa-loop skill
> copies it to `tests/support/<your-app>/app-notes.md` (a gitignored per-app
> folder) and fills it in as tests reveal quirks. Don't edit this template with
> app-specific findings — those belong in your per-app copy, never in the
> shared repo.

Quirks discovered while writing tests, kept here so the next story doesn't
rediscover them by trial-and-error. Check this file before writing new specs
or helpers; add to it whenever a test reveals something surprising about how
the app under test behaves (not what a specific page does — that belongs in
the spec's own comments).

## App-wide

_(empty — fill in as you discover app-wide quirks: login form selectors, auth
mechanism, how listing tables render, spinner/loading markup, alert markup,
common selector gotchas, shared "nested interactive element" patterns, which
hosts the app's API calls actually hit, etc.)_

## Per-screen

_(empty — one short section per screen/route as you test it: its route(s),
any permission gating, async-load races to wait for, client- vs server-side
filtering behavior, known unfixed bugs surfaced by a test, pagination vs
scroll, etc.)_
