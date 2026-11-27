import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";

export const STATUSES = ["to-read", "reading", "read"] as const;
export type Status = (typeof STATUSES)[number];

export interface Paper {
  id: string;
  title: string;
  authors: string;
  year: number;
  summary: string;
  tags: string[];
  status: Status;
}

interface PaperRow {
  id: string;
  title: string;
  authors: string;
  year: number;
  summary: string;
  tags: string;
  status: Status;
}

const SEED_PATH = new URL("../data/seed-papers.json", import.meta.url);
const MIGRATIONS_DIR = new URL("../migrations/", import.meta.url);

export function openDb(path: string): DatabaseSync {
  const db = new DatabaseSync(path);
  migrate(db);
  const { count } = db.prepare("SELECT COUNT(*) AS count FROM papers").get() as { count: number };
  if (count === 0) seed(db);
  return db;
}

/**
 * Applies every migration in `migrations/` that has not run yet, in file name order.
 *
 * Args:
 *   db: The open database.
 *
 * Returns:
 *   The versions (file names) applied by this call.
 */
export function migrate(db: DatabaseSync): string[] {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    )
  `);
  const done = new Set(
    (db.prepare("SELECT version FROM schema_migrations").all() as { version: string }[]).map((r) => r.version),
  );
  const pending = readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql") && !done.has(f))
    .sort();
  const record = db.prepare("INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)");
  for (const version of pending) {
    db.exec("BEGIN");
    try {
      db.exec(readFileSync(new URL(version, MIGRATIONS_DIR), "utf8"));
      record.run(version, new Date().toISOString());
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw new Error(`migration ${version} failed: ${(err as Error).message}`);
    }
  }
  return pending;
}

function seed(db: DatabaseSync): void {
  const papers = JSON.parse(readFileSync(SEED_PATH, "utf8")) as Omit<Paper, "status">[];
  const insert = db.prepare(
    "INSERT INTO papers (id, title, authors, year, summary, tags) VALUES (?, ?, ?, ?, ?, ?)",
  );
  for (const p of papers) {
    insert.run(p.id, p.title, p.authors, p.year, p.summary, JSON.stringify(p.tags));
  }
}

function toPaper(row: PaperRow): Paper {
  return { ...row, tags: JSON.parse(row.tags) as string[] };
}

export function listPapers(db: DatabaseSync): Paper[] {
  const rows = db.prepare("SELECT * FROM papers ORDER BY year DESC, title ASC").all() as unknown as PaperRow[];
  return rows.map(toPaper);
}

export function isStatus(value: unknown): value is Status {
  return typeof value === "string" && (STATUSES as readonly string[]).includes(value);
}

export function setStatus(db: DatabaseSync, id: string, status: Status): Paper | undefined {
  db.prepare("UPDATE papers SET status = ? WHERE id = ?").run(status, id);
  const row = db.prepare("SELECT * FROM papers WHERE id = ?").get(id) as PaperRow | undefined;
  return row ? toPaper(row) : undefined;
}
