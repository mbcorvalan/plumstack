import { spawn, spawnSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const CLI = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
let cwd: string;

beforeEach(async () => {
  cwd = await mkdtemp(path.join(tmpdir(), "plumstack-cli-"));
});

afterEach(async () => {
  await rm(cwd, { recursive: true, force: true });
});

/** Runs the CLI as a real process, like a user would (stdin is not a terminal). */
function run(...args: string[]) {
  const result = spawnSync(process.execPath, [CLI, ...args], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, NO_COLOR: "1" },
  });
  return { code: result.status, output: result.stdout + result.stderr };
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
    expect(output).toContain("Stack: Next.js + Express + PostgreSQL · Claude: no");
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

  describe("interactive prompts", () => {
    const ENTER = "\r";
    const DOWN = "\u001b[B";
    const CTRL_C = "\u0003";

    it("asks for name, stack and Claude, then creates the project", async () => {
      const { code, output } = await runInteractive(["my-app" + ENTER, DOWN + ENTER, "y"]);

      expect(code).toBe(0);
      expect(output).toContain("Stack: Next.js + Express + PostgreSQL · Claude: yes");
      expect(existsSync(path.join(cwd, "my-app", "docs", "claude.md"))).toBe(true);
    });

    it("asks again when the typed name is invalid", async () => {
      const { code, output } = await runInteractive(["My App" + ENTER, "\b".repeat(6) + "my-app" + ENTER, ENTER, ENTER]);

      expect(output).toContain("lowercase");
      expect(code).toBe(0);
      expect(await readdir(cwd)).toEqual(["my-app"]);
    });

    it.each([
      ["the name", [CTRL_C]],
      ["the stack", ["my-app" + ENTER, CTRL_C]],
      ["Claude", ["my-app" + ENTER, ENTER, CTRL_C]],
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
