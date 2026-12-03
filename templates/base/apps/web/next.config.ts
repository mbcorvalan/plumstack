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

const isDev = process.env.NODE_ENV !== "production";

/**
 * Content Security Policy: the browser only loads scripts, styles, fonts, images and
 * requests from this same origin, and no other site can show the app in a frame.
 * Next.js needs inline scripts to hydrate the page, hence 'unsafe-inline' for scripts;
 * `next dev` also needs 'unsafe-eval' (Fast Refresh). For a stricter, nonce-based
 * policy see docs/deploy.md. If you add an external service (analytics, a CDN, an
 * image host), add its origin to the matching directive.
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  // Older browsers that ignore frame-ancestors.
  { key: "X-Frame-Options", value: "DENY" },
  // Never guess a response's type from its content.
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Other sites only see the origin, not the full URL, in the Referer header.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Features the app doesn't use stay off, even for injected content.
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
];

const nextConfig: NextConfig = {
  // Don't advertise the framework in an X-Powered-By header.
  poweredByHeader: false,
  // `pnpm dev` in GitHub Codespaces is opened through a *.app.github.dev address (.devcontainer/).
  allowedDevOrigins: ["*.app.github.dev"],
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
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
