# Agent instructions

This repo is driven by a coding agent. The full instructions live in
**[`.claude/skills/qa-loop/SKILL.md`](.claude/skills/qa-loop/SKILL.md)** —
read that file before doing any QA work here, and follow its stages exactly.

Despite the `.claude/` path (Claude Code discovers skills there automatically),
that file is plain Markdown with no vendor-specific syntax. Any agent with file
read/write and shell access can follow it.

## Invoking it

**Claude Code** loads the skill automatically from its frontmatter — just ask:

```
run qa-loop for CAR-12345 against the app in ../my-app
```

**Any other agent CLI** won't auto-discover it, so name the file explicitly:

```
Read .claude/skills/qa-loop/SKILL.md and follow it for CAR-12345
against the app in ../my-app
```

For the non-interactive Stage 1 script, point `QA_AGENT_CMD` at your CLI's
headless mode — the command that takes a prompt as its final argument and exits.
It defaults to Claude Code when unset.

### Antigravity (`agy`)

Verified against `agy` v1.0.14. **The binary is `agy`, not `antigravity`** — on
Linux `antigravity` is the IDE launcher (a VS Code fork) and will open a GUI
rather than run an agent.

```bash
QA_AGENT_CMD="agy -p --dangerously-skip-permissions --print-timeout 30m --add-dir ../cnext-frontend-cms" \
  npm run qa:plan -- CAR-12345 ../cnext-frontend-cms
```

Why each flag:

- `-p` (`--print`) — run one prompt non-interactively and exit.
- `--dangerously-skip-permissions` — auto-approve tool calls. Without it an
  unattended run blocks on an approval prompt that never renders.
- `--print-timeout 30m` — **the default is 5m, which is too short.** Stage 1
  reads a ticket, a PRD and the app's source before writing a plan.
- `--add-dir <app path>` — the app under test lives *outside* this repo
  (`app.path` in `qa.config.json`), so it must be added to the workspace or the
  agent cannot read the source Stage 1 depends on.
- `--model <name> --effort low|medium` — optional. Some models reject `--model`
  without `--effort`; run `agy models` to list them.

Two known rough edges, both reproduced locally:

- **Piped output is silently dropped.** `agy -p` can exit 0 with nothing on
  stdout when stdout isn't a TTY (upstream issues
  [#76](https://github.com/google-antigravity/antigravity-cli/issues/76),
  [#318](https://github.com/google-antigravity/antigravity-cli/issues/318)).
  Run `npm run qa:plan` from a real terminal, or wrap it:
  `script -qec "npm run qa:plan -- CAR-12345 ../my-app" /dev/null`.
- **`invalid project ID`** in `~/.gemini/antigravity-cli/log/cli-*.log` means the
  CLI has a stale Google Cloud project bound to it. Retry with `--project <id>`
  or `--new-project`. This is an `agy` account/setup issue, not a repo issue —
  confirm `agy -p "say OK"` works standalone before blaming the loop.

## Rules that are not negotiable

These are safety properties of the loop, not style preferences. An agent that
breaks one produces a `READY FOR QA` verdict that hasn't been earned, which is
worse than producing nothing:

1. **Never self-approve a test plan.** Stage 1.5 is a human review gate. Stop
   after Stage 1 and wait for a person to run `npm run review`. Do not set
   `reviewStatus: "approved"` yourself under any circumstances.
2. **Never write a spec for a case that isn't `approved`.**
3. **Stay inside one story's folders** — `inputs/<storyId>/`,
   `qa-artifacts/<storyId>/`, `tests/generated/<storyId>/`. Other stories'
   folders belong to different tickets; reading them leaks context and
   corrupts the plan.
4. **Never weaken a test to make it pass.** A failing test that reflects real
   broken behavior is the product working correctly.
5. **Never print or commit resolved secrets.** Credentials are read from `.env`
   at test-authoring time and referenced by env-var name only.

## What needs no agent at all

Only three stages need an LLM: writing the test plan (Stage 1), writing the
Playwright specs (Stage 2), and triaging failures (Stage 4). Everything else is
deterministic TypeScript and runs with no AI involved:

```bash
npm run doctor                                 # environment health check
npm run fetch:jira -- CAR-12345                # plain Jira REST, no AI
npm run review -- --story CAR-12345            # human approves the plan
npm test -- --story CAR-12345                  # run the suite
npm run report:generate -- --story CAR-12345   # build the report
```

A teammate who only needs to *run* an existing suite needs no agent, no API
key, and no subscription — just `npm install`, `npm run install:browsers`, a
configured `qa.config.json` + `.env`, and `npm test`.

> Note: `tests/generated/*` is gitignored, so specs don't ship with the repo by
> default and each environment regenerates its own. If you want teammates to run
> a suite without generating it first, un-ignore the specs in your fork and
> commit them — see [`.gitignore`](.gitignore).

## Model portability caveat

`SKILL.md` is long and prescriptive, with hard stage gates and severity rules
that block a `READY FOR QA` verdict. Instruction chains like that are where
models differ most — a model that drifts past a gate or self-approves a plan
silently breaks the guarantee the whole design rests on. Before relying on a
new agent or model here, run it against one real ticket and diff its test plan
against a known-good one.
