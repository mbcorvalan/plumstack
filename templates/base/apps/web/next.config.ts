import { existsSync } from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";

/**
 * Loads the workspace-root `.env` so server code (the /api proxy) can read
 * API_INTERNAL_URL. Next.js only reads `.env` files from its own folder.
 * We walk up to the folder with `pnpm-workspace.yaml`, so it works no matter
 * which subfolder the command starts in. Variables already set win.
 */
function loadWorkspaceEnv(): void {
  let dir = process.cwd();
  while (!existsSync(path.join(dir, "pnpm-workspace.yaml"))) {
    const parent = path.dirname(dir);
    if (parent === dir) return; // reached the filesystem root
    dir = parent;
  }
  const envFile = path.join(dir, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
}

loadWorkspaceEnv();

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
