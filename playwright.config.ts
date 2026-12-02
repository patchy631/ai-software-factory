import { createHash } from "node:crypto";
import { defineConfig } from "@playwright/test";

// Factory builders run e2e in parallel worktrees, so each checkout gets its own port.
const PORT = Number(process.env.E2E_PORT) || 4200 + (createHash("sha1").update(process.cwd()).digest().readUInt16BE(0) % 800);

export default defineConfig({
  testDir: "e2e",
  testMatch: "*.spec.ts",
  reporter: "line",
  // Every test shares one server and database, so run them one at a time.
  workers: 1,
  // Set PW_CHANNEL=chrome to use an installed Chrome instead of Playwright's bundled Chromium.
  use: { baseURL: `http://localhost:${PORT}`, channel: process.env.PW_CHANNEL },
  webServer: {
    command: `node --no-warnings=ExperimentalWarning src/server.ts`,
    env: { PORT: String(PORT), DB_PATH: ":memory:", LLM_FIXTURES: "1" },
    url: `http://localhost:${PORT}/api/papers`,
    reuseExistingServer: false,
  },
});
