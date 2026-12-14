// The Omnigraph backend against a temporary local graph. Skipped when the
// `omnigraph` CLI is not installed. Verified with the version in
// factory/omnigraph/VERSION.
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { codeBranch, factory, factoryAsync, git, hasOmnigraph, json, makeRepo, omnigraph, REPO } from "./helpers.ts";

const QUERIES = join(REPO, "factory", "omnigraph", "queries");

function graphRepo(opts: { omnigraph?: Record<string, unknown>; check?: string } = {}): string {
  const repo = makeRepo({ backend: "omnigraph", ...opts });
  assert.equal(factory(repo, ["state", "init"]).code, 0);
  const r = factory(repo, ["state", "import"]);
  assert.equal(r.code, 0, r.stderr);
  return repo;
}

interface RunJson {
  outcome?: string;
  events: { stage: string; actor?: string; [k: string]: unknown }[];
}

function run(repo: string, id: string): RunJson {
  const out = factory(repo, ["show", id]).stdout;
  const text = out.split("----- run -----\n")[1].split("\n----- claim -----")[0];
  return JSON.parse(text) as RunJson;
}

describe("omnigraph backend", { skip: !hasOmnigraph && "omnigraph CLI not installed" }, () => {
  it("passes preflight and derives readiness from dependency links", () => {
    const repo = graphRepo();
    const pre = factory(repo, ["preflight"]);
    assert.equal(pre.code, 0, pre.stdout);
    assert.equal(json(pre).backend, "omnigraph");
    // T-009 waits on T-001 (rejected) and T-002 (merged), so it is not ready.
    const ready = json<{ id: string }[]>(factory(repo, ["next", "10"])).map((t) => t.id);
    assert.deepEqual(ready, ["T-007", "T-012", "T-008", "T-010"]);
    assert.match(factory(repo, ["board"]).stdout, /WAITING \(1\)\n {2}T-009 .*\(waits on T-001\)/);
  });

  it("gives a ticket to exactly one of several concurrent claims", async () => {
    const repo = graphRepo();
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) => factoryAsync(repo, ["claim", "T-007", "--holder", `run-${i}`], "supervisor")),
    );
    const winners = results.filter((r) => r.code === 0);
    assert.equal(winners.length, 1, results.map((r) => r.stdout + r.stderr).join("\n"));
    assert.ok(results.filter((r) => r.code === 5).length === 7);
    const holder = json(winners[0]).holder;
    for (const loser of results.filter((r) => r.code === 5)) assert.equal(json(loser).heldBy, holder);
    assert.ok(!json<{ id: string }[]>(factory(repo, ["next", "10"])).some((t) => t.id === "T-007"));
  });

  it("reopens a ticket whose lease expired", () => {
    const repo = graphRepo({ omnigraph: { leaseMinutes: 0.0005 } });
    assert.equal(factory(repo, ["claim", "T-008", "--holder", "crashed-run"], "supervisor").code, 0);
    assert.equal(factory(repo, ["set", "T-008", "specced"], "supervisor").code, 0);
    assert.equal(factory(repo, ["set", "T-008", "building"], "supervisor").code, 0);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
    // Another run cannot take it while the claim stands, expired or not.
    assert.equal(factory(repo, ["claim", "T-008", "--holder", "next-run"], "supervisor").code, 5);
    const r = json(factory(repo, ["reclaim"], "supervisor"));
    assert.deepEqual(r.tickets, ["T-008"]);
    assert.match(factory(repo, ["show", "T-008"]).stdout, /^status: ready$/m);
    assert.equal(json(factory(repo, ["claim", "T-008", "--holder", "next-run"], "supervisor")).claimed, true);
    assert.ok(run(repo, "T-008").events.some((e) => e.stage === "reclaim" && e.heldBy === "crashed-run"));
  });

  it("creates a ticket branch, takes agents' notes on it, and merges it with the code", () => {
    const repo = graphRepo();
    factory(repo, ["claim", "T-012"], "supervisor");
    factory(repo, ["set", "T-012", "specced"], "supervisor");
    factory(repo, ["set", "T-012", "building"], "supervisor");
    assert.ok((omnigraph(repo, ["branch", "list"]).branches as string[]).includes("ticket/T-012"));

    assert.equal(json(factory(repo, ["note", "T-012", "used", "a", "shared", "module"], "builder")).branch, "ticket/T-012");
    assert.equal(factory(repo, ["note", "T-012", "--kind", "issue", "server has no /api/statuses"], "builder").code, 0);
    assert.equal(factory(repo, ["log", "T-012", "build", '{"round":1,"branch":"feat-12"}'], "supervisor").code, 0);
    factory(repo, ["set", "T-012", "reviewing"], "supervisor");
    assert.equal(factory(repo, ["evidence", "T-012", "factory/evidence/T-012/after.png", "list"], "evaluator").code, 0);
    assert.equal(factory(repo, ["event", "T-012", "evaluate", '{"round":1,"verdict":"PASS"}'], "evaluator").code, 0);

    // Agents cannot write main, and main does not see branch rows until the merge.
    assert.equal(factory(repo, ["note", "T-007", "no branch"], "builder").code, 1);
    const notesOnMain = omnigraph(repo, ["query", "notes", "--query", join(QUERIES, "ledger.gq"), "--params", '{"id":"T-012"}']);
    assert.equal(notesOnMain.row_count, 0);
    assert.ok(run(repo, "T-012").events.some((e) => e.stage === "note" && e.actor === "builder"));

    factory(repo, ["set", "T-012", "approved"], "supervisor");
    codeBranch(repo, "feat-12", "twelve");
    const m = factory(repo, ["merge", "T-012", "feat-12"], "supervisor");
    assert.equal(m.code, 0, m.stdout + m.stderr);
    // The queue runs as the supervisor; the graph merge commit is the approver's.
    const commits = omnigraph(repo, ["commit", "list", "--limit", "10"]).commits as { actor_id?: string; merged_parent_commit_id?: string }[];
    assert.equal(commits.find((c) => c.merged_parent_commit_id)?.actor_id, "approver");
    assert.equal(commits[0].actor_id, "supervisor");
    assert.deepEqual(omnigraph(repo, ["branch", "list"]).branches, ["main"]);
    assert.equal(git(repo, "log", "-1", "--format=%s", "HEAD~0"), "factory: merge T-012 Read status labels from one shared module");

    const after = omnigraph(repo, ["query", "notes", "--query", join(QUERIES, "ledger.gq"), "--params", '{"id":"T-012"}']);
    assert.equal(after.row_count, 2);
    const r = run(repo, "T-012");
    assert.equal(r.outcome, "merged");
    const merge = r.events.findLast((e) => e.stage === "merge")!;
    assert.equal(merge.result, "merged");
    assert.equal(merge.commit, git(repo, "rev-parse", "--short", "HEAD"));
    const actors = (merge.graphBranchCommits as { actor: string }[]).map((c) => c.actor);
    assert.ok(actors.includes("builder") && actors.includes("evaluator"));
    assert.match(factory(repo, ["show", "T-012"]).stdout, /^status: merged$/m);
  });

  it("escalates a graph conflict found before the code merge, and merges after a person resolves it", () => {
    const repo = graphRepo();
    factory(repo, ["claim", "T-010"], "supervisor");
    factory(repo, ["set", "T-010", "building"], "supervisor");
    // The same row written differently on main and on the ticket branch.
    const write = (branch: string | undefined, body: string) =>
      omnigraph(repo, [
        "mutate", "add_note", "--query", join(QUERIES, "mutations.gq"), "--as", "person",
        "--params", JSON.stringify({ id: "T-010", note: "T-010/note/shared", kind: "note", body, at: "2026-12-14T00:00:00.000Z" }),
        ...(branch ? ["--branch", branch] : []),
      ]);
    write("ticket/T-010", "from the branch");
    write(undefined, "from main");
    factory(repo, ["set", "T-010", "approved"], "supervisor");
    codeBranch(repo, "feat-10", "ten");
    const head = git(repo, "rev-parse", "HEAD");

    const m = factory(repo, ["merge", "T-010", "feat-10"], "approver");
    assert.equal(m.code, 6, m.stdout + m.stderr);
    const out = json<{ codeMerged: boolean; conflicts: { kind: string; entity_id: string }[] }>(m);
    assert.equal(out.codeMerged, false);
    assert.equal(out.conflicts[0].entity_id, "T-010/note/shared");
    assert.equal(git(repo, "rev-parse", "HEAD~0"), head, "no code merged");
    assert.match(factory(repo, ["show", "T-010"]).stdout, /^status: needs-human$/m);
    assert.ok((omnigraph(repo, ["branch", "list"]).branches as string[]).includes("ticket/T-010"), "branch kept");
    const escalation = run(repo, "T-010").events.findLast((e) => e.stage === "needs-human")!;
    assert.equal(escalation.result, "graph-conflict");
    assert.equal((escalation.conflicts as unknown[]).length, 1);

    // A person makes main agree with the branch, then approves again.
    write(undefined, "from the branch");
    factory(repo, ["set", "T-010", "approved", "approved by human"], "person");
    const again = factory(repo, ["merge", "T-010", "feat-10"], "person");
    assert.equal(again.code, 0, again.stdout + again.stderr);
    assert.match(factory(repo, ["show", "T-010"]).stdout, /^status: merged$/m);
  });

  it("escalates a graph conflict that appears after the code merged, and finishes without merging code twice", () => {
    // The check runs between the graph dry run and the graph merge; here it
    // writes a conflicting row on main, as another process could.
    const conflict = (body: string) =>
      `omnigraph mutate add_note --query ${join(QUERIES, "mutations.gq")} --target factory/state.omni --as person --json ` +
      `--params '${JSON.stringify({ id: "T-008", note: "T-008/note/race", kind: "note", body, at: "2026-12-14T00:00:00.000Z" })}' >/dev/null`;
    const repo = graphRepo({ check: `test -f .no-race || ${conflict("main wins")}` });
    factory(repo, ["claim", "T-008"], "supervisor");
    factory(repo, ["set", "T-008", "building"], "supervisor");
    omnigraph(repo, [
      "mutate", "add_note", "--query", join(QUERIES, "mutations.gq"), "--as", "builder", "--branch", "ticket/T-008",
      "--params", JSON.stringify({ id: "T-008", note: "T-008/note/race", kind: "note", body: "branch wins", at: "2026-12-14T00:00:00.000Z" }),
    ]);
    factory(repo, ["set", "T-008", "approved"], "supervisor");
    codeBranch(repo, "feat-8", "eight");

    const m = factory(repo, ["merge", "T-008", "feat-8"], "approver");
    assert.equal(m.code, 6, m.stdout + m.stderr);
    const out = json<{ codeMerged: boolean; commit: string }>(m);
    assert.equal(out.codeMerged, true);
    assert.equal(out.commit, git(repo, "rev-parse", "--short", "HEAD"));
    assert.match(factory(repo, ["show", "T-008"]).stdout, /^status: needs-human$/m);
    assert.ok((omnigraph(repo, ["branch", "list"]).branches as string[]).includes("ticket/T-008"), "branch kept");

    // Resolve on main, then approve again: the code is already in, so only the graph merges.
    git(repo, "commit", "-q", "--allow-empty", "-m", "unrelated");
    omnigraph(repo, [
      "mutate", "add_note", "--query", join(QUERIES, "mutations.gq"), "--as", "person",
      "--params", JSON.stringify({ id: "T-008", note: "T-008/note/race", kind: "note", body: "branch wins", at: "2026-12-14T00:00:00.000Z" }),
    ]);
    const merges = git(repo, "log", "--merges", "--oneline").split("\n").length;
    factory(repo, ["set", "T-008", "approved"], "person");
    const again = factory(repo, ["merge", "T-008", "feat-8"], "person");
    assert.equal(again.code, 0, again.stdout + again.stderr);
    assert.equal(git(repo, "log", "--merges", "--oneline").split("\n").length, merges, "no second code merge");
    assert.match(factory(repo, ["show", "T-008"]).stdout, /^status: merged$/m);
    assert.deepEqual(omnigraph(repo, ["branch", "list"]).branches, ["main"]);
  });

  it("round-trips the repository's tickets, specs and runs through import and export byte for byte", () => {
    const repo = graphRepo();
    const out = mkdtempSync(join(tmpdir(), "factory-export-"));
    const r = factory(repo, ["state", "export", "--out", out]);
    assert.equal(r.code, 0, r.stderr);
    for (const sub of ["tickets", "specs", "runs"]) {
      const original = readdirSync(join(REPO, "factory", sub)).filter((f) => /^T-\d+\.(md|json)$/.test(f)).sort();
      assert.deepEqual(readdirSync(join(out, sub)).sort(), original, sub);
      for (const f of original)
        assert.equal(readFileSync(join(out, sub, f), "utf8"), readFileSync(join(REPO, "factory", sub, f), "utf8"), `${sub}/${f}`);
    }
  });

  it("exports notes and evidence as run events, and imports them back", () => {
    const repo = graphRepo();
    factory(repo, ["claim", "T-007"], "supervisor");
    factory(repo, ["set", "T-007", "building"], "supervisor");
    factory(repo, ["note", "T-007", "--kind", "issue", "found a bug"], "builder");
    factory(repo, ["evidence", "T-007", "factory/evidence/T-007/after.png", "dark"], "evaluator");
    assert.equal(factory(repo, ["state", "export"]).code, 0);
    const exported = JSON.parse(readFileSync(join(repo, "factory", "runs", "T-007.json"), "utf8")) as RunJson;
    assert.ok(exported.events.some((e) => e.stage === "note" && e.kind === "issue" && e.actor === "builder"));
    assert.ok(exported.events.some((e) => e.stage === "evidence" && e.path === "factory/evidence/T-007/after.png"));

    const second = makeRepo({ backend: "omnigraph" });
    factory(second, ["state", "init"]);
    const imported = json<{ imported: Record<string, number> }>(factory(second, ["state", "import", "--from", join(repo, "factory")]));
    assert.equal(imported.imported.notes, 1);
    assert.equal(imported.imported.evidence, 1);
  });
});
