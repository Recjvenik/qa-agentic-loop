#!/usr/bin/env bash
# scripts/qa-plan.sh
#
# Runs Stage 1 (Test Planner) of the qa-loop skill non-interactively, so a
# story's test plan can be generated from a single command instead of a chat
# turn. Stops after Stage 1 -- Stage 1.5 (human review) still requires a
# person, by design; this script never approves anything itself.
#
# Which agent runs it is not baked in: QA_AGENT_CMD holds the command that
# takes a prompt as its final argument and runs it headlessly. It defaults to
# Claude Code, but any agent CLI with file read/write + shell access can drive
# the same skill file -- see AGENTS.md.
#
# Usage:
#   npm run qa:plan -- CAR-17312 ../academia-frontend-cms
#   bash scripts/qa-plan.sh CAR-17312 ../academia-frontend-cms
#
#   # with a different agent -- Antigravity (agy), verified against v1.0.14.
#   # Note --print-timeout: the 5m default is too short for Stage 1, and
#   # --add-dir is required because the app under test sits outside this repo.
#   QA_AGENT_CMD="agy -p --dangerously-skip-permissions --print-timeout 30m --add-dir ../my-app" \
#     npm run qa:plan -- CAR-17312 ../my-app

set -euo pipefail

STORY="${1:?Usage: npm run qa:plan -- <STORY-KEY> <path-to-app>}"
APP_PATH="${2:?Usage: npm run qa:plan -- <STORY-KEY> <path-to-app>}"

PROMPT="Run qa-loop Stage 1 (Test Planner) ONLY for ${STORY} against the app in ${APP_PATH}. \
If inputs/${STORY}/${STORY}.md (or .pdf) doesn't exist yet, fetch the ticket live first (npm run fetch:jira -- ${STORY}, \
if JIRA_* env vars are configured) rather than asking -- this is a non-interactive run, so proceed with \
whatever is available and note anything missing in the summary instead of blocking. \
Read the ticket and any PRD/Postman/test-data in inputs/${STORY}/ ONLY -- do not read other stories' \
folders under inputs/, they belong to different tickets. Also read the actual source code the story \
touches. Write qa-artifacts/${STORY}/test-plan.json conforming to qa-artifacts/test-cases.schema.json, \
following .claude/skills/qa-loop/SKILL.md's Stage 1 instructions exactly -- read that file first if you \
have not already (including its 'Before Stage 1' tricky-field check). \
Print the summary table of cases (id/title/priority) as your final output. \
Do NOT proceed to Stage 1.5, Stage 2, or any later stage under any circumstances -- stop immediately after \
Stage 1, even if the plan looks small enough to keep going. Do not run 'npm run review' or mark any case approved."

# Build the agent command. QA_AGENT_CMD is split on whitespace on purpose --
# it's a command line, not a single argument -- so quoted multi-word flags in
# it won't survive; put those in a wrapper script if you need them. The
# default keeps Claude Code's --allowedTools, which is harness-specific and
# has no portable equivalent.
if [ -n "${QA_AGENT_CMD:-}" ]; then
  read -r -a AGENT_CMD <<< "${QA_AGENT_CMD}"
else
  AGENT_CMD=(claude -p --allowedTools "Read Write Edit Bash Grep Glob")
fi

if ! command -v "${AGENT_CMD[0]}" >/dev/null 2>&1; then
  echo "Agent command '${AGENT_CMD[0]}' not found on PATH." >&2
  echo "Install it, or point QA_AGENT_CMD at the agent CLI you use -- see AGENTS.md." >&2
  exit 1
fi

echo "Running Stage 1 for ${STORY} via '${AGENT_CMD[0]}' (non-interactive, this may take a minute or two)..."
"${AGENT_CMD[@]}" "${PROMPT}"

echo ""
echo "Done. Review with: npm run review -- --story ${STORY}"
