import { expect, test, type APIRequestContext } from "@playwright/test";
import { resetTestDatabase } from "./db";

test.beforeEach(() => {
  resetTestDatabase();
});

test("shows an empty list instead of the getting-started card", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByText("No contacts yet")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your app starts here" })).toHaveCount(0);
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

/** Creates contacts through the API (faster than the form). Index order = creation order. */
async function seedContacts(request: APIRequestContext, contacts: { name: string; email: string }[]) {
  for (const contact of contacts) {
    const response = await request.post("/api/contacts", { data: contact });
    expect(response.status()).toBe(201);
  }
}

test("edits a contact in place and keeps the change after reloading", async ({ page, request }) => {
  await seedContacts(request, [{ name: "Ada", email: "ada@example.com" }]);
  await page.goto("/");

  await page.getByRole("button", { name: "Edit Ada" }).click();
  const form = page.getByRole("form", { name: "Edit Ada" });
  await form.getByLabel("Name").fill("Ada Lovelace");
  await form.getByLabel("Email").fill("ADA@lovelace.dev");
  await form.getByRole("button", { name: "Save" }).click();

  const list = page.getByTestId("contact-list");
  await expect(list).toContainText("Ada Lovelace");
  await expect(list).toContainText("ada@lovelace.dev");

  await page.reload();
  await expect(page.getByTestId("contact-list")).toContainText("Ada Lovelace");
});

test("shows the API's errors when an edit is invalid, and cancel keeps the original", async ({ page, request }) => {
  await seedContacts(request, [
    { name: "Ada", email: "ada@example.com" },
    { name: "Grace", email: "grace@example.com" },
  ]);
  await page.goto("/");

  await page.getByRole("button", { name: "Edit Grace" }).click();
  const form = page.getByRole("form", { name: "Edit Grace" });
  await form.getByLabel("Email").fill("ada@example.com");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByText("This email is already registered")).toBeVisible();

  await form.getByLabel("Name").fill("");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByText("Name is required")).toBeVisible();

  await form.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByTestId("contact-list")).toContainText("grace@example.com");
});

test("asks before deleting, and the contact stays deleted after reloading", async ({ page, request }) => {
  await seedContacts(request, [
    { name: "Ada", email: "ada@example.com" },
    { name: "Grace", email: "grace@example.com" },
  ]);
  await page.goto("/");
  const list = page.getByTestId("contact-list");

  // Cancel first: nothing changes.
  await page.getByRole("button", { name: "Delete Ada" }).click();
  await page.getByRole("group", { name: "Confirm deleting Ada" }).getByRole("button", { name: "Cancel" }).click();
  await expect(list.getByRole("listitem")).toHaveCount(2);

  await page.getByRole("button", { name: "Delete Ada" }).click();
  await page.getByRole("button", { name: "Yes, delete" }).click();
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "Contacts (1)" })).toBeVisible();

  await page.reload();
  await expect(page.getByTestId("contact-list")).not.toContainText("Ada");
  await expect(page.getByTestId("contact-list")).toContainText("Grace");
});

test("searches by name or email", async ({ page, request }) => {
  await seedContacts(request, [
    { name: "Ada Lovelace", email: "ada@example.com" },
    { name: "Grace Hopper", email: "grace@navy.mil" },
  ]);
  await page.goto("/");
  const list = page.getByTestId("contact-list");
  const search = page.getByRole("searchbox", { name: "Search contacts" });

  await search.fill("navy");
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(list).toContainText("Grace Hopper");

  await search.fill("nobody");
  await expect(page.getByText('No contacts match "nobody".')).toBeVisible();

  await search.fill("");
  await expect(list.getByRole("listitem")).toHaveCount(2);
});

test("loads the next page with Load more", async ({ page, request }) => {
  const contacts = Array.from({ length: 25 }, (_, i) => ({ name: `Person ${i + 1}`, email: `p${i + 1}@example.com` }));
  await seedContacts(request, contacts);
  await page.goto("/");
  const items = page.getByTestId("contact-list").getByRole("listitem");

  await expect(items).toHaveCount(20);
  await expect(page.getByText("Showing 20 of 25")).toBeVisible();

  await page.getByRole("button", { name: "Load more" }).click();

  await expect(items).toHaveCount(25);
  await expect(items.last()).toContainText("Person 1"); // the oldest is last
  await expect(page.getByRole("button", { name: "Load more" })).toHaveCount(0);
});

test("shows field errors for invalid input", async ({ page }) => {
  await page.goto("/");

  await page.getByLabel("Email").fill("not-an-email");
  await page.getByRole("button", { name: "Add contact" }).click();

  await expect(page.getByText("Name is required")).toBeVisible();
  await expect(page.getByText("Enter a valid email address")).toBeVisible();
  await expect(page.getByText("No contacts yet")).toBeVisible();
});

test("the API reference documents the contacts routes", async ({ page }) => {
  await page.goto("/api-docs");

  const contacts = page.getByRole("region", { name: "Contacts" });
  await expect(contacts.getByTestId("api-endpoint")).toHaveCount(4);
  await expect(contacts).toContainText("Create a contact");
  await expect(contacts).toContainText("name: string (1–100)");
});
