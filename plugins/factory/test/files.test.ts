// The files backend is the default and must keep behaving as it always has.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { codeBranch, factory, git, json, makeRepo } from "./helpers.ts";

describe("files backend", () => {
  const repo = makeRepo({ backend: "files" });

  it("is the backend when config has no state key", () => {
    assert.deepEqual(json(factory(repo, ["backend"])).backend, "files");
  });

  it("lists ready tickets whose dependencies are merged, by priority", () => {
    const ready = json<{ id: string; file: string }[]>(factory(repo, ["next", "5"]));
    assert.deepEqual(ready.map((t) => t.id), ["T-007", "T-012", "T-008", "T-010"]);
    assert.equal(ready[0].file, "factory/tickets/T-007.md");
  });

  it("moves a ticket, rewrites its file and appends to its run record", () => {
    assert.equal(factory(repo, ["set", "T-012", "specced", "spec", "ok"]).stdout, "T-012: ready -> specced\n");
    assert.match(readFileSync(join(repo, "factory/tickets/T-012.md"), "utf8"), /^status: specced$/m);
    const run = JSON.parse(readFileSync(join(repo, "factory/runs/T-012.json"), "utf8"));
    assert.deepEqual(run.events.map((e: { stage: string; to: string; note?: string }) => [e.stage, e.to, e.note]), [["status", "specced", "spec ok"]]);
    assert.equal(factory(repo, ["set", "T-012", "bogus"]).code, 1);
  });

  it("files new tickets with the next id", () => {
    assert.equal(factory(repo, ["add", "--title", "Export as CSV", "--body", "Make a CSV export."]).stdout.trim(), "T-013");
    assert.match(readFileSync(join(repo, "factory/tickets/T-013.md"), "utf8"), /## Request\n\nMake a CSV export\.\n$/);
  });

  it("records nothing from agents and has no claims", () => {
    const before = readdirSync(join(repo, "factory/runs")).sort();
    for (const args of [
      ["note", "T-012", "hello"],
      ["event", "T-012", "build", "{}"],
      ["evidence", "T-012", "factory/evidence/T-012/a.png"],
    ]) {
      const r = factory(repo, args, "builder");
      assert.equal(r.code, 0);
      assert.equal(json(r).recorded, false);
    }
    assert.deepEqual(readdirSync(join(repo, "factory/runs")).sort(), before);
    assert.equal(json(factory(repo, ["claim", "T-007"])).claimed, true);
    assert.equal(json(factory(repo, ["reclaim"])).reclaimed, 0);
  });

  it("refuses state commands", () => {
    assert.equal(factory(repo, ["state", "import"]).code, 1);
  });

  it("merges an approved branch and records it in the files", () => {
    codeBranch(repo, "feat-7", "seven");
    factory(repo, ["commit-ledger", "factory: test setup"]);
    assert.equal(factory(repo, ["set", "T-007", "approved"]).code, 0);
    const r = factory(repo, ["merge", "T-007", "feat-7"]);
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(json(r), { id: "T-007", result: "merged", branch: "feat-7" });
    assert.match(readFileSync(join(repo, "factory/tickets/T-007.md"), "utf8"), /^status: merged$/m);
    const run = JSON.parse(readFileSync(join(repo, "factory/runs/T-007.json"), "utf8"));
    assert.equal(run.outcome, "merged");
    assert.equal(run.events.at(-1).result, "merged");
    assert.match(git(repo, "log", "-1", "--format=%s"), /^factory: T-007 merged$/);
  });

  it("exits 3 on a git conflict and leaves main as it was", () => {
    codeBranch(repo, "feat-8", "eight", git(repo, "rev-list", "--max-parents=0", "HEAD"));
    const head = git(repo, "rev-parse", "HEAD");
    const r = factory(repo, ["merge", "T-008", "feat-8"]);
    assert.equal(r.code, 3);
    assert.equal(json(r).result, "conflict");
    assert.equal(git(repo, "rev-parse", "HEAD~1"), head);
    assert.ok(existsSync(join(repo, "factory/runs/T-008.json")));
  });
});
