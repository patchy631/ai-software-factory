// The files backend: Markdown tickets and specs, JSON run records, all under
// factory/ and committed to git. Only the supervisor writes them, so it has no
// claims and records nothing an agent sends from its worktree.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  STATUSES,
  TERMINAL,
  type ClaimResult,
  type Ledger,
  type NewTicket,
  type ReadyTicket,
  type RunRecord,
  type Status,
  type Ticket,
} from "./ledger.ts";
import { commitLedger, fail, git, now, ROOT } from "./util.ts";

const FACTORY = join(ROOT, "factory");
const TICKETS = join(FACTORY, "tickets");
const SPECS = join(FACTORY, "specs");
const RUNS = join(FACTORY, "runs");

const NOT_RECORDED = "files backend: not recorded. Put it in your final report instead.";

export function parseTicket(file: string): Ticket {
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

/** The frontmatter `writeTicket` writes, shared with the Omnigraph export so the files match. */
export function frontmatter(t: Omit<Ticket, "body" | "file">): string {
  return [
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
}

function writeTicket(t: Ticket): void {
  writeFileSync(t.file, `${frontmatter(t)}${t.body}\n`);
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

export class FilesLedger implements Ledger {
  readonly backend = "files" as const;

  allTickets(): Ticket[] {
    return allTickets();
  }

  getTicket(id: string): Ticket {
    return getTicket(id);
  }

  renderTicket(id: string): string {
    return readFileSync(getTicket(id).file, "utf8");
  }

  addTicket(input: NewTicket): string {
    const ids = allTickets().map((t) => Number(t.id.replace("T-", ""))).filter(Number.isFinite);
    const id = `T-${String((ids.length ? Math.max(...ids) : 0) + 1).padStart(3, "0")}`;
    const discovered = input.discoveredFrom ? `\n\nDiscovered while working on ${input.discoveredFrom}.` : "";
    const ticket: Ticket = {
      id,
      title: input.title,
      status: "ready",
      type: input.type,
      priority: input.priority,
      depends_on: [],
      source: input.source,
      body: `## Request\n\n${input.body.trim() || input.title}${discovered}`,
      file: join(TICKETS, `${id}.md`),
    };
    writeTicket(ticket);
    return id;
  }

  setStatus(id: string, status: Status, note?: string): Status {
    const t = getTicket(id);
    const from = t.status;
    t.status = status;
    writeTicket(t);
    appendEvent(t, status === "needs-human" ? "needs-human" : "status", { from, to: status, ...(note ? { note } : {}) });
    return from;
  }

  appendEvent(id: string, stage: string, data: Record<string, unknown> = {}): void {
    appendEvent(getTicket(id), stage, data);
  }

  readSpec(id: string): string | undefined {
    const spec = join(SPECS, `${id}.md`);
    return existsSync(spec) ? readFileSync(spec, "utf8") : undefined;
  }

  renderRun(id: string): string | undefined {
    return existsSync(runPath(id)) ? readFileSync(runPath(id), "utf8") : undefined;
  }

  allRuns(): RunRecord[] {
    if (!existsSync(RUNS)) return [];
    return readdirSync(RUNS)
      .filter((f) => /^T-\d+\.json$/.test(f))
      .map((f) => JSON.parse(readFileSync(join(RUNS, f), "utf8")) as RunRecord);
  }

  ready(n: number): ReadyTicket[] {
    const tickets = allTickets();
    const merged = new Set(tickets.filter((t) => t.status === "merged").map((t) => t.id));
    return tickets
      .filter((t) => t.status === "ready" && t.depends_on.every((d) => merged.has(d)))
      .sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id))
      .slice(0, n)
      .map(({ id, title, type, priority, file }) => ({ id, title, type, priority, file: file.replace(`${ROOT}/`, "") }));
  }

  boardGroups(): { heading: string; lines: string[] }[] {
    const tickets = allTickets();
    const groups: { heading: string; lines: string[] }[] = [];
    for (const status of STATUSES) {
      const group = tickets.filter((t) => t.status === status);
      if (!group.length) continue;
      groups.push({ heading: `${status.toUpperCase()} (${group.length})`, lines: group.map((t) => `  ${t.id}  ${t.title}`) });
    }
    return groups;
  }

  commitLedger(message: string): boolean {
    return commitLedger(message);
  }

  preflightProblems(): string[] {
    return [];
  }

  info(): Record<string, unknown> {
    return { backend: "files", tickets: "factory/tickets", specs: "factory/specs", runs: "factory/runs" };
  }

  claim(id: string): ClaimResult {
    getTicket(id);
    return { id, claimed: true, note: "files backend: no claims; only one run may use the line at a time" };
  }

  release(id: string): Record<string, unknown> {
    return { id, released: false, note: "files backend: no claims" };
  }

  reclaim(): Record<string, unknown> {
    return { reclaimed: 0, note: "files backend: no leases" };
  }

  note(id: string): Record<string, unknown> {
    return { id, recorded: false, note: NOT_RECORDED };
  }

  event(id: string): Record<string, unknown> {
    return { id, recorded: false, note: NOT_RECORDED };
  }

  evidence(id: string): Record<string, unknown> {
    return { id, recorded: false, note: NOT_RECORDED };
  }

  history(id?: string): string {
    const path = id ? [`factory/tickets/${id}.md`, `factory/runs/${id}.json`, `factory/specs/${id}.md`] : ["factory"];
    return git(["log", "--format=%h  %ad  %an  %s", "--date=iso-strict", "--", ...path]).out;
  }

  codeAlreadyMerged(): string | undefined {
    return undefined;
  }

  beforeCodeMerge(): void {}

  recordMergeFailure(t: Ticket, data: Record<string, unknown>): void {
    appendEvent(t, "merge", data);
  }

  completeMerge(t: Ticket, branch: string, commit: string): void {
    t.status = "merged";
    writeTicket(t);
    appendEvent(t, "merge", { result: "merged", branch, commit });
  }
}
