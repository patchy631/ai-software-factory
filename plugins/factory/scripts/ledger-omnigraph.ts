// The Omnigraph backend: the ledger lives in a graph with branches, claims and
// a per-commit actor. Design: docs/omnigraph-design.md. Verified behavior:
// docs/omnigraph-notes.md.
//
// Rules this file keeps:
// - The Ticket row (status, claim, branch) changes only on main. Omnigraph
//   reports merge conflicts per entity, so ticket branches only insert rows.
// - "Ready" is derived by the `ready` query; the graph stores `open`.
// - Git stays the record for code. The graph holds tickets, specs, run events,
//   notes and evidence paths, and points at git by branch name and commit sha.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { frontmatter } from "./ledger-files.ts";
import {
  Exit,
  STATUSES,
  newId,
  type ClaimResult,
  type Config,
  type Ledger,
  type NewTicket,
  type ReadyTicket,
  type RunEvent,
  type RunRecord,
  type Status,
  type Ticket,
} from "./ledger.ts";
import { Omnigraph, OmnigraphError, type Row } from "./omnigraph.ts";
import { commitLedger, fail, git, mainRoot } from "./util.ts";

const FINAL: Status[] = ["needs-human", "merged", "rejected"];
const ROLE_WRITES_BRANCH_ONLY = new Set(["builder", "evaluator"]);
const DEFAULT_LEASE_MINUTES = 90;
const CAS_ATTEMPTS = 10;

export const toGraphStatus = (s: Status): string => (s === "ready" ? "open" : s);
export const fromGraphStatus = (s: string): Status => (s === "open" ? "ready" : (s as Status));
export const ticketBranch = (id: string): string => `ticket/${id}`;

/** Graph DateTime values come back as UTC without a `Z` and without `.000`. */
export function iso(value: unknown): string {
  const s = String(value);
  return new Date(/[zZ]|[+-]\d\d:\d\d$/.test(s) ? s : `${s}Z`).toISOString();
}

const plus = (minutes: number): string => new Date(Date.now() + minutes * 60_000).toISOString();

/** The raw parts of a ticket file: the frontmatter fields and the body byte for byte. */
export function readTicketFile(file: string): { fields: Record<string, string>; deps: string[]; raw: string } {
  const text = readFileSync(file, "utf8");
  const match = text.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!match) throw new Error(`${file} has no frontmatter`);
  const fields: Record<string, string> = {};
  for (const line of match[1].split("\n")) {
    const kv = line.match(/^(\w+):\s*(.*)$/);
    if (kv) fields[kv[1]] = kv[2].trim();
  }
  const deps = (fields.depends_on ?? "[]").replace(/[[\]]/g, "").split(",").map((s) => s.trim()).filter(Boolean);
  return { fields, deps, raw: match[2] };
}

interface TicketRow {
  id: string;
  title: string;
  status: string;
  type: string;
  priority: number;
  source: string;
  body: string;
  assignee?: string;
  lease_expires_at?: string;
  branch?: string;
}

export class OmnigraphLedger implements Ledger {
  readonly backend = "omnigraph" as const;
  readonly og: Omnigraph;
  /**
   * Merges ticket branches into main. Only the approver or a person may merge
   * (enforced by the policy in served mode), so the merge queue carries out the
   * approver's MERGE decision as the approver, while its own ledger writes stay
   * the caller's.
   */
  readonly merger: Omnigraph;
  readonly root: string;
  readonly dir: string;
  private readonly leaseMinutes: number;
  private branches?: Set<string>;
  readonly config: Config;
  readonly actor: string;

  constructor(config: Config, actor: string) {
    this.config = config;
    this.actor = actor;
    const oc = config.state?.omnigraph ?? {};
    this.root = mainRoot();
    this.dir = join(this.root, "factory", "omnigraph");
    this.leaseMinutes = oc.leaseMinutes ?? DEFAULT_LEASE_MINUTES;
    const queries = existsSync(join(this.dir, "queries"))
      ? join(this.dir, "queries")
      : join(import.meta.dirname, "..", "templates", "omnigraph", "queries");
    const options = {
      bin: oc.bin ?? process.env.OMNIGRAPH_BIN ?? "omnigraph",
      target: oc.served ? undefined : resolve(this.root, oc.target ?? "factory/state.omni"),
      served: oc.served,
      readQueries: join(queries, "ledger.gq"),
      writeQueries: join(queries, "mutations.gq"),
    };
    this.og = new Omnigraph({ ...options, actor });
    this.merger = new Omnigraph({ ...options, actor: actor === "person" ? "person" : "approver" });
  }

  // ---------- reads ----------

  private ticketRow(id: string): { row: TicketRow; commit?: string } {
    const { rows, commit } = this.og.query("ticket", { id });
    if (!rows.length) fail(`unknown ticket ${id}`);
    return { row: rows[0] as unknown as TicketRow, commit };
  }

  private depsById(): Map<string, string[]> {
    const deps = new Map<string, string[]>();
    for (const r of this.og.query("depends_on").rows) {
      const id = String(r.id);
      deps.set(id, [...(deps.get(id) ?? []), String(r.depends_on)]);
    }
    for (const list of deps.values()) list.sort();
    return deps;
  }

  private toTicket(r: TicketRow, deps: string[]): Ticket {
    return {
      id: r.id,
      title: r.title,
      status: fromGraphStatus(r.status),
      type: r.type,
      priority: Number(r.priority),
      depends_on: deps,
      source: r.source,
      body: r.body,
      file: join(this.root, "factory", "tickets", `${r.id}.md`),
    };
  }

  allTickets(): Ticket[] {
    const deps = this.depsById();
    return this.og.query("tickets").rows.map((r) => this.toTicket(r as unknown as TicketRow, deps.get(String(r.id)) ?? []));
  }

  getTicket(id: string): Ticket {
    const { row } = this.ticketRow(id);
    return this.toTicket(row, this.depsById().get(id) ?? []);
  }

  renderTicket(id: string): string {
    const t = this.getTicket(id);
    return `${frontmatter(t)}${t.body}`;
  }

  liveBranches(): Set<string> {
    this.branches ??= new Set(this.og.branchList());
    return this.branches;
  }

  private liveBranch(id: string): string | undefined {
    const name = ticketBranch(id);
    return this.liveBranches().has(name) ? name : undefined;
  }

  readSpec(id: string): string | undefined {
    const rows = this.og.query("spec", { id }).rows;
    if (rows.length) return String(rows[0].body);
    const file = join(this.root, "factory", "specs", `${id}.md`);
    return existsSync(file) ? readFileSync(file, "utf8") : undefined;
  }

  /** A ticket's run record in the files backend's shape, from main and its live branch. */
  runRecord(id: string, title: string): RunRecord | undefined {
    const header = this.og.query("run", { id }).rows[0];
    const sources: (string | undefined)[] = [undefined];
    const branch = this.liveBranch(id);
    if (branch) sources.push(branch);
    const seen = new Set<string>();
    const events: { at: string; slug: string; event: RunEvent }[] = [];
    for (const b of sources) {
      for (const r of this.og.query("events", { id }, { branch: b }).rows) {
        if (seen.has(String(r.slug))) continue;
        seen.add(String(r.slug));
        events.push({ at: iso(r.at), slug: String(r.slug), event: eventFromRow(r) });
      }
      for (const r of this.og.query("notes", { id }, { branch: b }).rows) {
        if (seen.has(String(r.slug))) continue;
        seen.add(String(r.slug));
        events.push({ at: iso(r.at), slug: String(r.slug), event: noteEvent(r) });
      }
      for (const r of this.og.query("evidence", { id }, { branch: b }).rows) {
        if (seen.has(String(r.slug))) continue;
        seen.add(String(r.slug));
        events.push({ at: iso(r.at), slug: String(r.slug), event: evidenceEvent(r) });
      }
    }
    if (!header && !events.length) return undefined;
    events.sort((a, b) => a.at.localeCompare(b.at) || a.slug.localeCompare(b.slug));
    return buildRun(id, header, title, events.map((e) => e.event));
  }

  renderRun(id: string): string | undefined {
    const { row } = this.ticketRow(id);
    const run = this.runRecord(id, row.title);
    if (!run) return undefined;
    const claim =
      row.assignee || row.branch
        ? `\n----- claim -----\n${JSON.stringify({ assignee: row.assignee ?? null, leaseExpiresAt: row.lease_expires_at ? iso(row.lease_expires_at) : null, branch: row.branch ?? null }, null, 2)}\n`
        : "";
    return `${JSON.stringify(run, null, 2)}\n${claim}`;
  }

  /** Every run record, including rows still on live ticket branches. */
  allRuns(): RunRecord[] {
    const titles = new Map(this.og.query("board").rows.map((r) => [String(r.id), String(r.title)]));
    const headers = new Map(this.og.query("runs").rows.map((r) => [String(r.id), r]));
    const perTicket = new Map<string, Map<string, { at: string; event: RunEvent }>>();
    const add = (id: string, slug: string, at: string, event: RunEvent) => {
      const m = perTicket.get(id) ?? new Map();
      if (!m.has(slug)) m.set(slug, { at, event });
      perTicket.set(id, m);
    };
    const collect = (branch?: string) => {
      for (const r of this.og.query("all_events", {}, { branch }).rows) add(String(r.id), String(r.slug), iso(r.at), eventFromRow(r));
      for (const r of this.og.query("all_notes", {}, { branch }).rows) add(String(r.id), String(r.slug), iso(r.at), noteEvent(r));
      for (const r of this.og.query("all_evidence", {}, { branch }).rows) add(String(r.id), String(r.slug), iso(r.at), evidenceEvent(r));
    };
    collect();
    for (const b of this.liveBranches()) if (b.startsWith("ticket/")) collect(b);
    const ids = [...new Set([...headers.keys(), ...perTicket.keys()])].sort();
    return ids.map((id) => {
      const events = [...(perTicket.get(id)?.entries() ?? [])]
        .sort(([sa, a], [sb, b]) => a.at.localeCompare(b.at) || sa.localeCompare(sb))
        .map(([, e]) => e.event);
      return buildRun(id, headers.get(id), titles.get(id) ?? id, events);
    });
  }

  ready(n: number): ReadyTicket[] {
    return this.og
      .query("ready")
      .rows.slice(0, n)
      .map((r) => ({ id: String(r.id), title: String(r.title), type: String(r.type), priority: Number(r.priority) }));
  }

  boardGroups(): { heading: string; lines: string[] }[] {
    const rows = this.og.query("board").rows as unknown as TicketRow[];
    const waits = new Map<string, string[]>();
    for (const r of this.og.query("waiting_on").rows) waits.set(String(r.id), [...(waits.get(String(r.id)) ?? []), String(r.waits_on)]);
    const now = Date.now();
    const suffix = (r: TicketRow): string => {
      const parts: string[] = [];
      if (r.assignee) {
        const lease = r.lease_expires_at ? iso(r.lease_expires_at) : undefined;
        const expired = lease && Date.parse(lease) < now ? ", expired" : "";
        parts.push(`held by ${r.assignee}${lease ? ` until ${lease.slice(0, 16).replace("T", " ")}Z${expired}` : ""}`);
      }
      if (r.branch) parts.push(`graph branch ${r.branch}`);
      return parts.length ? `  [${parts.join("; ")}]` : "";
    };
    const groups: { heading: string; lines: string[] }[] = [];
    const push = (heading: string, list: TicketRow[], extra: (r: TicketRow) => string = suffix) => {
      if (list.length) groups.push({ heading: `${heading} (${list.length})`, lines: list.map((r) => `  ${r.id}  ${r.title}${extra(r)}`) });
    };
    const open = rows.filter((r) => r.status === "open");
    push("READY", open.filter((r) => !r.assignee && !waits.has(r.id)));
    push("CLAIMED", open.filter((r) => r.assignee));
    push("WAITING", open.filter((r) => !r.assignee && waits.has(r.id)), (r) => `  (waits on ${waits.get(r.id)!.join(", ")})`);
    for (const status of STATUSES.filter((s) => s !== "ready")) push(status.toUpperCase(), rows.filter((r) => r.status === status));
    return groups;
  }

  // ---------- writes ----------

  /** Where a ticket's work rows go: its live branch, or main for the ledger's own writers. */
  private workBranch(id: string): string | undefined {
    const branch = this.liveBranch(id);
    if (branch) return branch;
    if (ROLE_WRITES_BRANCH_ONLY.has(this.actor))
      fail(`${id} has no live graph branch (${ticketBranch(id)}); ${this.actor}s record only while a ticket is building or reviewing`);
    return undefined;
  }

  private ensureRun(id: string, title: string): void {
    if (this.og.query("run", { id }).rows.length) return;
    this.og.mutate("open_run", { id, title, at: new Date().toISOString() });
  }

  /**
   * Moves a ticket and records the event as one commit on main, as a
   * compare-and-set: the write carries --if-commit for the commit the ticket
   * was read at, and is read again and retried if main moved in between.
   */
  private transition(
    id: string,
    to: Status,
    stage: string,
    dataFor: (from: Status) => Record<string, unknown>,
    branchFor: (current: string | undefined) => string | undefined,
  ): Status {
    this.ensureRun(id, this.ticketRow(id).row.title);
    for (let attempt = 0; attempt < CAS_ATTEMPTS; attempt++) {
      const read = this.ticketRow(id);
      const from = fromGraphStatus(read.row.status);
      const at = new Date().toISOString();
      const base = {
        id,
        status: toGraphStatus(to),
        branch: branchFor(read.row.branch) ?? undefined,
        ev: newId(id, "event"),
        stage,
        actor: this.actor,
        at,
        data: JSON.stringify(dataFor(from)),
      };
      const done = FINAL.includes(to)
        ? this.og.mutate("set_status_final", { ...base, outcome: to }, { ifCommit: read.commit })
        : this.og.mutate(
            "set_status",
            { ...base, lease: read.row.assignee ? plus(this.leaseMinutes) : undefined },
            { ifCommit: read.commit },
          );
      if (done) return from;
    }
    fail(`${id}: main kept moving; status not changed after ${CAS_ATTEMPTS} attempts`);
  }

  setStatus(id: string, status: Status, note?: string): Status {
    let keep: string | undefined | null = null;
    if (status === "building") {
      const name = ticketBranch(id);
      if (this.og.branchCreate(name)) this.branches?.add(name);
      keep = name;
    } else if ((status === "merged" || status === "rejected") && this.liveBranch(id)) {
      keep = this.mergeTicketBranch(id) ? undefined : ticketBranch(id);
    }
    return this.transition(
      id,
      status,
      status === "needs-human" ? "needs-human" : "status",
      (from) => ({ from, to: status, ...(note ? { note } : {}) }),
      (current) => (keep === null ? current : keep),
    );
  }

  /** Merges a ticket branch into main to keep its record, with no code involved. */
  private mergeTicketBranch(id: string): boolean {
    const res = this.merger.branchMerge(ticketBranch(id), { deleteBranch: true });
    if (res.merge_conflicts) {
      console.error(`factory: ${ticketBranch(id)} conflicts with main and was kept: ${JSON.stringify(res.merge_conflicts)}`);
      return false;
    }
    this.branches?.delete(ticketBranch(id));
    return true;
  }

  appendEvent(id: string, stage: string, data: Record<string, unknown> = {}): void {
    const { row } = this.ticketRow(id);
    this.ensureRun(id, row.title);
    this.og.mutate(
      "record_event",
      { id, ev: newId(id, "event"), stage, actor: this.actor, at: new Date().toISOString(), data: JSON.stringify(data) },
      { branch: this.workBranch(id) },
    );
  }

  event(id: string, stage: string, data: Record<string, unknown>): Record<string, unknown> {
    this.ticketRow(id);
    const branch = this.workBranch(id);
    if (!branch) this.ensureRun(id, this.ticketRow(id).row.title);
    this.og.mutate(
      "record_event",
      { id, ev: newId(id, "event"), stage, actor: this.actor, at: new Date().toISOString(), data: JSON.stringify(data) },
      { branch },
    );
    return { id, recorded: true, stage, branch: branch ?? "main", actor: this.actor };
  }

  note(id: string, kind: "note" | "issue", body: string): Record<string, unknown> {
    this.ticketRow(id);
    const branch = this.workBranch(id);
    const slug = newId(id, kind);
    this.og.mutate("add_note", { id, note: slug, kind, body, actor: this.actor, at: new Date().toISOString() }, { branch });
    return { id, recorded: true, kind, note: slug, branch: branch ?? "main", actor: this.actor };
  }

  evidence(id: string, path: string, caption?: string): Record<string, unknown> {
    this.ticketRow(id);
    const absolute = isAbsolute(path) ? path : resolve(process.cwd(), path);
    const rel = absolute.startsWith(`${this.root}/`) ? relative(this.root, absolute) : path;
    const branch = this.workBranch(id);
    const slug = newId(id, "evidence");
    this.og.mutate("add_evidence", { id, ev: slug, path: rel, caption, actor: this.actor, at: new Date().toISOString() }, { branch });
    return { id, recorded: true, path: rel, exists: existsSync(absolute), branch: branch ?? "main", actor: this.actor };
  }

  addTicket(input: NewTicket): string {
    const discovered = input.discoveredFrom;
    if (discovered) this.ticketRow(discovered);
    const taken = this.og.query("board").rows.map((r) => Number(String(r.id).replace("T-", ""))).filter(Number.isFinite);
    let n = (taken.length ? Math.max(...taken) : 0) + 1;
    const at = new Date().toISOString();
    for (let attempt = 0; attempt < 20; attempt++, n++) {
      const id = `T-${String(n).padStart(3, "0")}`;
      const rows: Row[] = [
        {
          type: "Ticket",
          data: {
            slug: id,
            title: input.title,
            status: "open",
            kind: input.type,
            priority: input.priority,
            source: input.source,
            body: `## Request\n\n${input.body.trim() || input.title}\n`,
            created_at: at,
            updated_at: at,
          },
        },
      ];
      if (discovered) rows.push({ edge: "DiscoveredFrom", from: id, to: discovered });
      try {
        this.og.load(rows, "append");
        return id;
      } catch (err) {
        // Append refuses an id that exists: another process filed it first.
        if (err instanceof OmnigraphError && err.body.code === "conflict") continue;
        throw err;
      }
    }
    fail("could not find a free ticket id after 20 attempts");
  }

  commitLedger(message: string): boolean {
    this.syncSpecs();
    return commitLedger(message);
  }

  /** Copies spec files the spec-writer wrote into the graph when they changed. */
  syncSpecs(): string[] {
    const dir = join(this.root, "factory", "specs");
    if (!existsSync(dir)) return [];
    const known = new Set(this.og.query("board").rows.map((r) => String(r.id)));
    const stored = new Map(this.og.query("specs").rows.map((r) => [String(r.id), String(r.body)]));
    const changed: string[] = [];
    for (const f of readdirSync(dir).filter((x) => /^T-\d+\.md$/.test(x))) {
      const id = f.replace(/\.md$/, "");
      const body = readFileSync(join(dir, f), "utf8");
      if (!known.has(id) || stored.get(id) === body) continue;
      this.og.mutate("put_spec", { id, body });
      changed.push(id);
    }
    return changed;
  }

  preflightProblems(): string[] {
    const problems: string[] = [];
    const installed = this.og.version();
    if (!installed) return [`omnigraph CLI not found (${this.og.opts.bin}); install ${this.pinned() ?? "it"} or set state.backend to "files"`];
    if (!this.og.served) {
      const target = this.og.opts.target!;
      if (!existsSync(target)) problems.push(`no graph at ${relative(this.root, target)}; run: factory state init`);
      const rel = relative(this.root, target);
      if (!git(["check-ignore", "-q", `${rel}/`], { allowFail: true }).ok) problems.push(`add ${rel}/ to .gitignore`);
    }
    if (!problems.length) {
      try {
        this.og.query("board");
      } catch (err) {
        problems.push(`cannot read the graph: ${(err as Error).message}`);
      }
    }
    return problems;
  }

  pinned(): string | undefined {
    const file = join(this.dir, "VERSION");
    return existsSync(file) ? readFileSync(file, "utf8").trim() : undefined;
  }

  info(): Record<string, unknown> {
    const installed = this.og.version();
    const pinned = this.pinned();
    return {
      backend: "omnigraph",
      ...(this.og.served ? { served: this.config.state?.omnigraph?.served } : { target: relative(this.root, this.og.opts.target!) }),
      actor: this.actor,
      omnigraph: installed ?? null,
      pinned: pinned ?? null,
      ...(installed && pinned && installed !== pinned
        ? { warnings: [`omnigraph ${installed} is installed but the factory was verified with ${pinned} (factory/omnigraph/VERSION)`] }
        : {}),
    };
  }

  // ---------- claims ----------

  claim(id: string, holder?: string, leaseMinutes?: number): ClaimResult {
    const { row } = this.ticketRow(id);
    const who = holder ?? `${this.actor}-${Math.random().toString(16).slice(2, 8)}`;
    const lease = plus(leaseMinutes ?? this.leaseMinutes);
    const res = this.og.mutate("claim", { id, who, lease });
    if (Number(res?.affected_nodes ?? 0) === 1) {
      this.ensureRun(id, row.title);
      this.og.mutate("record_event", {
        id,
        ev: newId(id, "event"),
        stage: "claim",
        actor: this.actor,
        at: new Date().toISOString(),
        data: JSON.stringify({ holder: who, leaseExpiresAt: lease }),
      });
      return { id, claimed: true, holder: who, leaseExpiresAt: lease };
    }
    const now = this.ticketRow(id).row;
    return {
      id,
      claimed: false,
      heldBy: now.assignee,
      note: now.assignee ? `held by ${now.assignee}` : `status is ${fromGraphStatus(now.status)}, not ready`,
    };
  }

  release(id: string, holder?: string): Record<string, unknown> {
    const res = holder ? this.og.mutate("release", { id, who: holder }) : this.og.mutate("release_any", { id });
    return { id, released: Number(res?.affected_nodes ?? 0) === 1 };
  }

  reclaim(): Record<string, unknown> {
    const expired = this.og
      .query("expired_leases")
      .rows.filter((r) => !["merged", "rejected", "needs-human"].includes(String(r.status)));
    if (!expired.length) return { reclaimed: 0, tickets: [] };
    const res = this.og.mutate("reclaim_expired", {});
    for (const r of expired) {
      this.og.mutate("record_event", {
        id: String(r.id),
        ev: newId(String(r.id), "event"),
        stage: "reclaim",
        actor: this.actor,
        at: new Date().toISOString(),
        data: JSON.stringify({ from: fromGraphStatus(String(r.status)), to: "ready", heldBy: r.assignee, leaseExpiresAt: iso(r.lease_expires_at) }),
      });
    }
    return { reclaimed: Number(res?.affected_nodes ?? 0), tickets: expired.map((r) => String(r.id)) };
  }

  history(id?: string): string {
    const when = (us: unknown) => new Date(Number(us) / 1000).toISOString();
    if (!id) {
      return this.og
        .commitList({ limit: 100 })
        .map((c) => `${when(c.created_at)}  ${String(c.actor_id ?? "-").padEnd(12)}  ${String(c.graph_commit_id).slice(-12)}${c.merged_parent_commit_id ? "  merge" : ""}`)
        .join("\n");
    }
    this.ticketRow(id);
    const lines: string[] = [];
    const touches = (c: Row) => {
      const cid = String(c.id);
      const ends = (c.after as Row | undefined)?.endpoints as Row | undefined;
      return cid === id || cid.startsWith(`${id}/`) || cid.includes(`"${id}"`) || ends?.to === id || ends?.from === id;
    };
    for (const block of this.og.changes()) {
      const cause = block.cause as Row;
      const changes = ((block.changes as Row[]) ?? []).filter(touches).filter((c) => c.kind === "node");
      for (const c of changes)
        lines.push(`${when(cause.authored_at)}  ${String(cause.actor_id ?? "-").padEnd(12)}  main  ${c.op} ${(c.type as Row).name} ${c.id}`);
    }
    const branch = this.liveBranch(id);
    if (branch) {
      for (const c of this.og.commitList({ branch }).filter((x) => x.graph_branch === branch).reverse())
        lines.push(`${when(c.created_at)}  ${String(c.actor_id ?? "-").padEnd(12)}  ${branch}  commit ${String(c.graph_commit_id).slice(-12)}`);
    }
    return lines.join("\n");
  }

  // ---------- merge queue ----------

  codeAlreadyMerged(t: Ticket): string | undefined {
    const events = this.og.query("events", { id: t.id }).rows.map(eventFromRow);
    const last = [...events].reverse().find((e) => e.stage === "merge" || (e.stage === "needs-human" && e.result));
    if (!last || last.result !== "graph-conflict" || !last.codeMerged || typeof last.commit !== "string") return undefined;
    return git(["merge-base", "--is-ancestor", last.commit, "HEAD"], { allowFail: true }).ok ? last.commit : undefined;
  }

  beforeCodeMerge(t: Ticket): void {
    const branch = this.liveBranch(t.id);
    if (!branch) return;
    const res = this.merger.branchMerge(branch, { dryRun: true });
    if (res.merge_conflicts) this.escalateConflict(t, { codeMerged: false, conflicts: res.merge_conflicts });
  }

  recordMergeFailure(t: Ticket, data: Record<string, unknown>): void {
    this.og.mutate("record_event", {
      id: t.id,
      ev: newId(t.id, "event"),
      stage: "merge",
      actor: this.actor,
      at: new Date().toISOString(),
      data: JSON.stringify(data),
    });
  }

  completeMerge(t: Ticket, branch: string, commit: string): void {
    const graphBranch = this.liveBranch(t.id);
    let graph: Record<string, unknown> = {};
    if (graphBranch) {
      // The branch's own commits leave main's first-parent history once merged,
      // so keep who wrote what in the merge event.
      const commits = this.og
        .commitList({ branch: graphBranch })
        .filter((c) => c.graph_branch === graphBranch)
        .reverse()
        .map((c) => ({ commit: c.graph_commit_id, actor: c.actor_id ?? null, at: new Date(Number(c.created_at) / 1000).toISOString() }));
      const res = this.merger.branchMerge(graphBranch, { deleteBranch: true });
      if (res.merge_conflicts) this.escalateConflict(t, { codeMerged: true, branch, commit, conflicts: res.merge_conflicts });
      this.branches?.delete(graphBranch);
      graph = { graphBranch, graphMerge: res.outcome, graphCommit: (res.commit as Row | null)?.graph_commit_id ?? null, graphBranchCommits: commits };
    }
    this.transition(t.id, "merged", "merge", () => ({ result: "merged", branch, commit, ...graph }), () => undefined);
  }

  /** A graph merge conflict: keep the branch, attach the conflict list, hand the ticket to a person. */
  private escalateConflict(t: Ticket, detail: Record<string, unknown>): never {
    const note = detail.codeMerged
      ? `code merged as ${detail.commit}, but ${ticketBranch(t.id)} conflicts with main; resolve the listed rows, then /factory:approve ${t.id}`
      : `${ticketBranch(t.id)} conflicts with main; no code was merged`;
    this.transition(
      t.id,
      "needs-human",
      "needs-human",
      (from) => ({ from, to: "needs-human", note, result: "graph-conflict", ...detail }),
      (current) => current,
    );
    throw new Exit(6, { id: t.id, result: "graph-conflict", ...detail });
  }

  // ---------- import and export ----------

  /** Loads factory/tickets, specs and runs into an empty graph, in one commit. */
  importFiles(from = join(this.root, "factory")): Record<string, number> {
    if (this.og.query("board").rows.length) fail("the graph already has tickets; import needs an empty graph");
    const rows: Row[] = [];
    const counts = { tickets: 0, dependencies: 0, specs: 0, runs: 0, events: 0, notes: 0, evidence: 0 };
    const at = new Date().toISOString();
    const ticketsDir = join(from, "tickets");
    const ids = new Set<string>();
    for (const f of existsSync(ticketsDir) ? readdirSync(ticketsDir).filter((x) => x.endsWith(".md")).sort() : []) {
      const { fields, deps, raw } = readTicketFile(join(ticketsDir, f));
      ids.add(fields.id);
      rows.push({
        type: "Ticket",
        data: {
          slug: fields.id,
          title: fields.title,
          status: toGraphStatus((fields.status ?? "ready") as Status),
          kind: fields.type ?? "feature",
          priority: Number(fields.priority ?? 5),
          source: fields.source ?? "manual",
          body: raw,
          created_at: at,
          updated_at: at,
        },
      });
      counts.tickets++;
      for (const d of deps) {
        rows.push({ edge: "DependsOn", from: fields.id, to: d });
        counts.dependencies++;
      }
    }
    const specsDir = join(from, "specs");
    for (const f of existsSync(specsDir) ? readdirSync(specsDir).filter((x) => /^T-\d+\.md$/.test(x)).sort() : []) {
      const id = f.replace(/\.md$/, "");
      if (!ids.has(id)) continue;
      rows.push({ type: "Spec", data: { slug: id, body: readFileSync(join(specsDir, f), "utf8"), updated_at: at } });
      rows.push({ edge: "SpecOf", from: id, to: id });
      counts.specs++;
    }
    const runsDir = join(from, "runs");
    for (const f of existsSync(runsDir) ? readdirSync(runsDir).filter((x) => /^T-\d+\.json$/.test(x)).sort() : []) {
      const run = JSON.parse(readFileSync(join(runsDir, f), "utf8")) as RunRecord;
      if (!ids.has(run.ticket)) continue;
      rows.push({
        type: "Run",
        data: {
          slug: run.ticket,
          title: run.title,
          started_at: run.startedAt,
          ...(run.finishedAt ? { finished_at: run.finishedAt } : {}),
          ...(run.outcome ? { outcome: run.outcome } : {}),
        },
      });
      rows.push({ edge: "RunOf", from: run.ticket, to: run.ticket });
      counts.runs++;
      run.events.forEach((e, i) => {
        const slug = `${run.ticket}/import/${String(i).padStart(4, "0")}`;
        const { at: when, stage, actor, ...rest } = e;
        const who = typeof actor === "string" ? { actor } : {};
        if (stage === "note" && typeof rest.body === "string") {
          rows.push({ type: "Note", data: { slug, kind: rest.kind === "issue" ? "issue" : "note", body: rest.body, at: when, ...who } });
          rows.push({ edge: "NoteOn", from: slug, to: run.ticket });
          counts.notes++;
        } else if (stage === "evidence" && typeof rest.path === "string") {
          const caption = typeof rest.caption === "string" ? { caption: rest.caption } : {};
          rows.push({ type: "Evidence", data: { slug, path: rest.path, at: when, ...caption, ...who } });
          rows.push({ edge: "EvidenceOf", from: slug, to: run.ticket });
          counts.evidence++;
        } else {
          rows.push({ type: "Event", data: { slug, stage, at: when, data: JSON.stringify(rest), ...who } });
          rows.push({ edge: "EventOf", from: slug, to: run.ticket });
          counts.events++;
        }
      });
    }
    if (rows.length) this.og.load(rows, "append");
    return counts;
  }

  /** Writes the graph back as factory/tickets, specs and runs. Existing files are overwritten. */
  exportFiles(to = join(this.root, "factory")): Record<string, number> {
    const counts = { tickets: 0, specs: 0, runs: 0 };
    const tickets = this.allTickets();
    for (const sub of ["tickets", "specs", "runs"]) mkdirSync(join(to, sub), { recursive: true });
    for (const t of tickets) {
      writeFileSync(join(to, "tickets", `${t.id}.md`), `${frontmatter(t)}${t.body}`);
      counts.tickets++;
    }
    for (const r of this.og.query("specs").rows) {
      writeFileSync(join(to, "specs", `${r.id}.md`), String(r.body));
      counts.specs++;
    }
    for (const run of this.allRuns()) {
      writeFileSync(join(to, "runs", `${run.ticket}.json`), `${JSON.stringify(run, null, 2)}\n`);
      counts.runs++;
    }
    return counts;
  }

  initGraph(): { created: boolean; target: string } {
    const schema = existsSync(join(this.dir, "schema.pg"))
      ? join(this.dir, "schema.pg")
      : join(import.meta.dirname, "..", "templates", "omnigraph", "schema.pg");
    mkdirSync(dirname(this.og.opts.target!), { recursive: true });
    return { created: this.og.init(schema), target: relative(this.root, this.og.opts.target!) };
  }
}

function eventFromRow(r: Row): RunEvent {
  const data = r.data ? (JSON.parse(String(r.data)) as Record<string, unknown>) : {};
  return { at: iso(r.at), stage: String(r.stage), ...(r.actor ? { actor: String(r.actor) } : {}), ...data };
}

function noteEvent(r: Row): RunEvent {
  return { at: iso(r.at), stage: "note", ...(r.actor ? { actor: String(r.actor) } : {}), kind: String(r.kind), body: String(r.body) };
}

function evidenceEvent(r: Row): RunEvent {
  return {
    at: iso(r.at),
    stage: "evidence",
    ...(r.actor ? { actor: String(r.actor) } : {}),
    path: String(r.path),
    ...(r.caption ? { caption: String(r.caption) } : {}),
  };
}

function buildRun(id: string, header: Row | undefined, title: string, events: RunEvent[]): RunRecord {
  const run: RunRecord = {
    ticket: id,
    title: header ? String(header.title) : title,
    startedAt: header ? iso(header.started_at) : (events[0]?.at ?? new Date().toISOString()),
    events,
  };
  if (header?.outcome) run.outcome = String(header.outcome);
  if (header?.finished_at) run.finishedAt = iso(header.finished_at);
  return run;
}
