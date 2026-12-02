import { describe, expect, it } from "vitest";
import { ApiError, HealthResponse } from "@app/contracts";
import { createAppWithDatabaseDown, createTestApp } from "../test/helpers.js";

describe("GET /api/health", () => {
  it("responds 200 when PostgreSQL is reachable", async () => {
    const { app, db } = createTestApp();

    const response = await app.inject({ method: "GET", url: "/api/health" });

    expect(response.statusCode).toBe(200);
    expect(HealthResponse.parse(response.json())).toEqual({ status: "ok", database: "up" });

    await app.close();
    await db.$disconnect();
  });

  it("responds 503 when PostgreSQL is unreachable", async () => {
    const { app, db } = createAppWithDatabaseDown();

    const response = await app.inject({ method: "GET", url: "/api/health" });

    expect(response.statusCode).toBe(503);
    expect(HealthResponse.parse(response.json())).toEqual({ status: "unavailable", database: "down" });

    await app.close();
    await db.$disconnect();
  });
});

describe("unknown routes", () => {
  it("respond 404 with the standard error body", async () => {
    const { app, db } = createTestApp();

    const response = await app.inject({ method: "GET", url: "/api/nope" });

    expect(response.statusCode).toBe(404);
    expect(ApiError.parse(response.json()).error.code).toBe("NOT_FOUND");

    await app.close();
    await db.$disconnect();
  });
});
