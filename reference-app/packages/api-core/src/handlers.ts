import {
  CreateContactInput,
  toValidationError,
  type ApiError,
  type Contact,
  type ContactList,
  type HealthResponse,
} from "@app/contracts";
import {
  createContact,
  DuplicateEmailError,
  listContacts,
  pingDatabase,
  type Contact as ContactRecord,
  type Database,
} from "@app/database";
import { parseJsonBody } from "./body.ts";

/**
 * Framework-agnostic HTTP logic shared by the Fastify and Express APIs.
 * Each handler returns the status code and JSON body; the framework adapter
 * only has to send it. This is what guarantees both stacks behave the same.
 */
export interface HttpResult<Body> {
  status: number;
  body: Body;
}

/** GET /api/health */
export async function handleHealth(db: Database): Promise<HttpResult<HealthResponse>> {
  const databaseUp = await pingDatabase(db);
  return databaseUp
    ? { status: 200, body: { status: "ok", database: "up" } }
    : { status: 503, body: { status: "unavailable", database: "down" } };
}

/** GET /api/contacts — errors propagate to handleUnexpectedError. */
export async function handleListContacts(db: Database): Promise<HttpResult<ContactList>> {
  const contacts = await listContacts(db);
  return { status: 200, body: { contacts: contacts.map(toContactResponse) } };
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
    throw error; // handled by handleUnexpectedError (500 or 503)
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

/** Database row → HTTP response shape (Date → ISO 8601 string). */
function toContactResponse(contact: ContactRecord): Contact {
  return {
    id: contact.id,
    name: contact.name,
    email: contact.email,
    createdAt: contact.createdAt.toISOString(),
  };
}
