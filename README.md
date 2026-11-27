# AI Software Factory on Claude Code

An AI software factory you can run on your laptop, built from plain Claude Code
pieces: subagents, skills, hooks and git worktrees. It comes with a small app,
a paper reading tracker, and a backlog of 12 tickets for the factory to work
through.

This repo accompanies the article **Anatomy of an AI Software Factory** ([ARTICLE_URL]).

```
ready -> spec -> build (parallel worktrees) -> inspect -> approve -> merge queue -> merged
                   ^                              |
                   +------------ FAIL ------------+
```

## What's in here

| Path | What it is |
| --- | --- |
| `src/`, `public/`, `data/` | The paper tracker app (Node, SQLite, plain HTML/JS) |
| `test/`, `e2e/` | Unit tests and Playwright tests, plus the screenshot tool the evaluator uses |
| `.claude/agents/` | The four stations: `spec-writer`, `builder`, `evaluator`, `approver` |
| `.claude/skills/factory/` | The line supervisor: `/factory run`, `board`, `approve`, `reject`, `add` |
| `.claude/skills/factory-init/` | Fits the kit to your own repository |
| `.claude/hooks/` | `check-edit.sh` checks every edit, `builder-gate.sh` stops a builder from finishing with failing checks |
| `.claude/settings.json` | Permissions, hooks, and worktrees branching from your current `HEAD` |
| `factory/` | The ledger: tickets, specs, run records, evidence screenshots, the kaizen backlog |
| `scripts/factory/cli.ts` | Deterministic steps: pick work, record events, escalation rules, the merge queue, reports |
| `scripts/factory/listen-issues.sh` | Turns GitHub issues labeled `factory` into tickets and runs them |

## Requirements

- [Claude Code](https://code.claude.com/docs/en/overview), logged in with your Claude plan
- Node 22.18 or newer
- git
- For the GitHub trigger: [`gh`](https://cli.github.com/) (logged in) and `jq`

## Quickstart

```bash
git clone [REPO_URL] ai-software-factory
cd ai-software-factory
npm ci
npx playwright install chromium     # or set PW_CHANNEL=chrome to use installed Chrome
npm run check && npm run e2e        # the line needs a green starting point
npm start                           # optional: look at the app on http://localhost:3000
```

Open Claude Code in the repo and run the line:

```
claude
> /factory board        # see the 12 tickets
> /factory run 3        # spec, build, inspect and merge up to 3 tickets in parallel
> /factory board        # see what merged and what is waiting for you
```

Escalated tickets wait for you:

```
> /factory approve T-006
> /factory reject T-007 "use the system preference only, no toggle"
```

See how the line is doing:

```bash
npm run factory -- report
```

## Triggering the factory from GitHub issues

Push the repo to GitHub, then start the listener on your machine:

```bash
scripts/factory/listen-issues.sh
```

Open an issue, add the `factory` label, and within a minute the listener files
it as a ticket, runs `claude -p "/factory run <id>"` headless, and comments the
result on the issue. It runs on your Claude plan, and only while your machine
is on.

## Cost and limits

Every station is a Claude Code session or subagent, and they all draw from the
same plan and the same usage limits. Three parallel tickets means at least
twelve agent sessions (spec, build, inspect, approve), more when a ticket goes
back for rework. Start with `/factory run 1`, then raise it. Headless runs
record an estimated cost in `factory/runs/<id>.claude.json`.

## Using the factory on your own project

1. Copy `.claude/agents/`, `.claude/skills/`, `.claude/hooks/`, the `hooks`,
   `worktree` and `permissions` blocks of `.claude/settings.json`,
   `factory/` (empty the `tickets/`, `specs/` and `runs/` folders) and
   `scripts/factory/` into your repository.
2. Add `"factory": "node --no-warnings=ExperimentalWarning scripts/factory/cli.ts"`
   to your `package.json` scripts, or call the CLI with `node` directly.
3. Run `/factory-init` in Claude Code. It finds your setup, check, e2e and
   screenshot commands, writes them into `factory/config.json`, and helps you
   file your first tickets.
4. Start with `/factory run 1` on a small, well specified ticket.

The factory is only as good as its checks. If your project has no tests that
run with one command, add those first.

## How the pieces fit

- **One writer for the ledger.** Only the `/factory` skill changes
  `factory/`, through the CLI, so parallel agents never fight over status files.
- **Isolated stations.** Each builder is a subagent with `isolation: worktree`,
  so it gets its own checkout and branch. `worktree.baseRef: "head"` makes new
  worktrees start from local `main`, so later tickets build on earlier merges.
- **The builder never grades its own work.** The evaluator is a separate,
  read-only subagent that runs the tests and looks at a screenshot.
- **The stop cord.** `builder-gate.sh` blocks a builder from finishing while
  checks fail. The approver escalates anything on the `alwaysEscalate` list.
- **A merge queue.** Approved branches merge one at a time, and checks run on
  the merged result before it is committed. A conflict sends the ticket back
  for one more build on top of the new `main`.

## License

MIT
