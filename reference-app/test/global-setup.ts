import { execSync } from "node:child_process";

/**
 * Runs once before the whole test suite: applies every committed migration
 * to the separate test database (TEST_DATABASE_URL), never the dev database.
 */
export default function setup(): void {
  const testDatabaseUrl = process.env.TEST_DATABASE_URL;
  if (!testDatabaseUrl) {
    throw new Error(
      "TEST_DATABASE_URL is not set. Copy .env.example to .env and start PostgreSQL with `pnpm db:up`.",
    );
  }

  execSync("pnpm --filter @app/database exec prisma migrate deploy", {
    stdio: "pipe",
    // DATABASE_URL is overridden only for this child process.
    env: { ...process.env, DATABASE_URL: testDatabaseUrl },
  });
}
