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
| `packages/database` | Prisma schema, migrations, client and one function per operation (`createContact`, `updateContact`, `deleteContact`, `listContacts` with keyset pagination and search) | Prisma |
| `packages/api-core` | Framework-free handlers that return `{ status, body }`, config loading, JSON body parsing, and the HTTP contract test suite | contracts, database |
| `apps/api` | __API_FRAMEWORK__ adapter: maps routes to api-core handlers and handlers' results to responses. No business logic. | api-core, database |
| `apps/web` | Next.js App Router UI. `apps/web/src/app/api/[...path]/route.ts` forwards `/api/*` to the API using `API_INTERNAL_URL` (server-side) | contracts |

Key rules:

- **Contracts are the single source of truth.** The API validates input with them; the web app validates API responses with them. Change the schema first, then let TypeScript point at every place to update.
- **Behavior lives in `api-core`, not in `apps/api`.** The adapter stays thin, so status codes and bodies don't depend on the framework.
- **Errors have one shape:** `{ "error": { "code", "message", "fields"? } }` with codes from `ApiErrorCode` in contracts.
- **The browser only talks to Next.js** (same origin). Server-only settings (database URL, API URL, any secret) never go in `NEXT_PUBLIC_*` variables.
- **Self-contained features plug in through two registries:** routes in `apps/api/src/features.ts` (a framework-free `Route` from `packages/api-core/src/routes.ts`, mounted by both adapters, streaming supported) and panels in `apps/web/src/features.tsx`. E2E-only API settings go in `apps/web/e2e/servers.ts`.
- **Protection is framework-free too:** `createRequestGuard` in `packages/api-core/src/guard.ts` applies the rate limit and the optional internal token before any route (`/api/health` is always open); both adapters call it first. The optional password for the whole app is `apps/web/src/proxy.ts`. Production images and settings: `Dockerfile`, `compose.prod.yaml`, [docs/deploy.md](docs/deploy.md).
- **The database enforces invariants** (unique email). Code translates constraint errors (Prisma `P2002` → `DuplicateEmailError` → HTTP 409) instead of checking first.

## Conventions

- TypeScript strict, ES modules, Node 24. Exact dependency versions (`savePrefix: ''`); add packages with `pnpm --filter <package> add <name>`.
- Workspace packages export their TypeScript source under the `development` condition, so `pnpm dev` and tests need no build step. Production builds use the compiled `dist/`.
- Imports: inside `packages/*` relative imports use `.ts` extensions; in `apps/api` they use `.js` (both are standard NodeNext; follow the file you are editing).
- Tests sit next to the code (`*.test.ts`). Integration tests use the real `app_test` database, never mocks of Prisma.
- Environment variables are read from the root `.env`; document every new one in `.env.example` and in the README.
- Keep functions small and named after what they do; comments explain *why*, not *what*.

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

**3. Route** (`packages/api-core/src/handlers.ts`)

`handleCreateContact` and `handleUpdateContact` already pass the validated data to `createContact` / `updateContact`, so only the response mapping changes: add `phone: contact.phone` to `toContactResponse`. To make the search find phones too, add a `phone` condition in `searchFilter` (`packages/database/src/contacts.ts`). Then add tests to the shared HTTP suite in `packages/api-core/src/testing/index.ts` (e.g. "stores and returns the phone", "rejects a 31-character phone with 400"). The suite runs against the real __API_FRAMEWORK__ server in `apps/api/src/app.test.ts`, so no adapter change is needed.

**4. Screen** (`apps/web/src/components/contacts.tsx`)

Add a `phone` state and input to `ContactForm` and `EditContactForm` (send it in `createContact` / `updateContact`), add `"phone"` to `FieldErrors` and `fieldErrorsOf` so API validation errors show under the field, and render `contact.phone` in `ContactItem` when present. Extend `apps/web/e2e/contacts.spec.ts` with the new field.

**5. Verify**

```bash
pnpm db:migrate && pnpm check && pnpm test:e2e
```

Commit the schema, the migration folder and the code together.
