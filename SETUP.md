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

## Step 4 — Set up your secrets file (`.env`)

This tool needs two kinds of login credentials to work:
1. A login for the actual app it's going to test (a CMS admin panel).
2. *(Optional)* Access to your organization's Jira, so it can pull ticket
   details automatically instead of you copy-pasting them.

These are **secrets** — they should never be shared, emailed, or committed to
git. That's exactly what a file named `.env` is for: it lives only on your
own computer, git is already configured to ignore it, and every tool in this
project reads credentials from it automatically.

**Create the file:**

```bash
touch .env
```

Then open `.env` in any text editor and paste in the following, filling in
the blanks (explained one by one below):

```
APP_QA_USERNAME=
APP_QA_PASSWORD=

JIRA_BASE_URL=https://your-org.atlassian.net
JIRA_EMAIL=
JIRA_API_TOKEN=
```

> The easiest way to create this file is `npm run init`, which asks these
> questions interactively and writes both `.env` and `qa.config.json` for you.
> The manual steps below are the fallback if you'd rather edit by hand.

- **`APP_QA_USERNAME` / `APP_QA_PASSWORD`** — a real login for the app you're
  testing (ideally a dedicated test/QA account, not your personal one). Ask
  your team lead if you don't have one. (The older names `CMS_QA_USERNAME` /
  `CMS_QA_PASSWORD` still work too, for backward compatibility.)
- **`JIRA_BASE_URL`** — your company's Jira web address (replace
  `your-org` with your actual organization's name — check the URL you use to
  browse Jira in your own browser).
- **`JIRA_EMAIL`** — the email you personally log into Jira with.
- **`JIRA_API_TOKEN`** — *not* your Jira password. This is a special access
  code, generated separately:
  1. Go to **https://id.atlassian.com/manage-profile/security/api-tokens**
     (log in with the same account as `JIRA_EMAIL` above).
  2. Click **"Create API token"**.
  3. Give it any label you like (e.g. `qa-agentic-loop`).
  4. Copy the code shown — it's only ever shown once, so copy it immediately.
  5. Paste it as the value of `JIRA_API_TOKEN` above.

The Jira section is optional — if you skip it, you can still paste ticket
text in manually instead of fetching it automatically. Everything else
requires the CMS login to be filled in.

---

## Step 5 — Point this tool at the app you're testing

This tool doesn't test itself — it tests a *separate* web application (e.g.
your team's CMS). That application needs to be:

1. **Running** on your computer, the normal way your team already starts it
   (usually something like `npm run dev` or `npm start` inside *that*
   project's own folder — ask your team if unsure).
2. **Reachable at a URL** — by default, this tool assumes
   `http://localhost:3000`. If your app runs somewhere else, tell this tool
   by setting an extra line before any test command, e.g.:
   ```bash
   QA_BASE_URL=http://localhost:5000 npm test
   ```

---

## Step 6 — Check that everything actually works

Run this to confirm the project itself is set up correctly (this doesn't
need the other app running yet — it just checks the tool's own code):

```bash
npm run verify
```

You should see no errors (a couple of harmless warnings are fine). If this
fails, something in Steps 1–3 didn't complete — see
[Troubleshooting](#troubleshooting) below.

Once your app (Step 5) is running, you can do a full first run — this
example pulls a real ticket from Jira and studies your app's code together
in one go (replace `CAR-12345` with a real ticket key from your team, and the
folder path with wherever your app's code actually lives):

```bash
npm run fetch:jira -- CAR-12345
npm run qa:plan -- CAR-12345 ../your-app-folder
```

This will take a couple of minutes and end by telling you to run
`npm run review -- --story CAR-12345` — that's your cue that it worked.

---

## What to do after setup

Day-to-day usage — reviewing a proposed test plan, running tests, reading
reports — is covered in the main **[README.md](README.md)**, which assumes
you've already completed this setup guide. That's the file to come back to
once you're up and running.

---

## Troubleshooting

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
