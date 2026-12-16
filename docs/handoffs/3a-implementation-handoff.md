# Fresh-context implementation handoff: PLAN.md §3a

Continue implementing milestone **3a, “Choose and prove ownership,”** in this repository. Work to completion for 3a, including implementation, disposable-clone proof, bounded validation, and an evidence-based handoff. Do not stop at a plan or code review.

## Mission

Implement and prove the smallest reliable single-coordinator ownership boundary specified in `PLAN.md` §3a and accepted by `docs/decisions/004-coordinator.md`. Treat the roadmap and ADR as the product requirements. The authority must remain inactive in the operating checkout: build and rehearse in disposable clones/worktrees. Do not perform milestone 3b or later cutover work.

## Starting context

- The active roadmap is `PLAN.md`; read §3a in full and relevant adjacent sections before editing.
- ADR 004 is accepted: one operator-designated local checkout, one active factory execution, builders may edit product files in linked worktrees, and builders never write coordinator state. Do not reopen this decision.
- Milestones 2c and 2d are already implemented in the current workspace. Prior `batch-slice -- npm run check` passed 78 tests, typecheck, and import-graph check; `git diff --check` passed. Treat this as historical evidence, not proof for new changes.
- The worktree has extensive staged, unstaged, and untracked user work, including `PLAN.md`, ADRs, factory scripts, tests, documentation, and generated data. Preserve all of it. Do not reset, clean, overwrite, stage, commit, or push unrelated changes. Do not assume untracked files are disposable.
- Do not run a live dispatch, merge, listener, or coordinator activation in the operating checkout. Live dispatch remains disabled until its planned qualification.
- Do not commit or push.

## Required workflow

1. Establish the exact starting state. Read applicable `AGENTS.md` files, `git status --short`, `git diff --stat`, and both staged and unstaged diffs. Inspect `PLAN.md` §3a, ADR 004, the factory CLI, listener, hooks, skills, state layout, and existing tests. Preserve existing edits and adapt around them.
2. Use the installed `$tiltrank` skill for genuine implementation decisions that remain open after reading the accepted plan and ADR. Find and read its current instructions before applying it. Rank concrete alternatives against explicit criteria and use its result to choose; retain the ranking and rationale in the implementation evidence. Do not use Tiltrank to reopen ADR 004 or decisions already fixed by §3a. If a choice is prescribed, follow the prescription.
3. Delegate bounded, non-overlapping work to Codex subagents using:
   `"$HOME/Documents/claude-delegate/bin/codex-delegate" -m gpt-6.1-terra -e xhigh`
   Give each subagent a concrete deliverable, its file ownership or read-only scope, the repository path, and the instruction to preserve all existing work. Useful parallel scopes include code-path inventory and mutation-entry-point audit, adversarial proof/test design, and an independent review of the proposed fencing/locking design. Do not let subagents concurrently edit overlapping files or run unbounded batch jobs. Review every delegated result; the coordinator owns integration and final correctness.
4. Implement 3a only. Route every state mutation—including CLI commands, listeners, hooks, and skills that request changes—through the coordinator, or fail closed with the coordinator location. Route live reads to the registered coordinator and report the source revision; label offline snapshots explicitly.
5. Registration must identify the canonical checkout and repository beneath the resolved absolute Git common directory, outside tracked paths. On every mutation, validate it against Git’s worktree list, branch, and common directory. Missing, moved, or conflicting registration must fail closed until explicit idle re-registration. Do not auto-elect a replacement. Scope is one local Git repository on one host; independent clones remain read-only until explicit reconciled handover.
6. Use a short exclusive writer lock in the Git common directory with owner identity, process start identity, and nonce. Under lock, verify expected history head and revision, then publish a reservation or result and update projections. Release it before model calls, merges, tests, or human waiting. The durable active operation—not a held lock—excludes competing dispatch and merge. Busy responses may allow only read-only status, cancellation requests, or the matching continuation/recovery. No lease expiry, heartbeat takeover, or timeout takeover.
7. Release the execution slot at a durable human handoff only after workers are quiescent; revalidate before resuming. Recover a stalled lock only after verifying the owner is dead and while serialized against other recoverers. If owner identity or child liveness is uncertain, block. Fence stale completions with operation ID, generation, and expected revision.
8. Reproduce and prove the protocol only in disposable clones/worktrees. Keep test fixtures, test-owned state, and generated evidence out of the operating checkout’s live factory state. Keep effective capacity at one even if legacy `maxParallel` is three; report both values.
9. Run focused checks, then the appropriate full checks. Every test, scan, race, benchmark, evaluation, or browser run must be invoked as `batch-slice -- <command>`; fan-out must be inside one wrapper with parallelism no greater than three. After each batch run, record `systemctl --user show batch.slice -p MemoryPeak`. Do not bypass the wrapper or alter its limits.
10. Review the final diff and `git status --short`; verify all changes are limited to 3a and its evidence, with no activation, cutover, staging, commit, or push.

## Minimum proof obligations

In a throwaway clone, retain reproducible commands and results for each case below:

- Demonstrate why independent checkouts have independent locks/ledgers, then race two CLI processes in one checkout and two linked worktrees. Exactly one reservation is accepted; there is one authoritative history.
- A worker-side mutation is rejected from linked worktrees through every relevant mutation entry point; read-only status resolves to the coordinator and identifies its revision. Offline status is clearly marked as a snapshot.
- Registration checks reject a missing, moved, or conflicting coordinator; verify canonical path, common directory, branch, and worktree membership. Explicit idle re-registration and explicit reconciled handover work; no automatic election occurs.
- A long gate and suspended owner retain the durable active slot without holding the short writer lock. Competing dispatch/merge is busy. Cancellation and matching continuation follow the specified rules.
- Stale replies/completions are rejected using operation ID, generation, and expected revision.
- Competing recovery attempts serialize. A verified dead owner can be recovered explicitly; a dead parent with a live child, uncertain identity/liveness, and elapsed time alone all remain blocked.
- Verify operations work across linked worktrees of the same local repository and reject treating another clone, host, or network filesystem as shared authority.
- Show recovery leaves one authoritative history and does not publish partial or conflicting projections.

Add or update tests where they give durable regression coverage. Keep failure cases as first-class assertions. Do not claim a scenario passed unless the recorded command produced that result.

## Scope boundaries

- This task ends at 3a. Do not implement the 3b writer or record formats, 3c publication/recovery format work beyond what 3a ownership proof strictly needs, milestone 4 guarded delivery commands, or any operating-repository cutover.
- Capture and preserve the required **P1 baseline against the old CLI before any `set` retirement**. Do not retire `set` here. If capturing the baseline is not possible without crossing the 3a boundary, report the exact blocker and leave it open for its planned milestone.
- Keep live dispatch disabled. Do not contact external services or execute paid model calls through the product.
- Do not introduce a distributed lease service or treat a common lock over separate ledgers as sufficient. Any genuinely unresolved design alternative must be evaluated with Tiltrank, bounded by the accepted ADR and milestone scope.

## Completion report

At completion, summarize:

- The coordinator/registration/fencing behavior implemented and the relevant files changed.
- Each proof obligation and its exact command, result, and evidence location.
- Focused/full validation results and `batch.slice` `MemoryPeak` after each batch run.
- The Tiltrank decisions actually needed, their criteria, ranking, and resulting choice; say explicitly when the accepted plan left no open architectural choice.
- Whether P1 baseline is captured, with its location, or the precise remaining blocker.
- Any 3a criteria still unmet and the smallest next action to finish them.
- Confirmation that the operating checkout’s writer was not activated and no files were staged, committed, or pushed.

## Progress checkpoint — 2026-12-16

This checkpoint records partial implementation only. Milestone 3a is **not complete**; do not activate a writer or re-enable live dispatch.

### Implemented in this checkpoint

- Added a coordinator registration record and execution state beneath the resolved Git common directory in `plugins/factory/scripts/coordinator.ts`. Registration records the canonical checkout, branch, common directory, timestamp and generation; registration is explicit, checks worktree membership and branch, and re-registration/handover requires an idle state and, for a different checkout, the prior reconciled HEAD.
- Added an exclusive short writer lock with PID, Linux process start identity and nonce; guarded ordinary CLI writes and acquired a durable active-operation slot around merges. Operation controls expose begin, handoff, resume, cancellation request, finish and explicit recovery; stale operation ID, generation or expected-revision requests fail closed. Handoff refuses registered live children.
- Routed reads to the registered checkout when present, added `sourceRevision` and snapshot labels to read envelopes, and added `coordinator-register` and `coordinator-status` commands. The reported effective capacity is one while retaining the configured `maxParallel` value.
- Disabled live listener polling and live station dispatch in the run skill pending qualification. Updated the factory README to describe explicit registration and the current limits.
- Added disposable-repository regression tests for registration, linked-worktree reads, moved/conflicting roots, lock contention, one-winner reservation races, stale completions and explicit recovery behavior.

### Evidence from this checkpoint

- `batch-slice -- node --no-warnings=ExperimentalWarning --test --test-concurrency=1 test/factory/coordinator.test.ts test/factory/policy.test.ts` passed 12 tests; `batch.slice` `MemoryPeak=6848856064`.
- `batch-slice -- npm run check` passed typecheck, import-graph check (zero cycles) and all 86 unit tests; `batch.slice` `MemoryPeak=6848856064`.
- `git diff --check` passed. The workspace remains dirty with pre-existing staged, unstaged and untracked work; no files were staged, committed or pushed by this task.
- P1 baseline evidence already exists at `test/factory/report-baseline.md`; its captured command is `batch-slice -- npm run factory -- report`. The `set` command was not retired.
- ADR 004 and §3a prescribe the architecture; no open architecture choice remained for Tiltrank to rank. The installed Tiltrank skill was read but not invoked.

### Remaining 3a work

- Integrate active-operation identity, generation and expected revision across the complete run lifecycle, including ticket selection, all station replies, durable handoff, quiescence, continuation and cancellation. The current generic operation controls are not yet bound to the run skill, and child process identities are not durably tracked or independently verified at handoff.
- Complete verified dead-owner and stalled-writer recovery, including competing recoverers, dead-parent/live-child, uncertain identity, PID reuse and elapsed-time-only rejection. The current focused recovery test covers a live child and one manually simulated dead owner only.
- Add independent-clone and linked-worktree races, cross-clone handover reconciliation, stale registration and missing/moved/conflicting registration probes in a reproducible disposable-clone proof. The existing suite does not prove one authority across separate clones or race two linked worktrees.
- Ensure every listener, hook and skill mutation follows the same ownership boundary, then rehearse recovery without partial/conflicting projections. The live listener and run skill are deliberately blocked until this is complete.
- Re-run the required proof matrix after those gaps close. Do not infer milestone completion from the passing unit suite; no full 3a qualification matrix was run in this checkpoint.
