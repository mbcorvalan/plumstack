import { randomUUID } from "node:crypto";

/** Header that carries a request's id, in requests and in every response. */
export const REQUEST_ID_HEADER = "x-request-id";

/** Letters, digits and `_ . : -`, up to 128 characters: safe to write to a log line. */
const VALID_REQUEST_ID = /^[\w.:-]{1,128}$/;

/**
 * The id of a request, used in every log line about it and sent back in `x-request-id`.
 * An incoming id (from a load balancer or the Next.js proxy) is kept so one request
 * can be followed across services; anything else gets a new random id. Untrusted
 * values are never logged as-is: no newlines or control characters get through.
 */
export function requestIdFrom(header: string | string[] | undefined): string {
  const value = Array.isArray(header) ? header[0] : header;
  return value !== undefined && VALID_REQUEST_ID.test(value) ? value : randomUUID();
}
