---
description: Shows the factory board (every ticket by status) and the yield report.
allowed-tools: Bash(factory *)
disable-model-invocation: true
---

Run `factory board` and `factory report` from the repository root and show
both outputs. For each ticket in NEEDS-HUMAN, add one line with the reason
from its run record (`factory show <id>`), and remind the user they can
`/factory:approve <id>` or `/factory:reject <id> <reason>`.
