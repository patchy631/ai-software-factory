import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { openDb, listPapers, setStatus, isStatus, migrate } from "../src/db.ts";

const MIGRATIONS = readdirSync(new URL("../migrations/", import.meta.url)).filter((f) => f.endsWith(".sql")).sort();

test("records every migration in schema_migrations", () => {
  const db = openDb(":memory:");
  const rows = db.prepare("SELECT version FROM schema_migrations ORDER BY version").all() as { version: string }[];
  assert.deepEqual(rows.map((r) => r.version), MIGRATIONS);
});

test("does not reapply migrations when a database is reopened", () => {
  const path = join(mkdtempSync(join(tmpdir(), "papers-")), "papers.db");
  openDb(path).close();
  const db = new DatabaseSync(path);
  assert.deepEqual(migrate(db), []);
  db.close();
});

test("seeds papers on first open", () => {
  const db = openDb(":memory:");
  const papers = listPapers(db);
  assert.ok(papers.length >= 40);
  assert.ok(papers.every((p) => Array.isArray(p.tags) && p.tags.length > 0));
  assert.ok(papers.every((p) => /^[a-z-]+\.[A-Z]{2}$/.test(p.category)));
});

test("seeds some papers as reading or read, with read dates only on read papers", () => {
  const papers = listPapers(openDb(":memory:"));
  const started = papers.filter((p) => p.status !== "to-read");
  assert.ok(started.length >= 10);
  assert.ok(papers.every((p) => (p.status === "read") === (p.read_at !== null)));
  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  assert.ok(papers.some((p) => p.read_at && Date.parse(p.read_at) > weekAgo));
});

test("lists newest papers first", () => {
  const years = listPapers(openDb(":memory:")).map((p) => p.year);
  assert.deepEqual(years, [...years].sort((a, b) => b - a));
});

test("updates a paper's status", () => {
  const db = openDb(":memory:");
  const updated = setStatus(db, "1706.03762", "read");
  assert.equal(updated?.status, "read");
});

test("sets read_at when a paper becomes read and clears it otherwise", () => {
  const db = openDb(":memory:");
  const read = setStatus(db, "1706.03762", "read");
  assert.ok(read?.read_at && !Number.isNaN(Date.parse(read.read_at)));
  assert.equal(setStatus(db, "1706.03762", "reading")?.read_at, null);
});

test("keeps the original read_at when a read paper is marked read again", () => {
  const db = openDb(":memory:");
  db.prepare("UPDATE papers SET status = 'read', read_at = '2020-01-01T00:00:00.000Z' WHERE id = ?").run("1706.03762");
  assert.equal(setStatus(db, "1706.03762", "read")?.read_at, "2020-01-01T00:00:00.000Z");
});

test("every paper has an added_at date", () => {
  assert.ok(listPapers(openDb(":memory:")).every((p) => p.added_at && !Number.isNaN(Date.parse(p.added_at))));
});

test("returns undefined for an unknown paper", () => {
  assert.equal(setStatus(openDb(":memory:"), "nope", "read"), undefined);
});

test("validates statuses", () => {
  assert.ok(isStatus("reading"));
  assert.ok(!isStatus("done"));
  assert.ok(!isStatus(undefined));
});
