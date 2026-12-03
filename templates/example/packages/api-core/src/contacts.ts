import { z } from "zod";
import {
  Contact,
  ContactId,
  ContactList,
  CreateContactInput,
  ListContactsQuery,
  toValidationError,
  UpdateContactInput,
  type ApiError,
} from "@app/contracts";
import {
  ContactNotFoundError,
  createContact,
  deleteContact,
  DuplicateEmailError,
  listContacts,
  updateContact,
  type Contact as ContactRecord,
  type Database,
} from "@app/database";
import { parseJsonBody } from "./body.ts";
import { decodeCursor, encodeCursor } from "./cursor.ts";
import { handleInvalidBody, type HttpResult } from "./handlers.ts";
import type { Route } from "./routes.ts";

/** The `:id` of /api/contacts/:id, for the API docs. */
const ContactIdParams = z.object({ id: ContactId });

/**
 * The contacts example: framework-free handlers plus the routes that expose them.
 * Both adapters mount `contactRoutes` through `apps/api/src/features.ts`, the same
 * registry your own features use. Replace this module with your own when you're ready.
 */
export const contactRoutes: Route[] = [
  {
    method: "GET",
    path: "/api/contacts",
    handle: (db, request) => handleListContacts(db, request.query),
    docs: {
      summary: "List contacts, newest first",
      description: "One page at a time: pass the response's nextCursor as cursor to get the next page.",
      tag: "Contacts",
      query: ListContactsQuery,
      responses: {
        200: { description: "One page of contacts", schema: ContactList },
        400: { description: "Invalid limit, cursor or search" },
      },
    },
  },
  {
    method: "POST",
    path: "/api/contacts",
    handle: (db, request) => handleCreateContact(db, request.rawBody),
    docs: {
      summary: "Create a contact",
      description: "The name is trimmed; the email is trimmed and lowercased.",
      tag: "Contacts",
      body: CreateContactInput,
      responses: {
        201: { description: "The new contact", schema: Contact },
        400: { description: "Invalid body (see error.fields)" },
        409: { description: "Another contact has this email (EMAIL_TAKEN)" },
      },
    },
  },
  {
    method: "PATCH",
    path: "/api/contacts/:id",
    handle: (db, request) => handleUpdateContact(db, request.params.id ?? "", request.rawBody),
    docs: {
      summary: "Change a contact's name and/or email",
      tag: "Contacts",
      params: ContactIdParams,
      body: UpdateContactInput,
      responses: {
        200: { description: "The updated contact", schema: Contact },
        400: { description: "Invalid body (see error.fields)" },
        404: { description: "No contact with this id" },
        409: { description: "Another contact has this email (EMAIL_TAKEN)" },
      },
    },
  },
  {
    method: "DELETE",
    path: "/api/contacts/:id",
    handle: (db, request) => handleDeleteContact(db, request.params.id ?? ""),
    docs: {
      summary: "Delete a contact",
      tag: "Contacts",
      params: ContactIdParams,
      responses: {
        204: { description: "Deleted" },
        404: { description: "No contact with this id" },
      },
    },
  },
];

/**
 * GET /api/contacts?limit=&cursor=&q= — `query` is the raw query string (see cursor.ts `queryString`).
 * Errors other than invalid input propagate to handleUnexpectedError.
 */
export async function handleListContacts(db: Database, query = ""): Promise<HttpResult<ContactList | ApiError>> {
  // Repeated keys (?q=a&q=b): the first one wins, the same in every framework.
  const params = new URLSearchParams(query);
  const raw = Object.fromEntries([...params.keys()].map((key) => [key, params.get(key)]));
  const parsed = ListContactsQuery.safeParse(raw);
  if (!parsed.success) return { status: 400, body: toValidationError(parsed.error) };

  const { limit, cursor, q } = parsed.data;
  const after = cursor === undefined ? undefined : decodeCursor(cursor);
  if (cursor !== undefined && after === undefined) {
    return {
      status: 400,
      body: {
        error: {
          code: "VALIDATION_ERROR",
          message: "Some fields are invalid",
          fields: { cursor: ["Invalid cursor. Use the nextCursor of the previous page."] },
        },
      },
    };
  }

  const page = await listContacts(db, { limit, after, search: q });
  return {
    status: 200,
    body: {
      contacts: page.contacts.map(toContactResponse),
      nextCursor: page.next ? encodeCursor(page.next) : null,
      total: page.total,
    },
  };
}

/** POST /api/contacts — `rawBody` is the request body as text (see body.ts). */
export async function handleCreateContact(
  db: Database,
  rawBody: string | undefined,
): Promise<HttpResult<Contact | ApiError>> {
  const json = parseJsonBody(rawBody);
  if (!json.ok) return handleInvalidBody();

  // Validate + normalize with the shared contract.
  const parsed = CreateContactInput.safeParse(json.value);
  if (!parsed.success) {
    return { status: 400, body: toValidationError(parsed.error) };
  }

  try {
    const contact = await createContact(db, parsed.data);
    return { status: 201, body: toContactResponse(contact) };
  } catch (error) {
    return knownErrorResult(error);
  }
}

/** PATCH /api/contacts/:id — only the fields sent change. */
export async function handleUpdateContact(
  db: Database,
  id: string,
  rawBody: string | undefined,
): Promise<HttpResult<Contact | ApiError>> {
  if (!ContactId.safeParse(id).success) return contactNotFound();

  const json = parseJsonBody(rawBody);
  if (!json.ok) return handleInvalidBody();

  const parsed = UpdateContactInput.safeParse(json.value);
  if (!parsed.success) {
    return { status: 400, body: toValidationError(parsed.error) };
  }

  try {
    const contact = await updateContact(db, id, parsed.data);
    return { status: 200, body: toContactResponse(contact) };
  } catch (error) {
    return knownErrorResult(error);
  }
}

/** DELETE /api/contacts/:id — 204 with no body. */
export async function handleDeleteContact(db: Database, id: string): Promise<HttpResult<ApiError | null>> {
  if (!ContactId.safeParse(id).success) return contactNotFound();

  try {
    await deleteContact(db, id);
    return { status: 204, body: null };
  } catch (error) {
    return knownErrorResult(error);
  }
}

function contactNotFound(): HttpResult<ApiError> {
  return { status: 404, body: { error: { code: "NOT_FOUND", message: "Contact not found" } } };
}

/** Domain errors → 404 / 409; anything else is rethrown for handleUnexpectedError (500 or 503). */
function knownErrorResult(error: unknown): HttpResult<ApiError> {
  if (error instanceof ContactNotFoundError) return contactNotFound();
  if (error instanceof DuplicateEmailError) {
    return {
      status: 409,
      body: {
        error: {
          code: "EMAIL_TAKEN",
          message: "A contact with this email already exists",
          fields: { email: ["This email is already registered"] },
        },
      },
    };
  }
  throw error;
}

/** Database row → HTTP response shape (Date → ISO 8601 string). */
function toContactResponse(contact: ContactRecord): Contact {
  return {
    id: contact.id,
    name: contact.name,
    email: contact.email,
    createdAt: contact.createdAt.toISOString(),
  };
}
