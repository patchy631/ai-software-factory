# Design: shared, versioned factory state with Omnigraph

Git worktrees isolate the code. Omnigraph isolates everything else the factory
knows.

Each builder already gets its own git worktree, so agents never edit the same
checkout. This design gives the factory's state the same treatment: tickets,
specs, run events, notes and evidence paths live in an Omnigraph graph with
branches, merges and a per-commit actor. **Omnigraph holds no code.** Source
files, diffs, commits and worktrees stay in git, and the graph only points at
them: a git branch name, a commit sha, an evidence file path.

The backend is optional. `factory/config.json` chooses it, and the files
backend stays the default. Its behavior does not change.

Verified Omnigraph behavior, with the version, the commands and their JSON
shapes, is in [omnigraph-notes.md](omnigraph-notes.md). Where this design
differs from the plan it started from, the reason is under "Changes from the
plan" at the end.

## What changes for the factory

| Cost of the files backend | With the Omnigraph backend |
|---|---|
| One writer. Only the supervisor may write `factory/`, and two supervisors (or the GitHub listener and an interactive run) cannot run at once. | Any number of processes write through the CLI. Each command is one graph commit, and concurrent writers are serialized. |
| No claims. Two runs can pick the same ticket, and a crashed run leaves it `building` forever. | `factory claim` is one conditional update, so exactly one of several racing runs wins. The claim carries a lease, and `factory reclaim` reopens tickets whose lease ran out. |
| Weak record. Nothing enforces who changed the ledger or when. | Every graph commit records its actor and time. `factory history` lists them, and any earlier state can be read back with `--snapshot`. |

## Schema

`factory/omnigraph/schema.pg`:

```pg
node Ticket {
    slug: String @key                 // "T-011"
    title: String
    status: enum(open, specced, building, reviewing, approved, needs-human, merged, rejected) @index
    kind: String                      // the ticket's `type` field
    priority: I32
    source: String
    body: String                      // the markdown after the frontmatter, byte for byte
    assignee: String?                 // claim holder
    lease_expires_at: DateTime?       // claim lease
    branch: String?                   // live graph branch, "ticket/T-011"
    created_at: DateTime
    updated_at: DateTime
}
node Spec      { slug: String @key  body: String  updated_at: DateTime }
node Run       { slug: String @key  title: String  started_at: DateTime  finished_at: DateTime?  outcome: String? }
node Event     { slug: String @key  stage: String  actor: String?  at: DateTime  data: String }
node Note      { slug: String @key  kind: enum(note, issue)  body: String  actor: String?  at: DateTime }
node Evidence  { slug: String @key  path: String  caption: String?  actor: String?  at: DateTime }

edge DependsOn:      Ticket -> Ticket                 // source waits for target to merge
edge DiscoveredFrom: Ticket -> Ticket @card(0..1)     // filed while working on target
edge SpecOf:         Spec -> Ticket @card(1..1)
edge RunOf:          Run -> Ticket @card(1..1)
edge EventOf:        Event -> Ticket @card(1..1)
edge NoteOn:         Note -> Ticket @card(1..1)
edge EvidenceOf:     Evidence -> Ticket @card(1..1)
```

Every edge is keyed by its endpoints (`@key(@src, @dst)`), so writing a link
twice changes nothing.

- **The schema has no "ready" status.** The CLI's `ready` is stored as `open`,
  which means "not started". Whether a ticket can start is worked out on every
  read: it must be `open`, unclaimed, and every ticket it depends on must be
  `merged`. `factory board` splits `open` tickets into READY and WAITING (with
  what they wait on), and nothing stored can disagree with the links. The CLI
  translates `ready` to `open` and back, so `factory set <id> ready` and the
  exported files keep their meaning.
- **The claim sits on the ticket row** (`assignee`, `lease_expires_at`), so
  claiming is one conditional `update`.
- **Events, notes and evidence are new rows that are never updated.** Their
  slugs start with the ticket id and contain a timestamp and a random suffix
  (`T-011/event/20261214T063408430Z-3fa9c1`). Two branches can then never insert
  the same id, and a ticket's rows are easy to filter.
- **Evidence is a file path**, relative to the repository (for example
  `factory/evidence/T-011/after.png`). Screenshots stay on disk, git-ignored, as
  they do today.
- **The Run node is the header of a run record**: `startedAt`, `finishedAt`,
  `outcome` and `title`, exactly as in `factory/runs/<id>.json`. It is kept
  separate from the events so that import and export round-trip without loss.
- **Spec** is a copy of `factory/specs/<id>.md`. The spec-writer still writes
  the file (it has no shell), and `factory commit-ledger` copies changed spec
  files into the graph.

## Stored queries and mutations

`factory/omnigraph/queries/ledger.gq` (reads) and `mutations.gq` (writes). The
CLI runs them by name. A local graph needs `--query <file>`, while a server
serves them as stored queries.

| Name | Kind | What it does |
|---|---|---|
| `ready` | read | open, unclaimed tickets whose dependencies are all merged, by priority then id |
| `board` | read | every ticket with its status, claim and branch |
| `waiting_on` | read | open tickets and the unmerged tickets each one waits on |
| `ticket`, `tickets`, `depends_on`, `spec`, `run`, `events`, `notes`, `evidence` | read | one ticket and its parts, or everything (for export) |
| `expired_leases` | read | claimed tickets whose lease has passed |
| `claim` | write | `update Ticket set {assignee, lease_expires_at} where slug = $id and status = "open" and (assignee is null or assignee = $who)` |
| `renew` | write | extends the lease of a ticket the holder claimed |
| `release` | write | clears the claim (with a holder: only that holder's claim) |
| `reclaim_expired` | write | reopens every non-final ticket whose lease has passed: status `open`, no assignee or lease |
| `set_status` | write | compare-and-set `where slug = $id and status = $from`, plus the status event, in one commit. Renews the lease. |
| `set_status_final` | write | the same, but clears the claim, for `needs-human`, `merged` and `rejected` |
| `start_branch` / `clear_branch` | write | records or clears `Ticket.branch` |
| `record_event` | write | an `Event` and its `EventOf` link |
| `add_note` | write | a `Note` (`note` or `issue`) and its `NoteOn` link |
| `add_evidence` | write | an `Evidence` path and its `EvidenceOf` link |
| `put_spec`, `put_run`, `finish_run` | write | the spec copy and the run header |
| `link_discovered_from`, `link_depends_on` | write | ticket links |

New tickets are not inserted with a mutation: `insert` on a keyed node upserts,
so two `factory add` calls that pick the same next id would overwrite each
other. `factory add` uses `load --mode append` instead, which refuses an id that
already exists. On that refusal it takes the next id and tries again.

## Who writes where

The supervisor stays the only agent that changes ticket status, so the flow
reads the same as before. The difference is that builders and the evaluator can
now record their own notes and evidence.

| Writer | `main` | `ticket/<id>` |
|---|---|---|
| supervisor (`/factory:run`) | claims, status changes, merge results, specs, run headers | run events it logs (`factory log`: build, evaluate, approve) |
| builder | – | `factory note`, `factory event`, `factory note --kind issue` |
| evaluator | – | `factory evidence`, `factory note`, `factory event` |
| approver | – (read-only) | merges `ticket/<id>` into `main` (served mode: only the approver or a person can merge) |
| person (`/factory:approve`, `/factory:reject`, `/factory:add`) | everything | everything |

The rule behind the table was verified in step 6 of the notes: Omnigraph
detects merge conflicts per entity, so a ticket branch that updated the
`Ticket` row would conflict with every status change on `main`. **Ticket
branches only insert rows.** The `Ticket` row, its claim and its status change
only on `main`.

A builder or evaluator runs the CLI from its own worktree. The Omnigraph
backend resolves the graph from the main checkout (`git rev-parse
--git-common-dir`), so every worktree writes to the same graph. With the files
backend, `note`, `event` and `evidence` record nothing and say so. Those agents
keep putting everything in their final report, as they do today. Writing from a
worktree into `factory/` would put ledger files on the code branch.

Discovered issues are recorded as `Note { kind: issue }` on the ticket branch,
not filed as tickets. A person or the supervisor files one with `factory add
--discovered-from <id>`. This keeps two branches from creating the same `T-NNN`
id, and an agent cannot put work into the backlog without review.

## Ticket branch lifecycle and worktrees

```
                 git                                      Omnigraph
claim            –                                        main: Ticket.assignee + lease
spec             factory/specs/<id>.md committed          main: Spec (copied by commit-ledger), status specced
building         builder worktree + git branch            ticket/<id> created from main; Ticket.branch set
  round 1..n     a new worktree each round, CONTINUE FROM  the same ticket/<id> carries over between rounds
reviewing        evaluator reads the worktree             evaluator writes evidence and notes on ticket/<id>
merge            git merge --no-ff, checks, commit        ticket/<id> merged into main with --delete-branch
needs-human      worktree and branch stay                 ticket/<id> stays; the claim is cleared
reject           worktree stays (as today)                ticket/<id> merged into main so its record is kept, then deleted
reclaim          worktree stays                           ticket/<id> stays; the next run reuses it
```

One graph branch spans all build rounds of a ticket, the same way `CONTINUE
FROM` carries the code from one round to the next. `factory set <id> building`
creates the branch if it does not exist yet. An existing branch (`branch_exists`)
is reused.

## Merge order

Git and Omnigraph cannot commit together, so one of the two commits lands first
and the order has to be chosen. `factory merge <id> <branch>` runs:

1. **Graph dry run.** `branch merge ticket/<id> --into main --dry-run`. If it
   reports conflicts, nothing has been written in git or in the graph yet. The
   CLI records the conflict list on `main` as a `merge` event, sets the ticket
   to `needs-human`, and exits **6** with `codeMerged: false`.
2. **Code.** `git merge --no-ff --no-commit`, the checks, then `git commit`.
   This is unchanged, with the same exits 3 and 4.
3. **Graph.** Before merging, the CLI reads the commits on `ticket/<id>` (id,
   actor, time). Those commits drop out of `main`'s first-parent history after
   the merge, so the list goes into the merge event. Then it runs `branch merge
   ticket/<id> --into main --delete-branch`.
4. **Status.** The ticket becomes `merged` on `main`, with a `merge` event that
   holds the git commit sha and the graph merge commit.

The dry run catches every conflict that exists when the merge starts. A
conflict can still appear between steps 1 and 3 if another process writes the
same entity on `main` in that window, for example a person editing a ticket
note by hand. **In that case the code is merged and the graph is not.** The CLI
does not try to undo the git commit, because that could lose work. It:

- keeps `ticket/<id>` exactly as it is, so no state is dropped,
- records a `merge` event on `main` with `result: graph-conflict`, the git
  commit sha and the full conflict list,
- sets the ticket to `needs-human`, and exits **6** with `codeMerged: true`.

A person reconciles the conflicting rows (`omnigraph branch diff`, then a fix
on either side) and runs `/factory:approve <id>` again. `factory merge` sees
from that event that the code commit is already on the default branch, skips
the git steps, and only merges the graph.

Code goes before graph because the git merge is the one that can fail for
reasons the graph cannot predict: textual conflicts and failing checks. A failed
code merge leaves the ticket branch untouched for the next build round. The
graph dry run first means a graph conflict that already exists never lets code
reach `main`.

## Leases

- `factory claim <id>` sets `assignee` to a holder id (`--holder`, or a
  generated `<actor>-<random>`) and the lease to now plus
  `state.omnigraph.leaseMinutes` (default 90). It prints JSON and exits 0 if
  this process holds the claim, or **5** if another holder has it.
- Every status change through `factory set` renews the lease. Moving to
  `needs-human`, `merged` or `rejected` clears the claim, so a person holds
  those tickets and `reclaim` leaves them alone.
- `factory reclaim` reopens every ticket whose lease has passed and whose status
  is not final or `needs-human`, in one update. It sets the status back to
  `open`, so a crashed run's ticket goes back into `ready`. Its ticket branch is
  kept and reused.
- A claim does not re-check dependencies atomically. A dependency added between
  `next` and `claim` does not stop the claim, as in the beads cookbook.

## CLI mapping

`factory` commands, files backend → Omnigraph backend. The files column is the
behavior today, unchanged.

| Command | Files | Omnigraph |
|---|---|---|
| `preflight` | git checks | the same, plus: `omnigraph` on PATH, version matches `factory/omnigraph/VERSION` (a warning otherwise), graph exists |
| `board` | groups ticket files by status | groups graph tickets by status. READY is split into READY and WAITING (on …), and claims and live branches are shown |
| `next [n]` | status `ready` and dependencies merged | the `ready` query: open, unclaimed, dependencies merged |
| `show <id>` | the ticket file, spec, run JSON | the same three sections built from the graph (main plus the live ticket branch), then the ticket's notes and evidence |
| `set <id> <status> [note]` | rewrites the file, appends an event | a compare-and-set status update and the event, one commit on `main`. `building` opens `ticket/<id>`, and `rejected`/`merged` merge it |
| `add …` | writes `T-NNN.md` | `load --mode append` of a new `Ticket` (retries on a taken id). `--discovered-from <id>` adds the link. |
| `log <id> <stage> [json]` | appends to `runs/<id>.json` | `Event` on `ticket/<id>` if it is live, else on `main` |
| `escalation-check` | git only | unchanged |
| `merge <id> <branch>` | git merge, ledger in files | graph dry run → git merge → graph merge → status (see "Merge order") |
| `commit-ledger [msg]` | `git add factory && git commit` | copies changed specs into the graph, then the same git commit (specs and `kaizen.md`) |
| `report` | reads `runs/*.json` | builds the same rows from the graph. Cost still comes from `runs/<id>.claude.json` on disk |
| `claim <id>` *(new)* | prints `claimed: true` and says the files backend has no claims | atomic claim with lease. Exit 5 if lost. |
| `release <id>` *(new)* | no-op | clears the claim |
| `reclaim` *(new)* | no-op | reopens expired claims |
| `note <id> [--kind issue] <text>` *(new)* | records nothing, says so | `Note` on `ticket/<id>` |
| `event <id> <stage> [json]` *(new)* | records nothing, says so | like `log`, for agents |
| `evidence <id> <path> [caption]` *(new)* | records nothing, says so | `Evidence` path on `ticket/<id>` |
| `history [id]` *(new)* | `git log -- factory/` | graph commits with actor and time. With an id, only that ticket's rows. |
| `backend` *(new)* | `{"backend":"files"}` | backend, target, graph, version |
| `state init` *(new)* | – | creates the local graph from `schema.pg` |
| `state import` *(new)* | – | loads `factory/tickets`, `specs`, `runs` (and evidence paths) into the graph |
| `state export [--out dir]` *(new)* | – | writes tickets, specs and runs back as files. Notes and evidence become run events, so nothing is lost on the way out. |

Every command accepts `--as <actor>` (`supervisor`, `builder`, `evaluator`,
`approver`, `person`; default `$FACTORY_ACTOR`, else `person`). A local graph
records it as the commit actor. In served mode it selects that role's server
target, so the token decides the actor, and a token used with another `--as`
exits 4 (`actor_mismatch`, verified). The files backend ignores it.

Exit codes are unchanged (3: git conflict, 4: checks fail). New ones: 5 means
the claim is held elsewhere, 6 means a graph merge conflict (the ticket is
already `needs-human`), and 2 means an Omnigraph write whose outcome is
unknown. Exit 2 is never retried automatically: read the ticket first.

## Configuration

```json
"state": { "backend": "files" }
```

or

```json
"state": {
  "backend": "omnigraph",
  "omnigraph": {
    "target": "factory/state.omni",
    "leaseMinutes": 90
  }
}
```

`target` is a local directory, resolved from the main checkout and
git-ignored. With no `state` key the backend is `files`.

### Served mode (optional)

```json
"omnigraph": {
  "served": {
    "graph": "factory",
    "targets": {
      "supervisor": "factory-supervisor", "builder": "factory-builder",
      "evaluator": "factory-evaluator", "approver": "factory-approver",
      "person": "factory-person"
    }
  }
}
```

The CLI then sends each command to `targets[<actor>]`, an operator-config
target that holds that role's token, and calls stored queries by name. The
cluster, policy and run steps are in `factory/omnigraph/README.md`. The policy
(`factory/omnigraph/policies/graph.policy.yaml`) protects `main`:

| Role | read | change `main` | change `ticket/*` | create/delete branches | merge into `main` |
|---|---|---|---|---|---|
| supervisor | yes | yes | yes | yes | no |
| builder | yes | no | yes | no | no |
| evaluator | yes | no | yes | no | no |
| approver | yes | no | no | delete | yes |
| person | yes | yes | yes | yes | yes |

The evaluator can write its notes and evidence references on the ticket branch
but never on `main`, and the merge queue's graph merge runs with the approver's
token: the queue carries out the approver's MERGE decision. In one Claude Code
session every subagent shares one environment, so all tokens are readable by
every agent. The tokens then separate roles in the record and catch mistakes,
but they are not a trust boundary. That needs each role in its own process with
only its own token.

Verified locally with 0.18.1 (cluster root in a scratch directory, the server,
the cookbooks' TLS gateway, five role targets):

- `omnigraph policy test` passes all 16 cases in `policies/policy.tests.yaml`.
- `factory state import --as person` loaded the repository's 12 tickets.
- T-012 ran claim (a second claim exited 5), specced, building (opened
  `ticket/T-012`), builder notes and an issue on the branch, evaluator
  evidence and event on the branch, approved, then `factory merge --as
  supervisor`: the graph merge commit's actor is `approver`, and the merge
  event lists the branch's four commits with actors `builder` and `evaluator`.
- Refused by the server: `factory set --as builder` and `factory claim --as
  builder` (`change` on `main`), and a builder's `branch merge` (403).

Not verified: a shared host, object storage, OIDC credentials, and live policy
changes with `cluster apply` through a running server.

## Agents and skills

Only the instructions that need it change:

- `run` skill: run commands `--as supervisor`. Claim each picked ticket before
  the spec station and drop any ticket whose claim is lost. Give the
  spec-writer the ticket text. Handle merge exit 6. Run `factory reclaim` at
  preflight.
- `builder`: record its check results with `factory event`, and notes and
  discovered issues with `factory note`. Never `factory set`.
- `evaluator`: record each piece of evidence with `factory evidence`, and the
  main reason for a FAIL with `factory note`. Never `factory set`. The verdict
  itself stays the supervisor's `factory log <id> evaluate` event, so it is not
  recorded twice.
- `spec-writer`: the ticket text may arrive in the prompt, since ticket files
  are not maintained on the Omnigraph backend.
- `init` skill: asks files or Omnigraph, and for Omnigraph runs `factory state
  init` (and `state import` if tickets exist).
- `approve` and `reject` skills: run as `person`; `approve` handles exit 6.

On the files backend `note`, `event` and `evidence` record nothing and `claim`
always succeeds, so the same instructions run the line exactly as before.

## Testing

- `npm run check` (type check and unit tests) and `npm run e2e` pass unchanged
  on the files backend.
- `plugins/factory/test/files.test.ts` pins the files backend's output and
  files for a scripted session.
- `plugins/factory/test/omnigraph.test.ts` runs against a temporary local
  graph. It covers concurrent claims (exactly one wins), an expired lease
  reclaimed, a ticket branch created, written and merged, a graph conflict that
  escalates the ticket, and an import/export round trip of the repository's own
  `factory/` that reproduces every file byte for byte. It skips if `omnigraph`
  is not installed.
- `plugins/factory/test/templates.test.ts` keeps `templates/omnigraph`
  identical to `factory/omnigraph`.
- Run with `npm run test:factory`.

## What it costs

- **A second system to run.** The local graph is a directory and needs no
  service. Permissions need `omnigraph-server`, a TLS gateway in front of it
  for the CLI, a token per role, and someone to keep them running.
- **Two commits per merge.** Git and the graph are separate commits, and the
  window between them is handled by the order above, not by a transaction.
- **A young dependency.** Omnigraph has breaking changes between minor
  versions. The version is pinned in `factory/omnigraph/VERSION`, and
  `preflight` warns when the installed CLI differs.
- **No policy on a local graph.** Anyone who can write the directory can write
  anything. The local graph fixes concurrency and the record, and served mode
  fixes permissions.

## Changes from the plan

| Plan | Verified behavior | Change |
|---|---|---|
| Policies apply only through `omnigraph-server` | They also apply to direct writes on a cluster graph, with a self-declared actor, but every direct writer then keeps the cluster's admission lock, so the next writer is refused until `force-unlock` (notes, step 10) | The local default is a standalone graph with no policy. Permissions are served mode only, for the lock and because a self-declared actor is not authentication. |
| Run stored queries by name | Only a server or managed target can call stored queries by name (notes, step 9) | A local graph gets `--query <file>`, and served mode calls them by name |
| The run record is built from graph commits | `main`'s history attributes merged rows to the merger (notes, step 8) | Each row carries its `actor`. The merge event stores the ticket branch's commits with their actors before the branch is deleted, and `factory history` shows commits with actors. |
| A `Ticket` with a stored status that includes "ready" | Conflicts are per entity (notes, step 6) | `open` is stored and "ready" is derived. Ticket branches only insert rows. |
| Discovered issues recorded on the ticket branch | A new ticket on a branch would race other branches for the next `T-NNN` | They are `Note { kind: issue }` rows. A person or the supervisor files them with `factory add --discovered-from`. |
| Losing claims see `read_set_conflict` | A local graph serialized the writers, and the losers matched 0 rows (notes, step 2) | The claim reads `affected_nodes`. A refusal with `effects: none` is still retried, since a server can refuse that way. |
