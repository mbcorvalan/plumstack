import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ApiError, Contact, ContactList, HealthResponse } from "@app/contracts";
import { createDatabase, type Database } from "@app/database";
import { createTestDatabase, resetDatabase } from "@app/database/testing";
import { BODY_LIMIT_BYTES } from "../body.ts";

/** A server listening on a real (random) port. */
export interface RunningServer {
  baseUrl: string;
  close(): Promise<void>;
}

/** Each API (Fastify, Express) provides one of these. */
export type StartServer = (db: Database) => Promise<RunningServer>;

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
      server = await startServer(db);
    });

    beforeEach(async () => {
      await resetDatabase(db);
    });

    afterAll(async () => {
      await server.close();
      await db.$disconnect();
    });

    const url = (path: string) => `${server.baseUrl}${path}`;

    function postContact(body: string | undefined, contentType: string | null = "application/json") {
      return fetch(url("/api/contacts"), {
        method: "POST",
        headers: contentType ? { "content-type": contentType } : {},
        body,
      });
    }

    const postJson = (value: unknown) => postContact(JSON.stringify(value));

    describe("GET /api/health", () => {
      it("responds 200 when PostgreSQL is reachable", async () => {
        const response = await fetch(url("/api/health"));

        expect(response.status).toBe(200);
        expect(response.headers.get("content-type")).toMatch(/^application\/json/);
        expect(HealthResponse.parse(await response.json())).toEqual({ status: "ok", database: "up" });
      });
    });

    describe("POST /api/contacts", () => {
      it("responds 201 with the created contact", async () => {
        const response = await postJson({ name: "Ada Lovelace", email: "ada@example.com" });

        expect(response.status).toBe(201);
        const contact = Contact.parse(await response.json());
        expect(contact).toMatchObject({ name: "Ada Lovelace", email: "ada@example.com" });
      });

      it("stores the normalized email and trimmed name", async () => {
        const response = await postJson({ name: "  Ada  ", email: "  Ada@Example.COM " });

        expect(response.status).toBe(201);
        expect(await response.json()).toMatchObject({ name: "Ada", email: "ada@example.com" });
      });

      it("accepts a charset in the content type", async () => {
        const response = await postContact(
          JSON.stringify({ name: "Ada", email: "ada@example.com" }),
          "application/json; charset=utf-8",
        );

        expect(response.status).toBe(201);
      });

      it("responds 400 with field errors for invalid input", async () => {
        const response = await postJson({ name: "", email: "not-an-email" });

        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({
          error: {
            code: "VALIDATION_ERROR",
            message: "Some fields are invalid",
            fields: { name: ["Name is required"], email: ["Enter a valid email address"] },
          },
        });
      });

      it("responds 400 for malformed JSON", async () => {
        const response = await postContact(`{"name": "Ada", `);

        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({
          error: { code: "VALIDATION_ERROR", message: "Request body must be a valid JSON object" },
        });
      });

      // No body, an empty JSON body and a non-JSON content type all mean "no JSON object was sent".
      it.each([
        { label: "no body and no content type", body: undefined, contentType: null },
        { label: "an empty JSON body", body: "", contentType: "application/json" },
        { label: "a non-JSON content type", body: "name=Ada", contentType: "application/x-www-form-urlencoded" },
      ])("responds 400 for $label", async ({ body, contentType }) => {
        const response = await postContact(body, contentType);

        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({
          error: {
            code: "VALIDATION_ERROR",
            message: "Request body must be a JSON object with name and email",
            fields: {},
          },
        });
      });

      it("responds 400 when the body is larger than the limit", async () => {
        const response = await postJson({ name: "a".repeat(BODY_LIMIT_BYTES), email: "ada@example.com" });

        expect(response.status).toBe(400);
        expect(ApiError.parse(await response.json()).error.code).toBe("VALIDATION_ERROR");
      });

      it("responds 409 when the email already exists", async () => {
        await postJson({ name: "Ada", email: "ada@example.com" });

        const response = await postJson({ name: "Other Ada", email: "ada@example.com" });

        expect(response.status).toBe(409);
        expect(await response.json()).toEqual({
          error: {
            code: "EMAIL_TAKEN",
            message: "A contact with this email already exists",
            fields: { email: ["This email is already registered"] },
          },
        });
      });

      it("responds 409 for the same email with different case and spaces", async () => {
        await postJson({ name: "Ada", email: "ada@example.com" });

        const response = await postJson({ name: "Ada", email: " ADA@example.com" });

        expect(response.status).toBe(409);
      });

      it("responds 201 to one and 409 to the other when two requests arrive together", async () => {
        const responses = await Promise.all([
          postJson({ name: "First", email: "race@example.com" }),
          postJson({ name: "Second", email: "race@example.com" }),
        ]);

        expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
      });
    });

    describe("GET /api/contacts", () => {
      it("responds 200 with an empty list", async () => {
        const response = await fetch(url("/api/contacts"));

        expect(response.status).toBe(200);
        expect(ContactList.parse(await response.json())).toEqual({ contacts: [] });
      });

      it("responds 200 with contacts, newest first", async () => {
        await postJson({ name: "Oldest", email: "1@example.com" });
        await postJson({ name: "Newest", email: "2@example.com" });

        const response = await fetch(url("/api/contacts"));

        expect(response.status).toBe(200);
        const { contacts } = ContactList.parse(await response.json());
        expect(contacts.map((contact) => contact.name)).toEqual(["Newest", "Oldest"]);
      });
    });

    describe("unknown routes", () => {
      it.each([
        { method: "GET", path: "/api/nope" },
        { method: "POST", path: "/api/health" },
        { method: "DELETE", path: "/api/contacts" },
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

    describe("when the database is down", () => {
      // Nothing listens on port 1, so every query fails to connect.
      const downDb = createDatabase("postgresql://app:app@127.0.0.1:1/app");
      let downServer: RunningServer;

      beforeAll(async () => {
        downServer = await startServer(downDb);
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

      it.each([
        { method: "GET", body: undefined },
        { method: "POST", body: JSON.stringify({ name: "Ada", email: "ada@example.com" }) },
      ])("$method /api/contacts responds 503", async ({ method, body }) => {
        const response = await fetch(`${downServer.baseUrl}/api/contacts`, {
          method,
          headers: { "content-type": "application/json" },
          body,
        });

        expect(response.status).toBe(503);
        expect(await response.json()).toEqual({
          error: { code: "DATABASE_UNAVAILABLE", message: "The database is not available. Try again shortly." },
        });
      });
    });
  });
}
