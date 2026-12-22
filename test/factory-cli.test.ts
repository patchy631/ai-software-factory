import { strict as assert } from "node:assert";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";

const PLUGIN = join(import.meta.dirname, "..", "plugins", "factory");
const CLI = join(PLUGIN, "scripts", "cli.ts");
let repo: string;

function factory(...args: string[]): { code: number; out: string; err: string } {
  const r = spawnSync(process.execPath, ["--no-warnings=ExperimentalWarning", CLI, ...args], { cwd: repo, encoding: "utf8" });
  return { code: r.status ?? -1, out: r.stdout, err: r.stderr };
}

function ok(...args: string[]): string {
  const r = factory(...args);
  assert.equal(r.code, 0, `factory ${args.join(" ")} failed: ${r.err}`);
  return r.out;
}

const kaizenFile = () => readFileSync(join(repo, "factory", "kaizen.md"), "utf8");

before(() => {
  repo = mkdtempSync(join(tmpdir(), "factory-cli-"));
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: repo });
  mkdirSync(join(repo, "factory", "runs"), { recursive: true });
  mkdirSync(join(repo, "factory", "tickets"), { recursive: true });
  const config = JSON.parse(readFileSync(join(PLUGIN, "templates", "config.json"), "utf8"));
  config.commands = { ...config.commands, check: "true" };
  writeFileSync(join(repo, "factory", "config.json"), JSON.stringify(config));
  writeFileSync(join(repo, "factory", "kaizen.md"), readFileSync(join(PLUGIN, "templates", "kaizen.md"), "utf8"));
  writeFileSync(
    join(repo, "factory", "tickets", "T-001.md"),
    "---\nid: T-001\ntitle: One\nstatus: building\ntype: feature\npriority: 1\ndepends_on: []\nsource: manual\n---\nBody\n",
  );
  const event = (stage: string, data: Record<string, unknown>) => ({ at: "2026-12-01T00:00:00.000Z", stage, ...data });
  writeFileSync(
    join(repo, "factory", "runs", "T-001.json"),
    JSON.stringify({
      ticket: "T-001",
      title: "One",
      startedAt: "2026-12-01T00:00:00.000Z",
      finishedAt: "2026-12-01T00:30:00.000Z",
      outcome: "needs-human",
      events: [
        event("build", { round: 1, branch: "b1" }),
        event("evaluate", { round: 1, verdict: "FAIL", feedback: "1. no data-testid on Save" }),
        event("review", { round: 1, verdict: "FAIL", blocking: 1, minor: 0, feedback: "inline style in list.js", notes: "" }),
        event("build", { round: 2, branch: "b2" }),
        event("evaluate", { round: 2, verdict: "PASS", feedback: "" }),
        event("review", { round: 2, verdict: "PASS", blocking: 0, minor: 1, feedback: "", notes: "fit: helper belongs in dom.js" }),
        event("security", { round: 2, verdict: "ESCALATE", feedback: "new endpoint has no auth" }),
        event("merge", { result: "conflict", branch: "b2" }),
        event("needs-human", { from: "reviewing", to: "needs-human", note: "security: auth decision" }),
      ],
    }),
  );
});

after(() => rmSync(repo, { recursive: true, force: true }));

describe("factory report --json", () => {
  test("counts rounds and failures per ticket", () => {
    const { rows, totals } = JSON.parse(ok("report", "--json"));
    assert.equal(rows[0].rounds, 2);
    assert.equal(rows[0].evaluatorFails, 1);
    assert.equal(rows[0].reviewFails, 1);
    assert.equal(rows[0].securityFails, 1);
    assert.equal(rows[0].mergeConflicts, 1);
    assert.equal(rows[0].humanReason, "security: auth decision");
    assert.equal(totals.needsHuman, 1);
  });

  test("lists every failure as a signal, discarded rounds included", () => {
    const { signals } = JSON.parse(ok("report", "--json"));
    assert.deepEqual(
      signals.map((s: { stage: string }) => s.stage),
      ["evaluate", "review", "review-minor", "security", "merge", "needs-human"],
    );
    assert.equal(signals[0].round, 1);
    assert.match(signals[0].detail, /data-testid/);
  });
});

describe("factory kaizen", () => {
  test("starts empty, ignoring the template's prose and example", () => {
    assert.deepEqual(JSON.parse(ok("kaizen", "list")), { open: [], done: [] });
  });

  test("add writes a numbered item under Open", () => {
    const added = JSON.parse(ok("kaizen", "add", "--form", "check", "--evidence", "T-001", "Builders omit data-testid. Add a grep to check-edit.sh."));
    assert.deepEqual(added, { id: "K-001", form: "check", seen: 1 });
    const text = kaizenFile();
    const line = "- K-001 [check] seen 1 (T-001): Builders omit data-testid. Add a grep to check-edit.sh.";
    assert.ok(text.indexOf(line) > text.indexOf("## Open"));
    assert.ok(text.indexOf(line) < text.indexOf("## Done"));
  });

  test("seen adds new tickets once and flags recurring items", () => {
    assert.deepEqual(JSON.parse(ok("kaizen", "seen", "K-001", "T-001,T-002")), { id: "K-001", seen: 2, recurring: true });
    assert.deepEqual(JSON.parse(ok("kaizen", "seen", "K-001", "T-002")), { id: "K-001", seen: 2, recurring: true });
  });

  test("done moves the item under Done with a note", () => {
    ok("kaizen", "done", "K-001", "check-edit.sh greps new buttons for data-testid");
    const { open, done } = JSON.parse(ok("kaizen", "list"));
    assert.equal(open.length, 0);
    assert.equal(done[0].done, "check-edit.sh greps new buttons for data-testid");
    assert.ok(kaizenFile().indexOf("\n- K-001") > kaizenFile().indexOf("## Done"));
  });

  test("seen refuses a done item", () => {
    assert.equal(factory("kaizen", "seen", "K-001", "T-003").code, 1);
  });

  test("reopen requires a stronger form unless the item was already a check", () => {
    ok("kaizen", "add", "--form", "rule", "--evidence", "T-003", "Specs miss empty states. Add a rule to spec-writer.md.");
    ok("kaizen", "done", "K-002", "spec-writer.md asks for empty states");
    const weaker = factory("kaizen", "reopen", "K-002", "--form", "lesson", "--evidence", "T-004", "still missing");
    assert.equal(weaker.code, 1);
    assert.match(weaker.err, /stronger form/);
    const same = factory("kaizen", "reopen", "K-002", "--form", "rule", "--evidence", "T-004", "still missing");
    assert.equal(same.code, 1);
    assert.deepEqual(JSON.parse(ok("kaizen", "reopen", "K-002", "--form", "check", "--evidence", "T-004", "still missing")), {
      id: "K-002",
      form: "check",
      seen: 2,
    });
    const { open } = JSON.parse(ok("kaizen", "list"));
    assert.equal(open[0].id, "K-002");
    assert.match(open[0].text, /Came back \(was rule/);
    assert.equal(open[0].done, undefined);
  });

  test("reopening a check with a better check is allowed", () => {
    ok("kaizen", "reopen", "K-001", "--form", "check", "--evidence", "T-005", "grep missed icon buttons");
  });

  test("rejects bad input without touching the file", () => {
    const before = kaizenFile();
    assert.equal(factory("kaizen", "add", "--form", "wish", "--evidence", "T-001", "x").code, 1);
    assert.equal(factory("kaizen", "add", "--form", "rule", "x").code, 1);
    assert.equal(factory("kaizen", "add", "--form", "rule", "--evidence", "T-001").code, 1);
    assert.equal(factory("kaizen", "seen", "K-999", "T-001").code, 1);
    assert.equal(kaizenFile(), before);
  });

  test("keeps free-form lines it does not own", () => {
    const path = join(repo, "factory", "kaizen.md");
    writeFileSync(path, kaizenFile().replace("## Open\n", "## Open\n\n- an old free-form note\n"));
    ok("kaizen", "add", "--form", "lesson", "--evidence", "T-006", "Something new.");
    assert.match(kaizenFile(), /- an old free-form note/);
    assert.equal(JSON.parse(ok("kaizen", "list")).open.length, 3);
  });
});

describe("builder gate", () => {
  test("logs a block to the ticket's run record", () => {
    const worktree = mkdtempSync(join(tmpdir(), "factory-wt-"));
    try {
      execFileSync("git", ["init", "-q"], { cwd: worktree });
      writeFileSync(join(worktree, "dirty.txt"), "uncommitted");
      const input = JSON.stringify({ last_assistant_message: `TICKET: T-001\nWORKTREE: ${worktree}\n`, cwd: worktree });
      const out = execFileSync("bash", [join(PLUGIN, "hooks", "builder-gate.sh")], {
        input,
        encoding: "utf8",
        env: { ...process.env, CLAUDE_PROJECT_DIR: repo },
      });
      assert.equal(JSON.parse(out).decision, "block");
      const run = JSON.parse(readFileSync(join(repo, "factory", "runs", "T-001.json"), "utf8"));
      const gate = run.events.at(-1);
      assert.equal(gate.stage, "gate");
      assert.equal(gate.attempt, 1);
      assert.equal(gate.gaveUp, false);
      assert.match(gate.problems, /uncommitted changes/);
    } finally {
      rmSync(worktree, { recursive: true, force: true });
    }
  });
});
