# App notes

Quirks discovered while writing tests, kept here so the next story doesn't
rediscover them by trial-and-error. Check this file before writing new specs
or helpers; add to it whenever a test reveals something surprising about how
the app under test behaves (not what a specific page does — that belongs in
the spec's own comments).

## App-wide (academia-frontend-cms)

- **Login form placeholders are "Email/Username" and "Password"**, not just
  "Email" -- verify directly against `loginForm.js` before assuming; an
  older note in a previous session had this wrong ("Email" only), which
  would silently time out a `getByPlaceholder` fill with no useful error.
  Submit button text is "Log In"; auth is cookie-based, set client-side
  after the login API responds (no server `Set-Cookie` header), so drive
  the real login form rather than calling the endpoint directly.
- **The auth "setup" project re-runs on every single `playwright test`
  invocation** (it's a dependency every other project depends on), which
  means a naive login costs ~10-15s on *every* Stage 2.5 dry-run, not just
  once. `auth.setup.ts` should always check `storageState.json`'s age and
  skip re-login when it's still fresh (see the comment in
  `auth.setup.ts.example`) -- turns that into a ~200ms file-stat check.
- **`react-data-table-component` (used by both the Newsletter/NIRF-style
  custom tables and this app's `DataTable`-based panels) actually renders
  real ARIA roles** (`role="table"/"row"/"cell"/"columnheader"`), unlike
  the hand-rolled listing panels tested in earlier stories -- `getByRole`
  works directly here, no need for the structural class-based locators
  those panels required. Row elements carry a stable `id="row-<id>"` (not a
  descendant to `.filter({has: ...})` against -- it's on the row itself).
  Column cells carry a stable `data-column-id` matching declaration order --
  target by that instead of `nth-child`, since column visibility/width can
  vary per screen state (e.g. active vs inactive user, see below).
  Its **no-data state renders completely different markup** from the
  loaded state (no `.rdt_TableHead`/`.rdt_TableBody` at all) -- just
  literal text "There are no records to display" inside `.rdt_Table`
  directly. Selectors written against `.rdt_TableBody` will report
  "element(s) not found" (not "0 rows") once the list is empty.
- **`Loading` (react-spinners `PuffLoader`) renders as nested, CSS-animated
  `<span>` elements, not an `<svg>`** -- don't assume a spinner is an
  `<svg>` just because it looks like one; check the actual DOM. It has no
  distinguishing class of its own; target its wrapper
  `.d-flex.justify-content-center` instead.
- **MUI `<Alert severity="success">` renders with a class matching
  `[class*="MuiAlert-colorSuccess"]`/`.MuiAlert-standardSuccess`** in this
  MUI version -- confirmed working, but the exact class can shift across
  MUI major versions; re-verify if a `MuiAlert` assertion ever silently
  stops matching after a dependency bump.
- **A shared class of "nested interactive element" markup shows up
  repeatedly**: an `<a href="...">` directly wrapping a `<button>` (e.g.
  userList.js's "Manage" action). This is invalid HTML and makes
  accessible-role computation unreliable across browsers -- target the
  anchor by its `href` attribute pattern instead of `getByRole('link')`.
- **Some API calls from this app go to `deb-service.careers360.de`**
  (a Careers360-branded host) even for screens unrelated to the Newsletter
  migration story that originally flagged this (e.g. the Manage User
  Permission screen's own permission list call) -- this dependency is
  broader than just the Newsletter panel; worth keeping in mind for any
  future story whose AC claims independence from Careers360 infrastructure.

## Manage User Permission (permission/manageUser.js, userList.js)

- Routes: `/cms/permission/userlist` (list of users) ->
  `/cms/permission/manageuser/:id` (per-user permission management), both
  gated on `application: 'auth'` + `can_manage_user_list`/full user-mgmt
  permission (superuser bypasses). No `:id` at all renders the page without
  crashing but doesn't redirect anywhere useful.
- The Application filter is a **native `<select>`** (react-bootstrap
  `Form.Select`, `getByLabel('Application')` works directly since it's
  properly labelled) -- there's commented-out react-select code in the
  source showing that was considered and dropped; don't assume react-select
  conventions apply here.
- **The Application dropdown's options load asynchronously** after the
  page itself renders (a separate `getPermissionModules()` fetch) -- reading
  its option count immediately after navigation races that fetch and sees
  only the placeholder option. Wait for a second real option first (see
  `waitForApplicationOptionsLoaded` in `permission-helpers.ts`).
- Search (`permissionSearch` state -> `.filter()`) is **entirely
  client-side** and searches **content_type + name + description together**,
  not just the visible "Permission Name" column -- a substring can
  legitimately match via a different row's description field. Assert
  against a row's full text, not just one cell, when checking search
  results. No debounce exists or is needed (see TC-006).
- The Action column's checkbox has **no in-flight guard on Submit** --
  confirmed via a real double-click test: exactly 2 PUT requests fired from
  one double-click, not 1. This is a real, currently-unfixed gap (CAR-17312
  TC-011), not a test-authoring bug.
- **Submit sends the user's entire `selectedPermissionIds` array as
  `permission_ids`, not a delta for the one row just toggled**
  (`manageUser.js` `handleSubmit` -> `putCmsUserPermission(id, {
  permission_ids: permissionIds })`) -- each page load builds that array
  fresh from its own initial fetch. Two tests (or two admins) submitting
  against the *same* user concurrently will stomp on each other regardless
  of which row each one touches: whichever PUT lands last silently reverts
  the other's change, since each payload is only a delta against its own
  stale snapshot, not against whatever the other submission just applied.
  Targeting different *rows* on a shared user does NOT prevent this --
  learned the hard way when TC-008/TC-010/TC-011 (all submitting against
  the same first user, differentiated only by row index) showed TC-008
  flaky under a real parallel full-suite run even though each individually
  passed in isolation. The actual fix: give each test that submits a change
  a **different target user** (`goToNthManageUser(page, N)` instead of
  `goToFirstManageUser`) so their PUTs never touch the same resource.
- Submit re-enables/disables based on comparing the *current* selection
  signature against the signature at *load time* -- toggling a checkbox and
  then toggling it back re-disables Submit, it isn't just "has anything
  ever been touched".
- The Users List table has **no "Active"/"Inactive" column** -- there's no
  way to target a known-inactive user directly from the list; the inactive
  read-only view (no checkboxes, single "Permissions" column instead of
  Application/Permission Name/Description/Action) has to be found by
  sampling real users' Manage pages and skipping if none in the sample are
  inactive (see TC-012).
- No pagination anywhere in this panel -- both the Users List and the
  Permissions list are fixed-height scrollable containers
  (`.user_table_scroll` / `.permission_table_scroll`, `max-height: 520px;
  overflow-y: auto` in `Permission.css`), not real pagination. Users List
  additionally infinite-scrolls via an `IntersectionObserver` sentinel.
