import { defineConfig } from "@playwright/test";

const PORT = 4173;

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
