import { existsSync } from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";

/**
 * Loads the workspace-root `.env` so server code (the /api proxy) can read
 * API_INTERNAL_URL. Next.js only reads `.env` files from its own folder.
 * We walk up to the folder with `pnpm-workspace.yaml`, so it works no matter
 * which subfolder the command starts in. Variables already set win.
 */
function loadWorkspaceEnv(): string | undefined {
  let dir = process.cwd();
  while (!existsSync(path.join(dir, "pnpm-workspace.yaml"))) {
    const parent = path.dirname(dir);
    if (parent === dir) return undefined; // reached the filesystem root
    dir = parent;
  }
  const envFile = path.join(dir, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  return dir;
}

const workspaceRoot = loadWorkspaceEnv();

const nextConfig: NextConfig = {
  // The Docker image (see Dockerfile) sets NEXT_OUTPUT=standalone: the build then contains
  // only the files the server needs, including workspace packages. `pnpm start` uses the
  // normal output.
  ...(process.env.NEXT_OUTPUT === "standalone"
    ? { output: "standalone" as const, outputFileTracingRoot: workspaceRoot }
    : {}),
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
