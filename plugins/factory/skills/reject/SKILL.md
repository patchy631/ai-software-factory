---
description: Rejects a factory ticket with a reason and records what the factory should do differently in the kaizen backlog.
argument-hint: "<ticket-id> <reason>"
allowed-tools: Bash(factory *)
disable-model-invocation: true
---

# Reject $ARGUMENTS

The first word is the ticket id. The rest is the reason.

1. Run `factory set <id> rejected "<reason>" --as person` from the repository root.
2. Append one line to `factory/kaizen.md` under "Open" describing what the
   factory should do differently next time (a rule for an agent, `CLAUDE.md`,
   or `factory/config.json`), not a restatement of the reason.
3. Run `factory commit-ledger "factory: reject <id>" --as person`.
