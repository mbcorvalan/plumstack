import { createHash, timingSafeEqual } from "node:crypto";
import type { ApiError } from "@app/contracts";
import type { HttpResult } from "./handlers.ts";
import { clientKeyOf, RateLimiter } from "./rate-limit.ts";

export interface GuardOptions {
  /** Requests per minute per client; 0 turns rate limiting off. */
  rateLimitPerMinute: number;
  /** When set, every request must send `Authorization: Bearer <token>` (the Next.js proxy does). */
  internalToken?: string;
}

/** What the guard needs from a request; each adapter fills it in. */
export interface GuardInput {
  /** Path and query, e.g. "/api/contacts?q=ada". */
  url: string;
  authorization: string | undefined;
  forwardedFor: string | undefined;
  remoteAddress: string | undefined;
}

/** Always open: load balancers and `docker compose` health checks call it without credentials. */
const OPEN_PATHS = new Set(["/api/health"]);

/**
 * Checks run before any route, the same in Fastify and Express: rate limit, then the
 * internal token. Rate limiting comes first so nobody can guess the token at full speed.
 * Returns the error to send, or `undefined` to let the request through.
 */
export function createRequestGuard(options: GuardOptions, now: () => number = Date.now) {
  const limiter = options.rateLimitPerMinute > 0 ? new RateLimiter(options.rateLimitPerMinute, 60_000, now) : undefined;

  return (input: GuardInput): HttpResult<ApiError> | undefined => {
    const path = input.url.split("?")[0] ?? "";
    if (OPEN_PATHS.has(path)) return undefined;

    if (limiter) {
      const result = limiter.take(clientKeyOf(input.forwardedFor, input.remoteAddress));
      if (!result.ok) return rateLimited(result.retryAfterSeconds);
    }

    if (options.internalToken && !bearerMatches(input.authorization, options.internalToken)) {
      return {
        status: 401,
        body: { error: { code: "UNAUTHORIZED", message: "Missing or invalid API token" } },
      };
    }
    return undefined;
  };
}

/** The standard 429 answer, with Retry-After in seconds. */
export function rateLimited(retryAfterSeconds: number): HttpResult<ApiError> {
  return {
    status: 429,
    headers: { "retry-after": String(retryAfterSeconds) },
    body: {
      error: { code: "RATE_LIMITED", message: `Too many requests. Try again in ${retryAfterSeconds} s.` },
    },
  };
}

/** Compares in constant time (hashing first makes both sides the same length). */
function bearerMatches(header: string | undefined, token: string): boolean {
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(header ?? ""), digest(`Bearer ${token}`));
}
