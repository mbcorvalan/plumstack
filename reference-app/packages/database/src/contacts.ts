import type { Database } from "./client.js";
import { Prisma, type Contact } from "./generated/prisma/client.js";

export type { Contact };

/** Input for createContact. Values must already be validated and normalized (see @app/contracts). */
export interface NewContact {
  name: string;
  email: string;
}

/** Thrown when the email is already taken. The API translates it to HTTP 409. */
export class DuplicateEmailError extends Error {
  constructor(readonly email: string) {
    super(`A contact with email "${email}" already exists`);
    this.name = "DuplicateEmailError";
  }
}

export async function createContact(db: Database, data: NewContact): Promise<Contact> {
  try {
    return await db.contact.create({ data });
  } catch (error) {
    // We rely on the database's unique constraint instead of "check, then insert":
    // checking first has a race window where two concurrent requests both pass.
    if (isUniqueConstraintViolation(error)) {
      throw new DuplicateEmailError(data.email);
    }
    throw error;
  }
}

/** Newest first. `id` breaks ties between contacts created in the same millisecond. */
export function listContacts(db: Database): Promise<Contact[]> {
  return db.contact.findMany({
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
}

function isUniqueConstraintViolation(error: unknown): boolean {
  // P2002 = "Unique constraint failed" — https://www.prisma.io/docs/orm/reference/error-reference
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}
