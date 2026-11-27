// Starts the app on a free port with a fresh in-memory database, takes a
// full-page screenshot, and exits. The evaluator agent uses this to look at
// the result of a ticket the way a user would.
//
//   npm run screenshot -- --out factory/evidence/T-001/after.png [--path /] [--width 1280] [--theme light|dark]
//
import { chromium } from "@playwright/test";
import type { AddressInfo } from "node:net";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { createApp } from "../src/server.ts";

const { values } = parseArgs({
  options: {
    out: { type: "string" },
    path: { type: "string", default: "/" },
    width: { type: "string", default: "1280" },
    theme: { type: "string", default: "light" },
  },
});

if (!values.out) {
  console.error("usage: npm run screenshot -- --out <file.png> [--path /] [--width 1280] [--theme light|dark]");
  process.exit(1);
}

if (values.theme !== "light" && values.theme !== "dark") {
  console.error("--theme must be light or dark");
  process.exit(1);
}
const colorScheme: "light" | "dark" = values.theme;

const out = resolve(values.out);
mkdirSync(dirname(out), { recursive: true });

const server = createApp({ dbPath: ":memory:" });
await new Promise<void>((done) => server.listen(0, done));
const port = (server.address() as AddressInfo).port;

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL });
try {
  const page = await browser.newPage({ viewport: { width: Number(values.width), height: 900 }, colorScheme });
  await page.goto(`http://localhost:${port}${values.path}`);
  await page.waitForLoadState("networkidle");
  await page.screenshot({ path: out, fullPage: true });
  console.log(`screenshot saved to ${out}`);
} finally {
  await browser.close();
  server.close();
}
