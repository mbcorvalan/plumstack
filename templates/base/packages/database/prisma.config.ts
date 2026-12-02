import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "prisma/config";

// Load the workspace-root `.env` by absolute path, so Prisma reads the same
// config no matter which folder the command is run from.
// Variables already set in the environment win (tests use this to point at app_test).
const rootEnvFile = fileURLToPath(new URL("../../.env", import.meta.url));
if (existsSync(rootEnvFile)) {
  process.loadEnvFile(rootEnvFile);
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    // Not required by `prisma generate`, so a missing value only fails commands that connect.
    url: process.env.DATABASE_URL ?? "",
  },
});
