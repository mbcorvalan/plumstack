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

/**
 * Empties every table except Prisma's migration history, so new models need no change here.
 * Same SQL as TRUNCATE_ALL_TABLES in packages/database/src/test-utils.ts.
 */
const TRUNCATE_ALL_TABLES = `
DO $$
DECLARE tables text;
BEGIN
  SELECT string_agg(format('%I', tablename), ', ') INTO tables
  FROM pg_tables
  WHERE schemaname = current_schema() AND tablename <> '_prisma_migrations';
  IF tables IS NOT NULL THEN
    EXECUTE 'TRUNCATE TABLE ' || tables || ' CASCADE';
  END IF;
END $$;
`;

export function resetTestDatabase(): void {
  prisma("db execute --stdin", TRUNCATE_ALL_TABLES);
}
