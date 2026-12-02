import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Load the root `.env` so tests can read TEST_DATABASE_URL. Test workers inherit it.
const rootEnvFile = fileURLToPath(new URL("./.env", import.meta.url));
if (existsSync(rootEnvFile)) {
  process.loadEnvFile(rootEnvFile);
}

export default defineConfig({
  test: {
    // Unit and integration tests live next to the code they test.
    // Playwright E2E tests (step 1.7b) will live in apps/web/e2e and are excluded here.
    include: ["apps/*/src/**/*.test.ts", "packages/*/src/**/*.test.ts"],
    environment: "node",
    // Applies migrations to the test database once, before any test runs.
    globalSetup: ["./test/global-setup.ts"],
    // Integration tests share one test database; running files one at a time
    // prevents one file from truncating tables while another is using them.
    fileParallelism: false,
  },
});
