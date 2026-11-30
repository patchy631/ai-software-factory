# AI Software Factory on Claude Code

A working AI software factory you can run on your laptop and copy into your
own codebase. Tickets go in one end. Specs, parallel builds, independent
inspection, an approval gate and a merge queue happen in between. Tested code
lands on `main` at the other end, and a person only looks at the tickets the
line can't settle on its own.

It's built from plain Claude Code parts: subagents, a skill, two hooks, git
worktrees and a small CLI. There's no framework or hosted service. Every
piece is a file in this repo that you can read in a few minutes.

To give the factory something real to work on, the repo also ships a small
app called Paper Tracker, a research inbox for AI papers, plus a backlog of
tickets for it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/app-dark.png">
  <img alt="Paper Tracker: a sidebar with library views, tag counts and reading progress next to a list of AI papers with tag chips and status menus" src="docs/images/app-light.png">
</picture>

## Contents

- [What you'll learn](#what-youll-learn)
- [Why a factory](#why-a-factory)
- [How the line works](#how-the-line-works)
- [Where the quality comes from](#where-the-quality-comes-from)
- [Get started](#get-started)
- [Running the factory](#running-the-factory)
- [The workpiece: Paper Tracker](#the-workpiece-paper-tracker)
- [Bring the factory to your own codebase](#bring-the-factory-to-your-own-codebase)
- [Settings you can change](#settings-you-can-change)
- [Cost, limits and known issues](#cost-limits-and-known-issues)
- [Repo map](#repo-map)

## What you'll learn

This is a teaching repo. Working through it shows you how to:

- split software delivery into stations, each run by an agent with one job and only the tools it needs
- run several tickets at once without agents stepping on each other, using git worktrees
- keep the agent that builds a change from grading it, and make the grader collect its own evidence
- write hard rules that decide which changes a person must see, so you review the risky few instead of every diff
- merge parallel work safely, one branch at a time, with tests run on the merged result
- get a codebase ready for agents: one-command checks, offline tests, a screenshot command and a `CLAUDE.md` they can follow
- improve the factory itself when it gets something wrong

## Why a factory

With one agent in one chat, you are the bottleneck. You write the task,
watch the agent, read every diff, run the tests and decide what merges. That
works for one or two changes at a time and stops there.

A factory moves that checking into the line:

- **Small jobs.** A spec writer, a builder, an evaluator and an approver each do one thing. A narrow prompt with narrow tools fails less often and fails in ways you can see.
- **Isolation.** Each builder gets its own git worktree and branch, so three tickets can build at the same time on one machine.
- **Independent inspection.** The evaluator never saw the build. It reruns the tests, takes a screenshot of the app and checks every acceptance criterion against evidence it collected itself.
- **Hard stop rules.** Code, not an agent's judgment, decides that a change touching a protected path, deleting a file or dropping a column goes to a person.
- **A merge queue.** Approved branches merge one at a time, and the checks run again on the merged result before anything is committed.
- **A ledger.** Every ticket's history (specs, builds, verdicts, decisions, merges) is written to files under `factory/`, so you can see what happened and how well the line is doing.

## How the line works

```mermaid
flowchart LR
  T([Ticket: ready]) --> S[Spec<br/>spec-writer]
  S --> B[Build<br/>builder in its own worktree]
  B --> I[Inspect<br/>evaluator]
  I -- "FAIL, rounds left" --> B
  I -- PASS --> A[Approve<br/>approver]
  A -- MERGE --> Q[Merge queue<br/>one branch at a time]
  Q -- conflict --> B
  Q --> M([Merged to main])
  A -- ESCALATE --> H([Needs human])
  I -- "FAIL, out of rounds" --> H
  H -- "/factory approve" --> Q
```

The `/factory` skill is the line supervisor. It runs in your main Claude Code
session, starts the stations as subagents, passes each one exactly what it
needs and records the result. It never writes product code. Spec, build,
inspect and approve run in parallel across tickets. Merging is the one step
that runs strictly one at a time.

| Station | Agent | Model | What it may change | What it hands on |
| --- | --- | --- | --- | --- |
| Spec | [`spec-writer`](.claude/agents/spec-writer.md) | opus | Only `factory/specs/<id>.md` | A spec with 3 to 6 acceptance criteria, each saying how it will be checked |
| Build | [`builder`](.claude/agents/builder.md) | sonnet | Its own worktree (`isolation: worktree`) | A commit on its branch and a fixed-format report |
| Inspect | [`evaluator`](.claude/agents/evaluator.md) | opus | Nothing (read-only) | A PASS or FAIL verdict as JSON, with evidence and numbered fixes |
| Approve | [`approver`](.claude/agents/approver.md) | opus | Nothing (read-only) | MERGE or ESCALATE, with a one-sentence reason |
| Merge | `npm run factory -- merge` | none | `main` | A merge commit, or exit code 3 (conflict) or 4 (checks fail) |
| Supervise | [`/factory` skill](.claude/skills/factory/SKILL.md) | your session | `factory/`, only through the CLI | The board and a one-line result per ticket |

### One ticket, start to finish

Here is what each station produces for ticket T-002, "Search papers by title
or author". The ticket is real. The outputs after it are shortened examples
that show the format each station uses.

**1. The ticket** is a Markdown file with frontmatter. You write it, run
`/factory add`, or label a GitHub issue.

```markdown
---
id: T-002
title: Search papers by title or author
status: ready
type: feature
priority: 2
depends_on: []
source: seed
---

## Request

Add a search box above the list that filters papers as you type, matching the
title or the authors, case-insensitive.
```

**2. The spec writer** reads the ticket, `CLAUDE.md` and the code it touches,
then writes `factory/specs/T-002.md` from a fixed template: goal, acceptance
criteria, out of scope, files likely to change, and "Needs human: yes/no".
Each criterion names its check:

```markdown
## Acceptance criteria
1. Typing "attention" in the search box leaves only papers whose title or authors contain it, ignoring case (check: e2e test)
2. The paper count in the header shows the number of matching papers (check: e2e test)
3. The search box sits above the list and has a visible label (check: screenshot)
```

If the ticket is ambiguous in a way that changes what gets built, the spec
writer says "Needs human: yes" and the ticket stops there.

**3. The builder** starts in a fresh worktree under `.claude/worktrees/`,
installs dependencies, makes the smallest change that meets every criterion,
adds the tests the spec asks for, runs `npm run check` and `npm run e2e`, and
commits. It ends with a report the supervisor can parse:

```
TICKET: T-002
WORKTREE: /path/to/repo/.claude/worktrees/agent-a1b2c3
BRANCH: worktree-agent-a1b2c3
CHANGED: public/js/views/list.js, public/js/state.js, public/css/components.css, e2e/search.spec.ts
TESTS: e2e/search.spec.ts (3 tests) | check: pass | e2e: pass
NOTES: none
```

**4. The evaluator** ignores that report. It reads the spec and the diff,
reruns both test commands in the builder's worktree, saves a screenshot to
`factory/evidence/T-002/after.png` and looks at it. A criterion only counts as
met if a test actually exercises it or the screenshot shows it.

```json
{
  "ticket": "T-002",
  "verdict": "FAIL",
  "checks": { "check": "pass", "e2e": "pass" },
  "criteria": [
    { "n": 1, "met": true, "evidence": "e2e/search.spec.ts types 'ATTENTION' and asserts 3 rows" },
    { "n": 2, "met": false, "evidence": "no test reads the header count after filtering" },
    { "n": 3, "met": true, "evidence": "after.png shows a labeled search box above the list" }
  ],
  "feedback": "1. Add an e2e assertion that the header paper count matches the filtered rows."
}
```

A FAIL sends the ticket back to a fresh builder, which merges the previous
branch and gets the feedback. After `maxRounds` builds (2 by default) the
ticket goes to a person instead of looping.

**5. The approver** runs `npm run factory -- escalation-check <branch>`. If
any hard rule fires, the answer is ESCALATE and the approver can't override
it. Otherwise it reads the diff and escalates only if the change does
something the spec didn't ask for, or touches stored data, security or
anything hard to undo. It's told not to escalate over style or taste.

**6. The merge queue** merges approved branches into `main` one at a time
with `--no-ff --no-commit`, runs `npm run check` on the result, and commits
only if it passes. If another ticket merged first and the branches conflict,
the ticket goes back for one more build on top of the new `main`.

Every step above is appended to `factory/runs/T-002.json`, so the full
history of a ticket is in one file.

## Where the quality comes from

No single check catches everything, so the line checks in layers. Each layer
is cheaper and earlier than the one after it.

| Layer | When it runs | What it catches | Where |
| --- | --- | --- | --- |
| Edit check | After every `Write` or `Edit` by any agent | Type errors in `.ts` files and syntax errors in `.js` files. Exit code 2 sends the error straight back to the agent that made the edit. | [`check-edit.sh`](.claude/hooks/check-edit.sh) |
| Stop cord | When a builder tries to finish | Uncommitted work, or `npm run check` failing. The hook blocks the builder up to 3 times, then lets it stop with a failing report so the line escalates instead of looping. | [`builder-gate.sh`](.claude/hooks/builder-gate.sh) |
| Inspection | After every build | Criteria without real evidence, broken layout, removed features, weakened tests, unrelated changes | [`evaluator.md`](.claude/agents/evaluator.md) |
| Hard rules | Before approval | Changes to `alwaysEscalate` paths, deleted files, diffs over `maxDiffLines`, edited migrations, new migrations containing `DROP`, `RENAME` or `DELETE` | `escalationCheck` in [`cli.ts`](scripts/factory/cli.ts) |
| Judgment | Before approval | Scope creep, data or security risk | [`approver.md`](.claude/agents/approver.md) |
| Merge queue | At merge | Two good branches that break each other | `merge` in [`cli.ts`](scripts/factory/cli.ts) |

Two more things matter as much as the agents:

- **`CLAUDE.md` is the rulebook.** Every agent reads it. It tells them where styles go, how to name test ids, how migrations work and what "done" means in this repo. When the line keeps making the same mistake, the fix is usually a sentence in `CLAUDE.md` or an agent file.
- **Tests are the contract.** The evaluator can only pass what it can check. A codebase with weak tests gets a factory that merges weak code.

### Agents decide, the CLI records

The factory has two halves. The agents make judgment calls: what the spec
says, how to build it, whether it passes. Everything that should behave the
same on every run lives in [`scripts/factory/cli.ts`](scripts/factory/cli.ts),
a dependency-free TypeScript script:

| Command | What it does |
| --- | --- |
| `preflight` | Checks the main checkout is on `main`, clean outside `factory/`, has dependencies installed and ignores `.claude/worktrees/` |
| `board` | Prints every ticket grouped by status |
| `next [n]` | Picks up to `n` ready tickets whose dependencies have merged, by priority |
| `show <id>` | Prints a ticket with its spec and run record |
| `set <id> <status> [note]` | Moves a ticket and logs the change |
| `add --title ... [--body ...]` | Files a new ticket with the next id |
| `log <id> <stage> [json]` | Appends an event to `factory/runs/<id>.json` |
| `escalation-check <branch>` | Applies the hard rules and prints `mustEscalate` with reasons |
| `merge <id> <branch>` | The merge queue: merge, run checks on the result, commit or abort |
| `commit-ledger [message]` | Commits changes under `factory/` |
| `report` | Yield numbers: merged, merged on the first build, sent to a human, minutes and cost per ticket |

Only the `/factory` skill writes to the ledger, and only through this CLI, so
parallel agents never fight over status files.

## Get started

### Requirements

- [Claude Code](https://code.claude.com/docs/en/overview), logged in with your Claude plan
- Node 22.18 or newer. The app and the factory CLI run TypeScript directly through Node's type stripping, which older versions don't have. Run `node -v` to check. If you get `ERR_UNKNOWN_FILE_EXTENSION ".ts"`, your Node is too old.
- git and `jq` (the hooks use `jq`)
- For the GitHub trigger only: [`gh`](https://cli.github.com/), logged in

### Install and check the starting point

```bash
git clone https://github.com/patchy631/ai-software-factory.git
cd ai-software-factory
npm ci
npx playwright install chromium   # or set PW_CHANNEL=chrome to use your installed Chrome
npm run check                     # type check + unit tests
npm run e2e                       # Playwright tests
```

The line needs a green starting point. If these fail on a clean clone, fix
that before running the factory, because every builder starts from this
state.

Look at the app if you like:

```bash
npm start     # http://localhost:3000
```

### Run the line

Open Claude Code in the repo:

```
claude
> /factory board      # see the tickets and their status
> /factory run 1      # spec, build, inspect, approve and merge one ticket
```

Start with one ticket and watch each station's output. When you're happy with
how it behaves, run several in parallel:

```
> /factory run 3      # up to maxParallel tickets at once
> /factory board      # what merged, and what is waiting for you
```

Then look at what the line left behind:

```bash
npm run factory -- report          # yield, rework and escalation numbers
npm run factory -- show T-002      # one ticket's spec and full run record
git log --oneline                  # merge commits from the queue
ls factory/evidence/T-002/         # the evaluator's screenshot
```

## Running the factory

| In Claude Code | What happens |
| --- | --- |
| `/factory run` | Runs up to `maxParallel` ready tickets through the whole line |
| `/factory run 2` | Same, with at most 2 tickets |
| `/factory run T-006` | Runs that one ticket |
| `/factory board` | Board plus report |
| `/factory approve T-006` | You reviewed an escalated ticket and accept it. It goes to the merge queue. |
| `/factory reject T-007 "use the system preference only, no toggle"` | Rejects the ticket and adds a line to [`factory/kaizen.md`](factory/kaizen.md) about what the factory should do differently |
| `/factory add "Export the list as CSV"` | Files a new ticket |

### Reviewing escalated tickets

A ticket marked `needs-human` comes with a reason in its run record, for
example `touches protected path package.json` or `failed inspection 2 times`.
Read the branch diff and the evidence screenshot, then `approve` or `reject`
it. Rejection reasons are worth writing carefully, because they become
improvements to the factory.

### Improving the factory (kaizen)

[`factory/kaizen.md`](factory/kaizen.md) is the backlog for the factory
itself, separate from the product backlog. Every rejection, repeated
evaluator failure or escalation that shouldn't have happened is a reason to
add a line. You fix those by editing an agent, the skill, a hook or
`factory/config.json`, then committing the change like any other code. For
example, if builders keep adding inline styles, add a rule to `builder.md`
and a line to `CLAUDE.md`.

### Triggering the factory from GitHub issues

With the repo on GitHub, start the listener on your machine:

```bash
scripts/factory/listen-issues.sh           # polls every 60 seconds
scripts/factory/listen-issues.sh --once    # one pass, then exit
```

Add the `factory` label to an issue. Within a minute the listener files it
as a ticket, runs `claude -p "/factory run <id>"` headless and comments the
result on the issue. It runs on your Claude plan, and only while your
machine is on.

## The workpiece: Paper Tracker

Paper Tracker is a personal inbox for AI papers. It has library views with
live counts, tag filters, a status menu with optimistic updates, a detail
page, an in-app PDF reader, light and dark themes, loading, empty and error
states, and a mobile drawer. It ships with 40 seed papers.

| | |
| --- | --- |
| Server | Node 22.18+, `node:http`, `node:sqlite`, no framework |
| Client | Plain HTML, CSS and ES modules in `public/`, no build step, no runtime dependencies |
| Data | SQLite, schema from numbered files in `migrations/` |
| LLM | `src/llm.ts`, an OpenRouter client with offline fixtures for tests |
| Tests | `node:test` unit tests in `test/`, Playwright specs in `e2e/` |

| Command | What it does |
| --- | --- |
| `npm start` | Runs the app on http://localhost:3000 and loads `.env` if present |
| `npm run check` | Type check and unit tests |
| `npm run e2e` | Playwright tests, offline |
| `npm run screenshot -- --out shot.png [--path '/#/paper/1706.03762'] [--width 390] [--theme dark]` | Renders the app to an image |
| `npm run factory -- <command>` | The factory CLI |

The app is small on purpose, but it's built the way a codebase needs to be
built before agents can work on it unattended. Look at these choices when
preparing your own repo:

- **One command per kind of check.** `npm run check` and `npm run e2e` are all a builder or evaluator needs to know.
- **Tests never touch the network.** LLM calls answer from saved fixtures in `test/fixtures/llm/`. The reader tests answer arXiv requests with `page.route`. A test that depends on the internet fails for reasons no builder can fix.
- **A screenshot command.** The evaluator looks at the app the way a person would, which catches broken layouts that tests miss.
- **Stable test hooks.** Every control has an accessible name and a `data-testid`.
- **Migrations that a rule can judge.** The schema only changes through new numbered SQL files. That lets a simple rule merge additive migrations automatically and send anything destructive to a person.
- **Written conventions.** [`CLAUDE.md`](CLAUDE.md) says where styles go, how views are built, and what every change needs. Agents follow what's written down.

## Bring the factory to your own codebase

### 1. Get the repo ready

The factory is only as good as the checks it runs. Before copying anything,
make sure your repo has:

- [ ] a **setup** command that installs dependencies in a fresh checkout (every worktree is one)
- [ ] a **check** command that type checks or lints and runs unit tests, in under a minute or so
- [ ] an **e2e** command for integration or browser tests, or plan to use `true`
- [ ] a **screenshot** command that renders the app to a file, or plan to use `true` if there's no UI
- [ ] tests that pass offline and give the same result every run
- [ ] a `CLAUDE.md` with your stack, commands, layout and conventions
- [ ] a clean, green default branch

If your tests are flaky, fix that first. A flaky test makes the evaluator
fail good work and makes the merge queue reject good merges.

### 2. Copy the kit

Copy these into your repository:

```
.claude/agents/            the four stations
.claude/skills/factory/    the line supervisor
.claude/skills/factory-init/
.claude/hooks/             check-edit.sh and builder-gate.sh
.claude/settings.json      merge its "permissions", "hooks" and "worktree" blocks into yours
factory/config.json
factory/kaizen.md
factory/tickets/  factory/specs/  factory/runs/  factory/evidence/   (empty, keep a .gitkeep)
scripts/factory/           cli.ts and listen-issues.sh
```

Add the CLI to your `package.json` scripts:

```json
"factory": "node --no-warnings=ExperimentalWarning scripts/factory/cli.ts"
```

The CLI needs Node 22.18+ even if your project isn't a Node project. Without
a `package.json`, call it as `node scripts/factory/cli.ts <command>` and
update the `npm run -s factory --` calls in the skill and agent files.

### 3. Run `/factory-init`

In Claude Code, run `/factory-init`. It finds your setup, check, e2e and
screenshot commands, runs each one to confirm it works, writes them to
`factory/config.json`, fills `alwaysEscalate`, adds `.claude/worktrees/` and
`.factory/` to `.gitignore`, asks you for a few starter tickets and runs
preflight.

### 4. Adjust for your stack

A few files assume a Node project. For Python, Go, Rust or anything else,
change them:

| File | What to change |
| --- | --- |
| `.claude/agents/builder.md` | The setup, check and e2e commands it runs |
| `.claude/agents/evaluator.md` | The check, e2e and screenshot commands it runs |
| `.claude/hooks/check-edit.sh` | Runs `tsc` and `node --check`. Swap in your fast per-file check, such as `ruff`, `mypy`, `go vet` or `cargo check`. Keep it fast because it runs after every edit. |
| `.claude/settings.json` | The `permissions.allow` list. Add your tools (`pytest`, `uv run`, `go test`, `cargo`) so builders don't stop for prompts. |
| `escalationCheck` in `cli.ts` | The `migrations/` path and the `DESTRUCTIVE_SQL` pattern, to match how your project changes its schema |

`builder-gate.sh` already reads the check command from `factory/config.json`.

### 5. Decide what a person must see

This is the most important decision when you adapt the factory. Put in
`alwaysEscalate` every path where a wrong merge is expensive: auth, billing,
infrastructure, CI config, dependency manifests, and the factory's own files
(`.claude/`, `factory/`, `scripts/factory/`) so the factory can't change its
own rules. Set `maxDiffLines` low enough that large changes get a human look.

Don't escalate everything. A factory that sends every ticket to you is just a
slower way to write code yourself.

### 6. Write tickets the line can finish

Good tickets are small, describe behavior a user can see, and say what done
looks like.

| Works well | Goes badly |
| --- | --- |
| "Add a search box above the list that filters papers by title or author as you type, case-insensitive." | "Improve search." |
| "Add tests for PATCH /api/papers/:id covering an unknown id (404), a non-JSON body (400) and a missing status (400)." | "Add more tests." |
| One feature per ticket, with `depends_on` for ordering | Five features in one ticket |

Keep design and taste work out of the factory. The evaluator judges against
the spec, so "make it look nicer" will pass anything.

### 7. Start small

Run `/factory run 1` on a small, well-specified ticket. Read every station's
output. Then raise the number. Use `npm run factory -- report` to track how
many tickets merge on the first build and how many need you. When those
numbers get worse, look at the kaizen backlog.

## Settings you can change

`factory/config.json`:

| Key | Default | What it controls |
| --- | --- | --- |
| `defaultBranch` | `main` | The branch tickets build from and merge into |
| `maxParallel` | `3` | Tickets per `/factory run` |
| `maxRounds` | `2` | Builds per ticket before it goes to a person |
| `commands.setup` | `npm ci ...` | Installs dependencies in a new worktree |
| `commands.check` | `npm run check` | Run by the stop cord and the merge queue |
| `commands.e2e` | `npm run e2e` | Run by builders and the evaluator |
| `commands.screenshot` | `npm run screenshot -- --out {out}` | Evaluator evidence. `{out}` is replaced with the file path. |
| `alwaysEscalate` | `.claude/`, `factory/`, `scripts/factory/`, `package.json`, `package-lock.json` | Path prefixes that always go to a person |
| `maxDiffLines` | `400` | Diffs larger than this go to a person |

The `model:` line at the top of each agent file picks its model. Builders use
sonnet because they do the most work. The spec writer, evaluator and
approver use opus because their mistakes cost the most.

`.claude/settings.json` sets `worktree.baseRef: "head"`, so new worktrees
branch from your local `main`. That's what lets later tickets in a run build
on top of earlier merges.

## Cost, limits and known issues

- **Usage.** Every station is a Claude Code session or subagent, and they all draw from the same plan and usage limits. Three tickets in parallel means at least twelve agent sessions, more when a ticket goes back for rework. Headless runs record an estimated cost in `factory/runs/<id>.claude.json`, which `report` shows.
- **Parallel e2e runs share a port.** The Playwright config starts the app on port 4173. If two builders or evaluators run `npm run e2e` at the same moment, the second one fails because the port is taken. In your own repo, read the port from an environment variable and give each worktree its own.
- **Your machine has to be on.** The factory and the GitHub listener run locally.
- **The evaluator checks against the spec.** A vague spec produces a vague check. Most bad merges trace back to a ticket or spec that didn't say what done meant.

## Repo map

| Path | What it is |
| --- | --- |
| `.claude/agents/` | The four stations: `spec-writer`, `builder`, `evaluator`, `approver` |
| `.claude/skills/factory/` | The line supervisor: `/factory run`, `board`, `approve`, `reject`, `add` |
| `.claude/skills/factory-init/` | Fits the kit to a new repository |
| `.claude/hooks/` | `check-edit.sh` checks every edit. `builder-gate.sh` stops a builder from finishing with failing checks. |
| `.claude/settings.json` | Permissions, hooks, and worktrees that branch from your current `HEAD` |
| `factory/tickets/` | The product backlog, one Markdown file per ticket |
| `factory/specs/` | Specs written by the spec station |
| `factory/runs/` | One JSON run record per ticket |
| `factory/evidence/` | Evaluator screenshots (git-ignored) |
| `factory/kaizen.md` | The backlog for improving the factory itself |
| `factory/config.json` | Commands, parallelism, rework limit, escalation rules |
| `scripts/factory/cli.ts` | The deterministic half: picking work, the ledger, escalation rules, merge queue, reports |
| `scripts/factory/listen-issues.sh` | Turns GitHub issues labeled `factory` into tickets and runs them |
| `src/` | Paper Tracker server: HTTP API, SQLite and migrations, LLM client |
| `public/` | Paper Tracker client: HTML, CSS tokens and components, ES module views |
| `migrations/` | Numbered SQL schema files |
| `data/seed-papers.json` | 40 papers that seed an empty database |
| `test/`, `e2e/` | Unit tests, Playwright specs, and the screenshot tool |
| `CLAUDE.md` | Conventions every agent follows |

## License

MIT
