---
description: Files a new factory ticket.
argument-hint: "<title> [details]"
allowed-tools: Bash(factory *)
disable-model-invocation: true
---

# Add a ticket: $ARGUMENTS

Run `factory add --title "<title>" --body "<any details given>"` from the
repository root, then `factory commit-ledger "factory: add <id>"`, and print
the new id.

If the request is about something that is broken, add `--type bug`. The line
then writes a test that reproduces it before fixing it, so the body needs the
steps, what happens, and what should happen. Ask for any that are missing.

A ticket the line can finish is small, describes behavior a user can see, and
says what done looks like. If the request is vague ("improve search") or holds
several features, say so and suggest a sharper title or a split before filing.
