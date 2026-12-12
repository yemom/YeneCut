import { randomBytes } from "node:crypto";

import { defineConfig, devices } from "@playwright/test";

/**
 * YeneCut AI E2E configuration.
 *
 * Runs the REAL plugin UI in the installed Google Chrome (channel: "chrome",
 * headed) against the REAL local FastAPI engine. Vite proxies /api and /health
 * to the engine on the test port so no CORS permission is added to production.
 */
const APP_PORT = 5174;
const ENGINE_PORT = 8799;
const APP_URL = `http://127.0.0.1:${APP_PORT}`;
const ENGINE_URL = `http://127.0.0.1:${ENGINE_PORT}`;

const enginePython =
  process.platform === "win32"
    ? "apps\\ai-engine\\.venv\\Scripts\\python.exe"
    : "apps/ai-engine/.venv/bin/python";

// Fresh, cryptographically random credential per run. Playwright re-evaluates
// this config in worker processes, so reuse the value inherited from the parent
// process instead of generating a different token per worker. It is never
// logged or committed and lives only in the test process and isolated engine.
const E2E_TOKEN = process.env.YENECUT_E2E_TOKEN ?? randomBytes(24).toString("base64url");
process.env.YENECUT_E2E_TOKEN = E2E_TOKEN;

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: APP_URL,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  projects: [
    {
      name: "chrome",
      use: {
        ...devices["Desktop Chrome"],
        channel: "chrome",
        headless: false,
      },
    },
  ],
  webServer: [
    {
      command: `"${enginePython}" -m uvicorn app.main:app --app-dir apps/ai-engine --host 127.0.0.1 --port ${ENGINE_PORT}`,
      url: `${ENGINE_URL}/health`,
      // Never kill a user's running server; reuse it locally, always fresh in CI.
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: {
        YENECUT_ENGINE_TOKEN: E2E_TOKEN,
        YENECUT_VAD_PROVIDER: "energy",
        YENECUT_TEMP_DIR: ".e2e-tmp",
        YENECUT_MODEL_DIR: ".e2e-tmp/models",
      },
    },
    {
      command: `npm --workspace apps/premiere-plugin run dev:server`,
      url: APP_URL,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
});
