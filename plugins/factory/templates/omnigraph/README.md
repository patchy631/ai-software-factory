# Omnigraph state for the factory

Optional. The factory keeps its ledger in `factory/tickets` and `factory/runs`
unless `factory/config.json` says `"state": {"backend": "omnigraph"}`. Git stays
the record for code; this graph holds tickets, specs, run events, notes and
evidence paths. The design is `docs/omnigraph-design.md` in the factory's own repository.

| File | What it is |
|---|---|
| `VERSION` | The Omnigraph release this was built and tested with (`0.18.1`). `factory preflight` warns when the installed CLI differs. |
| `schema.pg` | Ticket, Spec, Run, Event, Note, Evidence and their edges |
| `queries/ledger.gq` | Reads |
| `queries/mutations.gq` | Writes (claim, status, events, notes, evidence) |
| `cluster.yaml`, `policies/` | Served mode only |

## Local graph (the usual setup)

```bash
brew install ModernRelay/tap/omnigraph     # then check: omnigraph --version
```

Set the backend in `factory/config.json`:

```json
"state": { "backend": "omnigraph", "omnigraph": { "target": "factory/state.omni" } }
```

Then create the graph and load the existing files into it:

```bash
factory state init      # creates factory/state.omni from schema.pg (git-ignored)
factory state import    # tickets, dependencies, specs and run records
factory preflight
```

A local graph has no permissions: `--as` only labels each commit. It gives
atomic claims, ticket branches and a record of who wrote what.
`factory state export --out <dir>` writes everything back as files.

## Served mode (permissions per role)

Verified on this machine with Omnigraph 0.18.1: the 16 cases in
`policies/policy.tests.yaml` pass, and a ticket ran claim → build → review →
merge through the server, with each role using its own token. A builder writing
`main`, claiming, or merging was refused, and a token used with the wrong
`--as` exits 4 (`actor_mismatch`). This has not been run on a shared host or
with object storage.

The server serves clusters, and the `omnigraph` CLI sends tokens only over
HTTPS, so a local setup has four parts: the cluster root, the server, a TLS
gateway, and one CLI target per role.

**1. Create the cluster.** The root must exist first; `factory/*.omni/` is
git-ignored.

```bash
omnigraph cluster validate --config factory/omnigraph
mkdir -p factory/cluster.omni
omnigraph cluster apply --target factory/cluster.omni --config factory/omnigraph --as person --json
omnigraph policy test --tests factory/omnigraph/policies/policy.tests.yaml \
  --target factory/cluster.omni --graph factory
```

**2. Start the server** with one token per role (pick your own secrets):

```bash
export OMNIGRAPH_SERVER_BEARER_TOKENS_JSON='{"supervisor":"…","builder":"…","evaluator":"…","approver":"…","person":"…"}'
omnigraph-server --cluster "file://$PWD/factory/cluster.omni" --bind 127.0.0.1:8080
```

**3. Put HTTPS in front of it.** For one machine, the Omnigraph cookbooks'
[`scripts/local-tls-gateway.py`](https://github.com/ModernRelay/omnigraph-cookbooks/blob/main/scripts/local-tls-gateway.py)
(MIT, needs Python 3.9+ and `openssl`) makes a local CA and relays
`https://localhost:8443` to the server. A real deployment terminates TLS at its
proxy instead.

```bash
export OMNIGRAPH_HOME=~/.omnigraph-factory
python3 local-tls-gateway.py --listen 127.0.0.1:8443 --upstream 127.0.0.1:8080
```

**4. Give the CLI one target per role** in `$OMNIGRAPH_HOME/config.yaml`. Each
reads its token from its own environment variable:

```yaml
version: 1
targets:
  factory-supervisor:
    kind: server
    endpoint: https://localhost:8443
    auth: {provider: token, source: {env: FACTORY_SUPERVISOR_TOKEN}}
    transport: {tls: {ca: {mode: append, file: local-tls/ca.pem}}}
  # factory-builder, factory-evaluator, factory-approver, factory-person:
  # the same, with FACTORY_BUILDER_TOKEN and so on
```

Check it with `omnigraph config validate` and
`omnigraph access --target factory-builder --graph factory --branch main`.

**5. Point the factory at it** in `factory/config.json`, then load the files once:

```json
"state": {
  "backend": "omnigraph",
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
}
```

```bash
factory state import --as person
factory preflight --as supervisor
```

Every factory command then goes to the target for its `--as` actor (default
`$FACTORY_ACTOR`, else `person`), and the server decides with
`policies/graph.policy.yaml`. The merge queue's graph merge always uses the
approver's target (or the person's, when a person runs it).

**Limits.** Inside one Claude Code session every subagent shares the
environment, so every agent can read every token. The roles then keep the
record honest and catch mistakes, but they are a boundary only when each role
runs in its own process holding only its own token. Schema changes go through
`omnigraph cluster apply` and need `main` to be the only live branch.
