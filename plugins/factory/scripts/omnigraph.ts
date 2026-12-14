// A thin client for the `omnigraph` CLI. Every call passes --json and reads
// one JSON document from stdout. Verified against Omnigraph 0.18.1; the
// shapes it relies on are in docs/omnigraph-notes.md.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export interface Disposition {
  effects?: "none" | "partial" | "unknown";
  action?: string;
}

export interface OgFailure {
  error?: string;
  code?: string;
  disposition?: Disposition;
  merge_conflicts?: { entity_kind: string; type_name: string; entity_id: string; kind: string; message: string }[];
  precondition_failure?: { expected: string; actual?: string };
  [key: string]: unknown;
}

export class OmnigraphError extends Error {
  readonly args: string[];
  readonly status: number;
  readonly body: OgFailure;
  readonly stderr: string;
  constructor(args: string[], status: number, body: OgFailure, stderr: string) {
    super(body.error ?? (stderr.trim().split("\n").pop() || `omnigraph exited ${status}`));
    this.args = args;
    this.status = status;
    this.body = body;
    this.stderr = stderr;
  }

  get outcomeUnknown(): boolean {
    const effects = this.body.disposition?.effects;
    return effects === "unknown" || effects === "partial";
  }
}

export interface OmnigraphOptions {
  bin: string;
  /** Absolute path of a local graph. Unused in served mode. */
  target?: string;
  /** Served mode: the graph id and one operator-config target per actor. */
  served?: { graph: string; targets: Record<string, string> };
  /** Local query files; served mode calls stored queries by name instead. */
  readQueries: string;
  writeQueries: string;
  actor: string;
}

export type Row = Record<string, unknown>;

const RETRIES = 6;

function sleep(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

export class Omnigraph {
  readonly opts: OmnigraphOptions;
  constructor(opts: OmnigraphOptions) {
    this.opts = opts;
  }

  get served(): boolean {
    return Boolean(this.opts.served);
  }

  private targetArgs(): string[] {
    const served = this.opts.served;
    if (served) {
      const target = served.targets[this.opts.actor];
      if (!target) throw new Error(`no served target for actor '${this.opts.actor}' in state.omnigraph.served.targets`);
      return ["--target", target, "--graph", served.graph];
    }
    if (!this.opts.target) throw new Error("state.omnigraph.target is not set");
    return ["--target", this.opts.target];
  }

  /** Runs one command and returns its parsed JSON, retrying refusals that had no effect. */
  run(args: string[], opts: { write?: boolean } = {}): Row {
    const full = [...args, ...this.targetArgs(), "--json"];
    if (opts.write) full.push("--as", this.opts.actor);
    for (let attempt = 0; ; attempt++) {
      const res = spawnSync(this.opts.bin, full, { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 });
      if (res.error) throw new Error(`cannot run ${this.opts.bin}: ${res.error.message}`);
      let body: Row = {};
      try {
        body = res.stdout.trim() ? (JSON.parse(res.stdout) as Row) : {};
      } catch {
        body = { error: res.stdout.trim() };
      }
      if (res.status === 0) return body;
      const failure = body as OgFailure;
      const retryable =
        failure.disposition?.effects === "none" &&
        (failure.disposition.action === "retry" || /read[ _-]?set|busy|too many/i.test(failure.error ?? ""));
      if (retryable && attempt < RETRIES) {
        sleep(50 * 2 ** attempt + Math.floor(Math.random() * 50));
        continue;
      }
      throw new OmnigraphError(full, res.status ?? 1, failure, res.stderr);
    }
  }

  private queryArgs(kind: "read" | "write"): string[] {
    if (this.served) return [];
    return ["--query", kind === "read" ? this.opts.readQueries : this.opts.writeQueries];
  }

  query(name: string, params: Row = {}, opts: { branch?: string; snapshot?: string } = {}): { rows: Row[]; commit?: string } {
    const args = ["query", name, ...this.queryArgs("read"), "--params", JSON.stringify(params)];
    if (opts.branch) args.push("--branch", opts.branch);
    if (opts.snapshot) args.push("--snapshot", opts.snapshot);
    const out = this.run(args);
    return { rows: (out.rows as Row[]) ?? [], commit: out.graph_commit_id as string | undefined };
  }

  /** Runs a stored write. With ifCommit, returns undefined when the branch moved since that commit. */
  mutate(name: string, params: Row = {}, opts: { branch?: string; ifCommit?: string } = {}): Row | undefined {
    const args = ["mutate", name, ...this.queryArgs("write"), "--params", JSON.stringify(params)];
    if (opts.branch) args.push("--branch", opts.branch);
    if (opts.ifCommit) args.push("--if-commit", opts.ifCommit);
    try {
      return this.run(args, { write: true });
    } catch (err) {
      if (opts.ifCommit && err instanceof OmnigraphError && err.body.precondition_failure) return undefined;
      throw err;
    }
  }

  load(rows: Row[], mode: "append" | "merge", opts: { branch?: string } = {}): Row {
    const dir = mkdtempSync(join(tmpdir(), "factory-load-"));
    try {
      const file = join(dir, "rows.jsonl");
      writeFileSync(file, rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
      const args = ["load", "--data", file, "--mode", mode];
      if (opts.branch) args.push("--branch", opts.branch);
      return this.run(args, { write: true });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  branchList(): string[] {
    return (this.run(["branch", "list"]).branches as string[]) ?? [];
  }

  /** Creates a branch from main. Returns false when it already exists. */
  branchCreate(name: string): boolean {
    try {
      this.run(["branch", "create", name, "--from", "main"], { write: true });
      return true;
    } catch (err) {
      if (err instanceof OmnigraphError && err.body.code === "branch_exists") return false;
      throw err;
    }
  }

  /** Merges a branch into main. Conflicts come back in `merge_conflicts` instead of throwing. */
  branchMerge(name: string, opts: { dryRun?: boolean; deleteBranch?: boolean } = {}): Row {
    const args = ["branch", "merge", name, "--into", "main"];
    if (opts.dryRun) args.push("--dry-run");
    if (opts.deleteBranch) args.push("--delete-branch");
    try {
      return this.run(args, { write: !opts.dryRun });
    } catch (err) {
      if (err instanceof OmnigraphError && err.body.merge_conflicts) return err.body;
      throw err;
    }
  }

  commitList(opts: { branch?: string; limit?: number } = {}): Row[] {
    const args = ["commit", "list"];
    if (opts.branch) args.push("--branch", opts.branch);
    if (opts.limit) args.push("--limit", String(opts.limit));
    return (this.run(args).commits as Row[]) ?? [];
  }

  changes(opts: { branch?: string } = {}): Row[] {
    const args = ["changes", "poll", "--start", "beginning"];
    if (opts.branch) args.push("--branch", opts.branch);
    return (this.run(args).blocks as Row[]) ?? [];
  }

  /** Creates a local standalone graph. Returns false when one already exists there. */
  init(schema: string): boolean {
    if (!this.opts.target) throw new Error("state init creates a local graph; served graphs come from `omnigraph cluster apply`");
    const res = spawnSync(this.opts.bin, ["init", "--schema", schema, this.opts.target], { encoding: "utf8" });
    if (res.status === 0) return true;
    if (/already initialized/.test(res.stderr + res.stdout)) return false;
    throw new Error(`omnigraph init failed: ${(res.stderr || res.stdout).trim().split("\n").pop()}`);
  }

  version(): string | undefined {
    const res = spawnSync(this.opts.bin, ["--version"], { encoding: "utf8" });
    if (res.status !== 0 || res.error) return undefined;
    return res.stdout.trim().split(/\s+/)[1];
  }
}
