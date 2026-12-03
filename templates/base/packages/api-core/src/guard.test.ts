import { describe, expect, it } from "vitest";
import { createRequestGuard } from "./guard.ts";
import { clientKeyOf, RateLimiter } from "./rate-limit.ts";

const TOKEN = "t".repeat(32);
const request = (overrides: Partial<Parameters<ReturnType<typeof createRequestGuard>>[0]> = {}) => ({
  url: "/api/contacts",
  authorization: undefined,
  forwardedFor: undefined,
  remoteAddress: "127.0.0.1",
  ...overrides,
});

/** A clock the test moves by hand. */
function clock(start = 0) {
  let time = start;
  return { now: () => time, advance: (ms: number) => (time += ms) };
}

describe("RateLimiter", () => {
  it("allows `limit` requests per window, then says how long to wait", () => {
    const time = clock();
    const limiter = new RateLimiter(2, 60_000, time.now);

    expect(limiter.take("a")).toEqual({ ok: true });
    expect(limiter.take("a")).toEqual({ ok: true });
    time.advance(15_000);
    expect(limiter.take("a")).toEqual({ ok: false, retryAfterSeconds: 45 });
  });

  it("starts a new window when the old one is over", () => {
    const time = clock();
    const limiter = new RateLimiter(1, 60_000, time.now);
    limiter.take("a");

    time.advance(60_000);

    expect(limiter.take("a")).toEqual({ ok: true });
  });

  it("counts each key separately", () => {
    const limiter = new RateLimiter(1);
    limiter.take("a");

    expect(limiter.take("b")).toEqual({ ok: true });
    expect(limiter.take("a").ok).toBe(false);
  });
});

describe("clientKeyOf", () => {
  it.each([
    [undefined, "10.0.0.1", "10.0.0.1"],
    ["203.0.113.7", "127.0.0.1", "203.0.113.7"],
    ["198.51.100.1, 203.0.113.7", "127.0.0.1", "203.0.113.7"], // last = added by the nearest proxy
    ["", undefined, "unknown"],
  ])("forwarded %j from %j → %j", (forwardedFor, remoteAddress, expected) => {
    expect(clientKeyOf(forwardedFor, remoteAddress)).toBe(expected);
  });
});

describe("createRequestGuard", () => {
  it("lets everything through when both checks are off", () => {
    const guard = createRequestGuard({ rateLimitPerMinute: 0 });

    for (let i = 0; i < 500; i++) expect(guard(request())).toBeUndefined();
  });

  it("answers 429 with Retry-After once a client is over the limit", () => {
    const guard = createRequestGuard({ rateLimitPerMinute: 2 });
    guard(request());
    guard(request());

    expect(guard(request())).toEqual({
      status: 429,
      headers: { "retry-after": "60" },
      body: { error: { code: "RATE_LIMITED", message: "Too many requests. Try again in 60 s." } },
    });
    // Another client still gets through.
    expect(guard(request({ forwardedFor: "203.0.113.7" }))).toBeUndefined();
  });

  it("never limits or locks the health check", () => {
    const guard = createRequestGuard({ rateLimitPerMinute: 1, internalToken: TOKEN });

    for (let i = 0; i < 5; i++) expect(guard(request({ url: "/api/health?x=1" }))).toBeUndefined();
  });

  it.each([
    ["no header", undefined],
    ["a wrong token", `Bearer ${"x".repeat(32)}`],
    ["the token without Bearer", TOKEN],
  ])("answers 401 with %s when a token is required", (_label, authorization) => {
    const guard = createRequestGuard({ rateLimitPerMinute: 0, internalToken: TOKEN });

    expect(guard(request({ authorization }))?.status).toBe(401);
  });

  it("lets the right token through", () => {
    const guard = createRequestGuard({ rateLimitPerMinute: 0, internalToken: TOKEN });

    expect(guard(request({ authorization: `Bearer ${TOKEN}` }))).toBeUndefined();
  });

  it("rate limits wrong tokens too, so the token can't be guessed quickly", () => {
    const guard = createRequestGuard({ rateLimitPerMinute: 2, internalToken: TOKEN });
    guard(request());
    guard(request());

    expect(guard(request())?.status).toBe(429);
  });
});
