import type { Database } from "@app/database";
import type { HttpResult } from "./handlers.ts";
import type { RouteDocs } from "./openapi.ts";

/**
 * A route defined once and mounted by both frameworks (see `apps/api/src/features.ts`).
 * Optional features (like the Claude integration) add routes this way, so they don't
 * need to touch the Fastify or Express adapter.
 */
export interface Route {
  method: "GET" | "POST" | "PATCH" | "DELETE";
  /** Express/Fastify path syntax, e.g. "/api/things/:id". */
  path: string;
  handle(db: Database, request: RouteRequest): Promise<HttpResult<unknown> | StreamResult>;
  /** What it accepts and returns, for the API docs (see openapi.ts). */
  docs?: RouteDocs;
}

export interface RouteRequest {
  params: Record<string, string>;
  /** Raw query string, without "?". */
  query: string;
  /** JSON body as text (undefined when there is none), parsed with `parseJsonBody`. */
  rawBody: string | undefined;
  /** Aborted when the client disconnects, so long work (e.g. a Claude call) can stop. */
  signal: AbortSignal;
  /** Who is calling, for per-client limits (see `clientKeyOf`). */
  clientKey: string;
}

/** A response sent in chunks as they are produced (e.g. text streamed from Claude). */
export interface StreamResult {
  status: number;
  contentType: string;
  stream: AsyncIterable<string>;
}

export function isStreamResult(result: HttpResult<unknown> | StreamResult): result is StreamResult {
  return "stream" in result;
}

/**
 * Headers for streamed responses: never cache, and `no-transform` stops compression
 * middleware (e.g. in `next start`) from buffering the chunks.
 */
export const STREAM_HEADERS = { "cache-control": "no-cache, no-transform" } as const;

/** The query string of a request URL ("/api/things?q=ada" → "q=ada"), passed to routes as `query`. */
export function queryString(url: string): string {
  const start = url.indexOf("?");
  return start === -1 ? "" : url.slice(start + 1);
}
