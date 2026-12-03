import { expect, test } from "@playwright/test";

test("shows the app and that the API and PostgreSQL are connected", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { level: 1, name: "__PROJECT_NAME__" })).toBeVisible();
  const status = page.getByTestId("connection-status");
  await expect(status).toContainText("API");
  await expect(status).toContainText("PostgreSQL");
  await expect(status.getByText("Connected")).toHaveCount(2);
});

test("sends the security headers and the page works under its Content Security Policy", async ({ page }) => {
  const violations: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" && /Content Security Policy/i.test(message.text())) violations.push(message.text());
  });

  const response = await page.goto("/");
  const headers = response!.headers();

  expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(headers["x-powered-by"]).toBeUndefined();

  // The page hydrated (the status comes from a client-side request) without blocked resources.
  await expect(page.getByTestId("connection-status").getByText("Connected")).toHaveCount(2);
  expect(violations).toEqual([]);
});

test("answers /api/health through the Next.js proxy", async ({ request }) => {
  const response = await request.get("/api/health");

  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ status: "ok", database: "up" });
});

test("passes the request id through the proxy both ways", async ({ request }) => {
  const generated = await request.get("/api/health");
  const kept = await request.get("/api/health", { headers: { "x-request-id": "e2e-trace-1" } });

  expect(generated.headers()["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
  expect(kept.headers()["x-request-id"]).toBe("e2e-trace-1");
});
