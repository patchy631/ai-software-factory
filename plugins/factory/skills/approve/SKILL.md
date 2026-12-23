---
description: A person has reviewed an escalated factory ticket and accepts it. Sends it through the merge queue.
argument-hint: "<ticket-id>"
allowed-tools: Bash(factory *)
disable-model-invocation: true
---

# Approve $ARGUMENTS

The `factory` command is the factory CLI. Run it from the repository root.

1. Run `factory show <id>` and find the branch of the last `build` event in
   the run record. If the ticket is not `needs-human` or has no build, say so
   and stop.
2. Run `factory preflight`. If it fails, print the problems and stop.
3. Run `factory approve <id>`. It records the commit the person is accepting,
   so if the branch changes afterwards it has to be approved again.
4. Run `factory merge <id> <branch>`.
   - exit 0: merged.
   - exit 3 (merge conflict with the latest default branch): run
     `factory set <id> needs-human "merge conflict with the latest default branch"`
     and tell the user to merge the default branch into `<branch>`, resolve,
     and run `/factory:approve <id>` again.
   - exit 4 (checks fail after merging): run
     `factory set <id> needs-human "checks fail on main after merge"`.
   - exit 5 (refused): run `factory set <id> needs-human "merge refused: <problems>"`
     and print the problems.
5. Run `factory commit-ledger "factory: <id> approved by human"` and print
   one line: `<id>  merged | needs human: <reason>`.
