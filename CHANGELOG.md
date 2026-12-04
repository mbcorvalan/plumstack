# Changelog

All notable changes to `create-plumstack`. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

Projects that were already generated don't change when Plumstack does: each entry says what new projects get.

## [0.2.1] - 2026-12-04

### Added

- The CLI warns when Docker isn't installed and points to the alternatives.
- The generated README has a "Without Docker" section: how to use a PostgreSQL server you already have (the user, its `CREATEDB` permission and both databases).

## [0.2.0] - 2026-12-04

### Added

- Generated projects include `.github/dependabot.yml`: weekly pull requests for npm dependencies (minor and patch grouped), GitHub Actions and the PostgreSQL image, each waiting 7 days after a release. The README explains how to handle them.

## [0.1.0] - 2026-12-03

First public release.

### Added

- `pnpm create plumstack <name>` generates a pnpm monorepo: a Next.js web app, a Fastify or Express API (`--stack`), PostgreSQL in Docker with Prisma, and Zod contracts shared by both sides.
- A contacts example (create, edit, delete, search, pagination) to learn from, or an empty app with `--minimal`.
- An optional Claude integration (`--claude`): a streamed summary of the contacts and `pnpm ai:check`.
- `pnpm new:feature <name>` in every generated project: model, contract, routes, panel and tests in one command.
- An API reference: `GET /api/openapi.json` (OpenAPI 3.1, built from the Zod contracts) and an `/api-docs` page.
- Tests at every layer: Vitest against a real database, a shared HTTP contract suite for both APIs, and Playwright end-to-end tests.
- A GitHub Actions workflow, a Dev Container for VS Code and GitHub Codespaces, and `AGENTS.md` / `CLAUDE.md` for coding assistants.
- Production setup: a multi-stage Dockerfile (the API bundled into one file), `compose.prod.yaml`, security headers, request ids in logs, rate limiting, an optional app password and internal API token, and a deploy guide.

[0.2.1]: https://github.com/mbcorvalan/plumstack/releases/tag/v0.2.1
[0.2.0]: https://github.com/mbcorvalan/plumstack/releases/tag/v0.2.0
[0.1.0]: https://github.com/mbcorvalan/plumstack/releases/tag/v0.1.0
