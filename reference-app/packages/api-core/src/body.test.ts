import { describe, expect, it } from "vitest";
import { isJsonContentType, parseJsonBody } from "./body.ts";

describe("parseJsonBody", () => {
  it("parses valid JSON", () => {
    expect(parseJsonBody('{"name":"Ada"}')).toEqual({ ok: true, value: { name: "Ada" } });
  });

  it.each([undefined, "", "   "])("treats %j as no body", (raw) => {
    expect(parseJsonBody(raw)).toEqual({ ok: true, value: undefined });
  });

  it.each(['{"name": ', "not json", "{'single': 'quotes'}"])("rejects malformed JSON %j", (raw) => {
    expect(parseJsonBody(raw)).toEqual({ ok: false });
  });
});

describe("isJsonContentType", () => {
  it.each(["application/json", "application/json; charset=utf-8", "Application/JSON"])("accepts %s", (type) => {
    expect(isJsonContentType(type)).toBe(true);
  });

  it.each([undefined, "", "text/plain", "application/x-www-form-urlencoded", "application/jsonx"])(
    "rejects %j",
    (type) => {
      expect(isJsonContentType(type)).toBe(false);
    },
  );
});
