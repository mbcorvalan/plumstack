import { describe, expect, it } from "vitest";
import { decodeCursor, encodeCursor, queryString } from "./cursor.ts";

const position = { createdAt: new Date("2026-12-02T16:15:06.123Z"), id: "0193a5b2-7c1e-7d3f-9a2b-4c5d6e7f8a9b" };

describe("page cursors", () => {
  it("decode what encode produced", () => {
    expect(decodeCursor(encodeCursor(position))).toEqual(position);
  });

  it("are safe to put in a URL without escaping", () => {
    expect(encodeCursor(position)).toMatch(/^[\w-]+$/);
  });

  it.each([
    ["not base64 JSON", "not-a-cursor"],
    ["JSON of the wrong shape", Buffer.from(JSON.stringify({ id: 1 })).toString("base64url")],
    ["an invalid date", Buffer.from(JSON.stringify(["yesterday", position.id])).toString("base64url")],
    ["an invalid id", Buffer.from(JSON.stringify([position.createdAt.toISOString(), "1"])).toString("base64url")],
  ])("reject %s", (_label, cursor) => {
    expect(decodeCursor(cursor)).toBeUndefined();
  });
});

describe("queryString", () => {
  it.each([
    ["/api/contacts", ""],
    ["/api/contacts?", ""],
    ["/api/contacts?q=ada&limit=2", "q=ada&limit=2"],
  ])("%s → %j", (url, expected) => {
    expect(queryString(url)).toBe(expected);
  });
});
