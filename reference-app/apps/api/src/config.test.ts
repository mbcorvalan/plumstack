import { describe, expect, it } from "vitest";
import { loadConfig } from "./config.js";

describe("loadConfig", () => {
  it("applies defaults for host and port", () => {
    expect(loadConfig({ DATABASE_URL: "postgresql://x" })).toEqual({
      DATABASE_URL: "postgresql://x",
      API_HOST: "127.0.0.1",
      API_PORT: 4000,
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
});
