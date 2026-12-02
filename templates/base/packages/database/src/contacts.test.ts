import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  ContactNotFoundError,
  createContact,
  deleteContact,
  DuplicateEmailError,
  listContacts,
  updateContact,
  type Contact,
} from "./contacts.js";
import { createTestDatabase, resetDatabase } from "./test-utils.js";

const db = createTestDatabase();
const MISSING_ID = "0193a5b2-7c1e-7d3f-9a2b-4c5d6e7f8a9b";

/** Every contact, newest first. */
const allContacts = async () => (await listContacts(db, { limit: 100 })).contacts;
const names = (contacts: Contact[]) => contacts.map((contact) => contact.name);

/** Creates contacts "Contact 0" … "Contact n-1" one after another (so the last is the newest). */
async function createMany(count: number): Promise<void> {
  for (let i = 0; i < count; i++) {
    await createContact(db, { name: `Contact ${i}`, email: `c${i}@example.com` });
  }
}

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
    expect(await allContacts()).toHaveLength(1);
  });
});

describe("updateContact", () => {
  it("changes only the given fields", async () => {
    const ada = await createContact(db, { name: "Ada", email: "ada@example.com" });

    const updated = await updateContact(db, ada.id, { name: "Ada Lovelace" });

    expect(updated).toMatchObject({ id: ada.id, name: "Ada Lovelace", email: "ada@example.com" });
    expect(updated.createdAt).toEqual(ada.createdAt);
  });

  it("throws DuplicateEmailError when the new email belongs to another contact", async () => {
    await createContact(db, { name: "Ada", email: "ada@example.com" });
    const grace = await createContact(db, { name: "Grace", email: "grace@example.com" });

    await expect(updateContact(db, grace.id, { email: "ada@example.com" })).rejects.toBeInstanceOf(
      DuplicateEmailError,
    );
  });

  it("allows saving a contact with its own email", async () => {
    const ada = await createContact(db, { name: "Ada", email: "ada@example.com" });

    await expect(updateContact(db, ada.id, { email: "ada@example.com" })).resolves.toMatchObject({ id: ada.id });
  });

  it("throws ContactNotFoundError for an unknown id", async () => {
    await expect(updateContact(db, MISSING_ID, { name: "Nobody" })).rejects.toBeInstanceOf(ContactNotFoundError);
  });
});

describe("deleteContact", () => {
  it("removes the contact", async () => {
    const ada = await createContact(db, { name: "Ada", email: "ada@example.com" });
    await createContact(db, { name: "Grace", email: "grace@example.com" });

    await deleteContact(db, ada.id);

    expect(names(await allContacts())).toEqual(["Grace"]);
  });

  it("throws ContactNotFoundError for an unknown id (also when deleting twice)", async () => {
    const ada = await createContact(db, { name: "Ada", email: "ada@example.com" });
    await deleteContact(db, ada.id);

    await expect(deleteContact(db, ada.id)).rejects.toBeInstanceOf(ContactNotFoundError);
  });

  it("frees the email for a new contact", async () => {
    const ada = await createContact(db, { name: "Ada", email: "ada@example.com" });
    await deleteContact(db, ada.id);

    await expect(createContact(db, { name: "New Ada", email: "ada@example.com" })).resolves.toBeDefined();
  });
});

describe("listContacts", () => {
  it("returns an empty page when there are no contacts", async () => {
    expect(await listContacts(db, { limit: 10 })).toEqual({ contacts: [], next: null, total: 0 });
  });

  it("returns contacts newest first", async () => {
    await createContact(db, { name: "Oldest", email: "1@example.com" });
    await createContact(db, { name: "Middle", email: "2@example.com" });
    await createContact(db, { name: "Newest", email: "3@example.com" });

    expect(names(await allContacts())).toEqual(["Newest", "Middle", "Oldest"]);
  });

  it("returns the same order on every call (stable ordering)", async () => {
    // Same createdAt is possible; the id tie-breaker keeps the order deterministic.
    await createMany(5);

    const first = (await allContacts()).map((contact) => contact.id);
    const second = (await allContacts()).map((contact) => contact.id);

    expect(second).toEqual(first);
  });

  describe("pagination", () => {
    it("splits the list into pages that cover every contact exactly once", async () => {
      await createMany(7);

      const seen: string[] = [];
      let page = await listContacts(db, { limit: 3 });
      const sizes = [page.contacts.length];
      seen.push(...names(page.contacts));
      while (page.next) {
        page = await listContacts(db, { limit: 3, after: page.next });
        sizes.push(page.contacts.length);
        seen.push(...names(page.contacts));
      }

      expect(sizes).toEqual([3, 3, 1]);
      expect(seen).toEqual(names(await allContacts()));
      expect(page.total).toBe(7);
    });

    it("has no next page when the last page is exactly full", async () => {
      await createMany(3);

      expect((await listContacts(db, { limit: 3 })).next).toBeNull();
    });

    it("keeps going from the right place after the last seen contact is deleted", async () => {
      await createMany(4); // newest first: 3, 2, 1, 0
      const first = await listContacts(db, { limit: 2 });
      await deleteContact(db, first.contacts[1]!.id);

      const second = await listContacts(db, { limit: 2, after: first.next! });

      expect(names(second.contacts)).toEqual(["Contact 1", "Contact 0"]);
    });

    it("pages correctly through contacts created in the same millisecond", async () => {
      const createdAt = new Date("2026-01-01T00:00:00.000Z");
      await db.contact.createMany({
        data: [0, 1, 2, 3, 4].map((i) => ({ name: `Same ${i}`, email: `s${i}@example.com`, createdAt })),
      });

      const first = await listContacts(db, { limit: 2 });
      const second = await listContacts(db, { limit: 2, after: first.next! });
      const third = await listContacts(db, { limit: 2, after: second.next! });

      const ids = [...first.contacts, ...second.contacts, ...third.contacts].map((contact) => contact.id);
      expect(new Set(ids).size).toBe(5);
      expect(ids).toEqual((await allContacts()).map((contact) => contact.id));
    });
  });

  describe("search", () => {
    beforeEach(async () => {
      await createContact(db, { name: "Ada Lovelace", email: "ada@example.com" });
      await createContact(db, { name: "Grace Hopper", email: "grace@navy.mil" });
      await createContact(db, { name: "Alan Turing", email: "alan@example.org" });
    });

    it.each([
      ["part of a name, any case", "LOVE", ["Ada Lovelace"]],
      ["part of an email", "navy", ["Grace Hopper"]],
      ["text in several contacts", "example", ["Alan Turing", "Ada Lovelace"]],
      ["text nobody has", "zzz", []],
    ])("finds %s", async (_label, search, expected) => {
      const page = await listContacts(db, { limit: 10, search });

      expect(names(page.contacts)).toEqual(expected);
      expect(page.total).toBe(expected.length);
    });

    it("treats %, _ and \\ as plain characters, not wildcards", async () => {
      await createContact(db, { name: "100% Real", email: "real@example.com" });
      await createContact(db, { name: "Back\\slash", email: "back@example.com" });

      expect(names((await listContacts(db, { limit: 10, search: "%" })).contacts)).toEqual(["100% Real"]);
      expect(names((await listContacts(db, { limit: 10, search: "k\\s" })).contacts)).toEqual(["Back\\slash"]);
      expect((await listContacts(db, { limit: 10, search: "_" })).contacts).toEqual([]);
    });

    it("paginates within the search results", async () => {
      const first = await listContacts(db, { limit: 1, search: "example" });
      const second = await listContacts(db, { limit: 1, search: "example", after: first.next! });

      expect(names([...first.contacts, ...second.contacts])).toEqual(["Alan Turing", "Ada Lovelace"]);
      expect(second.next).toBeNull();
      expect(second.total).toBe(2);
    });
  });
});
