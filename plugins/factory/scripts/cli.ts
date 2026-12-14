// The factory's deterministic half. Agents decide; this script records,
// selects, and merges, so those steps behave the same on every run.
//
//   factory <command> [args]        (inside Claude Code, from the plugin's bin/)
//   node scripts/cli.ts <command>   (anywhere else; run it from your repository)
//
// Commands
//   preflight                       check the main checkout is ready to run the line
//   board                           show every ticket grouped by status
//   next [n]                        JSON list of up to n tickets ready to start
//   show <id>                       print a ticket, its spec, and its run record
//   set <id> <status> [note]        move a ticket to a new status
//   add --title <t> [--body <b>] [--body-file <f>] [--source <s>] [--type <t>] [--discovered-from <id>]
//   log <id> <stage> [json]         append an event to the ticket's run record
//   escalation-check <branch>       hard rules the approver must respect (JSON)
//   merge <id> <branch>             merge one approved branch (the merge queue)
//   commit-ledger [message]         commit changes under factory/
//   report                          yield, rework and escalation numbers
//   claim <id> [--holder h] [--lease minutes]   take a ticket for this run (exit 5 if held)
//   release <id> [--holder h]       give a claim back
//   reclaim                         reopen tickets whose claim lease ran out
//   note <id> [--kind issue] <text> record a note or a discovered issue
//   event <id> <stage> [json]       record an event (agents; `log` is the supervisor's)
//   evidence <id> <path> [caption]  record where a piece of evidence is
//   history [id]                    who changed the ledger, and when
//   backend                         which state backend this repository uses
//   state init|import|export [--out dir]   create, fill or leave an Omnigraph graph
//
// Every command takes --as <supervisor|builder|evaluator|approver|person>.
// The state backend is set in factory/config.json ("state"); files is the default.
import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { FilesLedger } from "./ledger-files.ts";
import { OmnigraphLedger } from "./ledger-omnigraph.ts";
import { Exit, STATUSES, type Config, type Ledger, type Status } from "./ledger.ts";
import { OmnigraphError } from "./omnigraph.ts";
import { git, ROOT } from "./util.ts";

const FACTORY = join(ROOT, "factory");
const RUNS = join(FACTORY, "runs");

const CONFIG_PATH = join(FACTORY, "config.json");
if (!existsSync(CONFIG_PATH)) {
  console.error(`factory: ${CONFIG_PATH} not found. Run /factory:init in this repository first.`);
  process.exit(1);
}
const config = JSON.parse(readFileSync(CONFIG_PATH, "utf8")) as Config;

// --as <actor> may appear anywhere; it names who is writing.
const argv = process.argv.slice(2);
let actor = process.env.FACTORY_ACTOR || "person";
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === "--as" && argv[i + 1]) {
    actor = argv[i + 1];
    argv.splice(i, 2);
    break;
  }
  if (argv[i].startsWith("--as=")) {
    actor = argv[i].slice(5);
    argv.splice(i, 1);
    break;
  }
}

const backend = config.state?.backend ?? "files";
let cachedLedger: Ledger | undefined;
function ledger(): Ledger {
  cachedLedger ??= backend === "omnigraph" ? new OmnigraphLedger(config, actor) : new FilesLedger();
  return cachedLedger;
}

// ---------- git helpers ----------

function dirtyOutsideFactory(): string[] {
  const lines = git(["status", "--porcelain"]).out.split("\n").filter(Boolean);
  return lines.map((l) => l.slice(3)).filter((p) => !p.startsWith("factory/"));
}

// ---------- commands ----------

function preflight(): void {
  const problems: string[] = [];
  const branch = git(["branch", "--show-current"]).out;
  if (branch !== config.defaultBranch) problems.push(`main checkout is on '${branch}', expected '${config.defaultBranch}'`);
  const dirty = dirtyOutsideFactory();
  if (dirty.length) problems.push(`uncommitted changes outside factory/: ${dirty.join(", ")}`);
  if (existsSync(join(ROOT, "package.json")) && !existsSync(join(ROOT, "node_modules")))
    problems.push(`dependencies missing, run: ${config.commands.setup}`);
  const ignore = existsSync(join(ROOT, ".gitignore")) ? readFileSync(join(ROOT, ".gitignore"), "utf8") : "";
  if (!ignore.includes(".claude/worktrees")) problems.push("add .claude/worktrees/ to .gitignore");
  problems.push(...ledger().preflightProblems());
  const extra = backend === "files" ? {} : ledger().info();
  if (problems.length) {
    console.log(JSON.stringify({ ok: false, problems, ...extra }, null, 2));
    process.exit(1);
  }
  console.log(JSON.stringify({ ok: true, branch, maxParallel: config.maxParallel, maxRounds: config.maxRounds, ...extra }));
}

function board(): void {
  for (const group of ledger().boardGroups()) {
    console.log(`\n${group.heading}`);
    for (const line of group.lines) console.log(line);
  }
  console.log("");
}

function next(n: number): void {
  console.log(JSON.stringify(ledger().ready(n), null, 2));
}

function show(id: string): void {
  const l = ledger();
  console.log(l.renderTicket(id));
  const spec = l.readSpec(id);
  if (spec !== undefined) console.log(`\n----- spec -----\n${spec}`);
  const run = l.renderRun(id);
  if (run !== undefined) console.log(`\n----- run -----\n${run}`);
}

function setStatus(id: string, status: string, note?: string): void {
  if (!(STATUSES as readonly string[]).includes(status)) fail(`status must be one of ${STATUSES.join(", ")}`);
  const from = ledger().setStatus(id, status as Status, note);
  console.log(`${id}: ${from} -> ${status}`);
}

function add(args: string[]): void {
  const { values } = parseArgs({
    args,
    options: {
      title: { type: "string" },
      body: { type: "string" },
      "body-file": { type: "string" },
      source: { type: "string", default: "manual" },
      type: { type: "string", default: "feature" },
      priority: { type: "string", default: "3" },
      "discovered-from": { type: "string" },
    },
  });
  if (!values.title) fail("add needs --title");
  const body = values["body-file"] ? readFileSync(values["body-file"], "utf8") : (values.body ?? "");
  const id = ledger().addTicket({
    title: values.title.replace(/\n/g, " "),
    body,
    source: values.source!,
    type: values.type!,
    priority: Number(values.priority),
    discoveredFrom: values["discovered-from"],
  });
  console.log(id);
}

function log(id: string, stage: string, json?: string): void {
  const data = json ? (JSON.parse(json) as Record<string, unknown>) : {};
  ledger().appendEvent(id, stage, data);
  console.log(`${id}: logged ${stage}`);
}

function escalationCheck(branch: string): void {
  const base = config.defaultBranch;
  const files = git(["diff", "--name-status", `${base}...${branch}`]).out.split("\n").filter(Boolean);
  const numstat = git(["diff", "--numstat", `${base}...${branch}`]).out.split("\n").filter(Boolean);
  const lines = numstat.reduce((sum, row) => {
    const [a, d] = row.split("\t");
    return sum + (Number(a) || 0) + (Number(d) || 0);
  }, 0);
  const reasons: string[] = [];
  for (const row of files) {
    const [kind, path] = row.split("\t");
    if (kind.startsWith("D")) reasons.push(`deletes ${path}`);
    const hit = config.alwaysEscalate.find((p) => path === p || path.startsWith(p));
    if (hit) reasons.push(`touches protected path ${path}`);
    if (config.migrations && path.startsWith(config.migrations.path)) reasons.push(...migrationRisks(kind, path, branch));
  }
  if (lines > config.maxDiffLines) reasons.push(`diff is ${lines} lines (limit ${config.maxDiffLines})`);
  console.log(JSON.stringify({ branch, files: files.length, diffLines: lines, mustEscalate: reasons.length > 0, reasons }, null, 2));
}

// A new migration that only adds things can merge without a human. Editing a
// migration that already exists, or one that matches the config's
// `migrations.destructive` pattern, cannot.
function migrationRisks(kind: string, path: string, branch: string): string[] {
  if (!kind.startsWith("A")) return [`edits existing migration ${path}`];
  const sql = git(["show", `${branch}:${path}`]).out;
  const hit = sql.match(new RegExp(config.migrations!.destructive, "i"));
  const word = hit?.[1] ?? hit?.[0];
  return word ? [`migration ${path} contains ${word.toUpperCase()}`] : [];
}

// The merge queue. Code merges first: git can fail for reasons the ledger
// cannot predict (conflicts, checks). On the Omnigraph backend a graph dry run
// runs before any code moves, and the ticket's graph branch merges after the
// code commit. See docs/omnigraph-design.md, "Merge order".
function merge(id: string, branch: string): void {
  const l = ledger();
  const t = l.getTicket(id);
  const current = git(["branch", "--show-current"]).out;
  if (current !== config.defaultBranch) fail(`merge must run on ${config.defaultBranch}, not ${current}`);
  l.commitLedger(`factory: ledger before merging ${id}`);
  const dirty = dirtyOutsideFactory();
  if (dirty.length) fail(`main checkout has uncommitted changes: ${dirty.join(", ")}`);

  let commit = l.codeAlreadyMerged(t);
  if (!commit) {
    l.beforeCodeMerge(t, branch);
    const attempt = git(["merge", "--no-ff", "--no-commit", branch], { allowFail: true });
    if (!attempt.ok) {
      git(["merge", "--abort"], { allowFail: true });
      l.recordMergeFailure(t, { result: "conflict", branch });
      l.commitLedger(`factory: ${id} merge conflict`);
      console.log(JSON.stringify({ id, result: "conflict", detail: attempt.out.split("\n").slice(-5) }));
      process.exit(3);
    }

    try {
      execSync(config.commands.check, { cwd: ROOT, stdio: "pipe" });
    } catch (err) {
      git(["merge", "--abort"], { allowFail: true });
      const out = String((err as { stdout?: Buffer }).stdout ?? "").split("\n").slice(-15).join("\n");
      l.recordMergeFailure(t, { result: "checks-failed", branch });
      l.commitLedger(`factory: ${id} failed checks after merge`);
      console.log(JSON.stringify({ id, result: "checks-failed", detail: out }));
      process.exit(4);
    }

    git(["commit", "--no-verify", "-m", `factory: merge ${id} ${t.title}`]);
    commit = git(["rev-parse", "--short", "HEAD"]).out;
  }
  l.completeMerge(t, branch, commit);
  l.commitLedger(`factory: ${id} merged`);
  console.log(JSON.stringify({ id, result: "merged", branch }));
}

function report(): void {
  const runs = ledger().allRuns();
  if (!runs.length) return console.log("no runs yet");

  const rows = runs.map((r) => {
    const rounds = r.events.filter((e) => e.stage === "build").length;
    const fails = r.events.filter((e) => e.stage === "evaluate" && e.verdict === "FAIL").length;
    const minutes = r.finishedAt ? (Date.parse(r.finishedAt) - Date.parse(r.startedAt)) / 60000 : undefined;
    const costFile = join(RUNS, `${r.ticket}.claude.json`);
    const cost = existsSync(costFile)
      ? Number((JSON.parse(readFileSync(costFile, "utf8")) as { total_cost_usd?: number }).total_cost_usd ?? 0)
      : undefined;
    return { ticket: r.ticket, outcome: r.outcome ?? "in progress", rounds, evaluatorFails: fails, minutes, cost };
  });

  console.table(
    rows.map((r) => ({
      ticket: r.ticket,
      outcome: r.outcome,
      rounds: r.rounds,
      "eval fails": r.evaluatorFails,
      minutes: r.minutes?.toFixed(1) ?? "",
      "cost (usd)": r.cost?.toFixed(2) ?? "",
    })),
  );

  const done = rows.filter((r) => r.outcome !== "in progress");
  const merged = done.filter((r) => r.outcome === "merged");
  const firstTime = merged.filter((r) => r.rounds <= 1);
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "n/a");
  console.log(`finished: ${done.length}`);
  console.log(`merged: ${merged.length} (${pct(merged.length, done.length)})`);
  console.log(`merged on the first build: ${firstTime.length} (${pct(firstTime.length, merged.length)})`);
  console.log(`sent to a human: ${done.filter((r) => r.outcome === "needs-human").length}`);
}

function claim(args: string[]): void {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { holder: { type: "string" }, lease: { type: "string" } },
  });
  if (!positionals[0]) fail("claim needs a ticket id");
  const result = ledger().claim(positionals[0], values.holder, values.lease ? Number(values.lease) : undefined);
  console.log(JSON.stringify(result));
  if (!result.claimed) process.exit(5);
}

function release(args: string[]): void {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { holder: { type: "string" } } });
  if (!positionals[0]) fail("release needs a ticket id");
  console.log(JSON.stringify(ledger().release(positionals[0], values.holder)));
}

function note(args: string[]): void {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { kind: { type: "string", default: "note" }, "body-file": { type: "string" } },
  });
  const [id, ...words] = positionals;
  if (!id) fail("note needs a ticket id");
  if (values.kind !== "note" && values.kind !== "issue") fail("--kind must be note or issue");
  const body = values["body-file"] ? readFileSync(values["body-file"], "utf8") : words.join(" ");
  if (!body.trim()) fail("note needs text");
  console.log(JSON.stringify(ledger().note(id, values.kind, body)));
}

function event(id: string, stage: string, json?: string): void {
  if (!id || !stage) fail("event needs a ticket id and a stage");
  const data = json ? (JSON.parse(json) as Record<string, unknown>) : {};
  console.log(JSON.stringify(ledger().event(id, stage, data)));
}

function evidence(id: string, path: string, caption?: string): void {
  if (!id || !path) fail("evidence needs a ticket id and a path");
  console.log(JSON.stringify(ledger().evidence(id, path, caption)));
}

function state(sub: string, args: string[]): void {
  const { values } = parseArgs({ args, options: { out: { type: "string" }, from: { type: "string" } } });
  if (backend !== "omnigraph" && sub !== "help")
    fail(`state ${sub} needs "state": { "backend": "omnigraph" } in factory/config.json`);
  const l = ledger() as OmnigraphLedger;
  switch (sub) {
    case "init":
      console.log(JSON.stringify(l.initGraph()));
      break;
    case "import": {
      const counts = l.importFiles(values.from ? resolve(ROOT, values.from) : undefined);
      console.log(JSON.stringify({ imported: counts }));
      console.error(
        "factory: factory/tickets and factory/runs are no longer updated; `factory state export` writes them back from the graph.",
      );
      break;
    }
    case "export":
      console.log(JSON.stringify({ exported: l.exportFiles(values.out ? resolve(ROOT, values.out) : undefined) }));
      break;
    default:
      fail("state takes init, import or export");
  }
}

// ---------- utils ----------

function fail(message: string): never {
  console.error(`factory: ${message}`);
  process.exit(1);
}

// ---------- dispatch ----------

const [command, ...rest] = argv;
try {
  switch (command) {
    case "preflight":
      preflight();
      break;
    case "board":
      board();
      break;
    case "next":
      next(Number(rest[0] ?? config.maxParallel));
      break;
    case "show":
      show(rest[0]);
      break;
    case "set":
      setStatus(rest[0], rest[1], rest.slice(2).join(" ") || undefined);
      break;
    case "add":
      add(rest);
      break;
    case "log":
      log(rest[0], rest[1], rest[2]);
      break;
    case "escalation-check":
      escalationCheck(rest[0]);
      break;
    case "merge":
      merge(rest[0], rest[1]);
      break;
    case "commit-ledger":
      console.log(ledger().commitLedger(rest.join(" ") || "factory: update ledger") ? "committed" : "nothing to commit");
      break;
    case "report":
      report();
      break;
    case "claim":
      claim(rest);
      break;
    case "release":
      release(rest);
      break;
    case "reclaim":
      console.log(JSON.stringify(ledger().reclaim()));
      break;
    case "note":
      note(rest);
      break;
    case "event":
      event(rest[0], rest[1], rest[2]);
      break;
    case "evidence":
      evidence(rest[0], rest[1], rest.slice(2).join(" ") || undefined);
      break;
    case "history":
      console.log(ledger().history(rest[0]));
      break;
    case "backend":
      console.log(JSON.stringify(ledger().info()));
      break;
    case "state":
      state(rest[0], rest.slice(1));
      break;
    default:
      console.log(readFileSync(new URL(import.meta.url), "utf8").split("\n").slice(0, 33).join("\n"));
      process.exit(command ? 1 : 0);
  }
} catch (err) {
  if (err instanceof Exit) {
    if (err.output !== undefined) console.log(JSON.stringify(err.output));
    process.exit(err.code);
  }
  if (err instanceof OmnigraphError) {
    console.error(`factory: omnigraph: ${err.message}`);
    if (err.outcomeUnknown) {
      console.error("factory: the write may or may not have landed; read the ticket before running it again");
      process.exit(2);
    }
    process.exit(1);
  }
  throw err;
}
