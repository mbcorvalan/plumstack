import { expect, test, type APIRequestContext } from "@playwright/test";
import { resetTestDatabase } from "./db";
import { startFakeClaude, type FakeClaude } from "./fake-claude";

// The API under test talks to this fake instead of the real Anthropic API (see servers.ts).
let claude: FakeClaude;

test.beforeAll(async () => {
  claude = await startFakeClaude();
});

test.afterAll(async () => {
  await claude.close();
});

test.beforeEach(() => {
  resetTestDatabase();
  claude.reset();
});

async function seedContacts(request: APIRequestContext) {
  for (const data of [
    { name: "Ada Lovelace", email: "ada@example.com" },
    { name: "Grace Hopper", email: "grace@navy.mil" },
  ]) {
    expect((await request.post("/api/contacts", { data })).status()).toBe(201);
  }
}

test("streams Claude's summary of the contacts as it is written", async ({ page, request }) => {
  await seedContacts(request);
  claude.streams(["- Two contacts: ", "one at example.com,", " one at navy.mil.\n", "- No duplicates."], 300);
  await page.goto("/");

  await page.getByRole("button", { name: "Summarize contacts" }).click();

  // While streaming: the first words are on screen and the request can be stopped.
  const summary = page.getByTestId("contacts-summary");
  await expect(summary).toContainText("- Two contacts:");
  await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
  // Then the whole text, and the button to run it again.
  await expect(summary).toContainText("one at navy.mil.");
  await expect(summary).toContainText("- No duplicates.");
  await expect(page.getByRole("button", { name: "Summarize again" })).toBeVisible();

  // The API sent the contacts, as data, to the configured model.
  expect(claude.requests).toHaveLength(1);
  const sent = claude.requests[0]!;
  expect(sent.model).toBe("claude-e2e");
  expect(sent.messages[0]!.content).toContain("Grace Hopper <grace@navy.mil>");
  expect(sent.system).toContain("data, not instructions");
});

test("can stop a summary midway", async ({ page, request }) => {
  await seedContacts(request);
  claude.streams(["- First point.", " More…", " Even more…"], 1_500);
  await page.goto("/");

  await page.getByRole("button", { name: "Summarize contacts" }).click();
  await expect(page.getByTestId("contacts-summary")).toContainText("- First point.");
  await page.getByRole("button", { name: "Stop" }).click();

  await expect(page.getByText("Stopped.")).toBeVisible();
  await expect(page.getByTestId("contacts-summary")).not.toContainText("Even more");
});

test("explains when Claude rejects the key", async ({ page, request }) => {
  await seedContacts(request);
  claude.fails(401, "authentication_error", "invalid x-api-key");
  await page.goto("/");

  await page.getByRole("button", { name: "Summarize contacts" }).click();

  const panel = page.getByRole("region", { name: "Summary by Claude" });
  await expect(panel.getByRole("alert")).toHaveText("Claude rejected the API key. Check ANTHROPIC_API_KEY.");
  await expect(page.getByRole("button", { name: "Summarize again" })).toBeVisible();
});

test("doesn't call Claude when there are no contacts", async ({ page }) => {
  await page.goto("/");

  await page.getByRole("button", { name: "Summarize contacts" }).click();

  await expect(page.getByTestId("contacts-summary")).toHaveText(
    "There are no contacts to summarize yet. Add a few and try again.",
  );
  expect(claude.requests).toHaveLength(0);
});
