# Production images for the API, the web app and database migrations.
# One Dockerfile, three targets:
#   docker build --target api     -t __PROJECT_NAME__-api .
#   docker build --target web     -t __PROJECT_NAME__-web .
#   docker build --target migrate -t __PROJECT_NAME__-migrate .
# `pnpm prod:up` builds and starts all of them with compose.prod.yaml. See docs/deploy.md.

# Exact tag, so every build uses the same Node.js (keep it in sync with .nvmrc).
ARG NODE_IMAGE=node:24.22.1-alpine

# --- base: Node.js + pnpm (the version in package.json "packageManager", via Corepack) ---
FROM ${NODE_IMAGE} AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /app

# --- build: install everything and compile every package ---
FROM base AS build
# Download dependencies using only the lockfile, so this layer stays cached until it changes.
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
RUN pnpm fetch
COPY . .
RUN pnpm install --offline --frozen-lockfile
# Next.js builds a self-contained server (see apps/web/next.config.ts).
RUN NEXT_OUTPUT=standalone pnpm build

# --- migrate: applies pending Prisma migrations, then exits ---
# Keeps the dev dependencies, because the Prisma CLI is one.
FROM build AS migrate
USER node
CMD ["pnpm", "db:migrate"]

# --- api-deps: only the production dependencies of the API and its workspace packages ---
FROM build AS api-deps
RUN rm -rf node_modules apps/*/node_modules packages/*/node_modules \
 && pnpm install --offline --frozen-lockfile --prod --ignore-scripts --filter "@app/api..."

# --- api: the HTTP API ---
FROM ${NODE_IMAGE} AS api
ENV NODE_ENV=production \
    API_HOST=0.0.0.0 \
    API_PORT=4000
WORKDIR /app
COPY --from=api-deps /app/package.json ./
COPY --from=api-deps /app/node_modules ./node_modules
COPY --from=api-deps /app/packages ./packages
COPY --from=api-deps /app/apps/api ./apps/api
USER node
EXPOSE 4000
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + process.env.API_PORT + '/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "apps/api/dist/server.js"]

# --- web: the Next.js server ---
FROM ${NODE_IMAGE} AS web
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000
WORKDIR /app
# Owned by `node` because Next.js writes its cache under .next at runtime.
COPY --from=build --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
USER node
EXPOSE 3000
# /api/health is never password-protected; it checks the web server and the API behind it.
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + process.env.PORT + '/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "apps/web/server.js"]
