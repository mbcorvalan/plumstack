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

/** Options every adapter's `buildApp` accepts (off by default, so other tests aren't limited). */
export interface ServerOptions {
  rateLimitPerMinute?: number;
  internalToken?: string;
}

/** Each API (Fastify, Express) provides one of these. */
export type StartServer = (db: Database, options?: ServerOptions) => Promise<RunningServer>;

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
      /** Creates contacts named `names[0]`, `names[1]`… in that order (the last one is the newest). */
      async function createContacts(...names: string[]): Promise<Contact[]> {
        const created: Contact[] = [];
        for (const [index, name] of names.entries()) {
          const response = await postJson({ name, email: `c${index}@example.com` });
          created.push(Contact.parse(await response.json()));
        }
        return created;
      }

      async function getList(query = "") {
        const response = await fetch(url(`/api/contacts${query}`));
        return { status: response.status, body: (await response.json()) as unknown };
      }

      it("responds 200 with an empty list", async () => {
        const { status, body } = await getList();

        expect(status).toBe(200);
        expect(ContactList.parse(body)).toEqual({ contacts: [], nextCursor: null, total: 0 });
      });

      it("responds 200 with contacts, newest first", async () => {
        await createContacts("Oldest", "Newest");

        const { status, body } = await getList();

        expect(status).toBe(200);
        const { contacts, total } = ContactList.parse(body);
        expect(contacts.map((contact) => contact.name)).toEqual(["Newest", "Oldest"]);
        expect(total).toBe(2);
      });

      it("pages with limit and nextCursor until nextCursor is null", async () => {
        await createContacts("A", "B", "C", "D", "E");

        const first = ContactList.parse((await getList("?limit=2")).body);
        const second = ContactList.parse((await getList(`?limit=2&cursor=${first.nextCursor}`)).body);
        const third = ContactList.parse((await getList(`?limit=2&cursor=${second.nextCursor}`)).body);

        expect([first, second, third].map((page) => page.contacts.map((contact) => contact.name))).toEqual([
          ["E", "D"],
          ["C", "B"],
          ["A"],
        ]);
        expect(third.nextCursor).toBeNull();
        expect(first.total).toBe(5);
      });

      it("searches name and email, ignoring case", async () => {
        await createContacts("Ada Lovelace", "Grace Hopper");

        const { body } = await getList("?q=LOVE");

        const page = ContactList.parse(body);
        expect(page.contacts.map((contact) => contact.name)).toEqual(["Ada Lovelace"]);
        expect(page.total).toBe(1);
      });

      it("treats an empty search as no filter", async () => {
        await createContacts("Ada", "Grace");

        expect(ContactList.parse((await getList("?q=%20")).body).total).toBe(2);
      });

      it.each([
        { query: "?limit=0", field: "limit" },
        { query: "?limit=101", field: "limit" },
        { query: "?limit=abc", field: "limit" },
        { query: "?cursor=not-a-cursor", field: "cursor" },
        { query: `?q=${"a".repeat(101)}`, field: "q" },
      ])("responds 400 for $query", async ({ query, field }) => {
        const { status, body } = await getList(query);

        expect(status).toBe(400);
        const { error } = ApiError.parse(body);
        expect(error.code).toBe("VALIDATION_ERROR");
        expect(Object.keys(error.fields ?? {})).toEqual([field]);
      });
    });

    describe("PATCH /api/contacts/:id", () => {
      const MISSING_ID = "0193a5b2-7c1e-7d3f-9a2b-4c5d6e7f8a9b";

      async function createAda(): Promise<Contact> {
        return Contact.parse(await (await postJson({ name: "Ada", email: "ada@example.com" })).json());
      }

      function patch(id: string, body: string | undefined) {
        return fetch(url(`/api/contacts/${id}`), {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body,
        });
      }

      it("responds 200 with the contact, changing only the fields sent", async () => {
        const ada = await createAda();

        const response = await patch(ada.id, JSON.stringify({ name: "  Ada Lovelace " }));

        expect(response.status).toBe(200);
        expect(Contact.parse(await response.json())).toEqual({ ...ada, name: "Ada Lovelace" });
      });

      it("normalizes a new email", async () => {
        const ada = await createAda();

        const response = await patch(ada.id, JSON.stringify({ email: " ADA@Lovelace.dev " }));

        expect(await response.json()).toMatchObject({ email: "ada@lovelace.dev" });
      });

      it("responds 400 when no field is sent", async () => {
        const ada = await createAda();

        const response = await patch(ada.id, "{}");

        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({
          error: { code: "VALIDATION_ERROR", message: "Send name and/or email to update", fields: {} },
        });
      });

      it("responds 400 with field errors for invalid values", async () => {
        const ada = await createAda();

        const response = await patch(ada.id, JSON.stringify({ name: "", email: "nope" }));

        expect(response.status).toBe(400);
        expect(ApiError.parse(await response.json()).error.fields).toEqual({
          name: ["Name is required"],
          email: ["Enter a valid email address"],
        });
      });

      it("responds 400 for malformed JSON", async () => {
        const ada = await createAda();

        const response = await patch(ada.id, `{"name": `);

        expect(response.status).toBe(400);
        expect(ApiError.parse(await response.json()).error.message).toBe("Request body must be a valid JSON object");
      });

      it("responds 409 when the email belongs to another contact", async () => {
        await createAda();
        const grace = Contact.parse(await (await postJson({ name: "Grace", email: "grace@example.com" })).json());

        const response = await patch(grace.id, JSON.stringify({ email: "ada@example.com" }));

        expect(response.status).toBe(409);
        expect(ApiError.parse(await response.json()).error.code).toBe("EMAIL_TAKEN");
      });

      it.each([
        { label: "an unknown id", id: MISSING_ID },
        { label: "an id that isn't a UUID", id: "123" },
      ])("responds 404 for $label", async ({ id }) => {
        const response = await patch(id, JSON.stringify({ name: "Nobody" }));

        expect(response.status).toBe(404);
        expect(await response.json()).toEqual({ error: { code: "NOT_FOUND", message: "Contact not found" } });
      });
    });

    describe("DELETE /api/contacts/:id", () => {
      const remove = (id: string) => fetch(url(`/api/contacts/${id}`), { method: "DELETE" });

      it("responds 204 with no body and the contact is gone", async () => {
        const ada = Contact.parse(await (await postJson({ name: "Ada", email: "ada@example.com" })).json());

        const response = await remove(ada.id);

        expect(response.status).toBe(204);
        expect(await response.text()).toBe("");
        const list = ContactList.parse(await (await fetch(url("/api/contacts"))).json());
        expect(list.total).toBe(0);
      });

      it("responds 404 the second time", async () => {
        const ada = Contact.parse(await (await postJson({ name: "Ada", email: "ada@example.com" })).json());
        await remove(ada.id);

        const response = await remove(ada.id);

        expect(response.status).toBe(404);
        expect(await response.json()).toEqual({ error: { code: "NOT_FOUND", message: "Contact not found" } });
      });

      it("responds 404 for an id that isn't a UUID", async () => {
        expect((await remove("not-an-id")).status).toBe(404);
      });
    });

    describe("unknown routes", () => {
      it.each([
        { method: "GET", path: "/api/nope" },
        { method: "POST", path: "/api/health" },
        { method: "DELETE", path: "/api/contacts" },
        { method: "DELETE", path: "/api/contacts/" }, // empty id
        { method: "PUT", path: "/api/contacts/0193a5b2-7c1e-7d3f-9a2b-4c5d6e7f8a9b" },
        { method: "GET", path: "/api/contacts/0193a5b2-7c1e-7d3f-9a2b-4c5d6e7f8a9b" },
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

    describe("rate limiting", () => {
      let limited: RunningServer;

      beforeAll(async () => {
        limited = await startServer(db, { rateLimitPerMinute: 3 });
      });

      afterAll(async () => {
        await limited.close();
      });

      const get = (path: string, forwardedFor?: string) =>
        fetch(`${limited.baseUrl}${path}`, { headers: forwardedFor ? { "x-forwarded-for": forwardedFor } : {} });

      it("answers 429 with Retry-After after the limit, per client, but never limits /api/health", async () => {
        const client = "203.0.113.1";
        const statuses = [];
        for (let i = 0; i < 4; i++) statuses.push((await get("/api/contacts", client)).status);

        expect(statuses).toEqual([200, 200, 200, 429]);
        const blocked = await get("/api/contacts", client);
        expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
        expect(ApiError.parse(await blocked.json()).error.code).toBe("RATE_LIMITED");

        expect((await get("/api/contacts", "203.0.113.2")).status).toBe(200); // another client
        expect((await get("/api/health", client)).status).toBe(200);
      });
    });

    describe("internal API token", () => {
      const token = "test-token-".padEnd(40, "x");
      let locked: RunningServer;

      beforeAll(async () => {
        locked = await startServer(db, { internalToken: token });
      });

      afterAll(async () => {
        await locked.close();
      });

      it.each([
        { label: "no token", headers: {} },
        { label: "a wrong token", headers: { authorization: "Bearer wrong" } },
      ])("answers 401 with $label", async ({ headers }) => {
        const response = await fetch(`${locked.baseUrl}/api/contacts`, { headers });

        expect(response.status).toBe(401);
        expect(await response.json()).toEqual({
          error: { code: "UNAUTHORIZED", message: "Missing or invalid API token" },
        });
      });

      it("answers normally with the right token, and /api/health needs none", async () => {
        const authorized = await fetch(`${locked.baseUrl}/api/contacts`, {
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
        { method: "GET", path: "/api/contacts", body: undefined },
        { method: "POST", path: "/api/contacts", body: JSON.stringify({ name: "Ada", email: "ada@example.com" }) },
        { method: "PATCH", path: "/api/contacts/0193a5b2-7c1e-7d3f-9a2b-4c5d6e7f8a9b", body: JSON.stringify({ name: "Ada" }) },
        { method: "DELETE", path: "/api/contacts/0193a5b2-7c1e-7d3f-9a2b-4c5d6e7f8a9b", body: undefined },
      ])("$method $path responds 503", async ({ method, path, body }) => {
        const response = await fetch(`${downServer.baseUrl}${path}`, {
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
