import { existsSync } from "node:fs";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { extraApiEnv } from "./e2e/servers";

/**
 * End-to-end tests: a real browser drives the real web app, which talks to the
 * real API and PostgreSQL. Both servers are started by Playwright on their own
 * ports and the API uses the TEST database, so your dev servers and data are untouched.
 */

function findWorkspaceRoot(): string {
  let dir = process.cwd();
  while (!existsSync(path.join(dir, "pnpm-workspace.yaml"))) {
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error("pnpm-workspace.yaml not found");
    dir = parent;
  }
  return dir;
}

const root = findWorkspaceRoot();
const envFile = path.join(root, ".env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

// Typed as `string` so it stays narrowed inside createE2EConfig() below.
const testDatabaseUrl: string = process.env.TEST_DATABASE_URL ?? "";
if (!testDatabaseUrl) {
  throw new Error("TEST_DATABASE_URL is not set. Copy .env.example to .env.");
}

const E2E_API_PORT = 4200;
const E2E_WEB_PORT = 3200;

/**
 * Builds the E2E config for one API implementation. The browser tests are the
 * same for every stack; only the API server Playwright starts changes.
 */
export function createE2EConfig(apiPackage: string) {
  return defineConfig({
    testDir: "./e2e",
    // All tests share one database, so run them one at a time.
    fullyParallel: false,
    workers: 1,
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 1 : 0,
    reporter: process.env.CI ? "github" : "list",
    globalSetup: "./e2e/global-setup.ts",
    use: {
      baseURL: `http://localhost:${E2E_WEB_PORT}`,
      trace: "retain-on-failure",
    },
    projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
    webServer: [
      {
        name: apiPackage,
        command: `pnpm --filter ${apiPackage} exec tsx --conditions=development src/server.ts`,
        cwd: root,
        url: `http://127.0.0.1:${E2E_API_PORT}/api/health`,
        env: {
          DATABASE_URL: testDatabaseUrl,
          API_HOST: "127.0.0.1",
          API_PORT: String(E2E_API_PORT),
          ...extraApiEnv,
        },
        reuseExistingServer: false,
        timeout: 60_000,
      },
      {
        name: "web",
        // Production build: closest to what users get, and it doesn't clash with a running `next dev`.
        command: `pnpm --filter "@app/web^..." build && pnpm --filter @app/web exec next build && pnpm --filter @app/web exec next start --port ${E2E_WEB_PORT}`,
        cwd: root,
        url: `http://localhost:${E2E_WEB_PORT}`,
        // Password protection off even if .env turns it on (proxy.ts has its own tests).
        env: { API_INTERNAL_URL: `http://127.0.0.1:${E2E_API_PORT}`, AUTH_USERNAME: "", AUTH_PASSWORD: "" },
        reuseExistingServer: false,
        timeout: 180_000,
      },
    ],
  });
}

export default createE2EConfig("@app/api");
