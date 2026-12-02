import { migrateTestDatabase } from "./db";

/** Runs once before all E2E tests: make sure the test database has the latest schema. */
export default function globalSetup(): void {
  migrateTestDatabase();
}
