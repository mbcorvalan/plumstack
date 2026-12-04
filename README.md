<p align="center">
  <img src="https://raw.githubusercontent.com/mbcorvalan/plumstack/main/docs/assets/banner.png" alt="plumstack: a tested, deployable full-stack TypeScript app in one command" width="100%">
</p>

<p align="center">
  <b>One command gives you a working full-stack TypeScript app to build your product on:</b><br>
  Next.js, a Fastify or Express API and PostgreSQL, already wired together, tested and ready to deploy.
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#what-you-get">What you get</a> ·
  <a href="#options">Options</a> ·
  <a href="#claude-integration-optional">Claude</a> ·
  <a href="#contributing">Contributing</a>
</p>

## Quick start

You need **Node.js 24**, **pnpm 10** and **Docker** (for PostgreSQL). No Docker? Any PostgreSQL server works (the generated README explains how), or open the project in GitHub Codespaces.

```bash
pnpm create plumstack my-app
```

The CLI asks for the API framework, the optional Claude integration and whether to include the example feature. Then:

```bash
cd my-app
cp .env.example .env              # PowerShell: Copy-Item .env.example .env
pnpm install --frozen-lockfile
pnpm db:up                        # PostgreSQL in Docker
pnpm db:migrate
pnpm dev                          # http://localhost:3000
```

To skip the questions and the setup: `pnpm create plumstack my-app --yes --install --git`.

<p align="center">
  <img src="https://raw.githubusercontent.com/mbcorvalan/plumstack/main/docs/assets/demo.png" alt="The generated app: a status row showing the API and PostgreSQL connected, a form to add contacts, a list of three test contacts with edit and delete buttons, and a Summary by Claude panel" width="760">
</p>

## What you get

A pnpm monorepo that passes its own checks from the first command, so you start from code that works instead of wiring it up yourself.

| Area | What's included |
| --- | --- |
| **Web** | Next.js (App Router) and React; `/api/*` goes through a proxy to the API, so the browser only ever talks to the web app |
| **API** | Fastify or Express on top of a shared, framework-agnostic core (`packages/api-core`): handlers, validation, a consistent error format, rate limiting |
| **Database** | PostgreSQL in Docker Compose, Prisma schema and migrations, a separate test database |
| **Contracts** | Zod schemas in `packages/contracts`, shared by the web app and the API, so the types and the validation match on both sides |
| **API reference** | An OpenAPI 3.1 document (`/api/openapi.json`) built from those contracts, and an `/api-docs` page that shows every route |
| **Tests** | Vitest unit and integration tests against a real database, and Playwright end-to-end tests in a browser |
| **Quality** | `pnpm check` runs typecheck, lint, tests and the production build |
| **Dev Container** | `.devcontainer/` for VS Code and GitHub Codespaces: Node.js, pnpm, Docker and the database ready, with nothing to install locally |
| **CI** | A GitHub Actions workflow that runs the checks and the E2E tests against PostgreSQL on every push and pull request, with no secrets to set up |
| **Production** | A multi-stage `Dockerfile` (api, web, migrate; the API ships as one bundled file, without `node_modules`), `compose.prod.yaml` and a deploy guide; optional app password and an internal token between web and API |
| **Docs for you and your AI assistant** | `README.md`, plus `AGENTS.md` / `CLAUDE.md` with the architecture, the conventions and step-by-step guides to add a feature |

### Learn from the example, or start empty

By default the project includes **contacts**, a complete example feature: create, edit, delete, search and pagination. It covers the database, the API, the UI and the tests. Read it to learn the patterns, then replace it with your own feature. `AGENTS.md` lists exactly which files to remove.

Prefer a clean slate? Use `--minimal`. You get the same base with an empty home page, and `AGENTS.md` walks you through building your first feature end to end.

### Add features in one command

Inside any generated project:

```bash
pnpm new:feature task                  # or blog-post, invoice, … (--plural for irregular words)
pnpm db:migrate:dev --name add_tasks
```

It writes the Prisma model, the Zod contract, the API routes, the API tests, a panel on the home page and a Playwright test, and registers each one. It's a working list feature that passes `pnpm check` and the E2E tests from the start, ready for you to shape. It never overwrites anything: if a file would clash, nothing is written.

## Options

```text
pnpm create plumstack [project-name] [options]

  --stack <fastify|express>   API framework
  --claude / --no-claude      Include the optional Claude integration
  --minimal                   Start without the contacts example (an empty app to build on)
  -y, --yes                   Use defaults for anything not given (my-app, fastify, no Claude, with the example)
  --install                   Create .env and run "pnpm install --frozen-lockfile"
  --git                       Create a git repository with a first commit
  -h, --help                  Show this help
  -v, --version               Show the version
```

Anything you don't pass as a flag, the CLI asks for. It never overwrites an existing folder.

### Stacks

| | Fastify | Express |
| --- | --- | --- |
| Web | Next.js | Next.js |
| Database | PostgreSQL + Prisma | PostgreSQL + Prisma |
| Shared core, contracts and tests | ✓ | ✓ |
| Claude integration | optional | optional |

Both stacks share the same core (`packages/api-core`) and pass the same API test suite, so they behave the same. Only the HTTP adapter differs.

## Claude integration (optional)

With `--claude`, the API gets a server-side Claude client built on the official Anthropic SDK:

- **A client you can reuse.** `askClaude()` and `streamClaude()`, with timeouts and clear errors.
- **A connection check.** `pnpm ai:check` sends one small request to confirm your key and model work.
- **A worked example.** With the contacts example, "Summary by Claude" streams an overview of your contacts to the page.
- **A guide.** `docs/claude.md` shows how to grow the client into a workflow or an agent.

Safe by default:

- **Your key, your account.** Your app reads `ANTHROPIC_API_KEY` from your own `.env`. Plumstack never sees it, and the generated `.gitignore` keeps it out of git.
- **Server only.** The key never reaches the browser.
- **Tests never call Claude.** They use fakes, so they need no key and cost nothing.
- **Usage is limited.** Each Claude call spends from your account, so the example route has its own rate limit. The deploy guide covers protecting the whole app.

## Contributing

Issues and pull requests are welcome. To work on the generator itself:

```bash
git clone https://github.com/mbcorvalan/plumstack.git
cd plumstack
pnpm install
pnpm typecheck && pnpm test   # generator tests: templates, CLI, snapshots of every variant
pnpm verify                   # generate every variant, install, check and run the E2E tests (needs Docker)
```

To try the CLI from source, run it from the folder where you want the project (Node 24 runs the TypeScript directly):

```bash
cd ..
node plumstack/src/cli.ts my-app
```

The `templates/` folder holds what gets generated:

- `base/` is shared by every project.
- `api-fastify/` and `api-express/` add the chosen API.
- `example/` adds the contacts feature.
- `claude/` and `claude-example/` add the Claude integration.

[CONTRIBUTING.md](CONTRIBUTING.md) explains how the templates are combined, how to change their dependencies, how Dependabot updates are handled and how releases are published.

## License

[MIT](LICENSE)
