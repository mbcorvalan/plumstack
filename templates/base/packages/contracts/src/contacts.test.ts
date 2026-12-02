import { describe, expect, it } from "vitest";
import {
  Contact,
  ContactId,
  ContactList,
  CreateContactInput,
  EMAIL_MAX_LENGTH,
  ListContactsQuery,
  NAME_MAX_LENGTH,
  PAGE_SIZE_DEFAULT,
  PAGE_SIZE_MAX,
  UpdateContactInput,
} from "./contacts.ts";

describe("CreateContactInput", () => {
  it("accepts a valid contact", () => {
    const result = CreateContactInput.safeParse({ name: "Ada Lovelace", email: "ada@example.com" });

    expect(result.success).toBe(true);
    expect(result.data).toEqual({ name: "Ada Lovelace", email: "ada@example.com" });
  });

  describe("normalization", () => {
    it("trims the name", () => {
      const data = CreateContactInput.parse({ name: "  Ada  ", email: "ada@example.com" });

      expect(data.name).toBe("Ada");
    });

    it("trims and lowercases the email", () => {
      const data = CreateContactInput.parse({ name: "Ada", email: "  Ada@Example.COM  " });

      expect(data.email).toBe("ada@example.com");
    });

    it("drops unknown fields", () => {
      const data = CreateContactInput.parse({ name: "Ada", email: "ada@example.com", admin: true });

      expect(data).not.toHaveProperty("admin");
    });
  });

  describe("name", () => {
    it.each([
      ["missing", undefined],
      ["empty", ""],
      ["only spaces", "   "],
    ])("rejects a %s name", (_label, name) => {
      const result = CreateContactInput.safeParse({ name, email: "ada@example.com" });

      expect(result.success).toBe(false);
      expect(result.error?.issues[0]?.message).toBe("Name is required");
    });

    it("accepts a name of exactly the max length", () => {
      const result = CreateContactInput.safeParse({
        name: "a".repeat(NAME_MAX_LENGTH),
        email: "ada@example.com",
      });

      expect(result.success).toBe(true);
    });

    it("rejects a name longer than the max length", () => {
      const result = CreateContactInput.safeParse({
        name: "a".repeat(NAME_MAX_LENGTH + 1),
        email: "ada@example.com",
      });

      expect(result.success).toBe(false);
    });

    it("rejects a name that is not a string", () => {
      expect(CreateContactInput.safeParse({ name: 42, email: "ada@example.com" }).success).toBe(false);
    });
  });

  describe("email", () => {
    it.each(["ada@example.com", "ada.lovelace+test@mail.example.org", "a_b-c@sub.domain.io"])(
      "accepts %s",
      (email) => {
        expect(CreateContactInput.safeParse({ name: "Ada", email }).success).toBe(true);
      },
    );

    it.each(["", "ada", "ada@", "@example.com", "ada@example", "ada @example.com", "ada@@example.com"])(
      "rejects %j",
      (email) => {
        const result = CreateContactInput.safeParse({ name: "Ada", email });

        expect(result.success).toBe(false);
      },
    );

    it("rejects an email longer than the max length", () => {
      const email = `${"a".repeat(EMAIL_MAX_LENGTH)}@example.com`;

      expect(CreateContactInput.safeParse({ name: "Ada", email }).success).toBe(false);
    });

    it("validates the email after trimming (spaces around a valid email are fine)", () => {
      expect(CreateContactInput.safeParse({ name: "Ada", email: " ada@example.com " }).success).toBe(true);
    });
  });

  it.each([null, "a string", 42, ["ada"]])("rejects a body that is not an object: %j", (body) => {
    const result = CreateContactInput.safeParse(body);

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toMatch(/JSON object/);
  });
});

describe("Contact (response)", () => {
  const contact = {
    id: "0193a5b2-7c1e-7d3f-9a2b-4c5d6e7f8a9b",
    name: "Ada",
    email: "ada@example.com",
    createdAt: "2026-12-02T16:15:06.123Z",
  };

  it("accepts a contact as serialized to JSON", () => {
    expect(Contact.safeParse(contact).success).toBe(true);
  });

  it("rejects a contact without an ISO date", () => {
    expect(Contact.safeParse({ ...contact, createdAt: "yesterday" }).success).toBe(false);
  });

  it("ContactList wraps one page of contacts with the next cursor and the total", () => {
    expect(ContactList.safeParse({ contacts: [contact], nextCursor: null, total: 1 }).success).toBe(true);
    expect(ContactList.safeParse({ contacts: [contact], nextCursor: "abc", total: 30 }).success).toBe(true);
    expect(ContactList.safeParse({ contacts: [contact] }).success).toBe(false);
    expect(ContactList.safeParse([contact]).success).toBe(false);
  });
});

describe("UpdateContactInput", () => {
  it.each([
    [{ name: "  Ada  " }, { name: "Ada" }],
    [{ email: " ADA@Example.com " }, { email: "ada@example.com" }],
    [{ name: "Ada", email: "ada@example.com" }, { name: "Ada", email: "ada@example.com" }],
  ])("accepts and normalizes %j", (input, expected) => {
    expect(UpdateContactInput.parse(input)).toEqual(expected);
  });

  it("rejects an update with no fields", () => {
    const result = UpdateContactInput.safeParse({});

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe("Send name and/or email to update");
  });

  it("applies the same rules as creating", () => {
    const result = UpdateContactInput.safeParse({ name: " ", email: "nope" });

    expect(result.error?.issues.map((issue) => issue.message)).toEqual([
      "Name is required",
      "Enter a valid email address",
    ]);
  });

  it("ignores unknown fields (id and createdAt can't be changed)", () => {
    expect(UpdateContactInput.parse({ name: "Ada", id: "x", createdAt: "y" })).toEqual({ name: "Ada" });
  });
});

describe("ContactId", () => {
  it("accepts a UUID and rejects anything else", () => {
    expect(ContactId.safeParse("0193a5b2-7c1e-7d3f-9a2b-4c5d6e7f8a9b").success).toBe(true);
    expect(ContactId.safeParse("123").success).toBe(false);
  });
});

describe("ListContactsQuery", () => {
  it("uses page size 20 and no filter by default", () => {
    expect(ListContactsQuery.parse({})).toEqual({ limit: PAGE_SIZE_DEFAULT });
  });

  it("reads numbers from query strings and trims the search", () => {
    expect(ListContactsQuery.parse({ limit: "5", q: "  ada ", cursor: "abc" })).toEqual({
      limit: 5,
      q: "ada",
      cursor: "abc",
    });
  });

  it("treats an empty or blank search as no filter", () => {
    expect(ListContactsQuery.parse({ q: "   " }).q).toBeUndefined();
  });

  it.each([
    ["0", "limit must be at least 1"],
    [String(PAGE_SIZE_MAX + 1), `limit must be at most ${PAGE_SIZE_MAX}`],
    ["2.5", "limit must be a whole number"],
    ["abc", "limit must be a number"],
  ])("rejects limit=%s", (limit, message) => {
    expect(ListContactsQuery.safeParse({ limit }).error?.issues[0]?.message).toBe(message);
  });
});
