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
  assert.ok(papers.length >= 10);
  assert.ok(papers.every((p) => p.status === "to-read"));
  assert.ok(papers.every((p) => Array.isArray(p.tags) && p.tags.length > 0));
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

test("returns undefined for an unknown paper", () => {
  assert.equal(setStatus(openDb(":memory:"), "nope", "read"), undefined);
});

test("validates statuses", () => {
  assert.ok(isStatus("reading"));
  assert.ok(!isStatus("done"));
  assert.ok(!isStatus(undefined));
});
