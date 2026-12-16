# ADR 004: Factory state coordinator

- Status: Accepted for the planned supervised path.
- Decision: Use one operator-designated local checkout as the sole coordinator for factory records and publication. Admit one active factory execution. Builder worktrees may edit product files but never write coordinator state.
- Context: Existing factory state lives inside each checkout. A linked-worktree probe showed separate locks and ledgers, so a shared lock alone would not make multiple state stores safe. The project has a small historical ticket volume and no measured sustained contention.
- Alternatives: Keep per-worktree ledgers, which permits conflicting histories. Add a distributed lease or network coordinator, which expands failure modes and deployment scope. Replace the records with SQLite transactions, which still cannot make Git and paid calls atomic.
- Rationale: One local authority has the smallest ownership surface and is reversible. Effective capacity remains one until contention data and a tested ownership protocol justify change.
- Revisit when: Measured queue delay, sustained concurrency or a requirement to coordinate multiple clones/hosts shows that one local coordinator cannot meet an explicit operating need. Any replacement must prove single-writer behavior, crash recovery and rollback first.
- Evidence: `PLAN.md` §3a; `plugins/factory/README.md`; baseline linked-worktree evidence in `PLAN.md` §1.
