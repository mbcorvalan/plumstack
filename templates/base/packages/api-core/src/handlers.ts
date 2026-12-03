import {
  ContactId,
  CreateContactInput,
  ListContactsQuery,
  toValidationError,
  UpdateContactInput,
  type ApiError,
  type Contact,
  type ContactList,
  type HealthResponse,
} from "@app/contracts";
import {
  ContactNotFoundError,
  createContact,
  deleteContact,
  DuplicateEmailError,
  listContacts,
  pingDatabase,
  updateContact,
  type Contact as ContactRecord,
  type Database,
} from "@app/database";
import { parseJsonBody } from "./body.ts";
import { decodeCursor, encodeCursor } from "./cursor.ts";

/**
 * Framework-agnostic HTTP logic shared by the Fastify and Express APIs.
 * Each handler returns the status code and JSON body; the framework adapter
 * only has to send it. This is what guarantees both stacks behave the same.
 */
export interface HttpResult<Body> {
  status: number;
  /** `null` means "no body" (204). */
  body: Body;
  /** Extra response headers, e.g. Retry-After on 429. */
  headers?: Record<string, string>;
}

/** GET /api/health */
export async function handleHealth(db: Database): Promise<HttpResult<HealthResponse>> {
  const databaseUp = await pingDatabase(db);
  return databaseUp
    ? { status: 200, body: { status: "ok", database: "up" } }
    : { status: 503, body: { status: "unavailable", database: "down" } };
}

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

/** Any route that doesn't exist. */
export function handleNotFound(method: string, url: string): HttpResult<ApiError> {
  return {
    status: 404,
    body: { error: { code: "NOT_FOUND", message: `Route ${method} ${url} not found` } },
  };
}

/** Malformed JSON, or a client error raised by the framework (e.g. body too large). */
export function handleInvalidBody(): HttpResult<ApiError> {
  return {
    status: 400,
    body: { error: { code: "VALIDATION_ERROR", message: "Request body must be a valid JSON object" } },
  };
}

/** Unexpected error: 503 if the database is down (try later), otherwise 500 (a bug). */
export async function handleUnexpectedError(db: Database): Promise<HttpResult<ApiError>> {
  const databaseUp = await pingDatabase(db);
  return databaseUp
    ? { status: 500, body: { error: { code: "INTERNAL_ERROR", message: "Something went wrong" } } }
    : {
        status: 503,
        body: {
          error: { code: "DATABASE_UNAVAILABLE", message: "The database is not available. Try again shortly." },
        },
      };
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
