---
description: Rejects a factory ticket with a reason and records what the factory should do differently in the kaizen backlog.
argument-hint: "<ticket-id> <reason>"
allowed-tools: Bash(factory *)
disable-model-invocation: true
---

# Reject $ARGUMENTS

The first word is the ticket id. The rest is the reason.

1. Run `factory set <id> rejected "<reason>"` from the repository root.
2. Record what the factory should do differently next time, not a
   restatement of the reason. Run `factory kaizen list` first. If an open item
   has the same cause, run `factory kaizen seen <K-id> <id>`. If a done item
   has the same cause, its fix did not hold: run
   `factory kaizen reopen <K-id> --form <stronger form> --evidence <id> "<why>"`.
   Otherwise run `factory kaizen add --form <form> --evidence <id> "<cause and fix>"`.
   The form is the cheapest fix that stops a repeat: `check` (a test, lint,
   hook or config rule catches it), else `rule` (a line in `CLAUDE.md` or an
   agent file), else `lesson`.
3. Run `factory commit-ledger "factory: reject <id>"`.
