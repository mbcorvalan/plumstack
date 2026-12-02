import { describe, expect, it } from "vitest";
import { createDatabase } from "./client.js";
import { pingDatabase } from "./health.js";
import { createTestDatabase } from "./test-utils.js";

describe("pingDatabase", () => {
  it("returns true when PostgreSQL is reachable", async () => {
    const db = createTestDatabase();

    expect(await pingDatabase(db)).toBe(true);

    await db.$disconnect();
  });

  it("returns false (does not throw) when PostgreSQL is unreachable", async () => {
    // Port 1 on localhost: nothing listens there, so the connection is refused.
    const db = createDatabase("postgresql://app:app@127.0.0.1:1/app");

    expect(await pingDatabase(db)).toBe(false);

    await db.$disconnect();
  });
});

describe("createDatabase", () => {
  it("throws a helpful error when the connection string is missing", () => {
    expect(() => createDatabase(undefined)).toThrow(/DATABASE_URL/);
  });
});
