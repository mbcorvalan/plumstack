/**
 * Request bodies are parsed here, not by Fastify or Express, because each
 * framework treats edge cases differently (empty body, unknown content type,
 * broken JSON). Both adapters hand over the raw text, so both APIs answer
 * byte-for-byte the same.
 */

/** Same limit in both frameworks: 100 KB is plenty for JSON requests. */
export const BODY_LIMIT_BYTES = 100 * 1024;

export type ParsedBody = { ok: true; value: unknown } | { ok: false };

/**
 * @param raw the request body as text, or `undefined` when the request had no
 *            JSON body (no body, or a content type other than application/json).
 */
export function parseJsonBody(raw: string | undefined): ParsedBody {
  if (raw === undefined || raw.trim() === "") {
    // No body at all: let schema validation report what's missing.
    return { ok: true, value: undefined };
  }
  try {
    return { ok: true, value: JSON.parse(raw) as unknown };
  } catch {
    return { ok: false };
  }
}

/** True for `application/json` and `application/json; charset=utf-8`. */
export function isJsonContentType(contentType: string | undefined): boolean {
  return contentType?.split(";")[0]?.trim().toLowerCase() === "application/json";
}
