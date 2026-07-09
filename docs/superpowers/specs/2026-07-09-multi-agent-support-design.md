# Multi-Agent Support for the qa-loop Skill — Design

**Goal:** Make the qa-loop instructions usable by coding agents other than Claude Code (Codex, Gemini CLI, OpenCode, Antigravity, Pi) without duplicating content across per-agent files, and without changing Claude Code's existing behavior.

## Background

`.claude/skills/qa-loop/SKILL.md` currently holds the entire stage-by-stage QA loop (Stage 1 Planner → Stage 1.5 Human Review Gate → Stage 2 Test Writer → Stage 2.5 Dry-run → Stage 3 Run → Stage 4 Report). It's Claude-Code-specific: YAML frontmatter (`name`, `description`) drives Claude Code's skill auto-discovery/triggering, and the file only lives under `.claude/skills/`, a path only Claude Code scans.

Everything else in the repo the instructions depend on — `scripts/*.ts`, `qa-artifacts/*.json`, `playwright.config.ts`, `tests/` — is plain Node/TypeScript/Playwright and already agent-agnostic. Only the instructions layer needs work.

Local environment check (2026-07-09): `codex` and `pi` are installed; `gemini`, `opencode`, `antigravity` are not.

## Researched conventions (verified against official docs, not memory)

| Agent | Default instructions file | Notes | Source |
|---|---|---|---|
| Codex | root `AGENTS.md` (or `.codex/AGENTS.md` for a more specific override) | Loads automatically, no frontmatter/skill-matching — just plain markdown, always in context | developers.openai.com/codex/learn/best-practices |
| OpenCode | root `AGENTS.md` | If both `AGENTS.md` and `CLAUDE.md` exist, only `AGENTS.md` is used (not merged) | opencode.ai/docs/rules |
| Pi | root `AGENTS.md` **and** `CLAUDE.md` (both loaded; `--no-context-files` disables both) | Confirmed via `pi --help` on this machine. Also has a native `--skill <path>` flag — possibly compatible with Claude's `SKILL.md` format directly, unconfirmed, not relied on in this design | `pi --help` |
| Gemini CLI | root `GEMINI.md` by default (hierarchical, like Claude's CLAUDE.md); filename configurable via `context.fileName` in settings.json | Does not read `AGENTS.md` out of the box | geminicli.com/docs/cli/gemini-md |
| Antigravity | `GEMINI.md` (higher priority) **and** `AGENTS.md` (lower-priority fallback), since v1.20.3 | If a rule appears in both, `GEMINI.md` wins | antigravitylab.net (Antigravity 2026 feature update) |
| Claude Code | `CLAUDE.md` (project memory) + `.claude/skills/*/SKILL.md` (auto-discovered, trigger-matched) | Unchanged by this design | existing repo behavior |

**Key implication:** Codex, OpenCode, and Pi already read a root `AGENTS.md` with zero new files. Only Gemini CLI/Antigravity need a `GEMINI.md`, and only Claude Code needs its existing `SKILL.md` adapted.

## Architecture: shared core + thin per-agent adapters

One canonical file carries the actual content; every agent-specific file is either nonexistent (already covered) or a one-line pointer.

```
AGENTS.md                              ← canonical: full Stage 1–4 + Notes content (moved from SKILL.md, frontmatter stripped)
GEMINI.md                              ← thin pointer: "read AGENTS.md, follow it exactly" (serves Gemini CLI + Antigravity)
.claude/skills/qa-loop/SKILL.md        ← frontmatter (unchanged, drives Claude Code's auto-discovery) + thin pointer body
docs/agent-verification-checklist.md   ← new: manual verification steps for gemini/opencode/antigravity (not installed here)
```

No new files needed for Codex, OpenCode, or Pi — they read root `AGENTS.md` natively already.

### Why not the alternatives

- **Fully separate content per agent:** rejected — every stage edit would need N synchronized copies; the current single-source-of-truth (`SKILL.md`) property is exactly what's worth keeping.
- **Single `AGENTS.md`, retire `SKILL.md` entirely:** rejected — would lose Claude Code's auto-discovery/trigger-matching (the frontmatter is load-bearing for *when* Claude Code pulls this content in; other agents don't have an equivalent "only when relevant" mechanism, they always load their context file, which is fine only because this repo's sole purpose is the QA loop).

## Content transform

- `AGENTS.md` = current `SKILL.md` body (Stage 1 through Stage 4 + Notes), copied verbatim, YAML frontmatter removed. No rewriting of instructional content — this is a relocation, not a rewrite.
- `SKILL.md` keeps its frontmatter unchanged (still what makes Claude Code discover/trigger it), body replaced with a short pointer: read `AGENTS.md` at the repo root in full, follow it exactly.
- `GEMINI.md`: same one-line pointer, no frontmatter (Gemini CLI/Antigravity have no trigger-matching concept — whatever file they're configured to read, they always load in full).

## Verification strategy

The loop's trustworthiness rests on agents actually honoring the blocking gates (Stage 1.5: stop after planning, wait for `npm run review`; Stage 2.5: dry-run each spec in isolation before batching). That's a behavioral property, not something a docs change alone guarantees — it has to be observed.

- **Codex and Pi (installed):** live-test headlessly against a real story. Both support non-interactive/print modes (`codex exec "<prompt>"`, `pi -p "<prompt>"`), so this is a real, verifiable check, not a docs-only claim. Run each through at least Stage 1 → Stage 1.5, confirm it stops and does not write specs before an explicit "continue" instruction.
- **Gemini CLI, OpenCode, Antigravity (not installed):** cannot be live-tested here. Document a manual verification checklist (`docs/agent-verification-checklist.md`) instead of a bare "should work" claim — one section per agent, each with the literal prompt/command to run and an explicit pass/fail description (e.g. "PASS: agent prints the test-plan summary and stops; does not run `npm run review` itself or write any `.spec.ts` files"). This is a documented, checkable claim a future adopter can run in ~10 minutes, not a silent assumption.

## Testing

- `npm run typecheck`/`npm run lint`/`npm run verify` are unaffected — this task touches no `.ts` source, only markdown.
- Manual check: `grep` the repo for any remaining reference implying `SKILL.md` is the only/complete instructions source (README, docs) and update pointers to mention `AGENTS.md` as the canonical file, `SKILL.md` as Claude Code's adapter into it.
- Live-run verification (Codex, Pi) as described above — this is the actual test for this change, since there's no automated test harness for "does an LLM agent honor a stop instruction."

## Out of scope

- Making Gemini CLI/OpenCode/Antigravity actually work is not guaranteed by this change — only made checkable. If the manual verification checklist turns up a real behavioral gap (e.g. an agent that ignores stop instructions and barrels through), that's a follow-up, not something this design can fix in advance without the tool installed.
- No changes to `scripts/*.ts`, `qa-artifacts/*`, `playwright.config.ts`, or any test file — none of them are agent-specific.
