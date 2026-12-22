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
//   add --title <t> [--body <b>] [--body-file <f>] [--source <s>] [--type <t>]
//   log <id> <stage> [json]         append an event to the ticket's run record
//   escalation-check <branch>       hard rules the approver must respect (JSON)
//   merge <id> <branch>             merge one approved branch (the merge queue)
//   commit-ledger [message]         commit changes under factory/
//   report [--json]                 yield, rework and escalation numbers; --json adds
//                                   the failure signals the retro station reads
//   kaizen list                     JSON of open and done kaizen items
//   kaizen add --form <f> --evidence <ids> <text>
//                                   add an open item (form: check | rule | lesson)
//   kaizen seen <K-id> <ids>        the same problem happened again in these tickets
//   kaizen done <K-id> <how>        the fix is in; move the item to Done
//   kaizen reopen <K-id> --form <f> --evidence <ids> <why>
//                                   a done item came back; reopen it with a stronger form
//
import { execFileSync, execSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

const ROOT = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
const FACTORY = join(ROOT, "factory");
const TICKETS = join(FACTORY, "tickets");
const SPECS = join(FACTORY, "specs");
const RUNS = join(FACTORY, "runs");
const KAIZEN = join(FACTORY, "kaizen.md");

const STATUSES = [
  "ready",
  "specced",
  "building",
  "reviewing",
  "approved",
  "needs-human",
  "merged",
  "rejected",
] as const;
type Status = (typeof STATUSES)[number];
const TERMINAL: Status[] = ["merged", "rejected"];

interface Config {
  defaultBranch: string;
  maxParallel: number;
  maxRounds: number;
  commands: { setup: string; check: string; e2e: string; screenshot: string };
  alwaysEscalate: string[];
  maxDiffLines: number;
  migrations?: { path: string; destructive: string };
}

interface Ticket {
  id: string;
  title: string;
  status: Status;
  type: string;
  priority: number;
  depends_on: string[];
  source: string;
  body: string;
  file: string;
}

interface RunEvent {
  at: string;
  stage: string;
  [key: string]: unknown;
}

interface RunRecord {
  ticket: string;
  title: string;
  startedAt: string;
  finishedAt?: string;
  outcome?: string;
  events: RunEvent[];
}

const CONFIG_PATH = join(FACTORY, "config.json");
if (!existsSync(CONFIG_PATH)) {
  console.error(`factory: ${CONFIG_PATH} not found. Run /factory:init in this repository first.`);
  process.exit(1);
}
const config = JSON.parse(readFileSync(CONFIG_PATH, "utf8")) as Config;

// ---------- tickets ----------

function parseTicket(file: string): Ticket {
  const raw = readFileSync(file, "utf8");
  const match = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!match) throw new Error(`${file} has no frontmatter`);
  const fields: Record<string, string> = {};
  for (const line of match[1].split("\n")) {
    const kv = line.match(/^(\w+):\s*(.*)$/);
    if (kv) fields[kv[1]] = kv[2].trim();
  }
  const deps = (fields.depends_on ?? "[]").replace(/[[\]]/g, "").split(",").map((s) => s.trim()).filter(Boolean);
  return {
    id: fields.id,
    title: fields.title,
    status: (fields.status ?? "ready") as Status,
    type: fields.type ?? "feature",
    priority: Number(fields.priority ?? 5),
    depends_on: deps,
    source: fields.source ?? "manual",
    body: match[2].trim(),
    file,
  };
}

function writeTicket(t: Ticket): void {
  const front = [
    "---",
    `id: ${t.id}`,
    `title: ${t.title}`,
    `status: ${t.status}`,
    `type: ${t.type}`,
    `priority: ${t.priority}`,
    `depends_on: [${t.depends_on.join(", ")}]`,
    `source: ${t.source}`,
    "---",
    "",
  ].join("\n");
  writeFileSync(t.file, `${front}${t.body}\n`);
}

function allTickets(): Ticket[] {
  if (!existsSync(TICKETS)) return [];
  return readdirSync(TICKETS)
    .filter((f) => f.endsWith(".md"))
    .map((f) => parseTicket(join(TICKETS, f)))
    .sort((a, b) => a.id.localeCompare(b.id));
}

function getTicket(id: string): Ticket {
  const t = allTickets().find((x) => x.id === id);
  if (!t) fail(`unknown ticket ${id}`);
  return t;
}

// ---------- run records ----------

function runPath(id: string): string {
  return join(RUNS, `${id}.json`);
}

function readRun(t: Ticket): RunRecord {
  const p = runPath(t.id);
  if (existsSync(p)) return JSON.parse(readFileSync(p, "utf8")) as RunRecord;
  return { ticket: t.id, title: t.title, startedAt: now(), events: [] };
}

function appendEvent(t: Ticket, stage: string, data: Record<string, unknown> = {}): void {
  const run = readRun(t);
  run.events.push({ at: now(), stage, ...data });
  if (TERMINAL.includes(t.status) || stage === "needs-human") {
    run.outcome = t.status === "merged" || t.status === "rejected" ? t.status : "needs-human";
    run.finishedAt = now();
  }
  writeFileSync(runPath(t.id), `${JSON.stringify(run, null, 2)}\n`);
}

// ---------- git helpers ----------

function git(args: string[], opts: { allowFail?: boolean } = {}): { ok: boolean; out: string } {
  try {
    const out = execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    return { ok: true, out: out.trimEnd() };
  } catch (err) {
    if (!opts.allowFail) throw err;
    const e = err as { stdout?: string; stderr?: string };
    return { ok: false, out: `${e.stdout ?? ""}${e.stderr ?? ""}`.trim() };
  }
}

function dirtyOutsideFactory(): string[] {
  const lines = git(["status", "--porcelain"]).out.split("\n").filter(Boolean);
  return lines.map((l) => l.slice(3)).filter((p) => !p.startsWith("factory/"));
}

function commitLedger(message: string): boolean {
  git(["add", "factory"]);
  const staged = git(["diff", "--cached", "--quiet"], { allowFail: true });
  if (staged.ok) return false;
  git(["commit", "-m", message, "--no-verify"]);
  return true;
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
  if (problems.length) {
    console.log(JSON.stringify({ ok: false, problems }, null, 2));
    process.exit(1);
  }
  console.log(JSON.stringify({ ok: true, branch, maxParallel: config.maxParallel, maxRounds: config.maxRounds }));
}

function board(): void {
  const tickets = allTickets();
  for (const status of STATUSES) {
    const group = tickets.filter((t) => t.status === status);
    if (!group.length) continue;
    console.log(`\n${status.toUpperCase()} (${group.length})`);
    for (const t of group) console.log(`  ${t.id}  ${t.title}`);
  }
  console.log("");
}

function next(n: number): void {
  const tickets = allTickets();
  const merged = new Set(tickets.filter((t) => t.status === "merged").map((t) => t.id));
  const ready = tickets
    .filter((t) => t.status === "ready" && t.depends_on.every((d) => merged.has(d)))
    .sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id))
    .slice(0, n)
    .map(({ id, title, type, priority, file }) => ({ id, title, type, priority, file: file.replace(`${ROOT}/`, "") }));
  console.log(JSON.stringify(ready, null, 2));
}

function show(id: string): void {
  const t = getTicket(id);
  console.log(readFileSync(t.file, "utf8"));
  const spec = join(SPECS, `${id}.md`);
  if (existsSync(spec)) console.log(`\n----- spec -----\n${readFileSync(spec, "utf8")}`);
  if (existsSync(runPath(id))) console.log(`\n----- run -----\n${readFileSync(runPath(id), "utf8")}`);
}

function setStatus(id: string, status: string, note?: string): void {
  if (!(STATUSES as readonly string[]).includes(status)) fail(`status must be one of ${STATUSES.join(", ")}`);
  const t = getTicket(id);
  const from = t.status;
  t.status = status as Status;
  writeTicket(t);
  appendEvent(t, status === "needs-human" ? "needs-human" : "status", { from, to: status, ...(note ? { note } : {}) });
  console.log(`${id}: ${from} -> ${status}`);
}

function add(argv: string[]): void {
  const { values } = parseArgs({
    args: argv,
    options: {
      title: { type: "string" },
      body: { type: "string" },
      "body-file": { type: "string" },
      source: { type: "string", default: "manual" },
      type: { type: "string", default: "feature" },
      priority: { type: "string", default: "3" },
    },
  });
  if (!values.title) fail("add needs --title");
  const ids = allTickets().map((t) => Number(t.id.replace("T-", ""))).filter(Number.isFinite);
  const id = `T-${String((ids.length ? Math.max(...ids) : 0) + 1).padStart(3, "0")}`;
  const body = values["body-file"] ? readFileSync(values["body-file"], "utf8") : (values.body ?? "");
  const ticket: Ticket = {
    id,
    title: values.title.replace(/\n/g, " "),
    status: "ready",
    type: values.type!,
    priority: Number(values.priority),
    depends_on: [],
    source: values.source!,
    body: `## Request\n\n${body.trim() || values.title}`,
    file: join(TICKETS, `${id}.md`),
  };
  writeTicket(ticket);
  console.log(id);
}

function log(id: string, stage: string, json?: string): void {
  const data = json ? (JSON.parse(json) as Record<string, unknown>) : {};
  appendEvent(getTicket(id), stage, data);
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

function merge(id: string, branch: string): void {
  const t = getTicket(id);
  const current = git(["branch", "--show-current"]).out;
  if (current !== config.defaultBranch) fail(`merge must run on ${config.defaultBranch}, not ${current}`);
  commitLedger(`factory: ledger before merging ${id}`);
  const dirty = dirtyOutsideFactory();
  if (dirty.length) fail(`main checkout has uncommitted changes: ${dirty.join(", ")}`);

  const attempt = git(["merge", "--no-ff", "--no-commit", branch], { allowFail: true });
  if (!attempt.ok) {
    git(["merge", "--abort"], { allowFail: true });
    appendEvent(t, "merge", { result: "conflict", branch });
    commitLedger(`factory: ${id} merge conflict`);
    console.log(JSON.stringify({ id, result: "conflict", detail: attempt.out.split("\n").slice(-5) }));
    process.exit(3);
  }

  try {
    execSync(config.commands.check, { cwd: ROOT, stdio: "pipe" });
  } catch (err) {
    git(["merge", "--abort"], { allowFail: true });
    const out = String((err as { stdout?: Buffer }).stdout ?? "").split("\n").slice(-15).join("\n");
    appendEvent(t, "merge", { result: "checks-failed", branch });
    commitLedger(`factory: ${id} failed checks after merge`);
    console.log(JSON.stringify({ id, result: "checks-failed", detail: out }));
    process.exit(4);
  }

  git(["commit", "--no-verify", "-m", `factory: merge ${id} ${t.title}`]);
  t.status = "merged";
  writeTicket(t);
  appendEvent(t, "merge", { result: "merged", branch, commit: git(["rev-parse", "--short", "HEAD"]).out });
  commitLedger(`factory: ${id} merged`);
  console.log(JSON.stringify({ id, result: "merged", branch }));
}

function readRuns(): RunRecord[] {
  if (!existsSync(RUNS)) return [];
  return readdirSync(RUNS)
    .filter((f) => /^T-\d+\.json$/.test(f))
    .map((f) => JSON.parse(readFileSync(join(RUNS, f), "utf8")) as RunRecord)
    .sort((a, b) => a.ticket.localeCompare(b.ticket));
}

interface Signal {
  ticket: string;
  at: string;
  stage: string;
  round?: number;
  detail: string;
}

// Everything that went wrong on the line, one entry per event: the raw
// material the retro station looks for patterns in. Discarded attempts count
// as much as the final outcome.
function signals(runs: RunRecord[]): Signal[] {
  const out: Signal[] = [];
  for (const r of runs) {
    for (const e of r.events) {
      const base = { ticket: r.ticket, at: e.at, stage: e.stage, ...(typeof e.round === "number" ? { round: e.round } : {}) };
      const text = (v: unknown) => (typeof v === "string" ? v : "");
      if (e.stage === "evaluate" && e.verdict === "FAIL") out.push({ ...base, detail: text(e.feedback) });
      else if (e.stage === "review" && e.verdict === "FAIL") out.push({ ...base, detail: text(e.feedback) });
      else if (e.stage === "review" && text(e.notes)) out.push({ ...base, stage: "review-minor", detail: text(e.notes) });
      else if (e.stage === "security" && e.verdict !== "PASS") out.push({ ...base, detail: `${e.verdict}: ${text(e.feedback)}` });
      else if (e.stage === "gate") out.push({ ...base, detail: text(e.problems) });
      else if (e.stage === "merge" && e.result !== "merged") out.push({ ...base, detail: `merge ${text(e.result)}` });
      else if (e.stage === "approve" && e.decision === "ESCALATE") out.push({ ...base, detail: text(e.reason) });
      else if (e.stage === "needs-human") out.push({ ...base, detail: text(e.note) });
      else if (e.stage === "status" && e.to === "rejected") out.push({ ...base, stage: "rejected", detail: text(e.note) });
    }
  }
  return out;
}

function report(asJson: boolean): void {
  const runs = readRuns();
  if (!runs.length) return console.log(asJson ? JSON.stringify({ rows: [], totals: {}, signals: [] }) : "no runs yet");

  const count = (r: RunRecord, pred: (e: RunEvent) => boolean) => r.events.filter(pred).length;
  const rows = runs.map((r) => {
    const minutes = r.finishedAt ? (Date.parse(r.finishedAt) - Date.parse(r.startedAt)) / 60000 : undefined;
    const costFile = join(RUNS, `${r.ticket}.claude.json`);
    const cost = existsSync(costFile)
      ? Number((JSON.parse(readFileSync(costFile, "utf8")) as { total_cost_usd?: number }).total_cost_usd ?? 0)
      : undefined;
    const human = [...r.events].reverse().find((e) => e.stage === "needs-human" || (e.stage === "status" && e.to === "rejected"));
    return {
      ticket: r.ticket,
      outcome: r.outcome ?? "in progress",
      rounds: count(r, (e) => e.stage === "build"),
      evaluatorFails: count(r, (e) => e.stage === "evaluate" && e.verdict === "FAIL"),
      reviewFails: count(r, (e) => e.stage === "review" && e.verdict === "FAIL"),
      securityFails: count(r, (e) => e.stage === "security" && e.verdict !== "PASS"),
      gateBlocks: count(r, (e) => e.stage === "gate"),
      mergeConflicts: count(r, (e) => e.stage === "merge" && e.result === "conflict"),
      minutes,
      cost,
      humanReason: typeof human?.note === "string" ? human.note : undefined,
    };
  });

  const done = rows.filter((r) => r.outcome !== "in progress");
  const merged = done.filter((r) => r.outcome === "merged");
  const totals = {
    finished: done.length,
    merged: merged.length,
    mergedFirstBuild: merged.filter((r) => r.rounds <= 1).length,
    needsHuman: done.filter((r) => r.outcome === "needs-human").length,
    rejected: done.filter((r) => r.outcome === "rejected").length,
    gateBlocks: rows.reduce((n, r) => n + r.gateBlocks, 0),
  };

  if (asJson) return console.log(JSON.stringify({ rows, totals, signals: signals(runs) }, null, 2));

  console.table(
    rows.map((r) => ({
      ticket: r.ticket,
      outcome: r.outcome,
      rounds: r.rounds,
      "eval fails": r.evaluatorFails,
      "review fails": r.reviewFails,
      "security fails": r.securityFails,
      "gate blocks": r.gateBlocks,
      "merge conflicts": r.mergeConflicts,
      minutes: r.minutes?.toFixed(1) ?? "",
      "cost (usd)": r.cost?.toFixed(2) ?? "",
    })),
  );

  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "n/a");
  console.log(`finished: ${totals.finished}`);
  console.log(`merged: ${totals.merged} (${pct(totals.merged, totals.finished)})`);
  console.log(`merged on the first build: ${totals.mergedFirstBuild} (${pct(totals.mergedFirstBuild, totals.merged)})`);
  console.log(`sent to a human: ${totals.needsHuman}`);
  console.log(`rejected: ${totals.rejected}`);
  console.log(`builder gate blocks: ${totals.gateBlocks}`);
  const reasons = rows.filter((r) => r.humanReason);
  if (reasons.length) {
    console.log("\nwhy tickets left the line:");
    for (const r of reasons) console.log(`  ${r.ticket}  ${r.outcome}: ${r.humanReason}`);
  }
}

// ---------- kaizen ----------
//
// factory/kaizen.md keeps one item per line:
//   - K-003 [check] seen 2 (T-006, T-011): Builders omit data-testid on new buttons.
// Done items add " — done: <how>". Any other line (headings, prose, old
// free-form items) is left exactly as it is.

const FORMS = ["lesson", "rule", "check"] as const; // weakest to strongest
type Form = (typeof FORMS)[number];
const ITEM = /^- (K-\d+) \[(lesson|rule|check)\] seen (\d+) \(([^)]*)\): (.*)$/;
const DONE_SEP = " — done: ";

interface KaizenItem {
  id: string;
  form: Form;
  seen: number;
  evidence: string[];
  text: string;
  done?: string;
  section: "open" | "done";
}

function kaizenLines(): string[] {
  if (!existsSync(KAIZEN)) fail(`${KAIZEN} not found. Run /factory:init first.`);
  const lines = readFileSync(KAIZEN, "utf8").replace(/\n$/, "").split("\n");
  if (!lines.some((l) => l.trim() === "## Open")) lines.push("", "## Open");
  if (!lines.some((l) => l.trim() === "## Done")) lines.push("", "## Done");
  return lines;
}

function parseItems(lines: string[]): { item: KaizenItem; index: number }[] {
  const out: { item: KaizenItem; index: number }[] = [];
  let section: "open" | "done" | undefined;
  lines.forEach((line, index) => {
    if (line.trim() === "## Open") section = "open";
    else if (line.trim() === "## Done") section = "done";
    else if (line.startsWith("## ")) section = undefined;
    const m = line.match(ITEM);
    if (!m || !section) return;
    const [text, done] = m[5].split(DONE_SEP);
    out.push({
      index,
      item: {
        id: m[1],
        form: m[2] as Form,
        seen: Number(m[3]),
        evidence: m[4].split(",").map((s) => s.trim()).filter(Boolean),
        text,
        ...(done ? { done } : {}),
        section,
      },
    });
  });
  return out;
}

function formatItem(i: KaizenItem): string {
  return `- ${i.id} [${i.form}] seen ${i.seen} (${i.evidence.join(", ")}): ${i.text}${i.done ? `${DONE_SEP}${i.done}` : ""}`;
}

// Index of the last line that belongs to a section, so new items go at its end.
function sectionEnd(lines: string[], heading: string): number {
  const start = lines.findIndex((l) => l.trim() === heading);
  let end = start;
  for (let i = start + 1; i < lines.length && !lines[i].startsWith("## "); i++) if (lines[i].trim()) end = i;
  return end;
}

function cleanText(s: string | undefined, what: string): string {
  const t = (s ?? "").replace(/\s+/g, " ").trim();
  if (!t) fail(`kaizen needs ${what}`);
  if (t.includes(DONE_SEP.trim())) fail(`${what} must not contain "${DONE_SEP.trim()}"`);
  return t;
}

function parseEvidence(s: string | undefined): string[] {
  const ids = (s ?? "").split(/[,\s]+/).filter(Boolean);
  if (!ids.length) fail("kaizen needs --evidence with at least one ticket id");
  for (const id of ids) if (!/^[\w.-]+$/.test(id)) fail(`bad ticket id in evidence: ${id}`);
  return ids;
}

function parseForm(s: string | undefined): Form {
  if (!(FORMS as readonly string[]).includes(s ?? "")) fail(`--form must be one of ${FORMS.join(", ")}`);
  return s as Form;
}

function findItem(lines: string[], id: string): { item: KaizenItem; index: number } {
  const hit = parseItems(lines).find((x) => x.item.id === id);
  if (!hit) fail(`unknown kaizen item ${id}`);
  return hit;
}

function saveKaizen(lines: string[]): void {
  writeFileSync(KAIZEN, `${lines.join("\n")}\n`);
}

function kaizen(argv: string[]): void {
  const [sub, ...args] = argv;
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { form: { type: "string" }, evidence: { type: "string" } },
  });
  const lines = kaizenLines();

  if (sub === "list") {
    const items = parseItems(lines).map((x) => x.item);
    const strip = ({ section: _s, ...rest }: KaizenItem) => rest;
    return console.log(
      JSON.stringify({ open: items.filter((i) => i.section === "open").map(strip), done: items.filter((i) => i.section === "done").map(strip) }, null, 2),
    );
  }

  if (sub === "add") {
    const ids = parseItems(lines).map((x) => Number(x.item.id.slice(2)));
    const item: KaizenItem = {
      id: `K-${String((ids.length ? Math.max(...ids) : 0) + 1).padStart(3, "0")}`,
      form: parseForm(values.form),
      seen: 0,
      evidence: [],
      text: cleanText(positionals.join(" "), "the item text"),
      section: "open",
    };
    const evidence = parseEvidence(values.evidence);
    item.evidence = evidence;
    item.seen = evidence.length;
    lines.splice(sectionEnd(lines, "## Open") + 1, 0, formatItem(item));
    saveKaizen(lines);
    return console.log(JSON.stringify({ id: item.id, form: item.form, seen: item.seen }));
  }

  if (sub === "seen") {
    const [id, ...rest] = positionals;
    const { item, index } = findItem(lines, id);
    if (item.section !== "open") fail(`${id} is done; use "kaizen reopen" with a stronger form`);
    const fresh = parseEvidence(rest.join(" ")).filter((t) => !item.evidence.includes(t));
    item.evidence.push(...fresh);
    item.seen += fresh.length;
    lines[index] = formatItem(item);
    saveKaizen(lines);
    return console.log(JSON.stringify({ id, seen: item.seen, recurring: item.seen >= 2 }));
  }

  if (sub === "done") {
    const [id, ...rest] = positionals;
    const { item, index } = findItem(lines, id);
    if (item.section !== "open") fail(`${id} is already done`);
    item.done = cleanText(rest.join(" "), "a note on how it was fixed");
    lines.splice(index, 1);
    lines.splice(sectionEnd(lines, "## Done") + 1, 0, formatItem(item));
    saveKaizen(lines);
    return console.log(JSON.stringify({ id, done: item.done }));
  }

  if (sub === "reopen") {
    const [id, ...rest] = positionals;
    const { item, index } = findItem(lines, id);
    if (item.section !== "done") fail(`${id} is still open; use "kaizen seen"`);
    const form = parseForm(values.form);
    // A fix that didn't hold moves up a form: lesson -> rule -> check. A check
    // that didn't hold can only be replaced by a better check.
    if (FORMS.indexOf(form) < FORMS.indexOf(item.form) || (form === item.form && form !== "check"))
      fail(`${id} was a ${item.form}; reopen it as a stronger form (${FORMS.slice(FORMS.indexOf(item.form) + 1).join(" or ") || "check"})`);
    const why = cleanText(rest.join(" "), "why it came back");
    const fresh = parseEvidence(values.evidence).filter((t) => !item.evidence.includes(t));
    const reopened: KaizenItem = {
      ...item,
      form,
      evidence: [...item.evidence, ...fresh],
      seen: item.seen + fresh.length,
      text: `${item.text} Came back (was ${item.form}, fixed: ${item.done}): ${why}`,
      done: undefined,
      section: "open",
    };
    lines.splice(index, 1);
    lines.splice(sectionEnd(lines, "## Open") + 1, 0, formatItem(reopened));
    saveKaizen(lines);
    return console.log(JSON.stringify({ id, form, seen: reopened.seen }));
  }

  fail("kaizen <list | add | seen | done | reopen>");
}

// ---------- utils ----------

function now(): string {
  return new Date().toISOString();
}

function fail(message: string): never {
  console.error(`factory: ${message}`);
  process.exit(1);
}

// ---------- dispatch ----------

const [command, ...rest] = process.argv.slice(2);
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
    console.log(commitLedger(rest.join(" ") || "factory: update ledger") ? "committed" : "nothing to commit");
    break;
  case "report":
    report(rest.includes("--json"));
    break;
  case "kaizen":
    kaizen(rest);
    break;
  default:
    console.log(readFileSync(new URL(import.meta.url), "utf8").split("\n").slice(0, 26).join("\n"));
    process.exit(command ? 1 : 0);
}
