import { describe, expect, it } from "vitest";
import { loadConfig } from "./config.ts";

const TOKEN = "a".repeat(32);

describe("loadConfig", () => {
  it("applies defaults for host, port and rate limit, with no token", () => {
    expect(loadConfig({ DATABASE_URL: "postgresql://x" })).toEqual({
      DATABASE_URL: "postgresql://x",
      API_HOST: "127.0.0.1",
      API_PORT: 4000,
      RATE_LIMIT_PER_MINUTE: 120,
      API_INTERNAL_TOKEN: undefined,
    });
  });

  it("converts API_PORT from string to number", () => {
    expect(loadConfig({ DATABASE_URL: "postgresql://x", API_PORT: "5000" }).API_PORT).toBe(5000);
  });

  it("fails with a clear message when DATABASE_URL is missing", () => {
    expect(() => loadConfig({})).toThrow(/DATABASE_URL/);
  });

  it("rejects an invalid port", () => {
    expect(() => loadConfig({ DATABASE_URL: "postgresql://x", API_PORT: "99999" })).toThrow(/API_PORT/);
  });

  it("accepts 0 to turn rate limiting off, and rejects negative values", () => {
    expect(loadConfig({ DATABASE_URL: "postgresql://x", RATE_LIMIT_PER_MINUTE: "0" }).RATE_LIMIT_PER_MINUTE).toBe(0);
    expect(() => loadConfig({ DATABASE_URL: "postgresql://x", RATE_LIMIT_PER_MINUTE: "-1" })).toThrow(
      /RATE_LIMIT_PER_MINUTE/,
    );
  });

  it("treats an empty API_INTERNAL_TOKEN as not set", () => {
    expect(loadConfig({ DATABASE_URL: "postgresql://x", API_INTERNAL_TOKEN: "  " }).API_INTERNAL_TOKEN).toBeUndefined();
  });

  it("accepts a long token and rejects a short one", () => {
    expect(loadConfig({ DATABASE_URL: "postgresql://x", API_INTERNAL_TOKEN: TOKEN }).API_INTERNAL_TOKEN).toBe(TOKEN);
    expect(() => loadConfig({ DATABASE_URL: "postgresql://x", API_INTERNAL_TOKEN: "secret" })).toThrow(
      /at least 32 characters/,
    );
  });
});
