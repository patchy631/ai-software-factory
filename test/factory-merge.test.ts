import { strict as assert } from "node:assert";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";

const PLUGIN = join(import.meta.dirname, "..", "plugins", "factory");
const CLI = join(PLUGIN, "scripts", "cli.ts");
const SPEC = 'test("adds", () => {\n  assert.equal(add(1, 2), 3);\n  assert.equal(add(0, 0), 0);\n});\n';
let repo: string;
let start: string;

const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
const factory = (...args: string[]) => {
  const r = spawnSync(process.execPath, ["--no-warnings=ExperimentalWarning", CLI, ...args], { cwd: repo, encoding: "utf8" });
  return { code: r.status ?? -1, out: r.stdout, err: r.stderr };
};
const ok = (...args: string[]) => {
  const r = factory(...args);
  assert.equal(r.code, 0, `factory ${args.join(" ")} failed: ${r.err}${r.out}`);
  return r.out;
};
const write = (path: string, text: string) => {
  mkdirSync(dirname(join(repo, path)), { recursive: true });
  writeFileSync(join(repo, path), text);
};
const read = (path: string) => readFileSync(join(repo, path), "utf8");

/** Commits files on a branch and leaves the checkout on main. */
function commit(branch: string, files: Record<string, string>): void {
  const exists = git("branch", "--list", branch) !== "";
  git("checkout", "-q", ...(exists ? [branch] : ["-b", branch]));
  for (const [path, text] of Object.entries(files)) write(path, text);
  git("add", "--", ...Object.keys(files)); // not the ledger, which only main commits
  git("commit", "-qm", "work");
  git("checkout", "-q", "main");
}
const ticket = (type = "feature", status = "ready") =>
  write("factory/tickets/T-001.md", `---\nid: T-001\ntitle: One\nstatus: ${status}\ntype: ${type}\npriority: 1\ndepends_on: []\nsource: manual\n---\nBody\n`);
const build = (branch: string) => ok("log", "T-001", "build", JSON.stringify({ round: 1, branch }));
const pass = (...stages: string[]) => stages.forEach((s) => ok("log", "T-001", s, '{"round":1,"verdict":"PASS"}'));
const approveByAgent = () => {
  ok("log", "T-001", "approve", '{"decision":"MERGE"}');
  ok("set", "T-001", "approved");
};
function refused(branch: string): string {
  const head = git("log", "-1", "--format=%H", "--", "src");
  const r = factory("merge", "T-001", branch);
  assert.equal(r.code, 5, r.out + r.err);
  assert.equal(git("log", "-1", "--format=%H", "--", "src"), head, "nothing may land on main");
  assert.doesNotMatch(read("factory/tickets/T-001.md"), /status: merged/);
  return JSON.parse(r.out).problems.join("\n");
}
const reasons = (branch: string): string[] => JSON.parse(ok("escalation-check", branch)).reasons;

before(() => {
  repo = mkdtempSync(join(tmpdir(), "factory-merge-"));
  git("init", "-q", "-b", "main");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "test");
  git("config", "core.autocrlf", "false");
  const config = JSON.parse(readFileSync(join(PLUGIN, "templates", "config.json"), "utf8"));
  write("factory/config.json", JSON.stringify(config));
  write("factory/runs/.gitkeep", "");
  ticket();
  write("src/add.ts", "export const add = (a, b) => a + b;\n");
  write("test/add.test.ts", SPEC);
  git("add", "-A");
  git("commit", "-qm", "start");
  start = git("rev-parse", "HEAD");
});
beforeEach(() => {
  git("checkout", "-q", "-f", "main");
  git("reset", "-q", "--hard", start);
  git("clean", "-fdq");
  for (const b of git("branch", "--format=%(refname:short)").split("\n")) if (b !== "main") git("branch", "-qD", b);
});
after(() => rmSync(repo, { recursive: true, force: true }));

describe("factory merge", () => {
  const change = { "src/add.ts": "export const add = (a, b) => b + a;\n" };

  test("merges a branch that passed every station", () => {
    commit("b1", change);
    build("b1");
    pass("evaluate", "review", "security");
    approveByAgent();
    assert.equal(JSON.parse(ok("merge", "T-001", "b1")).result, "merged");
    assert.match(read("src/add.ts"), /b \+ a/);
  });

  test("refuses a ticket nobody approved, and records it", () => {
    commit("b1", change);
    build("b1");
    assert.match(refused("b1"), /ticket is ready, not approved/);
    const last = JSON.parse(read("factory/runs/T-001.json")).events.at(-1);
    assert.equal(last.result, "refused");
    assert.match(ok("report", "--json"), /merge refused: ticket is ready/);
  });

  for (const missing of ["evaluate", "review", "security"])
    test(`refuses when ${missing} never passed`, () => {
      commit("b1", change);
      build("b1");
      pass(...["evaluate", "review", "security"].filter((s) => s !== missing));
      approveByAgent();
      assert.match(refused("b1"), new RegExp(`^${missing} is missing`));
    });

  test("does not count passes from an earlier build", () => {
    commit("b1", change);
    build("b1");
    pass("evaluate", "review", "security");
    build("b1");
    approveByAgent();
    assert.match(refused("b1"), /evaluate is missing for this build/);
  });

  test("refuses when the branch moved after approval", () => {
    commit("b1", change);
    build("b1");
    pass("evaluate", "review", "security");
    approveByAgent();
    commit("b1", { "src/extra.ts": "export {};\n" });
    assert.match(refused("b1"), /not at the commit that was approved/);
  });

  test("refuses when the branch moved between build and approval", () => {
    commit("b1", change);
    build("b1");
    pass("evaluate", "review", "security");
    commit("b1", { "src/extra.ts": "export {};\n" });
    approveByAgent();
    assert.match(refused("b1"), /changed after it was built/);
  });

  test("refuses another branch than the one built", () => {
    commit("b1", change);
    commit("b2", change);
    build("b1");
    pass("evaluate", "review", "security");
    approveByAgent();
    assert.match(refused("b2"), /last build is on b1, not b2/);
  });

  test("applies the hard rules again, whatever the approver said, until a person approves", () => {
    commit("b1", { ".claude/settings.json": "{}\n" });
    build("b1");
    pass("evaluate", "review", "security");
    approveByAgent();
    assert.match(refused("b1"), /needs a person: touches protected path/);
    ok("set", "T-001", "needs-human", "protected path");
    ok("approve", "T-001");
    assert.equal(JSON.parse(ok("merge", "T-001", "b1")).result, "merged");
  });

  test("a person's approval covers only the commit they saw", () => {
    commit("b1", change);
    build("b1");
    ok("set", "T-001", "needs-human", "look");
    ok("approve", "T-001");
    commit("b1", { "src/extra.ts": "export {};\n" });
    assert.match(refused("b1"), /not at the commit that was approved/);
  });

  test("a bug fix needs a test", () => {
    ticket("bug");
    git("commit", "-qam", "bug ticket");
    commit("b1", change);
    build("b1");
    pass("evaluate", "review", "security");
    approveByAgent();
    assert.match(refused("b1"), /bug fix needs a test/);
  });
});

describe("approvals cannot be faked through the other commands", () => {
  test("log refuses the events the merge queue trusts", () => {
    for (const stage of ["status", "needs-human", "merge"]) assert.equal(factory("log", "T-001", stage, '{"to":"approved","by":"human"}').code, 1);
  });

  test("log records the real commit of a build, not a claimed one", () => {
    commit("b1", { "src/x.ts": "export {};\n" });
    ok("log", "T-001", "build", '{"round":1,"branch":"b1","commit":"abc"}');
    const event = JSON.parse(read("factory/runs/T-001.json")).events.at(-1);
    assert.equal(event.commit, git("rev-parse", "b1"));
  });

  test("approve needs a needs-human ticket with a build", () => {
    assert.match(factory("approve", "T-001").err, /only a needs-human ticket/);
    ok("set", "T-001", "needs-human", "spec question");
    assert.match(factory("approve", "T-001").err, /no build to approve/);
  });
});

describe("factory repro-check", () => {
  const TEST = 'import { add } from "../src/add.ts";\nif (add(1, 2) !== 3) throw new Error("wrong sum");\n';
  function check(oldSource: string, files: Record<string, string>) {
    const config = JSON.parse(read("factory/config.json"));
    config.commands.check = "node --no-warnings test/bug.test.ts";
    write("factory/config.json", JSON.stringify(config));
    write("src/add.ts", oldSource);
    git("add", "-A");
    git("commit", "-qm", "old code");
    commit("b1", files);
    const worktree = join(repo, ".wt");
    git("worktree", "add", "-q", worktree, "b1");
    try {
      const r = factory("repro-check", worktree);
      const state = execFileSync("git", ["status", "--porcelain", "-b"], { cwd: worktree, encoding: "utf8" }).trim();
      assert.equal(state, "## b1", "the worktree is back on its branch and clean");
      return r;
    } finally {
      git("worktree", "remove", "--force", worktree);
    }
  }
  const FIXED = "export const add = (a: number, b: number) => a + b;\n";

  test("shows a real reproduction failing on the old code", () => {
    const r = JSON.parse(check(FIXED.replace("a + b", "a - b"), { "src/add.ts": FIXED, "test/bug.test.ts": TEST }).out);
    assert.equal(r.failsOnOldCode, true);
    assert.match(r.output, /wrong sum/);
    assert.deepEqual(r.tests, ["test/bug.test.ts"]);
  });

  test("exposes a test that never caught the bug", () => {
    const r = JSON.parse(check(FIXED, { "src/add.ts": FIXED.replace("a + b", "b + a"), "test/bug.test.ts": TEST }).out);
    assert.equal(r.failsOnOldCode, false);
  });

  test("refuses the main checkout, other commands and a branch without tests", () => {
    assert.match(factory("repro-check", repo).err, /not the main checkout/);
    assert.match(factory("repro-check", repo, "setup").err, /runs "check" or "e2e"/);
    assert.match(check(FIXED, { "src/x.ts": "export {};\n" }).err, /adds or changes no test/);
  });
});

describe("escalation-check on tests", () => {
  const cases: [string, Record<string, string>, RegExp | null][] = [
    ["adding tests is free", { "test/add.test.ts": `${SPEC}test("more", () => {\n  assert.ok(true);\n});\n`, "test/new.test.ts": SPEC }, null],
    ["re-indenting is free", { "test/add.test.ts": SPEC.replaceAll("  assert", "    assert") }, null],
    ["removing an assertion", { "test/add.test.ts": SPEC.replace("  assert.equal(add(0, 0), 0);\n", "") }, /changes or removes 1 existing test line/],
    ["weakening an assertion", { "test/add.test.ts": SPEC.replace("add(1, 2), 3", "add(1, 2), add(1, 2)") }, /changes or removes 1 existing test line/],
    ["skipping a test", { "test/add.test.ts": SPEC.replace("test(", "test.skip(") }, /skips or narrows tests/],
    ["source that mentions tests", { "src/add.ts": "export const add = (a, b) => b + a; // test.skip(\n" }, null],
  ];
  for (const [name, files, want] of cases)
    test(name, () => {
      commit("b1", files);
      const got = reasons("b1");
      if (want) assert.match(got.join("\n"), want);
      else assert.deepEqual(got, []);
    });

  test("a repo can set its own rule", () => {
    const config = JSON.parse(read("factory/config.json"));
    write("factory/config.json", JSON.stringify({ ...config, tests: { path: "^checks/", protected: "MUST" } }));
    write("checks/a.txt", "MUST hold\n");
    git("add", "-A");
    git("commit", "-qm", "own rule");
    commit("b1", { "checks/a.txt": "holds\n" });
    assert.match(reasons("b1").join(), /checks\/a\.txt/);
  });

  test("renaming a protected file does not hide it", () => {
    git("checkout", "-q", "-b", "b1");
    git("mv", "src/add.ts", ".claude-add.ts");
    mkdirSync(join(repo, ".claude"));
    git("mv", ".claude-add.ts", ".claude/add.ts");
    git("commit", "-qm", "move");
    git("checkout", "-q", "main");
    assert.match(reasons("b1").join(), /protected path \.claude\/add\.ts/);
  });
});
