# Kaizen backlog

Improvements to the factory itself, separate from the product backlog in
`factory/tickets/`. Every rejected ticket, repeated evaluator failure, or
escalation that should not have happened is a reason to add a line here.
Fix these by editing the agents, skills, hooks or config, then commit the
change like any other code.

## Open

- (example) Builders keep adding inline styles. Add a rule to `builder.md` that styles go in `public/styles.css`.
- Parallel tickets that touch the same files conflict at merge, and a ticket with no builds left goes to a human for a trivial fix (T-002 vs T-007 in `public/js/state.js`, 2026-12-02). In the `/factory` skill, don't count a merge-conflict rebuild against `maxRounds` (or allow one extra integration-only round). Have the merge queue first try `git merge main` on the branch and run checks before escalating.

## Done
