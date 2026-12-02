import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createContact, DuplicateEmailError, listContacts } from "./contacts.js";
import { createTestDatabase, resetDatabase } from "./test-utils.js";

const db = createTestDatabase();

beforeEach(async () => {
  await resetDatabase(db);
});

afterAll(async () => {
  await db.$disconnect();
});

describe("createContact", () => {
  it("stores the contact and returns it with id and createdAt", async () => {
    const contact = await createContact(db, { name: "Ada Lovelace", email: "ada@example.com" });

    expect(contact).toMatchObject({ name: "Ada Lovelace", email: "ada@example.com" });
    expect(contact.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(contact.createdAt).toBeInstanceOf(Date);
  });

  it("throws DuplicateEmailError when the email already exists", async () => {
    await createContact(db, { name: "Ada", email: "ada@example.com" });

    await expect(
      createContact(db, { name: "Another Ada", email: "ada@example.com" }),
    ).rejects.toBeInstanceOf(DuplicateEmailError);
  });

  it("lets exactly one of two concurrent inserts with the same email succeed", async () => {
    // Fire both requests at the same time, like two users double-clicking "Save".
    const results = await Promise.allSettled([
      createContact(db, { name: "First", email: "race@example.com" }),
      createContact(db, { name: "Second", email: "race@example.com" }),
    ]);

    const fulfilled = results.filter((result) => result.status === "fulfilled");
    const rejected = results.filter((result) => result.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]?.reason).toBeInstanceOf(DuplicateEmailError);
    expect(await listContacts(db)).toHaveLength(1);
  });
});

describe("listContacts", () => {
  it("returns an empty list when there are no contacts", async () => {
    expect(await listContacts(db)).toEqual([]);
  });

  it("returns contacts newest first", async () => {
    await createContact(db, { name: "Oldest", email: "1@example.com" });
    await createContact(db, { name: "Middle", email: "2@example.com" });
    await createContact(db, { name: "Newest", email: "3@example.com" });

    const names = (await listContacts(db)).map((contact) => contact.name);

    expect(names).toEqual(["Newest", "Middle", "Oldest"]);
  });

  it("returns the same order on every call (stable ordering)", async () => {
    // Same createdAt is possible; the id tie-breaker keeps the order deterministic.
    for (let i = 0; i < 5; i++) {
      await createContact(db, { name: `Contact ${i}`, email: `c${i}@example.com` });
    }

    const first = (await listContacts(db)).map((contact) => contact.id);
    const second = (await listContacts(db)).map((contact) => contact.id);

    expect(second).toEqual(first);
  });
});
