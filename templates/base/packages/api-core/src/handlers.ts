import type { ApiError, HealthResponse } from "@app/contracts";
import { pingDatabase, type Database } from "@app/database";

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
