import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { config, hasValidCredentials, proxy } from "./proxy";

const basic = (user: string, password: string) => `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`;
const request = (authorization?: string) =>
  new NextRequest("http://localhost:3000/", { headers: authorization ? { authorization } : {} });

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("password protection (proxy.ts)", () => {
  it("is off when AUTH_USERNAME / AUTH_PASSWORD aren't both set", () => {
    vi.stubEnv("AUTH_USERNAME", "admin");
    vi.stubEnv("AUTH_PASSWORD", "");

    expect(proxy(request()).status).toBe(200);
  });

  describe("when on", () => {
    it.each([
      ["no credentials", undefined],
      ["a wrong password", basic("admin", "nope")],
      ["a wrong user", basic("root", "s3cret-pass")],
      ["another scheme", "Bearer s3cret-pass"],
    ])("asks for a password with %s", (_label, authorization) => {
      vi.stubEnv("AUTH_USERNAME", "admin");
      vi.stubEnv("AUTH_PASSWORD", "s3cret-pass");

      const response = proxy(request(authorization));

      expect(response.status).toBe(401);
      expect(response.headers.get("www-authenticate")).toMatch(/^Basic realm=/);
    });

    it("lets the right credentials through", () => {
      vi.stubEnv("AUTH_USERNAME", "admin");
      vi.stubEnv("AUTH_PASSWORD", "s3cret-pass");

      expect(proxy(request(basic("admin", "s3cret-pass"))).status).toBe(200);
    });
  });

  it("handles passwords with a colon and non-ASCII characters", () => {
    expect(hasValidCredentials(basic("ana", "pa:ss-ñ"), "ana", "pa:ss-ñ")).toBe(true);
    expect(hasValidCredentials(basic("ana", "pa:ss"), "ana", "pa:ss-ñ")).toBe(false);
  });

  it("leaves Next.js assets and the health check open", () => {
    const matcher = new RegExp(`^${config.matcher[0]!.replace("/(", "/(?:").replace(".*)", ".*)$")}`);
    const covered = (path: string) => matcher.test(path);

    expect(covered("/")).toBe(true);
    expect(covered("/api/contacts")).toBe(true);
    expect(covered("/api/health")).toBe(false);
    expect(covered("/_next/static/chunk.js")).toBe(false);
  });
});
