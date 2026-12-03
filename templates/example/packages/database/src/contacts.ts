import type { Database } from "./client.js";
import { Prisma, type Contact } from "./generated/prisma/client.js";

export type { Contact };

/** Input for createContact. Values must already be validated and normalized (see @app/contracts). */
export interface NewContact {
  name: string;
  email: string;
}

/** Input for updateContact: only the given fields change. */
export type ContactChanges = Partial<NewContact>;

/** Where a page ends: the next page starts right after this contact in the list order. */
export interface PagePosition {
  createdAt: Date;
  id: string;
}

export interface ListContactsOptions {
  /** Page size. */
  limit: number;
  /** Position of the last contact of the previous page; omit for the first page. */
  after?: PagePosition;
  /** Case-insensitive text to find in the name or email. */
  search?: string;
}

export interface ContactPage {
  contacts: Contact[];
  /** Position to pass as `after` for the next page, or `null` on the last page. */
  next: PagePosition | null;
  /** Contacts matching the search, across all pages. */
  total: number;
}

/** Thrown when the email is already taken. The API translates it to HTTP 409. */
export class DuplicateEmailError extends Error {
  constructor(readonly email: string) {
    super(`A contact with email "${email}" already exists`);
    this.name = "DuplicateEmailError";
  }
}

/** Thrown when no contact has the given id. The API translates it to HTTP 404. */
export class ContactNotFoundError extends Error {
  constructor(readonly id: string) {
    super(`Contact "${id}" not found`);
    this.name = "ContactNotFoundError";
  }
}

export async function createContact(db: Database, data: NewContact): Promise<Contact> {
  try {
    return await db.contact.create({ data });
  } catch (error) {
    // We rely on the database's unique constraint instead of "check, then insert":
    // checking first has a race window where two concurrent requests both pass.
    if (isPrismaError(error, "P2002")) throw new DuplicateEmailError(data.email);
    throw error;
  }
}

export async function updateContact(db: Database, id: string, changes: ContactChanges): Promise<Contact> {
  try {
    return await db.contact.update({ where: { id }, data: changes });
  } catch (error) {
    if (isPrismaError(error, "P2025")) throw new ContactNotFoundError(id);
    if (isPrismaError(error, "P2002")) throw new DuplicateEmailError(changes.email ?? "");
    throw error;
  }
}

export async function deleteContact(db: Database, id: string): Promise<void> {
  try {
    await db.contact.delete({ where: { id } });
  } catch (error) {
    if (isPrismaError(error, "P2025")) throw new ContactNotFoundError(id);
    throw error;
  }
}

/**
 * One page of contacts, newest first (`id` breaks ties between contacts created in the same millisecond).
 *
 * Keyset pagination: the next page is "everything after the last contact I saw", not "skip N rows".
 * Pages stay correct when contacts are added or deleted in between, and every page uses
 * the (createdAt, id) index instead of counting through skipped rows.
 */
export async function listContacts(db: Database, options: ListContactsOptions): Promise<ContactPage> {
  const where = searchFilter(options.search);
  const [rows, total] = await Promise.all([
    db.contact.findMany({
      where: options.after ? { AND: [where, afterPosition(options.after)] } : where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: options.limit + 1, // one extra row tells us whether there is a next page
    }),
    db.contact.count({ where }),
  ]);

  const contacts = rows.slice(0, options.limit);
  const last = contacts.at(-1);
  const next = rows.length > options.limit && last ? { createdAt: last.createdAt, id: last.id } : null;
  return { contacts, next, total };
}

function searchFilter(search: string | undefined): Prisma.ContactWhereInput {
  if (!search) return {};
  // `contains` becomes ILIKE '%…%' and Prisma passes the text through as is, so % and _
  // would act as wildcards ("%" would match everyone). Escape them (and the escape character).
  const text = search.replace(/[\\%_]/g, (char) => `\\${char}`);
  return {
    OR: [
      { name: { contains: text, mode: "insensitive" } },
      { email: { contains: text, mode: "insensitive" } },
    ],
  };
}

/** Rows that come after `position` in newest-first order. */
function afterPosition({ createdAt, id }: PagePosition): Prisma.ContactWhereInput {
  return { OR: [{ createdAt: { lt: createdAt } }, { createdAt, id: { lt: id } }] };
}

function isPrismaError(error: unknown, code: string): boolean {
  // P2002 = unique constraint failed, P2025 = record not found.
  // https://www.prisma.io/docs/orm/reference/error-reference
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;
}
