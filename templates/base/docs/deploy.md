# Deploying __PROJECT_NAME__

How to run the app outside your machine. Read it once before the first deployment.

## What runs in production

```text
internet ──HTTPS──► reverse proxy ──► web (Next.js, port 3000) ──► api (__API_FRAMEWORK__, port 4000) ──► PostgreSQL
                    (Caddy, nginx,     │                            │
                     your platform)    └── password (optional)     └── rate limit, internal token (optional)
```

Only the web app is public. The API and the database stay on a private network: the browser only ever talks to Next.js, which forwards `/api/*` to the API.

The `Dockerfile` builds three images from the same source:

| Target | What it does | Command |
| --- | --- | --- |
| `api` | Runs the API bundled into one file with its production dependencies (no `node_modules`), as the unprivileged `node` user | `node server.mjs` |
| `web` | Runs the Next.js [standalone](https://nextjs.org/docs/app/api-reference/config/next-config-js/output) server, as `node` | `node apps/web/server.js` |
| `migrate` | Applies pending Prisma migrations, then exits | `pnpm db:migrate` |

Both servers have a Docker `HEALTHCHECK` on `/api/health`.

## Try it locally

```bash
pnpm prod:up      # builds the images, starts postgres → migrate → api → web, waits until healthy
# open http://localhost:3000 (set WEB_PORT in .env to use another port)
pnpm prod:down    # stops it; the database volume is kept (`docker compose -f compose.prod.yaml down --volumes` deletes it)
```

It uses `compose.prod.yaml` with its own project name, so it never touches the development database from `pnpm db:up`. Values come from `.env`. The connection string is built from `POSTGRES_USER`, `POSTGRES_PASSWORD` and `POSTGRES_DB`, so use a password without URL special characters (`@ : / ? #`), e.g. `openssl rand -hex 24`.

## Deploying to a server or platform

Any host that runs containers works: a VPS with Docker Compose, or a platform such as Fly.io, Render, Railway, Google Cloud Run or AWS ECS. The steps are the same:

1. **Database.** Create a PostgreSQL 18 database (managed is easiest: backups and updates are done for you). Note its connection string.
2. **Build and push the images**, e.g. in CI:

   ```bash
   docker build --target api     -t registry.example.com/__PROJECT_NAME__-api:1.0.0 .
   docker build --target web     -t registry.example.com/__PROJECT_NAME__-web:1.0.0 .
   docker build --target migrate -t registry.example.com/__PROJECT_NAME__-migrate:1.0.0 .
   ```

3. **Run migrations on every deploy, before the new API starts**: run the `migrate` image once with `DATABASE_URL` (a "release command" or "pre-deploy job" on most platforms). Migrations must stay compatible with the API version still running until the new one replaces it: add columns first, remove them in a later release.
4. **Start the API** on a private network with the variables below. Don't give it a public URL.
5. **Start the web app** with `API_INTERNAL_URL` pointing at the API's private address, behind HTTPS.
6. **Check** `https://your-domain/api/health`: `{"status":"ok","database":"up"}`.

On a single VPS, `compose.prod.yaml` already does steps 1–5; put a reverse proxy in front of port 3000 for HTTPS. With [Caddy](https://caddyserver.com) that is one line in its `Caddyfile` (`your-domain.com { reverse_proxy 127.0.0.1:3000 }`) and it gets the certificate for you.

## Environment variables

Set them in the platform's secret settings, never in the image (`.env` is excluded from the build by `.dockerignore`).

| Variable | Service | Production value |
| --- | --- | --- |
| `DATABASE_URL` | api, migrate | Connection string of the production database |
| `API_HOST` / `API_PORT` | api | `0.0.0.0` / `4000` (set by the image) |
| `API_INTERNAL_URL` | web | Private URL of the API, e.g. `http://api:4000` |
| `API_INTERNAL_TOKEN` | api **and** web | Same random value in both, 32+ characters (`openssl rand -hex 32`) |
| `RATE_LIMIT_PER_MINUTE` | api | Requests per minute per client (default `120`, `0` = off) |
| `AUTH_USERNAME` / `AUTH_PASSWORD` | web | Set both to require a password for the whole app |
| `PORT` | web | `3000` (set by the image) |

Optional features add their own (for example the Claude integration needs `ANTHROPIC_API_KEY` and `ANTHROPIC_MODEL` on the **api** service only). The web app reads its settings at request time, so the same image works in every environment.

## Logs

The API writes one JSON line per request to standard output (pino, the same format for Fastify and Express). Each line has the request id (`reqId`), method, URL, client address, status code and response time. Errors are logged with their stack trace. Headers and bodies are never logged, so tokens and passwords stay out of the logs. Most platforms collect standard output for you; locally, `docker compose -f compose.prod.yaml logs api` shows it.

Every API response carries an `x-request-id` header, and the web app passes it on to the browser. When someone reports a problem, ask for that id (it's in the browser's network tab) and search the API logs for it.
If a load balancer in front already sets `x-request-id`, that value is kept, so its logs and yours share one id. Only letters, digits and `_ . : -` are accepted (at most 128 characters); anything else gets a new id.

## Protection

This project protects the app as a whole; it does not have user accounts. What each layer does:

- **Password (`AUTH_USERNAME` / `AUTH_PASSWORD`).** `apps/web/src/proxy.ts` asks the browser for a user and password (HTTP Basic auth) on every page and `/api/*` call, except `/api/health` and static files. Good for a private or internal tool. It only protects anything over **HTTPS**: without it the password travels readable. For real users with sign-up and roles, add an auth library (e.g. Auth.js or Better Auth) and check the session in the API.
- **Internal token (`API_INTERNAL_TOKEN`).** The API rejects any request without it (401), so even if the API is reachable by mistake, only the web app can use it. The web app adds it when forwarding `/api/*`. Keep the API private anyway.
- **Security headers.** `apps/web/next.config.ts` sends a Content Security Policy and related headers on every response:
  - Pages only load scripts, styles, fonts and images from the app itself, and other sites can't put the app in a frame (clickjacking).
  - Browsers never guess content types.
  - Other sites see only your origin in the `Referer` header.
  - The `X-Powered-By` header is off.

  If you add an external service (analytics, a CDN, images from another host), add its origin to the matching directive, or the browser blocks it.
  The policy allows inline scripts, which Next.js needs to start the page. For a stricter policy, generate a nonce per request in `apps/web/src/proxy.ts` and use `'nonce-…' 'strict-dynamic'` (Next.js docs: "Content Security Policy"). The trade-off is that every page is then rendered on each request.
  Add `Strict-Transport-Security` (HSTS) at your HTTPS proxy or platform once HTTPS works on every subdomain you use.
- **Rate limit (`RATE_LIMIT_PER_MINUTE`).** Per client, in a fixed one-minute window; beyond it the API answers 429 with a `retry-after` header. Routes that cost money (like a Claude call) add their own stricter limit.

Limits of the rate limit, to know before you scale:

- **It is in memory, per API process.** With two API instances each allows the full limit, and a restart resets the counts. For several instances, move the counters to a shared store such as Redis (replace `RateLimiter` in `packages/api-core/src/rate-limit.ts`), or use your platform's or proxy's rate limiting.
- **The client is identified by the last address in `X-Forwarded-For`.** Next.js keeps that header when the request already has it, and otherwise fills it with the connection's address. Behind a reverse proxy that sets it (Caddy and most platforms do), that is the visitor's address. Behind one that doesn't, it is the proxy's, and all visitors share one limit. Make sure only the proxy can reach the web app, and **never expose the API directly**: in both cases a client could otherwise send any `X-Forwarded-For` value and get a fresh limit each time.

## Scanning the images

[Trivy](https://trivy.dev) lists known vulnerabilities in an image's operating system packages and Node.js dependencies. Run it after `pnpm prod:up` (it reads the local images through the Docker socket):

```bash
docker run --rm -v /var/run/docker.sock:/var/run/docker.sock aquasec/trivy:0.77.0   image --severity HIGH,CRITICAL --ignore-unfixed __PROJECT_NAME__-prod-api
```

Do the same for `__PROJECT_NAME__-prod-web`. `--ignore-unfixed` hides problems that have no fixed version yet. The api and web images already install Alpine's security fixes and leave out npm, corepack and yarn, so rebuilding them (`docker compose -f compose.prod.yaml build --pull --no-cache`) picks up new fixes. For the rest, update the dependency or the Node.js image tag in the `Dockerfile` (and `.nvmrc`). The `migrate` image contains the development tools, runs once and is never exposed, so it matters less.

## Checklist

- [ ] Only the web app is public, behind HTTPS; the API and database are private.
- [ ] HSTS enabled at the HTTPS proxy or platform; any external origin the app loads from is added to the CSP in `next.config.ts`.
- [ ] Strong, unique `POSTGRES_PASSWORD` / database credentials, and backups enabled.
- [ ] `API_INTERNAL_TOKEN` set to the same value on api and web.
- [ ] `AUTH_USERNAME` / `AUTH_PASSWORD` set, unless the app is meant to be public.
- [ ] The API reference (`/api-docs`, `/api/openapi.json`) is fine to show: it lists every route, and only the password above hides it. To remove it, delete `apps/web/src/app/api-docs/` and `openApiRoute(routes)` in `apps/api/src/app.ts`.
- [ ] Migrations run before each new API version.
- [ ] Health checks configured on `/api/health`.
- [ ] Images scanned (see "Scanning the images") and rebuilt when the Node.js image or a dependency gets a security fix.
- [ ] Secrets in the platform's secret store, not in the image or the repository.
