# Test data strategy

## TC-002 (delete flow) — current approach

`tests/generated/TC-002-delete-confirm-cancel-flow.spec.ts` permanently
deletes a real record every time it runs. There is no automated
seed/cleanup for it yet (see "why not yet" below), so it currently:

- Targets a **configurable sandbox college id** via `QA_NIRF_SANDBOX_COLLEGE_ID`
  (defaults to `2`, matching what every other generated spec also uses today).
  Point this at a college whose NIRF Other Details rows the team doesn't mind
  losing over time, once one exists, rather than a college with data anyone
  actually relies on.
- **Skips instead of running** if fewer than 2 rows exist for that college,
  so the test can never drain the sandbox to zero and start silently
  skipping forever without anyone noticing — it degrades to "needs
  reseeding," visible in the report as a skip, not a false pass.
- Still consumes one row per run. Someone needs to periodically add rows
  back to the sandbox college via the CMS UI's "Add NIRF Data +" flow.

## Why not full seed-before/cleanup-after yet

The skill's usual pattern (`inputs/postman-collection.json` → seed via API in
a `beforeEach`/`beforeAll`, per `SKILL.md` Stage 2 step 7) isn't available for
this specific flow yet:

- No Postman collection has been provided for the NIRF endpoints. The only
  confirmed endpoints (`tests/support/app-notes.md`) are
  `GET api/1/cms/nirf-rankings/` (list) and its `filters` sibling — no create
  endpoint has been confirmed.
- The Add form's field selectors (the component behind
  `/cms/nirf-data/other-details-form`) haven't been read or captured into
  `tests/support/` — `field-helpers.ts`/`listing-helpers.ts` only cover the
  listing page today.

Guessing either of these would risk writing a seed step against a
nonexistent endpoint or wrong selectors — worse than the current
skip-when-low guard, and against the skill's "do not invent app behavior"
rule.

## Path to full automation

Whichever of these lands first unblocks real seed/cleanup for TC-002:

1. **A Postman collection (or confirmed API docs) for NIRF Other Details**
   including a create endpoint → add a `test.beforeEach` that POSTs a
   throwaway record (tagged with a unique marker, e.g. a report year /
   domain combination reserved for tests) via Playwright's `request`
   fixture, and delete *that* record in the test instead of row 0.
2. **The Add form's real field selectors**, captured into a new
   `tests/support/otherDetailsFormHelpers.ts` the same way `field-helpers.ts`
   covers the listing page's react-select fields → seed via the UI's
   "Add NIRF Data +" flow (slower, but requires no new API knowledge).

Once either exists, replace the `count < 2` skip guard with an explicit
seed-before/assert-and-delete/cleanup-after-on-failure sequence, and remove
the "requires periodic manual reseeding" caveat above.

## General principle for future stories

Per `SKILL.md` Stage 2 step 7: prefer seeding via API when the case under
test is *not* the add/edit flow itself (faster, decoupled from a flow you're
not testing). Only seed via the UI when the case *is* testing add/edit.
