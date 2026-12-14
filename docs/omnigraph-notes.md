# Omnigraph notes

What the factory relies on from Omnigraph, checked by running it. Read
alongside [omnigraph-design.md](omnigraph-design.md).

## Version

- Built and tested against **Omnigraph 0.18.1** (`omnigraph` and
  `omnigraph-server`, commit `d0d3d7e`, HTTP contract 0.14, internal schema 20),
  installed with `brew install ModernRelay/tap/omnigraph`.
- Docs read at tag `v0.18.1` of https://github.com/ModernRelay/omnigraph.
  `main` was already at 0.18.2 when this was written, so read the docs at the tag
  that matches `omnigraph --version`.
- Cookbooks read at https://github.com/ModernRelay/omnigraph-cookbooks commit
  `75810ea` (beads, agent-ops, dev-graph), which pin 0.18.1 too.
- The factory pins the version in `factory/omnigraph/VERSION`. `factory
  preflight` compares it with `omnigraph --version` and warns on a mismatch.

Omnigraph changes quickly. Upgrade on purpose: rerun `npm run test:factory`
and the checks in this file against the new binary before changing the pin.

## Commands the factory calls

Every call passes `--json`. With `--json`, stdout holds one JSON document. The
`target …` banner and `hint:` lines go to stderr.

| Purpose | Command |
|---|---|
| Create a local graph | `omnigraph init --schema factory/omnigraph/schema.pg <dir>` (no `--json`; it refuses the flag) |
| Read | `omnigraph query <name> --query factory/omnigraph/queries/<file>.gq --params '<json>' [--branch B] [--snapshot C] --target <dir> --json` |
| Write | `omnigraph mutate <name> --query … --params '<json>' [--branch B] --as <actor> --target <dir> --json` |
| Bulk load (import, new tickets) | `omnigraph load --data f.jsonl --mode append\|merge --as <actor> --target <dir> --json` |
| Ticket branch | `omnigraph branch create ticket/T-011 --from main …`, `branch diff ticket/T-011 --into main …`, `branch merge ticket/T-011 --into main [--dry-run] [--delete-branch] …`, `branch list …`, `branch delete …` |
| History | `omnigraph commit list [--branch B] [--limit N] …`, `commit show <id> …` |
| Export | `omnigraph export --target <dir>` (JSONL, one row per line, no `--json` flag) |

## Output shapes (0.18.1)

**query**: `{ query_name, target: {branch, snapshot}, row_count, columns, rows: [...], graph_commit_id }`.
Row keys are `<var>.<prop>` (for example `"t.slug"`) unless aliased with `as`.
**Null cells are left out of the row object**, so read missing keys as null.
`DateTime` values come back as UTC without a trailing `Z`
(`"2026-12-14T00:00:00"`).

**mutate**: `{ branch, query_name, affected_nodes, affected_edges, actor_id, commit }`.
`commit` is `null` when nothing matched. Otherwise it holds
`graph_commit_id`, `parent_commit_id`, `merged_parent_commit_id`,
`actor_id`, `created_at` (Unix microseconds) and `published`.

**load**: `{ branch, mode, nodes: [{name, entities_loaded}], edges: [...], total_entities, actor_id, status: "published", commit: {...}, indexes_not_current: [...] }`.

**branch create**: `{ uri, from, name, actor_id, from_commit_id }`.

**branch merge**: `{ source, target, outcome: "fast_forward"|"merged"|"already_up_to_date", commit, actor_id, branch_deleted }`.
`--dry-run` gives the same shape with `commit: null, dry_run: true`.

**branch diff**: `{ from_commit_id, to_commit_id, base_commit_id, changes: [{kind, type: {name}, id, op, before?, after?}] }`.

**commit list**: `{ commits: [{graph_commit_id, graph_branch, parent_commit_id, merged_parent_commit_id, actor_id, created_at, published}], head_commit_id, next_page_token? }`, newest first.

**Errors** (any command): non-zero exit and
`{ error, code?, disposition: { effects: "none"|"partial"|"unknown", action }, ... }` on stdout.
Codes seen: `conflict` (duplicate id on append, merge conflict), `bad_request`,
`branch_exists`, `forbidden` (policy), `target_incompatible`. A merge conflict
adds `merge_conflicts: [{entity_kind, type_name, entity_id, kind, message}]`.
A stale `--if-commit` exits **4** with `precondition_failure: {expected, actual}`.
Other failures seen exit 1.

## Behaviors verified

Each was run against a scratch graph made with `omnigraph init`.

1. **Schema, load, named queries.** `init`, `load --mode append`, and
   `query`/`mutate` by name from a `.gq` file all work. One mutation can hold
   `update` and `insert` together, which is how a status change and its event
   are written in one commit.
2. **Atomic claim.** Eight processes ran
   `update Ticket set {assignee: $who, …} where slug = $id and status = "open" and assignee is null`
   against one ticket at the same moment. Exactly one got `affected_nodes: 1`
   and the others got `0`. Five more rounds of six gave the same result. All
   exited 0. **Different from the beads notes:** on a local graph the losers
   were never refused with `read_set_conflict`. Concurrent writers were
   serialized, and six concurrent writes to different tickets all landed. The
   factory still retries a write refused with `effects: "none"`, because a
   served graph can refuse that way.
3. **Lease reclaim.** `update … where lease_expires_at < now() and status …`
   reopened a claim whose lease had passed, and `ready` listed the ticket again.
4. **Derived readiness.** `not { $t dependsOn $d  $d.status != "merged" }`
   hides tickets with unmerged dependencies. Nothing stores "blocked".
5. **Branches.** `branch create` gives `branch_exists` (exit 1) if the name is
   taken, which the factory treats as "reuse it". `branch diff` lists inserted
   events with their properties. `branch merge --delete-branch` merges and
   reports `branch_deleted: true`. `--dry-run` reports the outcome or the
   conflict list and writes nothing.
6. **Merge conflicts are per entity, not per property.** The branch changed only
   a ticket's `title` and `main` changed only its `status`, and the merge still
   failed with `divergent_update` on that ticket. The conflict list is
   structured JSON. Nothing is published, and the source branch is kept.
   **The design follows from this: ticket branches never update the `Ticket`
   row. They only insert notes, events and evidence, and the row changes only on
   `main`.**
7. **History and actors.** `--as <actor>` sets `actor_id` on direct writes. A
   write without it has no actor. `commit list` shows the actor of every commit
   on `main`. `query … --snapshot <commit>` reads the graph as it was at that
   commit.
8. **Actors across a merge.** `main`'s `commit list` follows first parents only,
   and `main`'s change feed attributes rows that came from a branch to the
   **merge commit's** actor. The builder's own commit is still readable with
   `commit show <merged_parent_commit_id>` after the branch is deleted, until a
   `cleanup` removes it. So before it merges, the factory copies the ticket
   branch's commits (id, actor, time) into the merge event on `main`, and each
   note and event also stores its own `actor`.
9. **Stored queries.** Calling a stored query by name alone needs a server or
   managed target. Against a local directory it fails with
   `target_incompatible`, so the CLI always passes `--query <file>` when it
   talks to a local graph.
10. **Policies on local graphs.** The prompt expected policies to apply only
    through `omnigraph-server`. The docs, confirmed by running it, say
    otherwise:
    - A **standalone** graph (`omnigraph init`) has no policy. Any process that
      can write the directory can do anything. This is the factory's default
      local mode.
    - A **cluster** graph written directly (`--target <cluster root> --graph
      factory`) *is* judged by the applied policy, with the self-declared
      `--as` actor. A write with no actor is refused. With
      `factory/omnigraph/policies/graph.policy.yaml` the full role matrix
      behaved as designed: builder and evaluator were refused on `main` and
      allowed on `ticket/*`, builder and supervisor were refused
      `branch_merge`, and approver was allowed.
    - **But every direct writer on a cluster root takes the cluster's admission
      lock and keeps it** (`__cluster/lock.json`), including a write the policy
      refused. The next writer fails with `state_lock_held` until someone runs
      `omnigraph cluster force-unlock <id>`. Direct cluster mode therefore
      cannot serve several agents. The actor is self-declared there anyway, so
      it is not a trust boundary.
    - The factory's permission layer therefore needs `omnigraph-server` and a
      token per agent, as the prompt planned, but for a different reason than
      "policies are server only".
11. **Branch deletion is a separate grant.** An actor with `branch_merge` but
    not `branch_delete` merges successfully, and `--delete-branch` then reports
    `branch_deleted: false` with the error in `branch_delete_error_details`.
    The shipped policy gives the mergers `branch_delete` too.
12. **Duplicate ids.** `load --mode append` refuses an id that already exists
    (`conflict`, `effects: none`). `factory add` uses this to allocate the next
    `T-NNN` without overwriting a ticket that another process just filed.
    `insert` on a keyed node would have upserted over it.
13. **Speed.** About 75 ms for a read and 140 ms for a write on a laptop, so
    each factory command costs a few CLI calls.
14. **Enum values may contain `-`**, so the graph keeps the CLI's status names
    (`needs-human`) unchanged.

## Served mode

- The server serves clusters only: `omnigraph cluster apply` creates the graph
  from `cluster.yaml`, then `omnigraph-server --cluster <root>` serves it.
  Tokens come from `OMNIGRAPH_SERVER_BEARER_TOKENS_JSON` (`{"actor": "token"}`).
- The `omnigraph` CLI sends a bearer token only over HTTPS. Plain HTTP is
  allowed only to an anonymous loopback server. Locally, a TLS gateway has to
  sit in front of `omnigraph-server`. The cookbooks ship one
  (`scripts/local-tls-gateway.py`).
- A server target derives the actor from its token. `--as` becomes an
  assertion, and a mismatch exits 4 (`actor_mismatch`).
- `cluster apply --target <dir>` needs the directory to exist; a missing one
  fails with `storage_root_invalid`. When the root is not the config folder,
  start the server with `--cluster file:///absolute/root`.
- `policy test` reads `version: 1` and `cases: [{id, actor, action, branch,
  target_branch?, expect: allow|deny}]`, prints `policy tests passed: N
  cases`, and has no `--json`.
- Results of running it are recorded in the "Served mode" section of
  [omnigraph-design.md](omnigraph-design.md).

## Different from the docs or the prompt

- Local concurrent writers were serialized, not refused with `read_set_conflict`
  (item 2).
- Policies do apply to direct writes on a *cluster* graph, but its admission
  lock makes that mode single-writer (item 10).
- A stored query can't be called by name on a local target (item 9).
- `main`'s change feed and first-parent `commit list` attribute merged rows to
  the merger (item 8).
