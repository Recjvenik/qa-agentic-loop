# Setting Up This Project — Step by Step

This guide walks you through getting this tool running on your own computer,
from nothing installed to your first test run. Follow the steps in order —
each one explains **what** you're doing and **why**, not just the command to
type.

If you get stuck at any point, jump to the [Troubleshooting](#troubleshooting)
section near the bottom — it covers the most common hiccups.

---

## What is this, in one paragraph

This tool reads a ticket from Jira (or a pasted description), looks at your
app's real code, and automatically writes and runs browser tests for it —
so bugs get caught before a human tester ever looks at the feature. The
test-writing and test-running itself all happens on your own computer, with
no external test-cloud platform involved — the only outside services it
talks to are your own organization's Jira (to fetch a ticket, if you use
that feature) and Claude/Anthropic's API (the AI doing the reading and
writing, via Claude Code).

---

## Before you start: what you need installed

You only need to check these two things once. If you've done web development
before, you almost certainly already have them.

### 1. Node.js and npm

These let your computer run JavaScript/TypeScript code and install the
libraries this project depends on. To check if you already have them, open a
terminal (on Windows: search for "Terminal" or "Command Prompt"; on Mac:
search for "Terminal"; on Linux: whatever terminal app you normally use) and
type:

```bash
node --version
npm --version
```

If you see version numbers (e.g. `v20.11.0` and `10.2.4`), you're set — skip
to the next section. If you see "command not found," install Node.js from
**https://nodejs.org** (choose the "LTS" version) — installing Node.js
automatically installs npm too.

### 2. Git

Git is what lets you download ("clone") this project's code and, later,
share your changes with your team. Check with:

```bash
git --version
```

If it's missing, install it from **https://git-scm.com/downloads**.

---

## Step 1 — Get the code onto your computer

Ask whoever shared this project with you for the repository's URL (it'll
look something like `https://github.com/your-org/qa-agentic-loop.git`), then
run:

```bash
git clone <the-repository-url>
cd qa-agentic-loop
```

The second line moves your terminal *into* the project folder — every
command below assumes you're standing inside it.

---

## Step 2 — Install the project's dependencies

This project relies on other pieces of software (a testing framework, some
helper libraries) that aren't included directly in the code you just
downloaded — instead, there's a shopping list of what's needed
(`package.json`), and this command reads that list and downloads everything:

```bash
npm install
```

This can take a minute or two the first time. When it's done, you'll see a
new `node_modules` folder appear — that's normal, it's just where all the
downloaded pieces live, and you never need to open it.

---

## Step 3 — Install the browser this tool controls

This tool runs tests inside a real, actual web browser (Chromium, the engine
behind Google Chrome) that it opens and controls automatically. That browser
needs to be downloaded once:

```bash
npm run install:browsers
```

---

## Step 4 — Configure it

Two files tell this tool about the app you're testing — you write both by
hand, there's no wizard.

- **`qa.config.json`** — where the app you're testing lives, its dev-server
  URL, and (optionally) its login form details. Local to your machine; git
  ignores it.
- **`.env`** — your secret credentials (app login, and optionally Jira). Also
  gitignored — these never get committed or shared.

### Getting a Jira API token (only if you're using Jira)

`JIRA_API_TOKEN` is **not** your Jira password — it's a separate access code:

1. Go to **https://id.atlassian.com/manage-profile/security/api-tokens**
   (log in with the account you use for Jira).
2. Click **"Create API token"**, give it any label (e.g. `qa-agentic-loop`).
3. Copy the code immediately — it's only shown once — and paste it into
   `.env` as `JIRA_API_TOKEN` (see step 2 below).

> Prefer a read-only token if your org offers scoped tokens — this only ever
> needs read access to fetch a ticket. If you don't use Jira, you can skip
> this and paste ticket text into a file manually instead (see
> [Testing one specific Jira story](#testing-one-specific-jira-story-end-to-end)
> below).

### Writing the config files

1. Copy the example config and edit it:

   ```bash
   cp qa.config.example.json qa.config.json
   ```

   ```json
   {
     "$schema": "./qa.config.schema.json",
     "app": {
       "name": "cnext-frontend-cms",
       "path": "../cnext-frontend-cms",
       "baseURL": "https://www.careers360.de"
     },
     "auth": {
       "enabled": true,
       "loginPath": "/cms/login",
       "usernameEnv": "CMS_QA_USERNAME",
       "passwordEnv": "CMS_QA_PASSWORD"
     },
     "jira": {
       "enabled": false
     }
   }
   ```

   - `app.path` — where the app's source code lives, relative to this repo.
   - `app.baseURL` — the URL its dev server (or a live environment) responds on.
   - `auth` — set `enabled: false` and delete the other `auth` fields if the
     app doesn't need a login.

2. Create a `.env` file (gitignored — never commit this) with your
   credentials:

   ```
   CMS_QA_USERNAME=your-username
   CMS_QA_PASSWORD=your-password
   JIRA_BASE_URL=
   JIRA_EMAIL=
   JIRA_API_TOKEN=
   ```

   (The old `APP_QA_USERNAME` / `APP_QA_PASSWORD` names also work — use
   whichever names you pointed `auth.usernameEnv` / `auth.passwordEnv` at.)
   Leave the `JIRA_*` lines blank if you're not using Jira.

3. Check it all wired up correctly:

   ```bash
   npm run doctor
   ```

   Prints a green/red checklist of the most common setup problems.

A one-off `QA_BASE_URL=http://localhost:5000 npm test -- --story CAR-12345`
overrides the configured URL for a single run without touching the file.

---

## Testing one specific Jira story, end to end

Once setup is done, here's the full flow for taking a single ticket from
"just a Jira key" to a triaged test report. Swap `CAR-12345` for your
ticket's key and the app path for wherever your app lives.

1. **Make sure Jira credentials are filled in `.env`** — `JIRA_BASE_URL`,
   `JIRA_EMAIL`, `JIRA_API_TOKEN` (see [above](#getting-a-jira-api-token-only-if-youre-using-jira)
   if you need to generate a token). This is required for step 2 even if
   `jira.enabled` is `false` in `qa.config.json` — that flag doesn't gate
   this fetch script, it's only read elsewhere.

2. **Fetch the ticket:**

   ```bash
   npm run fetch:jira -- CAR-12345
   ```

   This writes it to `inputs/CAR-12345/CAR-12345.md`. If you have a PRD,
   Postman collection, or `test-data.json` for this story, drop them into
   that same `inputs/CAR-12345/` folder now — Stage 1 only reads that folder
   for this ticket. (No Jira access? Skip this step and write/paste the
   ticket text into that file yourself.)

3. **Start the app you're testing** (its own dev server, at the URL in
   `qa.config.json`).

4. **Run the loop:**

   ```bash
   claude "run qa-loop for CAR-12345 against the app in ../cnext-frontend-cms"
   ```

   It writes a test plan and stops for your review. (Using a different agent
   CLI? See [AGENTS.md](../AGENTS.md) — the instructions are plain Markdown
   and work with any agent, it just needs the file named explicitly.)

5. **Review and approve the plan:**

   ```bash
   npm run review -- --story CAR-12345
   ```

6. **Run the tests:**

   ```bash
   npm test -- --story CAR-12345
   ```

7. **Generate and open the report:**

   ```bash
   npm run report:generate -- --story CAR-12345
   npm run report:open -- --story CAR-12345
   ```

---

## Step 5 — Start the app you're testing, then check everything

This tool doesn't test itself — it tests a *separate* web application. Start
that app's dev server the normal way your team runs it (usually `npm run dev`
or `npm start` inside *that* project's folder — ask your team if unsure), at
the URL you set in `qa.config.json`.

Then confirm everything is wired up:

```bash
npm run doctor    # re-checks: browsers installed, app reachable, creds present, ...
```

A green checklist means you're ready. (You can also run `npm run verify` to
check the tool's own code typechecks and lints — this doesn't need the target
app running.)

Now do your first real run — replace `CAR-12345` with a real ticket key and
the path with wherever your app lives:

```bash
claude "run qa-loop for CAR-12345 against the app in ../your-app-folder"
```

It'll generate a test plan and then stop and ask you to review it with
`npm run review -- --story CAR-12345` — that's your cue that it worked. From
there, day-to-day usage is in the [README](../README.md).

> **Don't have Claude Code?** The loop's instructions are plain Markdown, so
> other agent CLIs can drive it — see [AGENTS.md](../AGENTS.md). And if you
> only need to *run* an already-generated suite, you need no agent at all:
> `npm test -- --story CAR-12345` is plain Playwright.

### One thing worth knowing up front: everything is per-story

Each ticket gets its own folder at every step, named after the ticket key:

```
inputs/CAR-12345/         ← the ticket, its PRD, any test data you add
qa-artifacts/CAR-12345/   ← the test plan, then the results, summary, and report
tests/generated/CAR-12345/ ← the browser tests written for it
```

That's why almost every command below takes `--story CAR-12345`: it tells the
tool which ticket you mean, and keeps one ticket's work from getting tangled up
with the last one's. The commands you'll actually use are:

```bash
npm run review -- --story CAR-12345            # approve the proposed test plan
npm test -- --story CAR-12345                  # run just this ticket's tests
npm run report:generate -- --story CAR-12345   # build its report
npm run report:open -- --story CAR-12345       # open that report in a browser
```

Leaving `--story` off `npm test` is legal and runs *every* ticket's tests — that
full pass is useful before a release, but it's slow and not what you want while
working on one ticket. (`npm run report:generate` requires `--story`, or `--all`
to build one report per ticket; there's no combined report.)

---

## What to do after setup

Day-to-day usage — reviewing a proposed test plan, running tests, reading
reports — is covered in the main **[README.md](../README.md)**, which assumes
you've already completed this setup guide. That's the file to come back to
once you're up and running.

---

## Troubleshooting

> **First thing to try:** run `npm run doctor`. It checks the most common
> setup problems (browsers not installed, app not reachable, credentials
> missing, wrong URL) and tells you exactly which one is wrong.

**`command not found: node` / `npm` after installing Node.js**
Close and reopen your terminal window completely (installers often need a
fresh terminal to pick up the change), then try `node --version` again.

**`npm install` fails partway through**
Usually a flaky network connection — just run `npm install` again. If it
keeps failing with the same error, copy the error text and ask your team.

**`npm run install:browsers` seems to hang**
It's downloading a real browser (can be 100+ MB) — this is normal on a slow
connection and can take a few minutes. Let it finish.

**Tests fail immediately saying something like "401" or "credentials
rejected"**
Double-check `.env` — either `APP_QA_USERNAME`/`APP_QA_PASSWORD` are wrong,
or (for Jira commands) `JIRA_EMAIL`/`JIRA_API_TOKEN` are wrong or the token
has expired. Regenerate the Jira token if unsure (Step 4).

**A test can't reach the app at all / times out immediately**
The app you're testing (Step 5) probably isn't running, or is running on a
different URL/port than `http://localhost:3000`. Start it, or set
`QA_BASE_URL` to match wherever it actually is.

**`--story <storyId> is required` when running a report**
Reports are built per ticket, so `npm run report:generate` needs to know which
one: `npm run report:generate -- --story CAR-12345`. The error message lists the
tickets it already knows about. Use `--all` if you genuinely want one report per
ticket.

**`QA_STORY="CAR-12345" has no generated specs at tests/generated/CAR-12345/`**
No tests have been written for that ticket yet (or the key is misspelled — it's
case-sensitive, and it has to match the folder name exactly). Run the loop for
it first; `npm run review -- --list` shows every ticket the tool knows about.

**I upgraded and my old files are in the wrong place**
Older versions kept everything in flat files (`inputs/CAR-12345.md`,
`qa-artifacts/CAR-12345-test-plan.json`) instead of per-ticket folders. There's a
one-time script to move them:
`npx tsx scripts/migrate-to-story-folders.ts --dry-run` shows what it would move
without touching anything; drop `--dry-run` to actually do it. See the README's
"Migrating an existing flat checkout" section.

**I don't know what a "terminal," "clone," or "environment variable" means**
- A **terminal** is a text-based window where you type commands instead of
  clicking buttons — every step above happens there.
- **Cloning** just means downloading a copy of the project's code (and,
  unlike a plain zip download, keeping it connected to git so updates are
  easy later).
- An **environment variable** (like `QA_BASE_URL=... npm test`) is a
  temporary setting you attach to a single command, without changing any
  file — it only affects that one command, that one time.

Still stuck? Ask whoever gave you access to this project — screenshot the
exact error message, it makes it much faster to help you.
