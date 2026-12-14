---
description: A person has reviewed an escalated factory ticket and accepts it. Sends it through the merge queue.
argument-hint: "<ticket-id>"
allowed-tools: Bash(factory *)
disable-model-invocation: true
---

# Approve $ARGUMENTS

The `factory` command is the factory CLI. Run it from the repository root,
and pass `--as person` to every `factory` command (the files backend ignores it).

1. Run `factory show <id>` and find the branch of the last `build` event in
   the run record. If the ticket is not `needs-human` or has no build, say so
   and stop.
2. Run `factory preflight`. If it fails, print the problems and stop.
3. Run `factory set <id> approved "approved by human"`.
4. Run `factory merge <id> <branch>`.
   - exit 0: merged.
   - exit 3 (merge conflict with the latest default branch): run
     `factory set <id> needs-human "merge conflict with the latest default branch"`
     and tell the user to merge the default branch into `<branch>`, resolve,
     and run `/factory:approve <id>` again.
   - exit 4 (checks fail after merging): run
     `factory set <id> needs-human "checks fail on main after merge"`.
   - exit 6 (Omnigraph only: the ticket's graph branch `ticket/<id>` conflicts
     with `main`): the ticket is back to `needs-human` and the branch is kept.
     Show the user the `conflicts` from the JSON (each names a row by
     `type_name` and `entity_id`) and whether the code was merged
     (`codeMerged`). They decide which value each row keeps, write it on
     `main`, and run `/factory:approve <id>` again. When the code is already
     merged, the next merge only merges the graph.
5. Run `factory commit-ledger "factory: <id> approved by human"` and print
   one line: `<id>  merged | needs human: <reason>`.
