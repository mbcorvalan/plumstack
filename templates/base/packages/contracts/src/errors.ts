import { z } from "zod";

/** Machine-readable error codes. Both APIs (Fastify and Express) must use the same ones. */
export const ApiErrorCode = z.enum([
  "VALIDATION_ERROR", // 400
  "UNAUTHORIZED", // 401 — missing or wrong credentials (see API_INTERNAL_TOKEN)
  "NOT_FOUND", // 404
  "CONFLICT", // 409 — the request clashes with existing data (e.g. a value that must be unique)
  // if:example
  "EMAIL_TAKEN", // 409 — the contacts example: another contact has this email
  // end:example
  "RATE_LIMITED", // 429 — too many requests; see the Retry-After header
  "INTERNAL_ERROR", // 500
  "API_UNAVAILABLE", // 502 — returned by the Next.js proxy when the API can't be reached
  "UPSTREAM_ERROR", // 502 — an external service (e.g. Claude) failed
  "DATABASE_UNAVAILABLE", // 503
  "FEATURE_NOT_CONFIGURED", // 503 — an optional feature is missing its settings (e.g. an API key)
  "UPSTREAM_TIMEOUT", // 504 — an external service didn't answer in time
]);
export type ApiErrorCode = z.infer<typeof ApiErrorCode>;

/**
 * Body of every error response:
 * { "error": { "code": "VALIDATION_ERROR", "message": "...", "fields": { "email": ["..."] } } }
 * `fields` is only present for validation errors.
 */
export const ApiError = z.object({
  error: z.object({
    code: ApiErrorCode,
    message: z.string(),
    fields: z.record(z.string(), z.array(z.string())).optional(),
  }),
});
export type ApiError = z.infer<typeof ApiError>;

/** Turns a Zod validation error into the standard 400 body. */
export function toValidationError(error: z.ZodError): ApiError {
  const { fieldErrors, formErrors } = z.flattenError(error);

  const fields: Record<string, string[]> = {};
  for (const [field, messages] of Object.entries(fieldErrors)) {
    if (Array.isArray(messages) && messages.length > 0) {
      fields[field] = messages as string[];
    }
  }

  return {
    error: {
      code: "VALIDATION_ERROR",
      message: formErrors[0] ?? "Some fields are invalid",
      fields,
    },
  };
}
