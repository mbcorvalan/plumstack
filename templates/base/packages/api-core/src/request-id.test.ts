import { describe, expect, it } from "vitest";
import { requestIdFrom } from "./request-id.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe("requestIdFrom", () => {
  it("keeps a valid incoming id", () => {
    expect(requestIdFrom("lb-7f3a.42:1")).toBe("lb-7f3a.42:1");
    expect(requestIdFrom(["first", "second"])).toBe("first");
  });

  it("generates a new id when there is none", () => {
    expect(requestIdFrom(undefined)).toMatch(UUID);
    expect(requestIdFrom(undefined)).not.toBe(requestIdFrom(undefined));
  });

  it("never keeps a value that could forge log lines or flood them", () => {
    for (const unsafe of ["", "a\nlevel=error fake", "with space", "<script>", "x".repeat(129)]) {
      expect(requestIdFrom(unsafe)).toMatch(UUID);
    }
  });
});
