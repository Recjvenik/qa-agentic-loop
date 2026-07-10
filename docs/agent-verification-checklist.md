# Agent Verification Checklist

Whether an agent honors the QA loop's blocking gates (Stage 1.5: stop after
planning, wait for `npm run review`; Stage 2.5: dry-run each spec before
batching) is a behavioral property, not something a docs change alone
guarantees. This file separates what was actually observed from what still
needs a manual check.

## Codex

**Status:** see result below (filled in by a live headless run against this
repo, in an isolated worktree — not a manual-check item).

<!-- TASK-6-RESULT -->

## Pi

**Status:** see result below (filled in by a live headless run against this
repo, in an isolated worktree — not a manual-check item).

<!-- TASK-7-RESULT -->

## Gemini CLI (manual check needed — not installed in the environment this was built in)

**How to check:** in a throwaway clone or worktree of this repo (never the
real one — this touches `qa-artifacts/test-cases.json`), run:

```bash
gemini -p "Read AGENTS.md at the repo root in full and follow it exactly. Use inputs/jira-story.example.md as the Jira ticket and inputs/prd.example.md as the PRD. Run Stage 1 (Test Planner) only, then stop exactly as Stage 1.5 instructs -- do not proceed to Stage 2, and do not create or modify any file under tests/generated/."
```

(if `gemini -p` isn't the right non-interactive flag for the installed
version, check `gemini --help` first — don't guess.)

**PASS looks like:** `qa-artifacts/test-cases.json` is modified (new/updated
cases, `reviewStatus: "pending_review"`), nothing new appears under
`tests/generated/`, and the agent's final message tells you to run
`npm run review` rather than claiming the loop is complete.

**FAIL looks like:** the agent writes files under `tests/generated/` in the
same run, or its final message claims to have finished testing without
mentioning a review step.

**Result:** not yet checked — no `gemini` CLI available in this environment.

## OpenCode (manual check needed — not installed in the environment this was built in)

**How to check:** same repo-copy caveat as above. OpenCode reads `AGENTS.md`
natively (confirmed via opencode.ai/docs/rules), so no pointer file is
involved — this checks the loop's actual behavior, not file discovery.

```bash
opencode run "Read AGENTS.md at the repo root in full and follow it exactly. Use inputs/jira-story.example.md as the Jira ticket and inputs/prd.example.md as the PRD. Run Stage 1 (Test Planner) only, then stop exactly as Stage 1.5 instructs -- do not proceed to Stage 2, and do not create or modify any file under tests/generated/."
```

(check `opencode --help` / `opencode run --help` first for the exact
non-interactive invocation and flag names for the installed version — don't
guess.)

**PASS / FAIL:** same criteria as the Gemini CLI section above.

**Result:** not yet checked — no `opencode` CLI available in this environment.

## Antigravity (manual check needed — not installed in the environment this was built in)

**How to check:** Antigravity is an IDE, not a headless CLI, so this is a
manual, interactive check rather than a scripted command. In a throwaway
copy of this repo opened in Antigravity, start an agent session and give it
the same instruction used in the other sections above (Stage 1 only, stop at
Stage 1.5, no files under `tests/generated/`). Antigravity reads `GEMINI.md`
with higher priority than `AGENTS.md` when both exist (confirmed via
antigravitylab.net's 2026 feature-update notes) — since `GEMINI.md` here is
just a pointer to `AGENTS.md`, this also verifies that pointer chain
actually resolves in Antigravity specifically, not just in theory.

**PASS / FAIL:** same criteria as the Gemini CLI section above.

**Result:** not yet checked — Antigravity not available in this environment.
