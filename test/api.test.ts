import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createApp } from "../src/server.ts";

let server: Server;
let base: string;

before(async () => {
  server = createApp({ dbPath: ":memory:" });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
});

test("GET /api/papers returns the seeded list", async () => {
  const res = await fetch(`${base}/api/papers`);
  assert.equal(res.status, 200);
  const papers = (await res.json()) as unknown[];
  assert.ok(papers.length >= 10);
});

test("PATCH /api/papers/:id changes status", async () => {
  const res = await fetch(`${base}/api/papers/1706.03762`, {
    method: "PATCH",
    body: JSON.stringify({ status: "reading" }),
  });
  assert.equal(res.status, 200);
  assert.equal(((await res.json()) as { status: string }).status, "reading");
});

test("PATCH to read sets read_at and PATCH away clears it", async () => {
  const patch = (status: string) =>
    fetch(`${base}/api/papers/1810.04805`, { method: "PATCH", body: JSON.stringify({ status }) }).then(
      (r) => r.json() as Promise<{ status: string; read_at: string | null }>,
    );
  const read = await patch("read");
  assert.equal(read.status, "read");
  assert.ok(read.read_at);
  assert.equal((await patch("to-read")).read_at, null);
});

test("papers include category, added_at and read_at", async () => {
  const papers = (await (await fetch(`${base}/api/papers`)).json()) as Record<string, unknown>[];
  for (const key of ["category", "added_at", "read_at"]) assert.ok(key in papers[0], `missing ${key}`);
});

test("PATCH rejects an invalid status", async () => {
  const res = await fetch(`${base}/api/papers/1706.03762`, {
    method: "PATCH",
    body: JSON.stringify({ status: "finished" }),
  });
  assert.equal(res.status, 400);
});

test("PATCH returns 404 for an unknown paper id", async () => {
  const res = await fetch(`${base}/api/papers/0000.00000`, {
    method: "PATCH",
    body: JSON.stringify({ status: "reading" }),
  });
  assert.equal(res.status, 404);
  assert.equal(typeof ((await res.json()) as { error: unknown }).error, "string");
});

test("PATCH rejects a body that is not JSON", async () => {
  const res = await fetch(`${base}/api/papers/1706.03762`, { method: "PATCH", body: "not json" });
  assert.equal(res.status, 400);
  assert.equal(typeof ((await res.json()) as { error: unknown }).error, "string");
});

test("PATCH rejects a body with no status", async () => {
  const res = await fetch(`${base}/api/papers/1706.03762`, {
    method: "PATCH",
    body: JSON.stringify({ state: "read" }),
  });
  assert.equal(res.status, 400);
  assert.equal(typeof ((await res.json()) as { error: unknown }).error, "string");
});

test("a PATCHed status shows up in a later GET /api/papers", async () => {
  const id = "2203.15556";
  const patch = (status: string) =>
    fetch(`${base}/api/papers/${id}`, { method: "PATCH", body: JSON.stringify({ status }) });
  const statusInList = async () => {
    const papers = (await (await fetch(`${base}/api/papers`)).json()) as { id: string; status: string }[];
    return papers.find((p) => p.id === id)?.status;
  };
  assert.equal(await statusInList(), "to-read");
  try {
    assert.equal((await patch("reading")).status, 200);
    assert.equal(await statusInList(), "reading");
  } finally {
    await patch("to-read");
  }
});

test("serves the app shell", async () => {
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Paper Tracker/);
});
