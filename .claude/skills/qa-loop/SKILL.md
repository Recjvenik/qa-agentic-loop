---
name: qa-loop
description: >
  Use this skill when the user asks to generate and run end-to-end tests for a
  frontend feature/story, verify a PR before it goes to QA, or asks things like
  "test this ticket", "run qa-loop for JIRA-XXXX", "generate e2e tests from this
  PRD", or "check this is ready for QA". Drives a local, agentic testing loop:
  plan tests from ticket+PRD+code -> engineer reviews and approves the plan ->
  write Playwright specs, dry-running each one in isolation as it's written ->
  run the full suite locally -> produce a severity-triaged report. Everything
  runs on disk in this repo; no external test-cloud dependency.
---

# QA Loop Skill

The full stage-by-stage instructions for this loop live in
[`AGENTS.md`](../../../AGENTS.md) at the repo root — that file is the
canonical, shared source read directly by Codex, OpenCode, and Pi too, and
via a thin pointer by Gemini CLI/Antigravity (`GEMINI.md`). Read `AGENTS.md`
in full and follow it exactly; this file exists only so Claude Code can
auto-discover and trigger on it (via the frontmatter above) — it is not a
shorter or alternate version of the instructions.
