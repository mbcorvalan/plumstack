// Bundles the compiled API (dist/) and its production dependencies (workspace packages,
// the web framework, Prisma, pg…) into one file: dist/bundle/server.mjs.
// `pnpm start` and the Docker image run that file, so the image needs no node_modules
// (and none of the dev tools, such as the Prisma CLI, that pnpm would install with them).
// Runs at the end of `pnpm build`.
import { build } from "esbuild";

await build({
  entryPoints: ["dist/server.js"],
  outfile: "dist/bundle/server.mjs",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node24",
  // pg loads its optional native driver only when asked to; it isn't installed.
  external: ["pg-native"],
  // Some dependencies are CommonJS and call require() for Node.js modules.
  banner: {
    js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
  },
  logLevel: "warning",
});
