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

# --- runtime: what the api and web images start from ---
# Takes Alpine security fixes released after the Node.js image was built, and removes the
# package managers (npm, corepack, yarn): the servers never use them, and they only add
# code with its own vulnerabilities. See "Scanning the images" in docs/deploy.md.
FROM ${NODE_IMAGE} AS runtime
RUN apk upgrade --no-cache \
 && rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx \
    /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg /opt/yarn-*

# --- api: the HTTP API ---
# `pnpm build` bundles the API and its production dependencies into one file
# (apps/api/scripts/bundle.ts), so the image needs no node_modules.
FROM runtime AS api
ENV NODE_ENV=production \
    API_HOST=0.0.0.0 \
    API_PORT=4000
WORKDIR /app
COPY --from=build /app/apps/api/dist/bundle/server.mjs ./
USER node
EXPOSE 4000
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + process.env.API_PORT + '/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "server.mjs"]

# --- web: the Next.js server ---
FROM runtime AS web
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
