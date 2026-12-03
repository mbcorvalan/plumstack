#!/usr/bin/env bash
# Runs once when the Dev Container (or Codespace) is created. See devcontainer.json.
set -euo pipefail

# pnpm, at the version in package.json "packageManager".
sudo corepack enable

# Local settings; .env is never committed.
[ -f .env ] || cp .env.example .env

pnpm install --frozen-lockfile
pnpm db:up
pnpm db:migrate

# Chromium and its system libraries, for `pnpm test:e2e`.
pnpm --filter @app/web exec playwright install --with-deps chromium

echo "Ready: run 'pnpm dev' and open the forwarded port 3000."
