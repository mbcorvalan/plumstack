import { createDatabase, type Database } from "./client.js";

/** Connects to the test database (app_test). Only for tests. */
export function createTestDatabase(): Database {
  return createDatabase(process.env.TEST_DATABASE_URL);
}

/**
 * Empties every table (except Prisma's migration history) so each test starts from a
 * known state. It finds the tables itself, so new models need no change here.
 */
export async function resetDatabase(db: Database): Promise<void> {
  await db.$executeRawUnsafe(TRUNCATE_ALL_TABLES);
}

/** Also used by the E2E tests (apps/web/e2e/db.ts keeps a copy, as the web app doesn't depend on this package). */
export const TRUNCATE_ALL_TABLES = `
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
