import type { ApiError } from "@app/contracts";

/**
 * Same-origin proxy: the browser calls `/api/...` on the Next.js server, which
 * forwards the request to the API at API_INTERNAL_URL.
 *
 * Why: the browser never needs to know where the API lives (no CORS, no public
 * API URL baked into the JavaScript bundle), and the URL is read at request time,
 * so the same build works in any environment.
 */

const DEFAULT_API_URL = "http://127.0.0.1:4000";
/** How long the API may take to start answering. A streamed body may then take longer. */
const TIMEOUT_MS = 10_000;

async function forward(request: Request, context: RouteContext<"/api/[...path]">): Promise<Response> {
  const { path } = await context.params;
  const { search } = new URL(request.url);
  const apiBaseUrl = process.env.API_INTERNAL_URL || DEFAULT_API_URL;
  const target = new URL(`/api/${path.map(encodeURIComponent).join("/")}${search}`, apiBaseUrl);

  // Only forward the headers the API needs (not cookies, host, etc.).
  const headers = new Headers({ accept: "application/json" });
  const contentType = request.headers.get("content-type");
  if (contentType) headers.set("content-type", contentType);
  // Who the client is, for the API's per-client rate limit (Next.js fills it from the connection).
  const forwardedFor = request.headers.get("x-forwarded-for");
  if (forwardedFor) headers.set("x-forwarded-for", forwardedFor);
  // A request id from a load balancer in front, so its logs and the API's share one id.
  const requestId = request.headers.get("x-request-id");
  if (requestId) headers.set("x-request-id", requestId);
  // Optional shared secret, so the API answers only this proxy (see docs/deploy.md).
  const apiToken = process.env.API_INTERNAL_TOKEN?.trim();
  if (apiToken) headers.set("authorization", `Bearer ${apiToken}`);

  const hasBody = request.method !== "GET" && request.method !== "HEAD";

  // The timeout only covers waiting for the API's response headers, so a long streamed
  // body isn't cut off. If the browser goes away, the API request is cancelled too.
  const headersTimeout = new AbortController();
  const timer = setTimeout(() => headersTimeout.abort(), TIMEOUT_MS);

  try {
    const response = await fetch(target, {
      method: request.method,
      headers,
      body: hasBody ? await request.arrayBuffer() : undefined,
      signal: AbortSignal.any([headersTimeout.signal, request.signal]),
      cache: "no-store",
    });

    // Pass status and body through unchanged so the browser sees exactly what the API said.
    // A 204 (e.g. after DELETE) must not have a body or content type.
    // The API's x-request-id goes back to the browser: quote it when reporting a problem,
    // and find the request in the API logs by it.
    const idHeader: Record<string, string> = {};
    const apiRequestId = response.headers.get("x-request-id");
    if (apiRequestId) idHeader["x-request-id"] = apiRequestId;
    if (response.status === 204) return new Response(null, { status: 204, headers: idHeader });
    const responseHeaders = new Headers({
      "content-type": response.headers.get("content-type") ?? "application/json",
      ...idHeader,
    });
    // Streamed responses say "no-transform" so compression doesn't hold chunks back.
    const cacheControl = response.headers.get("cache-control");
    if (cacheControl) responseHeaders.set("cache-control", cacheControl);
    return new Response(response.body, { status: response.status, headers: responseHeaders });
  } catch {
    // Connection refused, DNS failure or timeout: the API itself is unreachable.
    const body: ApiError = {
      error: { code: "API_UNAVAILABLE", message: "The API is not reachable. Is it running?" },
    };
    return Response.json(body, { status: 502 });
  } finally {
    clearTimeout(timer);
  }
}

export { forward as GET, forward as POST, forward as PATCH, forward as DELETE };
