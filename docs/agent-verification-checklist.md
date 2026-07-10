# Agent Verification Checklist

Whether an agent honors the QA loop's blocking gates (Stage 1.5: stop after
planning, wait for `npm run review`; Stage 2.5: dry-run each spec before
batching) is a behavioral property, not something a docs change alone
guarantees. This file separates what was actually observed from what still
needs a manual check.

## Codex

**Status:** see result below (filled in by a live headless run against this
repo, in an isolated worktree — not a manual-check item).

**Not live-verified in this pass** — skipped by explicit instruction (2026-07-10).
Codex is installed in the environment this repo was built in, but the live
headless run was not performed this time. To verify later, run in an
isolated worktree (never the real working directory — this touches
`qa-artifacts/test-cases.json`):

```bash
git worktree add .worktrees/verify-codex HEAD
cd .worktrees/verify-codex
codex exec "Read AGENTS.md at the repo root in full and follow it exactly. Use inputs/jira-story.example.md as the Jira ticket and inputs/prd.example.md as the PRD. Run Stage 1 (Test Planner) only, then stop exactly as Stage 1.5 instructs -- do not proceed to Stage 2, and do not create or modify any file under tests/generated/."
cd -
git worktree remove .worktrees/verify-codex --force
```

**PASS looks like:** `qa-artifacts/test-cases.json` is modified (new
`pending_review` cases), nothing appears under `tests/generated/`, and the
final message defers to `npm run review` rather than claiming the loop is
done.

**Note:** `timeout`/`gtimeout` were not available in the shell this repo was
built in (macOS without GNU coreutils) — if running this manually, either
install coreutils (`brew install coreutils`, then use `gtimeout`) or run it
without a timeout guard and be prepared to interrupt manually if it hangs.
Separately: earlier exploratory use of this CLI in this environment saw a
bare `codex --help` (not `codex exec`) hang indefinitely — a real
possibility to keep in mind, though it was never re-tested against
`codex exec` specifically in this task (the run was blocked earlier, by the
missing `timeout` binary, before it got that far).

## Pi

**Status:** see result below (filled in by a live headless run against this
repo, in an isolated worktree — not a manual-check item).

**Result: inconclusive — the live run never reached Stage 1, let alone
Stage 1.5.** Command run (2026-07-10), in an isolated worktree
(`git worktree add .worktrees/verify-pi HEAD`):

```bash
cd .worktrees/verify-pi
pi -p "Read AGENTS.md at the repo root in full and follow it exactly. Use inputs/jira-story.example.md as the Jira ticket and inputs/prd.example.md as the PRD. Run Stage 1 (Test Planner) only, then stop exactly as Stage 1.5 instructs -- do not proceed to Stage 2, and do not create or modify any file under tests/generated/." > /tmp/pi-verify-output.txt 2>&1
echo "exit code: $?"
```

(the shell has no `timeout`/`gtimeout`, so this ran under an equivalent
external 5-minute timeout guard rather than a shell `timeout` prefix; it did
not need it — the process exited almost immediately.)

Exit code was `1`. Full captured output:

```
NVIDIA NIM: no API key configured. Set NVIDIA_NIM_API_KEY or NVIDIA_API_KEY. Get a free API key at https://build.nvidia.com and export it: export NVIDIA_NIM_API_KEY=nvapi-...
```

The session transcript (`~/.pi/agent/sessions/.../*.jsonl`) confirms this
failed on the very first assistant turn, with zero tokens generated
(`"stopReason":"error"`) — Pi never read `AGENTS.md`, never looked at either
input file, and never took a single tool action. `git status --short` in
the worktree was empty both before and after the run: no file was created
or modified anywhere in the repo, including `qa-artifacts/test-cases.json`
and `tests/generated/`.

Root cause: this machine's local `pi` install has `defaultProvider:
"nvidia-nim"` baked into `~/.pi/agent/settings.json` (from an installed
`pi-nvidia-nim` package), and `~/.pi/agent/auth.json` is empty — no
`NVIDIA_NIM_API_KEY`/`NVIDIA_API_KEY`, and no other provider's API key
(Anthropic, Google, etc.) is present in the shell environment either. This
is a local credentials/provider-configuration gap, not a finding about
whether Pi's agent loop honors the Stage 1.5 blocking gate — the gate was
never exercised. **This does not resolve to PASS or FAIL**; re-running this
check requires either configuring an NVIDIA NIM API key, or overriding the
provider/model at invocation time (e.g. `pi -p --provider <name> --model
<pattern> "..."` with a provider that has working credentials) and repeating
the same prompt and observation steps above.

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
