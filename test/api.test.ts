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

test("PATCH rejects an invalid status", async () => {
  const res = await fetch(`${base}/api/papers/1706.03762`, {
    method: "PATCH",
    body: JSON.stringify({ status: "finished" }),
  });
  assert.equal(res.status, 400);
});

test("serves the app shell", async () => {
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Paper Tracker/);
});
