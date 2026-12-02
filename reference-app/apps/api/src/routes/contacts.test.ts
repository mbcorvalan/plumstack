import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { ApiError, Contact, ContactList } from "@app/contracts";
import { createAppWithDatabaseDown, createTestApp, resetDatabase } from "../test/helpers.js";

const { app, db } = createTestApp();

beforeEach(async () => {
  await resetDatabase(db);
});

afterAll(async () => {
  await app.close();
  await db.$disconnect();
});

function postContact(payload: object) {
  return app.inject({ method: "POST", url: "/api/contacts", payload });
}

describe("POST /api/contacts", () => {
  it("responds 201 with the created contact", async () => {
    const response = await postContact({ name: "Ada Lovelace", email: "ada@example.com" });

    expect(response.statusCode).toBe(201);
    const contact = Contact.parse(response.json()); // also checks the response matches the contract
    expect(contact).toMatchObject({ name: "Ada Lovelace", email: "ada@example.com" });
  });

  it("stores the normalized email and trimmed name", async () => {
    const response = await postContact({ name: "  Ada  ", email: "  Ada@Example.COM " });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ name: "Ada", email: "ada@example.com" });
  });

  it("responds 400 with field errors for invalid input", async () => {
    const response = await postContact({ name: "", email: "not-an-email" });

    expect(response.statusCode).toBe(400);
    const body = ApiError.parse(response.json());
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(body.error.fields).toEqual({
      name: ["Name is required"],
      email: ["Enter a valid email address"],
    });
  });

  it("responds 400 for malformed JSON", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/contacts",
      headers: { "content-type": "application/json" },
      payload: `{"name": "Ada", `,
    });

    expect(response.statusCode).toBe(400);
    expect(ApiError.parse(response.json()).error.code).toBe("VALIDATION_ERROR");
  });

  it("responds 400 when there is no body", async () => {
    const response = await app.inject({ method: "POST", url: "/api/contacts" });

    expect(response.statusCode).toBe(400);
    expect(ApiError.parse(response.json()).error.code).toBe("VALIDATION_ERROR");
  });

  it("responds 409 when the email already exists", async () => {
    await postContact({ name: "Ada", email: "ada@example.com" });

    const response = await postContact({ name: "Other Ada", email: "ada@example.com" });

    expect(response.statusCode).toBe(409);
    expect(ApiError.parse(response.json()).error.code).toBe("EMAIL_TAKEN");
  });

  it("responds 409 for the same email with different case and spaces", async () => {
    await postContact({ name: "Ada", email: "ada@example.com" });

    const response = await postContact({ name: "Ada", email: " ADA@example.com" });

    expect(response.statusCode).toBe(409);
  });

  it("responds 201 to one and 409 to the other when two requests arrive together", async () => {
    const responses = await Promise.all([
      postContact({ name: "First", email: "race@example.com" }),
      postContact({ name: "Second", email: "race@example.com" }),
    ]);

    const statusCodes = responses.map((response) => response.statusCode).sort();
    expect(statusCodes).toEqual([201, 409]);
  });
});

describe("GET /api/contacts", () => {
  it("responds 200 with an empty list", async () => {
    const response = await app.inject({ method: "GET", url: "/api/contacts" });

    expect(response.statusCode).toBe(200);
    expect(ContactList.parse(response.json())).toEqual({ contacts: [] });
  });

  it("responds 200 with contacts, newest first", async () => {
    await postContact({ name: "Oldest", email: "1@example.com" });
    await postContact({ name: "Newest", email: "2@example.com" });

    const response = await app.inject({ method: "GET", url: "/api/contacts" });

    expect(response.statusCode).toBe(200);
    const { contacts } = ContactList.parse(response.json());
    expect(contacts.map((contact) => contact.name)).toEqual(["Newest", "Oldest"]);
  });
});

describe("when the database is down", () => {
  it.each([
    { label: "GET", method: "GET" as const, payload: undefined },
    { label: "POST", method: "POST" as const, payload: { name: "Ada", email: "ada@example.com" } },
  ])("$label /api/contacts responds 503", async ({ method, payload }) => {
    const down = createAppWithDatabaseDown();

    const response = await down.app.inject({ method, url: "/api/contacts", ...(payload && { payload }) });

    expect(response.statusCode).toBe(503);
    expect(ApiError.parse(response.json()).error.code).toBe("DATABASE_UNAVAILABLE");

    await down.app.close();
    await down.db.$disconnect();
  });
});
