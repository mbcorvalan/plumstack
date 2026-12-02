import { execSync } from "node:child_process";

/**
 * Helpers that act on the TEST database through the Prisma CLI of @app/database.
 * `DATABASE_URL` is overridden only for the child process.
 */
function prisma(args: string, input?: string): void {
  execSync(`pnpm --filter @app/database exec prisma ${args}`, {
    stdio: "pipe",
    input,
    env: { ...process.env, DATABASE_URL: process.env.TEST_DATABASE_URL },
  });
}

export function migrateTestDatabase(): void {
  prisma("migrate deploy");
}

export function resetTestDatabase(): void {
  prisma("db execute --stdin", "TRUNCATE TABLE contacts;");
}
