# AGENTS.md

Guide for anyone changing this project, people and coding assistants alike. Setup and commands for running the app are in [README.md](README.md).

## Architecture

```text
browser ──► apps/web (Next.js) ──/api/*──► apps/api (__API_FRAMEWORK__) ──► packages/api-core ──► packages/database ──► PostgreSQL
                │                                                             │
                └──────────────── packages/contracts (Zod) ◄──────────────────┘
```

| Package | Responsibility | Depends on |
| --- | --- | --- |
| `packages/contracts` | Zod schemas and types for every request and response, and the error format | zod |
<!-- if:example -->
| `packages/database` | Prisma schema, migrations, client and one function per operation (`createContact`, `updateContact`, `deleteContact`, `listContacts` with keyset pagination and search) | Prisma |
<!-- end:example -->
<!-- if:minimal -->
| `packages/database` | Prisma schema, migrations, client and one function per operation (yours go next to `packages/database/src/health.ts`) | Prisma |
<!-- end:minimal -->
| `packages/api-core` | Framework-free routes and handlers that return `{ status, body }`, config loading, JSON body parsing, protection, and the HTTP contract test suite | contracts, database |
| `apps/api` | __API_FRAMEWORK__ adapter: maps routes to api-core handlers and handlers' results to responses. No business logic. | api-core, database |
| `apps/web` | Next.js App Router UI. `apps/web/src/app/api/[...path]/route.ts` forwards `/api/*` to the API using `API_INTERNAL_URL` (server-side) | contracts |

Key rules:

- **Contracts are the single source of truth.** The API validates input with them; the web app validates API responses with them. Change the schema first, then let TypeScript point at every place to update.
- **Behavior lives in `api-core`, not in `apps/api`.** The adapter stays thin, so status codes and bodies don't depend on the framework.
- **Errors have one shape:** `{ "error": { "code", "message", "fields"? } }` with codes from `ApiErrorCode` in contracts.
- **The browser only talks to Next.js** (same origin). Server-only settings (database URL, API URL, any secret) never go in `NEXT_PUBLIC_*` variables.
- **Routes document themselves:** a route's optional `docs` field (summary, tag, `params`/`query`/`body` and responses as the same Zod contracts) feeds `GET /api/openapi.json` (`packages/api-core/src/openapi.ts`) and the /api-docs page. Fill it in for every new route.
- **Self-contained features plug in through two registries:** routes in `apps/api/src/features.ts` (a framework-free `Route` from `packages/api-core/src/routes.ts`, mounted by both adapters, streaming supported) and panels in `apps/web/src/features.tsx`. E2E-only API settings go in `apps/web/e2e/servers.ts`.
- **Protection is framework-free too:** `createRequestGuard` in `packages/api-core/src/guard.ts` applies the rate limit and the optional internal token before any route (`/api/health` is always open); both adapters call it first. The optional password for the whole app is `apps/web/src/proxy.ts`. Production images and settings: `Dockerfile`, `compose.prod.yaml`, [docs/deploy.md](docs/deploy.md).
- **The database enforces invariants** (e.g. unique values). Code translates constraint errors (Prisma `P2002` → a domain error → HTTP 409) instead of checking first.
<!-- if:example -->
  In the example: `DuplicateEmailError` → 409 `EMAIL_TAKEN`.
<!-- end:example -->

## Conventions

- TypeScript strict, ES modules, Node 24. Exact dependency versions (`savePrefix: ''`); add packages with `pnpm --filter <package> add <name>`.
- Workspace packages export their TypeScript source under the `development` condition, so `pnpm dev` and tests need no build step. Production builds use the compiled `dist/`.
- Imports: inside `packages/*` relative imports use `.ts` extensions; in `apps/api` they use `.js` (both are standard NodeNext; follow the file you are editing).
- Tests sit next to the code (`*.test.ts`). Integration tests use the real `app_test` database, never mocks of Prisma.
- Environment variables are read from the root `.env`; document every new one in `.env.example` and in the README.
- Keep functions small and named after what they do; comments explain *why*, not *what*.
- **New feature?** Start with `pnpm new:feature <name>` (e.g. `task`, `blog-post`). `scripts/new-feature.ts` writes the model, contract, routes, API tests, panel and browser test, and registers them. Then run `pnpm db:migrate:dev --name add_<plural>` and shape the generated files. It writes nothing if a file would clash.

## Checks

Run before every commit, and make sure all pass:

```bash
pnpm typecheck     # types in every package
pnpm lint          # ESLint (web)
pnpm test          # Vitest: contracts, database, api-core and the HTTP contract suite
pnpm build         # production build of every package
pnpm test:e2e      # Playwright: real browser, web + API + database
```

`pnpm check` runs the first four in order. `pnpm test` and `pnpm test:e2e` need the database (`pnpm db:up`).

CI (`.github/workflows/ci.yml`) runs `pnpm check` and `pnpm test:e2e` on every push to `main` and every pull request. Keep it green, and if you add a step that needs a service or a variable, add it to the workflow too.

<!-- if:example -->
## Example: add a field end to end

Goal: contacts get an optional `phone`. One change touches every layer, in this order.

**1. Migration** (`packages/database/prisma/schema.prisma`)

```prisma
model Contact {
  // ...
  phone     String?  @db.VarChar(30)
}
```

```bash
pnpm db:migrate:dev --name add_contact_phone   # writes prisma/migrations/<timestamp>_add_contact_phone and regenerates the client
```

Add `phone?: string` to `NewContact` in `packages/database/src/contacts.ts`, and a case to `contacts.test.ts`.

**2. Contract** (`packages/contracts/src/contacts.ts`)

```ts
// a field schema next to ContactName / ContactEmail:
const ContactPhone = z.string().trim().max(30, { error: "Phone must be at most 30 characters" });
// in CreateContactInput and in UpdateContactInput:
phone: ContactPhone.optional(),
// in Contact:
phone: z.string().nullable(),
```

If a contact should be editable by phone alone, also accept `data.phone !== undefined` in the `UpdateContactInput` refine.

Cover valid and invalid values in `contacts.test.ts`. Run `pnpm typecheck`: it now lists the places that must change.

**3. Route** (`packages/api-core/src/contacts.ts`)

`handleCreateContact` and `handleUpdateContact` already pass the validated data to `createContact` / `updateContact`, so only the response mapping changes: add `phone: contact.phone` to `toContactResponse`. To make the search find phones too, add a `phone` condition in `searchFilter` (`packages/database/src/contacts.ts`). Then add tests to the contacts HTTP suite in `packages/api-core/src/testing/contacts.ts` (e.g. "stores and returns the phone", "rejects a 31-character phone with 400"). The suite runs against the real __API_FRAMEWORK__ server in `apps/api/src/app.test.ts`, so no adapter change is needed.

**4. Screen** (`apps/web/src/components/contacts.tsx`)

Add a `phone` state and input to `ContactForm` and `EditContactForm` (send it in `createContact` / `updateContact`), add `"phone"` to `FieldErrors` and `fieldErrorsOf` so API validation errors show under the field, and render `contact.phone` in `ContactItem` when present. Extend `apps/web/e2e/contacts.spec.ts` with the new field.

**5. Verify**

```bash
pnpm db:migrate && pnpm check && pnpm test:e2e
```

Commit the schema, the migration folder and the code together.

## Replacing the example with your own feature

The contacts example is there to copy from. `pnpm new:feature <name>` gives you a simpler starting point for your own feature: a list with one field, in every layer. When your first feature works, remove the example (or generate a fresh project with `--minimal` and move your code over).

1. Delete its files:
   - `packages/contracts/src/contacts.ts`, `packages/contracts/src/contacts.test.ts`
   - `packages/database/src/contacts.ts`, `packages/database/src/contacts.test.ts`
   - `packages/api-core/src/contacts.ts`, `packages/api-core/src/testing/contacts.ts`, and `packages/api-core/src/cursor.ts` / `packages/api-core/src/cursor.test.ts` unless you reuse the keyset pagination
   - `apps/web/src/components/contacts.tsx`, `apps/web/src/lib/contacts.ts`, `apps/web/e2e/contacts.spec.ts`
<!-- end:example -->
<!-- if:claude-example -->
   - the Claude summary: `apps/api/src/ai/summary.ts`, `apps/api/src/ai/summary.test.ts`, `apps/api/src/test/fake-claude-api.ts`, `packages/contracts/src/ai.ts`, `apps/web/src/components/contacts-summary.tsx`, `apps/web/src/lib/ai.ts`, `apps/web/e2e/claude.spec.ts`, `apps/web/e2e/fake-claude.ts`
<!-- end:claude-example -->
<!-- if:example -->
2. Remove the lines that import or register them, marked with a comment naming the example, in: `packages/contracts/src/index.ts`, `packages/database/src/index.ts`, `packages/api-core/src/index.ts`, `packages/api-core/src/testing/index.ts`, `apps/api/src/features.ts`, `apps/api/src/app.test.ts` and `apps/web/src/features.tsx`.
<!-- end:example -->
<!-- if:claude-example -->
   With Claude, also the summary's lines in `apps/web/e2e/servers.ts`.
<!-- end:claude-example -->
<!-- if:example -->
3. Remove `EMAIL_TAKEN` from `packages/contracts/src/errors.ts` (use `CONFLICT` for your own 409s).
4. Delete `model Contact` from `packages/database/prisma/schema.prisma` and create a migration that drops the table: `pnpm db:migrate:dev --name remove_contacts`.
5. Delete the example's parts of the docs: its routes and steps in `README.md`, this section and the one above in `AGENTS.md`.
6. Run `pnpm check && pnpm test:e2e`. With no panels left, the home page shows "Your app starts here" again.
<!-- end:example -->
<!-- if:minimal -->
## Build your first feature

Goal: a task list (add a task, see all tasks). One feature touches every layer, in this order. Rename "task" to whatever your app needs; the steps stay the same.

**Shortcut:** `pnpm new:feature task` writes all the code below in one go (any name works: `pnpm new:feature blog-post`). Then run step 7. Read on to understand what each generated file does.

**1. Model** (`packages/database/prisma/schema.prisma`)

```prisma
model Task {
  id        String   @id @default(uuid(7)) @db.Uuid
  title     String   @db.VarChar(200)
  createdAt DateTime @default(now()) @map("created_at") @db.Timestamptz(3)

  @@map("tasks")
}
```

```bash
pnpm db:migrate:dev --name add_tasks   # writes prisma/migrations/<timestamp>_add_tasks and regenerates the client
```

Then one function per operation, exported from `packages/database/src/index.ts`:

```ts
// packages/database/src/tasks.ts
import type { Database } from "./client.js";
import type { Task } from "./generated/prisma/client.js";

export type { Task };

export function createTask(db: Database, data: { title: string }): Promise<Task> {
  return db.task.create({ data });
}

export function listTasks(db: Database): Promise<Task[]> {
  return db.task.findMany({ orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 100 });
}
```

```ts
// packages/database/src/index.ts (add)
export { createTask, listTasks, type Task } from "./tasks.js";
```

**2. Contract**: what the API accepts and returns, shared with the web app. Export it from `packages/contracts/src/index.ts` (`export * from "./tasks.ts";`).

```ts
// packages/contracts/src/tasks.ts
import { z } from "zod";

export const CreateTaskInput = z.object(
  { title: z.string().trim().min(1, { error: "Title is required" }).max(200, { error: "Title is too long" }) },
  { error: "Request body must be a JSON object with a title" },
);
export type CreateTaskInput = z.infer<typeof CreateTaskInput>;

export const Task = z.object({ id: z.uuid(), title: z.string(), createdAt: z.iso.datetime() });
export type Task = z.infer<typeof Task>;

export const TaskList = z.object({ tasks: z.array(Task) });
export type TaskList = z.infer<typeof TaskList>;
```

**3. Route**: framework-free, so it works the same in __API_FRAMEWORK__ or any other adapter.

```ts
// packages/api-core/src/tasks.ts
import { CreateTaskInput, toValidationError, type Task } from "@app/contracts";
import { createTask, listTasks, type Task as TaskRecord } from "@app/database";
import { parseJsonBody } from "./body.ts";
import { handleInvalidBody } from "./handlers.ts";
import type { Route } from "./routes.ts";

const toTask = (task: TaskRecord): Task => ({ id: task.id, title: task.title, createdAt: task.createdAt.toISOString() });

export const taskRoutes: Route[] = [
  {
    method: "GET",
    path: "/api/tasks",
    handle: async (db) => ({ status: 200, body: { tasks: (await listTasks(db)).map(toTask) } }),
  },
  {
    method: "POST",
    path: "/api/tasks",
    handle: async (db, request) => {
      const json = parseJsonBody(request.rawBody);
      if (!json.ok) return handleInvalidBody();
      const parsed = CreateTaskInput.safeParse(json.value);
      if (!parsed.success) return { status: 400, body: toValidationError(parsed.error) };
      return { status: 201, body: toTask(await createTask(db, parsed.data)) };
    },
  },
];
```

Export it from `packages/api-core/src/index.ts` (`export { taskRoutes } from "./tasks.ts";`) and register it, which mounts it in the API:

```ts
// apps/api/src/features.ts (add)
import { taskRoutes } from "@app/api-core";
featureRoutes.push(...taskRoutes);
```

Errors you don't handle (e.g. the database going down) become the standard 500 / 503 responses on their own. To show the routes at /api-docs, add a `docs` field to each one (`pnpm new:feature` writes it), e.g. on the POST route: `docs: { summary: "Create a task", tag: "Tasks", body: CreateTaskInput, responses: { 201: { description: "The new task", schema: Task } } }`.

**4. Tests** against the real __API_FRAMEWORK__ server and the `app_test` database:

```ts
// apps/api/src/tasks.test.ts
import { taskRoutes } from "@app/api-core";
import { createTestDatabase, resetDatabase } from "@app/database/testing";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startTestServer } from "./test/server.js";

describe("tasks API", () => {
  const db = createTestDatabase();
  let server: Awaited<ReturnType<typeof startTestServer>>;

  beforeAll(async () => {
    server = await startTestServer(db, { routes: taskRoutes });
  });
  beforeEach(() => resetDatabase(db));
  afterAll(async () => {
    await server.close();
    await db.$disconnect();
  });

  const post = (body: unknown) =>
    fetch(`${server.baseUrl}/api/tasks`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  it("creates a task and lists it", async () => {
    expect((await post({ title: "  Write docs " })).status).toBe(201);

    const list = (await (await fetch(`${server.baseUrl}/api/tasks`)).json()) as { tasks: { title: string }[] };
    expect(list.tasks.map((task) => task.title)).toEqual(["Write docs"]);
  });

  it("rejects an empty title with 400", async () => {
    const response = await post({ title: "" });

    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: { fields?: Record<string, string[]> } };
    expect(body.error.fields).toEqual({ title: ["Title is required"] });
  });
});
```

**5. Screen**: a panel that uses the contract to validate what the API returns.

```tsx
// apps/web/src/components/tasks.tsx
"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Task, TaskList } from "@app/contracts";
import { request } from "@/lib/api";

export function Tasks() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string>();

  // Load once. The request runs inside the effect and state is only set when it answers.
  useEffect(() => {
    let cancelled = false;
    async function load() {
      const result = await request("/api/tasks", TaskList, { cache: "no-store" });
      if (cancelled) return;
      if (result.ok) setTasks(result.data.tasks);
      else setError(result.error.message);
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  async function add(event: FormEvent) {
    event.preventDefault();
    const result = await request("/api/tasks", Task, { method: "POST", body: JSON.stringify({ title }) });
    if (!result.ok) return setError(result.error.fields?.title?.[0] ?? result.error.message);
    setTitle("");
    setError(undefined);
    setTasks((current) => [result.data, ...current]); // newest first, like the API
  }

  return (
    <section aria-labelledby="tasks-title" className="flex flex-col gap-4">
      <h2 id="tasks-title" className="text-lg font-semibold">
        Tasks
      </h2>
      <form onSubmit={add} className="flex gap-2">
        <label htmlFor="task-title" className="sr-only">
          Title
        </label>
        <input
          id="task-title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          className="flex-1 rounded-lg border border-lavender/30 bg-transparent px-3 py-2"
        />
        <button type="submit" className="rounded-lg bg-lavender px-4 py-2 font-medium text-plum">
          Add task
        </button>
      </form>
      {error && <p role="alert" className="text-danger">{error}</p>}
      <ul data-testid="task-list">
        {tasks.map((task) => (
          <li key={task.id}>{task.title}</li>
        ))}
      </ul>
    </section>
  );
}
```

```tsx
// apps/web/src/features.tsx (add)
import { Tasks } from "./components/tasks";
featurePanels.push(Tasks);
```

The home page now shows your panel instead of "Your app starts here".

**6. Browser test** with the real web app, API and database:

```ts
// apps/web/e2e/tasks.spec.ts
import { expect, test } from "@playwright/test";
import { resetTestDatabase } from "./db";

test.beforeEach(() => {
  resetTestDatabase();
});

test("adds a task that is still there after reloading", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Title").fill("Write docs");
  await page.getByRole("button", { name: "Add task" }).click();

  await expect(page.getByTestId("task-list")).toContainText("Write docs");
  await page.reload();
  await expect(page.getByTestId("task-list")).toContainText("Write docs");
});
```

**7. Verify**

```bash
pnpm db:migrate && pnpm check && pnpm test:e2e
```

Commit the schema, the migration folder and the code together. Next steps that fit the same pattern: editing and deleting (`PATCH` / `DELETE` routes with a `:id` param, available as `request.params.id`), pagination (`request.query`), and unique values (catch Prisma `P2002` and answer 409 `CONFLICT`).
<!-- end:minimal -->
