import { expect, test } from "@playwright/test";
import { resetTestDatabase } from "./db";

test.beforeEach(() => {
  resetTestDatabase();
});

test("shows connection status and an empty list", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { level: 1, name: "Contacts" })).toBeVisible();
  const status = page.getByTestId("connection-status");
  await expect(status).toContainText("API");
  await expect(status).toContainText("PostgreSQL");
  await expect(status.getByText("Connected")).toHaveCount(2);
  await expect(page.getByText("No contacts yet")).toBeVisible();
});

test("creates a contact that is still there after reloading", async ({ page }) => {
  await page.goto("/");

  await page.getByLabel("Name").fill("Ada Lovelace");
  await page.getByLabel("Email").fill("  Ada@Example.com ");
  await page.getByRole("button", { name: "Add contact" }).click();

  // Success message, cleared form and the contact at the top of the list.
  await expect(page.getByRole("status").filter({ hasText: "Ada Lovelace was added." })).toBeVisible();
  await expect(page.getByLabel("Name")).toHaveValue("");
  const list = page.getByTestId("contact-list");
  await expect(list).toContainText("Ada Lovelace");
  await expect(list).toContainText("ada@example.com"); // normalized by the API

  // The real proof of persistence: reload and it comes back from PostgreSQL.
  await page.reload();
  await expect(page.getByTestId("contact-list")).toContainText("Ada Lovelace");
  await expect(page.getByTestId("contact-list")).toContainText("ada@example.com");
});

test("shows a clear message for a duplicate email", async ({ page }) => {
  await page.goto("/");

  for (const name of ["Grace", "Grace again"]) {
    await page.getByLabel("Name").fill(name);
    await page.getByLabel("Email").fill("grace@example.com");
    await page.getByRole("button", { name: "Add contact" }).click();
    await expect(page.getByRole("button", { name: "Add contact" })).toBeEnabled();
  }

  await expect(page.getByText("This email is already registered")).toBeVisible();
  await expect(page.getByLabel("Email")).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByTestId("contact-list").getByRole("listitem")).toHaveCount(1);
});

test("shows field errors for invalid input", async ({ page }) => {
  await page.goto("/");

  await page.getByLabel("Email").fill("not-an-email");
  await page.getByRole("button", { name: "Add contact" }).click();

  await expect(page.getByText("Name is required")).toBeVisible();
  await expect(page.getByText("Enter a valid email address")).toBeVisible();
  await expect(page.getByText("No contacts yet")).toBeVisible();
});
