import { describe, expect, it } from "vitest";
import { queryString } from "./routes.ts";

describe("queryString", () => {
  it.each([
    ["/api/things", ""],
    ["/api/things?", ""],
    ["/api/things?q=ada&limit=2", "q=ada&limit=2"],
  ])("%s → %j", (url, expected) => {
    expect(queryString(url)).toBe(expected);
  });
});
