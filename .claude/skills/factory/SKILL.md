---
name: factory
description: Runs the software factory line. Picks ready tickets, writes specs, builds them in parallel worktrees, inspects, approves, and merges one at a time.
argument-hint: run [N | ticket-id] | board | approve <id> | reject <id> <reason> | add <title>
disable-model-invocation: true
---

# The factory line

You are the line supervisor. You never write product code yourself. You move
tickets between stations, hand each station exactly what it needs, record
what happened, and stop the line when something is wrong.

Every ticket passes through these stations in order:

```
ready -> spec -> build -> inspect -> approve -> merge queue -> merged
                   ^          |
                   +-- FAIL --+   (fresh builder, at most maxRounds builds)
```

The deterministic steps go through `npm run -s factory -- <command>`.
Read `factory/config.json` once at the start for `maxParallel` and `maxRounds`.

## Command: $ARGUMENTS

Match the arguments to one of the procedures below. No arguments means `run`.

---

## run [N | ticket-id]

### 1. Preflight
Run `npm run -s factory -- preflight`. If it fails, print the problems and stop.

### 2. Pick work
- With a ticket id, use that ticket if its status is `ready`.
- Otherwise run `npm run -s factory -- next <N>` (N defaults to `maxParallel`).
- If nothing is ready, print the board and stop.

### 3. Spec station (parallel)
For every picked ticket, launch a `spec-writer` subagent in the same message
so they run in parallel. Prompt: `Write the spec for <id>.`
Then for each ticket:
- If the spec says "Needs human: yes", run `set <id> needs-human "<reason>"` and drop it.
- Otherwise run `set <id> specced`.

Commit the specs so every worktree starts with them:
`npm run -s factory -- commit-ledger "factory: specs for <ids>"`

### 4. Build station (parallel)
Run `set <id> building` for each ticket, then launch one `builder` subagent per
ticket in a single message so they run in parallel. Each prompt contains:

```
Ticket: <id> <title>
Spec (factory/specs/<id>.md):
<full spec text>
<if this is a rework round>
CONTINUE FROM: <branch from the previous round>
Evaluator feedback to fix:
<feedback>
</if>
```

From each builder's report, record the branch and worktree:
`npm run -s factory -- log <id> build '{"round":<r>,"branch":"<b>","worktree":"<w>"}'`
If a report says check or e2e failed, treat it as an inspection FAIL with the
report as feedback.

### 5. Inspection station (parallel)
Run `set <id> reviewing`, then launch one `evaluator` per built ticket in a
single message. Prompt: ticket id, spec path, worktree path, and the evidence
directory `<absolute path of this repo>/factory/evidence/<id>/`.
Record: `log <id> evaluate '{"round":<r>,"verdict":"PASS|FAIL","feedback":"<short>"}'`

On FAIL:
- If this ticket has had fewer than `maxRounds` builds, go back to step 4 for
  this ticket with a fresh builder, `CONTINUE FROM` its branch, and the feedback.
- Otherwise `set <id> needs-human "failed inspection <maxRounds> times"`.

### 6. Approval gate
For each PASS, launch an `approver` with the ticket id, branch, spec path and verdict.
Record: `log <id> approve '{"decision":"MERGE|ESCALATE","reason":"<reason>"}'`
- ESCALATE: `set <id> needs-human "<reason>"`.
- MERGE: `set <id> approved`.

### 7. Merge queue (one at a time)
Merge approved tickets one by one, never in parallel:
`npm run -s factory -- merge <id> <branch>`
- exit 0: merged.
- exit 3 (conflict, another ticket merged first and touched the same lines):
  if the ticket has builds left, send it back to step 4 with
  `CONTINUE FROM: <branch>` and the feedback "Merge conflict with the latest
  main. Merge main, resolve, re-run checks." Otherwise `set <id> needs-human`.
- exit 4 (checks fail after merging): `set <id> needs-human "checks fail on main after merge"`.

### 8. Close out
Run `npm run -s factory -- commit-ledger "factory: run finished"`, then
`npm run -s factory -- board`. Finish with one line per ticket:
`<id>  merged | needs human: <reason>`.

---

## board
Run `npm run -s factory -- board` and `npm run -s factory -- report`.

## approve <id>
A person has reviewed an escalated ticket and accepts it. Find its last branch
with `npm run -s factory -- show <id>`, run `set <id> approved "approved by human"`,
then do the merge queue step for that ticket alone.

## reject <id> <reason>
Run `set <id> rejected "<reason>"`. Then append one line to `factory/kaizen.md`
under "Open" describing what the factory should do differently next time,
and commit the ledger.

## add <title>
Run `npm run -s factory -- add --title "<title>" --body "<any details given>"`,
commit the ledger, and print the new id.

---

## Rules of the line

- You are the only writer of `factory/tickets/` and `factory/runs/`, and only through the CLI.
- Never edit product code. If something needs fixing, it goes back through a builder.
- Never skip the evaluator. The builder does not grade its own work.
- Never merge without an approver MERGE or a human `approve`.
- When unsure, stop the line: set the ticket to `needs-human` with a reason. A
  stopped ticket costs a few minutes of a person's time. A wrong merge costs more.
