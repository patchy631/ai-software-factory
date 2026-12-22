# Kaizen backlog

Improvements to the factory itself, separate from the product backlog in
`factory/tickets/`. The retro station at the end of every `/factory:run`,
and every `/factory:reject`, records here through `factory kaizen`. Don't
edit the item lines by hand; use the CLI so their format stays readable.

Each item is one line:

    - K-001 [check] seen 2 (T-006, T-011): <cause>. <concrete fix>.

The form is the cheapest fix that stops a repeat, strongest first:
`check` (a test, lint step, `editChecks` entry, hook or `alwaysEscalate`
path catches it), `rule` (a line in `CLAUDE.md` or one agent's file), or
`lesson` (judgment nothing else can carry). `seen` counts the tickets that
hit the cause; fix items seen twice or more first.

When you've made the fix, run `factory kaizen done <K-id> "<what changed>"`.
If a done item comes back, the retro reopens it with a stronger form.

## Open

## Done
