import { createDatabase, type Database } from "./client.js";

/** Connects to the test database (app_test). Only for tests. */
export function createTestDatabase(): Database {
  return createDatabase(process.env.TEST_DATABASE_URL);
}

/** Empties every table so each test starts from a known state. */
export async function resetDatabase(db: Database): Promise<void> {
  await db.$executeRaw`TRUNCATE TABLE contacts`;
}
