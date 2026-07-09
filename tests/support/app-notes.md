# App notes

Quirks discovered while writing tests, kept here so the next story doesn't
rediscover them by trial-and-error. Check this file before writing new specs
or helpers; add to it whenever a test reveals something surprising about how
this app behaves (not what a specific page does — that belongs in the spec's
own comments).

## App-wide (cnext-frontend-cms)

- **Slow first render.** The local dev server takes ~15-20s to first-render a
  CMS page, even "warm" (large unminified webpack bundle). `playwright.config.ts`
  sets `timeout: 60_000` / `expect: { timeout: 15_000 }` project-wide to
  tolerate this — don't add per-assertion timeout overrides to work around it,
  fix it at the config level if it gets worse.
- **No ARIA roles anywhere observed so far.** No `role="dialog"` on modals, no
  `role="alert"`/`role="status"` on toasts, `<label>` elements aren't wired via
  `htmlFor`. `getByRole('dialog')`, `getByRole('alert')`, and `getByLabel(...)`
  will all silently fail to find real elements. Use `getByText`/class-scoped
  locators for these; `getByRole('button', ...)` still works since buttons are
  real `<button>` elements with either text content or a `title` attribute.
- **react-select fields**: classNamePrefix is set per-field (e.g.
  `nirf-select`), giving stable classes like `<prefix>__control`,
  `<prefix>__menu`, `<prefix>__option`, `<prefix>__single-value`,
  `<prefix>__dropdown-indicator`, `<prefix>__clear-indicator` — prefer these
  over text-based menu scoping. The menu commonly portals to `document.body`
  via `menuPortalTarget` — search for menu options on `page`, not scoped
  inside the field's container. Clicking the control **toggles** the menu
  open/closed — clicking again while already open closes it. Before opening,
  check `menu.isVisible()` and press `Escape` first if so; click the
  `__dropdown-indicator` specifically rather than the whole control area.
- **Auth is cookie-based**, not localStorage (`ncms_c360_jwt_access`,
  `ncms_c360_jwt_refresh`, `ncms_session_cookie`, `ncms_cloudfront`,
  `ncms_sessionid`), set client-side via JS after the login API responds —
  there's no server `Set-Cookie` header, so you can't get a session by calling
  the login endpoint via the `request` fixture alone; drive the real login
  form (see `tests/setup/auth.setup.ts`).
- **Sessions have died mid-suite twice** during real runs, redirecting to
  `/cms/login`. Root cause unconfirmed — leading theory is single-session-per-
  account enforcement (using the same account in a real browser at the same
  time as the tests invalidates the test session, and vice versa). Until
  local login is fixed (see Stage 2 auth section), avoid running the full
  suite while the same account is active elsewhere, and treat a sudden
  redirect-to-login mid-run as a session/environment issue, not a test or app
  bug, before spending time debugging the test itself.
- **Local login is currently broken** against the dev server (confirmed by
  the user) — `auth.setup.ts` currently prefers a hand-captured
  `tests/setup/session-cookies.local.json` (gitignored) over driving the UI.
  Revisit this once local login works again.

## Common test-authoring bugs seen so far (fix the test, not the app)

- **Snapshotting a "before" count immediately after `page.goto`** races the
  list's first fetch — it briefly renders 0 rows/no data while loading. Always
  wait for a positive load signal (rows present OR the real empty state
  visible) before reading a baseline count. Don't implement this as
  `expect(loadingIndicator).toBeHidden()` — that trivially passes if the
  loading indicator hasn't even mounted yet, so it doesn't actually wait for
  anything. Poll for a positive condition instead (see
  `waitForListLoaded` in `listing-helpers.ts`).
- **Looping over a captured list of dropdown options while the app narrows
  that same list on each selection** (interdependent filters) goes stale
  mid-loop — clicking for option text that's no longer in the menu hangs for
  the full test timeout instead of failing fast. Re-fetch the current option
  list immediately before each attempt and skip/continue if the candidate is
  no longer present.

## NIRF Other Details listing (otherDetailsPages.js) specifics

- Route: `/cms/nirf-data/other-details?college_id=<id>` (redirects to
  `/cms/nirf-data` if `college_id`/`collegeId`/`id` is missing — see
  `NirfCollegeGuard`).
- List endpoint: `GET api/1/cms/nirf-rankings/` — filter-options endpoint is
  the sibling `GET api/1/cms/nirf-rankings/filters` (note trailing behavior:
  a bare route match ends in `/filters`, watch for a redundant trailing
  slash). When mocking with `page.route`, a wildcard on `nirf-rankings/**`
  will catch both — exclude `url.pathname.endsWith('/filters')` if you only
  want to mock the list.
- Delete confirmation modal: no `role="dialog"`; title "Delete Record",
  fixed message text, buttons "Cancel" and "Delete" (confirm text is a prop,
  not hardcoded — verify at the call site if reused elsewhere).
- Pagination buttons render literal symbols with no `aria-label`: `"|<"`,
  `"<"`, current page number, `">"`, `">|"`. Rows-per-page is a real native
  `<select>` inside `.nirf-rpp` (options currently `[10, 25]`).
- The PRD's "auto-clear an invalidated filter selection" AC is **not
  implemented** anywhere in code (checked both `nirfData.js` and the
  component's local state) — see TC-006 for the regression test written
  against the AC, expected to fail/skip until this is built.
- TC-002 (delete flow) has no automated seed/cleanup yet -- it runs against
  a configurable sandbox college id and skips if fewer than 2 rows remain.
  See `TEST_DATA_STRATEGY.md` for why and what unblocks full automation.
