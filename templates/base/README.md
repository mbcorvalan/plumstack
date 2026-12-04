# __PROJECT_NAME__

A full-stack starter: **Next.js** web app, **__API_FRAMEWORK__** API and **PostgreSQL**, in a pnpm monorepo, with tests, CI, Docker and a deploy guide.
<!-- if:example -->
It comes with a complete example feature (contacts) to learn the patterns from; replace it with your own.
<!-- end:example -->
<!-- if:minimal -->
Everything is wired and tested; the app is empty, ready for your first feature.
<!-- end:minimal -->
Generated with [create-plumstack](https://www.npmjs.com/package/create-plumstack).

- [Requirements](#requirements)
- [Quick start](#quick-start)
- [Without Docker](#without-docker)
- [Dev Container and Codespaces](#dev-container-and-codespaces)
- [Try it](#try-it)
- [Commands](#commands)
- [Environment variables](#environment-variables)
- [Project structure](#project-structure)
- [Continuous integration](#continuous-integration)
- [Extending the project](#extending-the-project)
- [Troubleshooting](#troubleshooting)

## Requirements

| Tool | Version | Check |
| --- | --- | --- |
| Node.js | 24 (see `.nvmrc`) | `node --version` |
| pnpm | 10 (pinned in `package.json`, enable with `corepack enable pnpm`) | `pnpm --version` |
| Docker | Docker Desktop or Docker Engine with Compose v2, for PostgreSQL. No Docker? See [Without Docker](#without-docker) | `docker compose version` |

## Quick start

```bash
cp .env.example .env               # PowerShell: Copy-Item .env.example .env
pnpm install --frozen-lockfile
pnpm db:up                         # start PostgreSQL and wait until it's healthy
pnpm db:migrate                    # apply the migrations
pnpm dev                           # web on http://localhost:3000, API on http://127.0.0.1:4000
```

## Without Docker

Docker only runs PostgreSQL here (and the production images in `pnpm prod:up`). If you can't or don't want to install it, use any PostgreSQL server instead: one installed on your computer ([postgresql.org/download](https://www.postgresql.org/download/); the project is tested with version 18), or a hosted one. Or skip local setup altogether with [GitHub Codespaces](#dev-container-and-codespaces).

1. As an administrator of that server (e.g. `psql -U postgres`), create the user and the two databases, one for development and one for the tests:

   ```sql
   CREATE ROLE app LOGIN CREATEDB PASSWORD 'app';
   CREATE DATABASE app OWNER app;
   CREATE DATABASE app_test OWNER app;
   ```

   `CREATEDB` is needed by `pnpm db:migrate:dev`: Prisma creates a temporary "shadow" database to compare migrations. Use a stronger password outside your own computer.
2. These values match `.env.example`. If yours differ (another password, port or host), change `DATABASE_URL` and `TEST_DATABASE_URL` in `.env`.
3. Follow the [Quick start](#quick-start) without `pnpm db:up`: `pnpm db:migrate`, then `pnpm dev`. Everything else works the same, including `pnpm test` and `pnpm test:e2e`.

## Dev Container and Codespaces

Prefer not to install anything? `.devcontainer/` describes a ready-made environment with Node.js 24, pnpm and Docker:

- **GitHub Codespaces:** on the repository page, **Code → Codespaces → Create codespace**. Everything runs in the cloud, in the browser.
- **VS Code:** with Docker running and the Dev Containers extension installed, run **Dev Containers: Reopen in Container**.

When the container is created, `.devcontainer/setup.sh` creates `.env`, installs the dependencies, starts PostgreSQL, applies the migrations and installs the browser for the E2E tests. Then run `pnpm dev` and open the forwarded port 3000. Every command in this README works the same inside it.

## Try it

1. Open http://localhost:3000. The status row shows **API** and **PostgreSQL** as Connected or Offline.
<!-- if:minimal -->
2. Below it, **Your app starts here** lists the four places a feature touches. [AGENTS.md](AGENTS.md) builds one step by step.

From a terminal (the web app forwards `/api/*` to the API):

```bash
curl http://localhost:3000/api/health
```
<!-- end:minimal -->
<!-- if:example -->
2. Add a contact. It appears at the top of the list and is still there after a reload.
3. Add the same email again: the form shows "A contact with this email already exists" (HTTP 409).
4. **Edit** a contact in place, or **Delete** it (you're asked to confirm).
5. Type in the search box to filter by name or email. With more than 20 contacts, **Load more** shows the next page.

The same thing from a terminal (the web app forwards `/api/*` to the API):

```bash
curl http://localhost:3000/api/health
curl -X POST http://localhost:3000/api/contacts -H "content-type: application/json" \
  -d '{"name":"Ada Lovelace","email":"ada@example.com"}'
curl "http://localhost:3000/api/contacts?q=ada&limit=10"
curl -X PATCH http://localhost:3000/api/contacts/<id> -H "content-type: application/json" -d '{"name":"Ada King"}'
curl -X DELETE http://localhost:3000/api/contacts/<id>
```
<!-- end:example -->

| Route | Result |
| --- | --- |
| `GET /api/health` | 200 when the API can query PostgreSQL, 503 when the database is down |
<!-- if:example -->
| `GET /api/contacts?limit=&cursor=&q=` | 200 with `{ "contacts": [...], "nextCursor", "total" }`, newest first. `limit` 1–100 (default 20); pass `nextCursor` as `cursor` for the next page (`null` on the last one); `q` searches name and email. 400 for an invalid `limit` or `cursor` |
| `POST /api/contacts` | 201 with the contact, 400 for invalid input, 409 if the email exists |
| `PATCH /api/contacts/:id` | 200 with the updated contact (send `name` and/or `email`), 400 for invalid input, 404 for an unknown id, 409 if the email belongs to another contact |
| `DELETE /api/contacts/:id` | 204 with no body, 404 for an unknown id |
<!-- end:example -->

Any route except `/api/health` can also answer 429 (too many requests, with a `retry-after` header) and, when `API_INTERNAL_TOKEN` is set, 401 to requests that don't come through the web app. Errors always have the shape `{ "error": { "code", "message", "fields"? } }`.

### API reference

Open http://localhost:3000/api-docs for every route with its parameters, body and responses. The page reads `GET /api/openapi.json`, an [OpenAPI 3.1](https://spec.openapis.org/oas/v3.1.0) document the API builds from the same Zod contracts it validates with, so it can't fall out of date. Import that URL into Postman, Insomnia or Bruno, or generate a client from it. To document a new route, give it a `docs` field (see `packages/api-core/src/openapi.ts`); `pnpm new:feature` does it for you.

## Commands

Run them from the project root.

| Command | What it does |
| --- | --- |
| `pnpm dev` | Web and API in watch mode |
| `pnpm build` / `pnpm start` | Production build, then run it |
| `pnpm typecheck` | TypeScript in every package |
| `pnpm lint` | ESLint (web app) |
| `pnpm test` | Unit and integration tests (Vitest, uses the `app_test` database) |
| `pnpm test:e2e` | Browser tests (Playwright, on ports 3200/4200 against `app_test`) |
| `pnpm check` | typecheck + lint + test + build: run it before every commit |
| `pnpm db:up` / `pnpm db:down` | Start / stop PostgreSQL (data is kept in a Docker volume) |
| `pnpm db:logs` | Follow the PostgreSQL logs |
| `pnpm db:migrate` | Apply pending migrations |
| `pnpm db:migrate:dev` | Create a migration after editing `schema.prisma` |
| `pnpm db:studio` | Browse the data in Prisma Studio |
| `pnpm new:feature <name>` | Generate a feature in every layer (model, contract, routes, panel, tests), e.g. `pnpm new:feature task`; then `pnpm db:migrate:dev --name add_tasks` |
| `pnpm prod:up` / `pnpm prod:down` | Build the Docker images and run database, migrations, API and web like in production (web on http://localhost:3000) / stop them |

Before the first `pnpm test:e2e`, install the browser once: `pnpm --filter @app/web exec playwright install chromium`.

## Environment variables

All of them live in `.env` at the project root (ignored by Git). The API, Next.js and Prisma load it explicitly, so commands work from any folder.

| Variable | Default | Used by |
| --- | --- | --- |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | `app` | Docker Compose (local database only) |
| `POSTGRES_PORT` | `5432` | Port published on `127.0.0.1` |
| `DATABASE_URL` | `postgresql://app:app@localhost:5432/app` | API and Prisma |
| `TEST_DATABASE_URL` | `.../app_test` | Tests (never your dev data) |
| `API_HOST` / `API_PORT` | `127.0.0.1` / `4000` | API server |
| `API_INTERNAL_URL` | `http://127.0.0.1:4000` | Next.js server, to forward `/api/*` (never sent to the browser) |
| `RATE_LIMIT_PER_MINUTE` | `120` | API: requests per minute per client, `0` = off |
| `API_INTERNAL_TOKEN` | empty | API and Next.js: shared secret (32+ characters) so the API only answers the web app |
| `AUTH_USERNAME` / `AUTH_PASSWORD` | empty | Next.js: when both are set, the whole app asks for this user and password (HTTP Basic auth) |
| `WEB_PORT` | `3000` | `pnpm prod:up` only: port of the web app on `127.0.0.1` |

If you change `POSTGRES_PORT` or the credentials, update `DATABASE_URL` and `TEST_DATABASE_URL` to match.

## Project structure

```text
apps/
  web/            Next.js: home page, feature panels (src/features.tsx) and the /api/* proxy to the API
  api/            __API_FRAMEWORK__: thin adapter that mounts the routes in src/features.ts
packages/
  api-core/       Route handlers, body parsing, config, protection and the shared HTTP test suite
  contracts/      Zod schemas and types shared by the web app and the API
  database/       Prisma schema, migrations and data operations
.devcontainer/    Dev Container / Codespaces environment
.github/          CI: checks and E2E on every push and pull request (GitHub Actions)
scripts/          new-feature.ts (pnpm new:feature)
docker/           PostgreSQL init script (creates the app_test database)
docs/deploy.md    How to run it in production
compose.yaml      Local PostgreSQL
compose.prod.yaml Production-like stack (pnpm prod:up)
Dockerfile        Images for the API, the web app and migrations
```

Request path: browser → Next.js (`/api/*`, same origin) → API → `@app/api-core` (validation with Zod) → `@app/database` (Prisma) → PostgreSQL.

## Continuous integration

`.github/workflows/ci.yml` runs on GitHub Actions for every push to `main` (or `master`) and every pull request:

1. Starts PostgreSQL with `pnpm db:up`, using the example values from `.env.example`.
2. Installs dependencies and applies the migrations.
3. Runs `pnpm check` (typecheck, lint, tests, build) and `pnpm test:e2e`.

It needs no secrets. If an E2E test fails, the run page has a `playwright-traces` artifact: download it and open it with `pnpm --filter @app/web exec playwright show-trace <file.zip>`. On a private repository, Actions minutes count against your plan.

### Keeping dependencies up to date

`.github/dependabot.yml` asks GitHub's Dependabot for weekly pull requests: minor and patch npm updates grouped in one, each major update on its own, plus the GitHub Actions and the PostgreSQL image. New releases wait 7 days before they are proposed, so a broken or compromised version is usually caught first. CI tests every pull request: merge when it's green. A major update may need code changes; its release notes are linked in the pull request.

Dependabot runs once the repository is on GitHub (Settings → Code security turns on its security alerts too). The Node.js version is not updated for you: when you move to a new one, change `.nvmrc`, `engines` in `package.json`, `NODE_IMAGE` in the `Dockerfile` and the image in `.devcontainer/devcontainer.json` together.

## Deploying

`pnpm prod:up` runs the whole app in containers on your machine. [docs/deploy.md](docs/deploy.md) covers a real deployment: images, environment variables, migrations, health checks, HTTPS and protection (password, internal token, rate limit).

## Extending the project

The fastest start for a new feature is `pnpm new:feature <name>`. It generates a working list feature (database, API, screen and tests) that you then shape.

<!-- if:example -->
[AGENTS.md](AGENTS.md) explains the architecture and conventions, walks through a complete change on the example (migration → contract → route → screen), and lists what to delete when you replace the example with your own feature. It is written for people and for coding assistants alike.
<!-- end:example -->
<!-- if:minimal -->
[AGENTS.md](AGENTS.md) explains the architecture and conventions and builds a first feature step by step: model → contract → route → screen → tests. It is written for people and for coding assistants alike.
<!-- end:minimal -->

## Troubleshooting

**The API says the database is unavailable (503), or `db:migrate` can't connect.**
PostgreSQL may still be starting. `pnpm db:up` waits for the health check; if you started it another way, run `docker compose ps` and wait for `healthy`. Check `pnpm db:logs` for errors. Make sure Docker Desktop is running.

**Port already in use (`EADDRINUSE`, or Docker can't bind 5432).**
Another process uses the port. Find it (`netstat -ano | findstr :5432` on Windows, `lsof -i :5432` on macOS/Linux) and stop it, or pick other ports in `.env`: `POSTGRES_PORT` (then update both database URLs), `API_PORT` (then update `API_INTERNAL_URL`). For the web app, run `pnpm --filter @app/web dev --port 3001`.

**`relation "…" does not exist` or Prisma reports pending migrations.**
Run `pnpm db:migrate`. Tests apply migrations to `app_test` on their own.

**The page loads but the status row shows API: Offline.**
The API isn't running or `API_INTERNAL_URL` points to the wrong port. `pnpm dev` starts both; check its output for API errors.

**`docker compose down --volumes` deleted my data.**
`--volumes` removes the database volume. Use `pnpm db:down` to stop without deleting data.
