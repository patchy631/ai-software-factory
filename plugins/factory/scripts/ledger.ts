// The factory's ledger: where tickets, specs and run records live. Two
// backends implement it. `files` (the default) keeps Markdown and JSON under
// factory/. `omnigraph` keeps them in an Omnigraph graph with branches, claims
// and a per-commit actor. Git stays the record for code either way.

export const STATUSES = [
  "ready",
  "specced",
  "building",
  "reviewing",
  "approved",
  "needs-human",
  "merged",
  "rejected",
] as const;
export type Status = (typeof STATUSES)[number];
export const TERMINAL: Status[] = ["merged", "rejected"];

export const ACTORS = ["supervisor", "builder", "evaluator", "approver", "person"] as const;

export interface OmnigraphConfig {
  target?: string;
  leaseMinutes?: number;
  bin?: string;
  served?: { graph: string; targets: Record<string, string> };
}

export interface Config {
  defaultBranch: string;
  maxParallel: number;
  maxRounds: number;
  commands: { setup: string; check: string; e2e: string; screenshot: string };
  alwaysEscalate: string[];
  maxDiffLines: number;
  migrations?: { path: string; destructive: string };
  state?: { backend?: "files" | "omnigraph"; omnigraph?: OmnigraphConfig };
}

export interface Ticket {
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

export interface RunEvent {
  at: string;
  stage: string;
  [key: string]: unknown;
}

export interface RunRecord {
  ticket: string;
  title: string;
  startedAt: string;
  finishedAt?: string;
  outcome?: string;
  events: RunEvent[];
}

export interface NewTicket {
  title: string;
  body: string;
  source: string;
  type: string;
  priority: number;
  discoveredFrom?: string;
}

export interface ReadyTicket {
  id: string;
  title: string;
  type: string;
  priority: number;
  file?: string;
}

export interface ClaimResult {
  id: string;
  claimed: boolean;
  holder?: string;
  leaseExpiresAt?: string;
  heldBy?: string;
  note?: string;
}

/** Thrown to end a command with a given exit code after printing its result. */
export class Exit extends Error {
  readonly code: number;
  readonly output?: unknown;
  constructor(code: number, output?: unknown) {
    super(`exit ${code}`);
    this.code = code;
    this.output = output;
  }
}

export interface Ledger {
  readonly backend: "files" | "omnigraph";

  allTickets(): Ticket[];
  getTicket(id: string): Ticket;
  /** The ticket as Markdown with frontmatter, as `factory show` prints it. */
  renderTicket(id: string): string;
  addTicket(input: NewTicket): string;
  /** Moves a ticket and records the change. Returns the status it left. */
  setStatus(id: string, status: Status, note?: string): Status;
  appendEvent(id: string, stage: string, data?: Record<string, unknown>): void;
  readSpec(id: string): string | undefined;
  /** The run record as `factory show` prints it, or undefined when there is none. */
  renderRun(id: string): string | undefined;
  allRuns(): RunRecord[];
  ready(n: number): ReadyTicket[];
  /** Board lines grouped by heading, in display order. */
  boardGroups(): { heading: string; lines: string[] }[];
  commitLedger(message: string): boolean;
  preflightProblems(): string[];
  info(): Record<string, unknown>;

  claim(id: string, holder?: string, leaseMinutes?: number): ClaimResult;
  release(id: string, holder?: string): Record<string, unknown>;
  reclaim(): Record<string, unknown>;
  note(id: string, kind: "note" | "issue", body: string): Record<string, unknown>;
  event(id: string, stage: string, data: Record<string, unknown>): Record<string, unknown>;
  evidence(id: string, path: string, caption?: string): Record<string, unknown>;
  history(id?: string): string;

  // Merge queue hooks, in the order `factory merge` calls them.
  /** A code commit already merged for this ticket by an earlier attempt, if any. */
  codeAlreadyMerged(t: Ticket): string | undefined;
  /** Checks the ticket's state can merge before any code moves. Throws Exit to stop. */
  beforeCodeMerge(t: Ticket, branch: string): void;
  recordMergeFailure(t: Ticket, data: Record<string, unknown>): void;
  /** Records a merged code commit and merges the ticket's state. Throws Exit on a state conflict. */
  completeMerge(t: Ticket, branch: string, commit: string): void;
}

export function newId(prefix: string, kind: string): string {
  const stamp = new Date().toISOString().replace(/[-:.]/g, "");
  const rand = Math.random().toString(16).slice(2, 8);
  return `${prefix}/${kind}/${stamp}-${rand}`;
}
