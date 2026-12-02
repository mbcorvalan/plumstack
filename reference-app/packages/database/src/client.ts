import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client.js";

export type Database = PrismaClient;

/**
 * Creates a Prisma client connected through the `pg` driver adapter (Prisma 7).
 * The connection string is passed in explicitly instead of read from
 * `process.env`, so callers (API, tests) decide which database to use.
 */
export function createDatabase(connectionString: string | undefined): Database {
  if (!connectionString) {
    throw new Error(
      "Database connection string is missing. Copy .env.example to .env and set DATABASE_URL.",
    );
  }

  const adapter = new PrismaPg({
    connectionString,
    // pg waits forever by default; fail fast so the health check can answer 503.
    connectionTimeoutMillis: 3_000,
  });

  return new PrismaClient({ adapter });
}
