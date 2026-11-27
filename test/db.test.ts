import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb, listPapers, setStatus, isStatus } from "../src/db.ts";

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
