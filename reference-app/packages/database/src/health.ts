import type { Database } from "./client.js";

/** Returns true if PostgreSQL answers a trivial query, false otherwise. Never throws. */
export async function pingDatabase(db: Database): Promise<boolean> {
  try {
    await db.$queryRaw`SELECT 1`;
    return true;
  } catch {
    return false;
  }
}
