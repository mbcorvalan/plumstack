import { spawn, spawnSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const CLI = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
const hasGit = spawnSync("git", ["--version"]).status === 0;
let cwd: string;

beforeEach(async () => {
  cwd = await mkdtemp(path.join(tmpdir(), "plumstack-cli-"));
});

afterEach(async () => {
  await rm(cwd, { recursive: true, force: true });
});

/** Runs the CLI as a real process, like a user would (stdin is not a terminal). */
function run(...args: string[]) {
  return runWithEnv(process.env, ...args);
}

function runWithEnv(env: NodeJS.ProcessEnv, ...args: string[]) {
  const result = spawnSync(process.execPath, [CLI, ...args], {
    cwd,
    encoding: "utf8",
    env: { ...env, NO_COLOR: "1" },
  });
  return { code: result.status, output: result.stdout + result.stderr };
}

/** The current environment with an empty PATH: no pnpm, no git. */
function envWithoutPath(): NodeJS.ProcessEnv {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toUpperCase() !== "PATH"));
  return { ...env, PATH: "" };
}

/**
 * Runs the CLI with its prompts on and types `keys` one group at a time,
 * pausing so each prompt is on screen before its answer arrives.
 */
function runInteractive(keys: string[]): Promise<{ code: number | null; output: string }> {
  const child = spawn(process.execPath, [CLI], {
    cwd,
    env: { ...process.env, NO_COLOR: "1", PLUMSTACK_FORCE_INTERACTIVE: "1" },
  });
  let output = "";
  child.stdout.on("data", (chunk) => (output += chunk));
  child.stderr.on("data", (chunk) => (output += chunk));

  return new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("exit", (code) => resolve({ code, output }));
    void (async () => {
      for (const key of keys) {
        await sleep(400);
        child.stdin.write(key);
      }
    })();
  });
}

describe("create-plumstack CLI", () => {
  it("creates a project from flags and prints the next steps", () => {
    const { code, output } = run("my-app", "--stack", "express", "--no-claude");

    expect(code).toBe(0);
    expect(existsSync(path.join(cwd, "my-app", "package.json"))).toBe(true);
    expect(output).toContain("Project created in ./my-app");
    expect(output).toContain("pnpm install --frozen-lockfile");
    expect(output).toContain("Stack: Next.js + Express + PostgreSQL · Claude: no · Example: contacts");
  });

  it("creates an empty app with --minimal", () => {
    const { code, output } = run("my-app", "--stack", "fastify", "--no-claude", "--minimal");

    expect(code).toBe(0);
    expect(output).toContain("Example: none (--minimal)");
    expect(existsSync(path.join(cwd, "my-app", "apps", "web", "src", "components", "getting-started.tsx"))).toBe(true);
    expect(existsSync(path.join(cwd, "my-app", "packages", "api-core", "src", "contacts.ts"))).toBe(false);
  });

  it("prints the version", () => {
    const { code, output } = run("--version");

    expect(code).toBe(0);
    expect(output.trim()).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("prints usage with --help", () => {
    const { code, output } = run("--help");

    expect(code).toBe(0);
    expect(output).toContain("Usage: create-plumstack");
  });

  it.each([
    { args: ["../evil", "--stack", "fastify", "--no-claude"], message: "without / or \\" },
    { args: ["CON", "--stack", "fastify", "--no-claude"], message: "reserved name on Windows" },
    { args: ["My App", "--stack", "fastify", "--no-claude"], message: "lowercase" },
    { args: ["my-app", "--stack", "django", "--no-claude"], message: 'Unknown stack "django"' },
    { args: ["my-app", "--no-claude"], message: "Pass --stack" },
    { args: ["my-app", "--stack", "fastify"], message: "Pass --claude or --no-claude" },
    { args: ["--stack", "fastify", "--no-claude"], message: "Pass a project name" },
    { args: ["a", "b", "--stack", "fastify", "--no-claude"], message: "single project name" },
    { args: ["my-app", "--unknown"], message: "Unknown option" },
  ])("exits with 1 and a clear message for $args", ({ args, message }) => {
    const { code, output } = run(...args);

    expect(code).toBe(1);
    expect(output).toContain(message);
    expect(existsSync(path.join(cwd, "my-app"))).toBe(false);
  });

  describe("--yes", () => {
    it("uses the defaults without asking anything", () => {
      const { code, output } = run("--yes");

      expect(code).toBe(0);
      expect(existsSync(path.join(cwd, "my-app", "apps", "api", "package.json"))).toBe(true);
      expect(existsSync(path.join(cwd, "my-app", "docs", "claude.md"))).toBe(false);
      expect(output).toContain("Stack: Next.js + Fastify + PostgreSQL · Claude: no · Example: contacts");
    });

    it("keeps the values given as arguments", () => {
      const { code, output } = run("shop", "-y", "--stack", "express", "--claude");

      expect(code).toBe(0);
      expect(existsSync(path.join(cwd, "shop", "docs", "claude.md"))).toBe(true);
      expect(output).toContain("Stack: Next.js + Express + PostgreSQL · Claude: yes");
    });

    it("never prompts, even in a terminal", () => {
      const result = spawnSync(process.execPath, [CLI, "--yes"], {
        cwd,
        encoding: "utf8",
        env: { ...process.env, NO_COLOR: "1", PLUMSTACK_FORCE_INTERACTIVE: "1" },
        timeout: 20_000,
      });

      expect(result.status).toBe(0);
      expect(existsSync(path.join(cwd, "my-app"))).toBe(true);
    });
  });

  describe("--install and --git", () => {
    it("keeps the project and explains how to get pnpm when it is missing", () => {
      const { code, output } = runWithEnv(envWithoutPath(), "my-app", "--yes", "--install");

      expect(code).toBe(1);
      expect(output).toContain("Project created in ./my-app");
      expect(output).toContain("corepack enable pnpm");
      expect(existsSync(path.join(cwd, "my-app", ".env"))).toBe(true);
      // Not installed, so the next steps still list the install command.
      expect(output).toContain("pnpm install --frozen-lockfile");
    });

    it("skips git with a warning when git is missing, and still succeeds", () => {
      const { code, output } = runWithEnv(envWithoutPath(), "my-app", "--yes", "--git");

      expect(code).toBe(0);
      expect(output).toContain("git was not found");
      expect(existsSync(path.join(cwd, "my-app", ".git"))).toBe(false);
    });

    it("warns about a missing pnpm even without --install", () => {
      const { code, output } = runWithEnv(envWithoutPath(), "my-app", "--yes");

      expect(code).toBe(0);
      expect(output).toContain("pnpm was not found");
    });

    it("points to the alternatives when Docker is missing, and still succeeds", () => {
      const { code, output } = runWithEnv(envWithoutPath(), "my-app", "--yes");

      expect(code).toBe(0);
      expect(output).toContain("Docker was not found");
      expect(output).toContain("Without Docker");
    });

    it.skipIf(!hasGit)("creates a git repository with one commit and nothing ignored in it", () => {
      const identity = { GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.com", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.com" };

      const { code, output } = runWithEnv({ ...process.env, ...identity }, "my-app", "--yes", "--git");

      expect(code).toBe(0);
      expect(output).toContain("Created a git repository with a first commit.");
      const git = (...args: string[]) =>
        spawnSync("git", args, { cwd: path.join(cwd, "my-app"), encoding: "utf8" }).stdout.trim();
      expect(git("log", "--format=%s")).toBe("Initial commit from create-plumstack");
      expect(git("status", "--porcelain")).toBe("");
      const files = git("ls-files").split("\n");
      expect(files).toContain("pnpm-lock.yaml");
      expect(files).toContain(".gitignore");
      expect(files.some((file) => file === ".env" || file.includes("node_modules"))).toBe(false);
    });
  });

  describe("interactive prompts", () => {
    const ENTER = "\r";
    const DOWN = "\u001b[B";
    const CTRL_C = "\u0003";

    it("asks for name, stack, Claude and the example, then creates the project", async () => {
      const { code, output } = await runInteractive(["my-app" + ENTER, DOWN + ENTER, "y", "n"]);

      expect(code).toBe(0);
      expect(output).toContain("Stack: Next.js + Express + PostgreSQL · Claude: yes · Example: none (--minimal)");
      expect(existsSync(path.join(cwd, "my-app", "docs", "claude.md"))).toBe(true);
      expect(existsSync(path.join(cwd, "my-app", "apps", "web", "src", "components", "contacts.tsx"))).toBe(false);
    });

    it("asks again when the typed name is invalid", async () => {
      const { code, output } = await runInteractive(["My App" + ENTER, "\b".repeat(6) + "my-app" + ENTER, ENTER, ENTER, ENTER]);

      expect(output).toContain("lowercase");
      expect(code).toBe(0);
      expect(await readdir(cwd)).toEqual(["my-app"]);
    });

    it.each([
      ["the name", [CTRL_C]],
      ["the stack", ["my-app" + ENTER, CTRL_C]],
      ["Claude", ["my-app" + ENTER, ENTER, CTRL_C]],
      ["the example", ["my-app" + ENTER, ENTER, ENTER, CTRL_C]],
    ])("cancelling at %s says so and creates nothing", async (_prompt, keys) => {
      const { code, output } = await runInteractive(keys);

      expect(code).toBe(1);
      expect(output).toContain("Cancelled. Nothing was created.");
      expect(await readdir(cwd)).toEqual([]);
    });
  });

  it("refuses an existing folder and leaves it as it was", async () => {
    await mkdir(path.join(cwd, "my-app"));

    const { code, output } = run("my-app", "--stack", "fastify", "--no-claude");

    expect(code).toBe(1);
    expect(output).toContain("already exists");
    expect(await readdir(path.join(cwd, "my-app"))).toEqual([]);
    expect(await readdir(cwd)).toEqual(["my-app"]);
  });
});
