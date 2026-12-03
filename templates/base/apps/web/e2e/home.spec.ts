import { expect, test } from "@playwright/test";

test("shows the app and that the API and PostgreSQL are connected", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { level: 1, name: "__PROJECT_NAME__" })).toBeVisible();
  const status = page.getByTestId("connection-status");
  await expect(status).toContainText("API");
  await expect(status).toContainText("PostgreSQL");
  await expect(status.getByText("Connected")).toHaveCount(2);
});

test("answers /api/health through the Next.js proxy", async ({ request }) => {
  const response = await request.get("/api/health");

  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ status: "ok", database: "up" });
});
