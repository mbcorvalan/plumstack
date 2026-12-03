import { expect, test } from "@playwright/test";

test("the API reference lists the routes from /api/openapi.json", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "API reference" }).click();

  await expect(page.getByRole("heading", { level: 1, name: "API reference" })).toBeVisible();
  const health = page.getByRole("region", { name: "Health" }).getByTestId("api-endpoint");
  await expect(health).toContainText("/api/health");
  await expect(health).toContainText("Check the API and the database");
  await expect(health).toContainText('status: "ok" | "unavailable"');
});

test("serves the OpenAPI document through the proxy", async ({ request }) => {
  const response = await request.get("/api/openapi.json");

  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({ openapi: "3.1.0", paths: { "/api/health": { get: expect.any(Object) } } });
});
