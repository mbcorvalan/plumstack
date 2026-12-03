import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ApiError, HealthResponse } from "@app/contracts";
import { createDatabase, type Database } from "@app/database";
import { createTestDatabase } from "@app/database/testing";
import { BODY_LIMIT_BYTES, parseJsonBody } from "../body.ts";
import { handleInvalidBody } from "../handlers.ts";
import type { Route } from "../routes.ts";

/** A server listening on a real (random) port. */
export interface RunningServer {
  baseUrl: string;
  close(): Promise<void>;
}

/** Options every adapter's `buildApp` accepts (off by default, so other tests aren't limited). */
export interface ServerOptions {
  /** Routes besides /api/health; when omitted, the app's own (apps/api/src/features.ts). */
  routes?: Route[];
  rateLimitPerMinute?: number;
  internalToken?: string;
}

/** Each API (Fastify, Express) provides one of these. */
export type StartServer = (db: Database, options?: ServerOptions) => Promise<RunningServer>;

/**
 * Routes that exist only in these tests. They exercise what every route gets from the
 * adapter (JSON bodies, params, errors, rate limit, token) without depending on any feature.
 */
const probeRoutes: Route[] = [
  { method: "GET", path: "/api/probe", handle: async () => ({ status: 200, body: { ok: true } }) },
  {
    method: "POST",
    path: "/api/probe/echo",
    handle: async (_db, request) => {
      const json = parseJsonBody(request.rawBody);
      return json.ok ? { status: 200, body: { received: json.value ?? null } } : handleInvalidBody();
    },
  },
  {
    method: "GET",
    path: "/api/probe/items/:id",
    handle: async (_db, request) => ({ status: 200, body: { id: request.params.id, query: request.query } }),
  },
  {
    method: "GET",
    path: "/api/probe/fail",
    handle: async () => {
      throw new Error("Probe failure (expected in tests)");
    },
  },
  {
    method: "GET",
    path: "/api/probe/stream",
    handle: async () => ({
      status: 200,
      contentType: "text/plain; charset=utf-8",
      stream: (async function* () {
        yield "one,";
        yield "two";
      })(),
    }),
  },
];

/**
 * The HTTP contract every API implementation must honor.
 * Written once, run against Fastify and Express: if both pass, both stacks
 * return the same status codes and the same bodies.
 */
export function describeApiContract(apiName: string, startServer: StartServer): void {
  describe(`${apiName} API contract`, () => {
    const db = createTestDatabase();
    let server: RunningServer;

    beforeAll(async () => {
      server = await startServer(db, { routes: probeRoutes });
    });

    afterAll(async () => {
      await server.close();
      await db.$disconnect();
    });

    const url = (path: string) => `${server.baseUrl}${path}`;

    function postEcho(body: string | undefined, contentType: string | null = "application/json") {
      return fetch(url("/api/probe/echo"), {
        method: "POST",
        headers: contentType ? { "content-type": contentType } : {},
        body,
      });
    }

    describe("GET /api/health", () => {
      it("responds 200 when PostgreSQL is reachable", async () => {
        const response = await fetch(url("/api/health"));

        expect(response.status).toBe(200);
        expect(response.headers.get("content-type")).toMatch(/^application\/json/);
        expect(HealthResponse.parse(await response.json())).toEqual({ status: "ok", database: "up" });
      });
    });

    describe("routes (features.ts)", () => {
      it("passes path params and the query string to the route", async () => {
        const response = await fetch(url("/api/probe/items/42?q=ada&limit=2"));

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ id: "42", query: "q=ada&limit=2" });
      });

      it("streams a route's chunks with no-cache headers", async () => {
        const response = await fetch(url("/api/probe/stream"));

        expect(response.status).toBe(200);
        expect(response.headers.get("content-type")).toMatch(/^text\/plain/);
        expect(response.headers.get("cache-control")).toBe("no-cache, no-transform");
        expect(await response.text()).toBe("one,two");
      });

      it("responds 500 with the error shape when a route throws", async () => {
        const response = await fetch(url("/api/probe/fail"));

        expect(response.status).toBe(500);
        expect(await response.json()).toEqual({ error: { code: "INTERNAL_ERROR", message: "Something went wrong" } });
      });
    });

    describe("JSON bodies", () => {
      it("hands a JSON body to the route as text", async () => {
        const response = await postEcho(JSON.stringify({ name: "Ada" }));

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ received: { name: "Ada" } });
      });

      it("accepts a charset in the content type", async () => {
        const response = await postEcho(JSON.stringify({ name: "Ada" }), "application/json; charset=utf-8");

        expect(await response.json()).toEqual({ received: { name: "Ada" } });
      });

      // No body, an empty JSON body and a non-JSON content type all mean "no JSON was sent".
      it.each([
        { label: "no body and no content type", body: undefined, contentType: null },
        { label: "an empty JSON body", body: "", contentType: "application/json" },
        { label: "a non-JSON content type", body: "name=Ada", contentType: "application/x-www-form-urlencoded" },
      ])("hands no body to the route for $label", async ({ body, contentType }) => {
        const response = await postEcho(body, contentType);

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ received: null });
      });

      it("responds 400 for malformed JSON", async () => {
        const response = await postEcho(`{"name": "Ada", `);

        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({
          error: { code: "VALIDATION_ERROR", message: "Request body must be a valid JSON object" },
        });
      });

      it("responds 400 when the body is larger than the limit", async () => {
        const response = await postEcho(JSON.stringify({ name: "a".repeat(BODY_LIMIT_BYTES) }));

        expect(response.status).toBe(400);
        expect(ApiError.parse(await response.json()).error.code).toBe("VALIDATION_ERROR");
      });
    });

    describe("unknown routes", () => {
      it.each([
        { method: "GET", path: "/api/nope" },
        { method: "POST", path: "/api/health" },
        { method: "DELETE", path: "/api/probe" },
        { method: "GET", path: "/api/probe/items/" }, // empty param
        { method: "GET", path: "/api/health/" }, // trailing slash
        { method: "GET", path: "/API/health" }, // different case
      ])("$method $path responds 404", async ({ method, path }) => {
        const response = await fetch(url(path), { method });

        expect(response.status).toBe(404);
        expect(await response.json()).toEqual({
          error: { code: "NOT_FOUND", message: `Route ${method} ${path} not found` },
        });
      });
    });

    describe("GET /api/openapi.json", () => {
      it("describes /api/health and every mounted route", async () => {
        const response = await fetch(url("/api/openapi.json"));

        expect(response.status).toBe(200);
        expect(response.headers.get("content-type")).toMatch(/^application\/json/);
        const document = (await response.json()) as { openapi: string; paths: Record<string, Record<string, unknown>> };
        expect(document.openapi).toBe("3.1.0");
        expect(Object.keys(document.paths)).toEqual(
          expect.arrayContaining(["/api/health", "/api/probe", "/api/probe/echo", "/api/probe/items/{id}"]),
        );
        expect(Object.keys(document.paths["/api/probe/echo"]!)).toEqual(["post"]);
      });
    });

    describe("request ids", () => {
      const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

      it.each(["/api/health", "/api/probe", "/api/nope", "/api/probe/fail"])(
        "GET %s answers with a new x-request-id",
        async (path) => {
          const first = await fetch(url(path));
          const second = await fetch(url(path));

          expect(first.headers.get("x-request-id")).toMatch(UUID);
          expect(second.headers.get("x-request-id")).not.toBe(first.headers.get("x-request-id"));
        },
      );

      it("keeps a valid incoming x-request-id and replaces an unsafe one", async () => {
        const kept = await fetch(url("/api/probe"), { headers: { "x-request-id": "from-proxy-42" } });
        const replaced = await fetch(url("/api/probe"), { headers: { "x-request-id": "bad id with spaces" } });

        expect(kept.headers.get("x-request-id")).toBe("from-proxy-42");
        expect(replaced.headers.get("x-request-id")).toMatch(UUID);
      });
    });

    describe("rate limiting", () => {
      let limited: RunningServer;

      beforeAll(async () => {
        limited = await startServer(db, { routes: probeRoutes, rateLimitPerMinute: 3 });
      });

      afterAll(async () => {
        await limited.close();
      });

      const get = (path: string, forwardedFor?: string) =>
        fetch(`${limited.baseUrl}${path}`, { headers: forwardedFor ? { "x-forwarded-for": forwardedFor } : {} });

      it("answers 429 with Retry-After after the limit, per client, but never limits /api/health", async () => {
        const client = "203.0.113.1";
        const statuses = [];
        for (let i = 0; i < 4; i++) statuses.push((await get("/api/probe", client)).status);

        expect(statuses).toEqual([200, 200, 200, 429]);
        const blocked = await get("/api/probe", client);
        expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
        expect(ApiError.parse(await blocked.json()).error.code).toBe("RATE_LIMITED");

        expect((await get("/api/probe", "203.0.113.2")).status).toBe(200); // another client
        expect((await get("/api/health", client)).status).toBe(200);
      });
    });

    describe("internal API token", () => {
      const token = "test-token-".padEnd(40, "x");
      let locked: RunningServer;

      beforeAll(async () => {
        locked = await startServer(db, { routes: probeRoutes, internalToken: token });
      });

      afterAll(async () => {
        await locked.close();
      });

      it.each([
        { label: "no token", headers: {} },
        { label: "a wrong token", headers: { authorization: "Bearer wrong" } },
      ])("answers 401 with $label", async ({ headers }) => {
        const response = await fetch(`${locked.baseUrl}/api/probe`, { headers });

        expect(response.status).toBe(401);
        expect(response.headers.get("x-request-id")).toBeTruthy(); // set before the guard runs
        expect(await response.json()).toEqual({
          error: { code: "UNAUTHORIZED", message: "Missing or invalid API token" },
        });
      });

      it("answers normally with the right token, and /api/health needs none", async () => {
        const authorized = await fetch(`${locked.baseUrl}/api/probe`, {
          headers: { authorization: `Bearer ${token}` },
        });

        expect(authorized.status).toBe(200);
        expect((await fetch(`${locked.baseUrl}/api/health`)).status).toBe(200);
      });
    });

    describe("when the database is down", () => {
      // Nothing listens on port 1, so every query fails to connect.
      const downDb = createDatabase("postgresql://app:app@127.0.0.1:1/app");
      let downServer: RunningServer;

      beforeAll(async () => {
        downServer = await startServer(downDb, { routes: probeRoutes });
      });

      afterAll(async () => {
        await downServer.close();
        await downDb.$disconnect();
      });

      it("GET /api/health responds 503", async () => {
        const response = await fetch(`${downServer.baseUrl}/api/health`);

        expect(response.status).toBe(503);
        expect(await response.json()).toEqual({ status: "unavailable", database: "down" });
      });

      it("a route that fails responds 503 instead of 500", async () => {
        const response = await fetch(`${downServer.baseUrl}/api/probe/fail`);

        expect(response.status).toBe(503);
        expect(await response.json()).toEqual({
          error: { code: "DATABASE_UNAVAILABLE", message: "The database is not available. Try again shortly." },
        });
      });
    });
  });
}
