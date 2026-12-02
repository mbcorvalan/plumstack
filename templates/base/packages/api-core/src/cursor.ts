import { z } from "zod";
import type { PagePosition } from "@app/database";

/**
 * Page cursors are opaque to clients: base64url of `[createdAt, id]` of the last contact on a page.
 * Clients only pass back the `nextCursor` they received, so the format can change without breaking them.
 */
const CursorPayload = z.tuple([z.iso.datetime(), z.uuid()]);

export function encodeCursor({ createdAt, id }: PagePosition): string {
  return Buffer.from(JSON.stringify([createdAt.toISOString(), id])).toString("base64url");
}

/** The position a cursor points to, or `undefined` if it isn't one we issued. */
export function decodeCursor(cursor: string): PagePosition | undefined {
  try {
    const json: unknown = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    const parsed = CursorPayload.safeParse(json);
    return parsed.success ? { createdAt: new Date(parsed.data[0]), id: parsed.data[1] } : undefined;
  } catch {
    return undefined;
  }
}

/** The query string of a request URL ("/api/contacts?q=ada" → "q=ada"). */
export function queryString(url: string): string {
  const start = url.indexOf("?");
  return start === -1 ? "" : url.slice(start + 1);
}
