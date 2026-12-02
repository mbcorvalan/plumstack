import type { FastifyInstance } from "fastify";
import { createDatabase, type Database } from "@app/database";
import { createTestDatabase, resetDatabase } from "@app/database/testing";
import { buildApp } from "../app.js";

/** App connected to the real test database (app_test). */
export function createTestApp(): { app: FastifyInstance; db: Database } {
  const db = createTestDatabase();
  return { app: buildApp({ db }), db };
}

/** App whose database is unreachable (nothing listens on port 1), to test 503 responses. */
export function createAppWithDatabaseDown(): { app: FastifyInstance; db: Database } {
  const db = createDatabase("postgresql://app:app@127.0.0.1:1/app");
  return { app: buildApp({ db }), db };
}

export { resetDatabase };
