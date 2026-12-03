/**
 * End-to-end check of the published package: `pnpm verify [options]`
 *
 * For each variant: pack the CLI → generate a project from the tarball with --install (.env + frozen install) →
 * start PostgreSQL → migrate → `pnpm check` → start the app and use it over HTTP
 * (health, create contact, duplicate, invalid) → Playwright E2E → `pnpm ai:check` without a key
 * → optionally the Docker images (`pnpm prod:up`) with the same HTTP checks.
 *
 * Options:
 *   --variant <name>   e.g. fastify, fastify-claude, express-minimal, express-claude-minimal (repeatable; default: all)
 *   --external-db      PostgreSQL is already running with the .env.example credentials
 *                      (CI on Windows, where Linux containers aren't available); skips db:up/down
 *   --skip-e2e         Skip Playwright
 *   --docker           Also build the production images and run them with compose.prod.yaml
 *   --scan             With --docker: scan the api and web images with Trivy (in a container) and
 *                      fail on HIGH/CRITICAL vulnerabilities that have a fix
 *   --keep             Keep the generated projects (and their database) for inspection
 */
import { spawn, spawnSync, type SpawnSyncOptions } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { allVariants, variantName, type ProjectOptions } from "../src/templates.ts";

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
// Ports that don't clash with `pnpm dev` (3000/4000) or the E2E servers (3200/4200).
const SMOKE_WEB_PORT = 3100;
const SMOKE_API_PORT = 4100;
const DOCKER_WEB_PORT = 3150;
// Pinned by digest, so the scanner can't change under the same tag. Keep in sync with docs/deploy.md.
const TRIVY_IMAGE = "aquasec/trivy:0.77.0@sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36";

const { values } = parseArgs({
  options: {
    variant: { type: "string", multiple: true },
    "external-db": { type: "boolean", default: false },
    "skip-e2e": { type: "boolean", default: false },
    docker: { type: "boolean", default: false },
    scan: { type: "boolean", default: false },
    keep: { type: "boolean", default: false },
  },
});

const variants = allVariants().filter((v) => !values.variant || values.variant.includes(variantName(v)));
if (values.scan && !values.docker) {
  console.error("--scan needs --docker (it scans the production images).");
  process.exit(1);
}
if (variants.length === 0) {
  console.error(`No variant matches. Use: ${allVariants().map(variantName).join(", ")}`);
  process.exit(1);
}

/** Runs a command, streaming its output; throws if it fails. */
function run(command: string, cwd: string, options: SpawnSyncOptions = {}): void {
  console.log(`\n▶ ${command}   (${path.basename(cwd)})`);
  // shell: true resolves pnpm/npm on Windows (pnpm.cmd) and on POSIX alike.
  const result = spawnSync(command, { cwd, shell: true, stdio: "inherit", ...options });
  if (result.status !== 0) throw new Error(`Command failed (${result.status}): ${command}`);
}

async function main(): Promise<void> {
  const workDir = await mkdtemp(path.join(tmpdir(), "plumstack-verify-"));
  const results: string[] = [];

  try {
    // Test exactly what npm would publish.
    run("pnpm build", REPO_ROOT);
    run(`pnpm pack --pack-destination "${workDir}"`, REPO_ROOT);
    const tarball = path.join(workDir, (await readdir(workDir)).find((f) => f.endsWith(".tgz"))!);

    for (const variant of variants) {
      const name = `verify-${variantName(variant)}`;
      console.log(`\n${"=".repeat(20)} ${name} ${"=".repeat(20)}`);
      try {
        await verifyVariant(variant, name, tarball, workDir);
        results.push(`✔ ${name}`);
      } catch (error) {
        results.push(`✖ ${name}: ${(error as Error).message}`);
      }
    }
  } finally {
    if (!values.keep) await rm(workDir, { recursive: true, force: true, maxRetries: 5 });
    else console.log(`\nKept: ${workDir}`);
  }

  console.log(`\n${results.join("\n")}`);
  if (results.some((line) => line.startsWith("✖"))) process.exitCode = 1;
}

async function verifyVariant(variant: ProjectOptions, name: string, tarball: string, workDir: string) {
  const claudeFlag = variant.includeClaude ? "--claude" : "--no-claude";
  const minimalFlag = variant.includeExample ? "" : " --minimal";
  // --install creates .env and runs the frozen install, exactly as a user would get it.
  run(
    `npm exec --yes --package="${tarball}" -- create-plumstack ${name} --stack ${variant.stack} ${claudeFlag}${minimalFlag} --install`,
    workDir,
  );

  const projectDir = path.join(workDir, name);
  if (!existsSync(path.join(projectDir, ".env"))) throw new Error("--install did not create .env");
  // The app must work without a Claude key, even if the machine running this has one.
  const env = { ...process.env, ANTHROPIC_API_KEY: "" };

  try {
    if (!values["external-db"]) run("pnpm db:up", projectDir);
    run("pnpm db:migrate", projectDir);
    run("pnpm check", projectDir, { env });
    await smokeTest(projectDir, env, variant.includeExample);

    if (!values["skip-e2e"]) {
      run("pnpm --filter @app/web exec playwright install chromium", projectDir);
      run("pnpm test:e2e", projectDir, { env });
    }

    if (variant.includeClaude) await checkAiCheckWithoutKey(projectDir, env);
    if (values.docker) await dockerTest(projectDir, name, env, variant.includeExample);
  } finally {
    if (!values["external-db"] && !values.keep) {
      spawnSync("pnpm db:down --volumes", { cwd: projectDir, shell: true, stdio: "inherit" });
    }
  }
}

/** Starts the production build like a user would and exercises it over HTTP. */
async function smokeTest(projectDir: string, env: NodeJS.ProcessEnv, withContacts: boolean): Promise<void> {
  console.log("\n▶ pnpm start + HTTP smoke test");
  const server = spawn("pnpm start", {
    cwd: projectDir,
    shell: true,
    stdio: "inherit",
    detached: process.platform !== "win32", // own process group, so we can stop the whole tree
    env: {
      ...env,
      PORT: String(SMOKE_WEB_PORT),
      API_PORT: String(SMOKE_API_PORT),
      API_INTERNAL_URL: `http://127.0.0.1:${SMOKE_API_PORT}`,
    },
  });

  try {
    const base = `http://127.0.0.1:${SMOKE_WEB_PORT}/api`;
    await waitFor(`${base}/health`, 90_000);
    await exerciseApi(base, withContacts);
  } finally {
    stopTree(server.pid);
  }
}

/** Builds the production images and runs the whole stack like `pnpm prod:up` does. */
async function dockerTest(projectDir: string, name: string, env: NodeJS.ProcessEnv, withContacts: boolean): Promise<void> {
  const dockerEnv = { ...env, WEB_PORT: String(DOCKER_WEB_PORT) };
  try {
    // --wait returns once postgres, api and web pass their health checks (and migrate exited 0).
    run("pnpm prod:up", projectDir, { env: dockerEnv });
    await exerciseApi(`http://127.0.0.1:${DOCKER_WEB_PORT}/api`, withContacts);
    run(`docker image ls ${name}-prod-api --format "api image: {{.Size}}"`, projectDir);
    if (values.scan) for (const service of ["api", "web"]) scanImage(`${name}-prod-${service}`, projectDir);
  } finally {
    spawnSync("docker compose --file compose.prod.yaml down --volumes --rmi local", {
      cwd: projectDir,
      shell: true,
      stdio: "inherit",
      env: dockerEnv,
    });
  }
}

/** Fails if Trivy finds a HIGH or CRITICAL vulnerability with a fixed version in the image. */
function scanImage(image: string, cwd: string): void {
  run(
    `docker run --rm -v /var/run/docker.sock:/var/run/docker.sock -v plumstack-trivy-cache:/root/.cache ${TRIVY_IMAGE} ` +
      `image --quiet --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1 ${image}`,
    cwd,
  );
}

/** Health, plus create, duplicate, invalid input and list with the example, through the web app's /api proxy. */
async function exerciseApi(base: string, withContacts: boolean): Promise<void> {
  const health = await fetch(`${base}/health`);
  expectStatus("health", health.status, 200);
  if (!withContacts) {
    expectStatus("unknown route", (await fetch(`${base}/contacts`)).status, 404);
    console.log("  ✔ health, no example routes (404)");
    return;
  }

  const email = `smoke-${Date.now()}@example.com`;
  const post = (body: unknown) =>
    fetch(`${base}/contacts`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  expectStatus("create contact", (await post({ name: "Smoke Test", email })).status, 201);
  expectStatus("duplicate email", (await post({ name: "Smoke Test", email })).status, 409);
  expectStatus("invalid input", (await post({ name: "", email: "nope" })).status, 400);

  const list = (await (await fetch(`${base}/contacts`)).json()) as { contacts: { email: string }[] };
  if (!list.contacts.some((contact) => contact.email === email)) throw new Error("Created contact is not listed");
  console.log("  ✔ health, create (201), duplicate (409), invalid (400), list");
}

async function waitFor(url: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let last = "";
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.status === 200) return;
      last = `HTTP ${response.status}`;
    } catch (error) {
      last = (error as Error).message;
    }
    await sleep(1_000);
  }
  throw new Error(`${url} not healthy after ${timeoutMs / 1000} s (last: ${last})`);
}

function expectStatus(label: string, actual: number, expected: number): void {
  if (actual !== expected) throw new Error(`${label}: expected HTTP ${expected}, got ${actual}`);
}

function stopTree(pid: number | undefined): void {
  if (pid === undefined) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore" });
  } else {
    try {
      process.kill(-pid, "SIGTERM");
    } catch {
      // already stopped
    }
  }
}

/** Without a key, `pnpm ai:check` must fail with a clear message, not a stack trace. */
async function checkAiCheckWithoutKey(projectDir: string, env: NodeJS.ProcessEnv): Promise<void> {
  console.log("\n▶ pnpm ai:check (no key)");
  const result = spawnSync("pnpm ai:check", { cwd: projectDir, shell: true, env, encoding: "utf8" });
  const output = `${result.stdout}${result.stderr}`;
  if (result.status !== 1 || !output.includes("Claude is not configured")) {
    throw new Error(`pnpm ai:check without a key: unexpected result (exit ${result.status})\n${output}`);
  }
  console.log("  ✔ fails with: Claude is not configured");
}

await main();
