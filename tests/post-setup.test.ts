import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  findExecutable,
  initGitRepository,
  installDependencies,
  INITIAL_COMMIT_MESSAGE,
  nodeVersionWarning,
  REQUIRED_NODE_MAJOR,
  type CommandRunner,
} from "../src/post-setup.ts";

let dir: string;
let projectDir: string;
let binDir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "plumstack-setup-"));
  projectDir = path.join(dir, "my-app");
  binDir = path.join(dir, "bin");
  await mkdir(projectDir);
  await mkdir(binDir);
  await writeFile(path.join(projectDir, ".env.example"), "PORT=3000\n");
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** An environment whose PATH holds only `binDir`, with fake executables named `names`. */
async function envWith(...names: string[]): Promise<NodeJS.ProcessEnv> {
  for (const name of names) {
    await writeFile(path.join(binDir, name), "");
    await writeFile(path.join(binDir, `${name}.cmd`), "");
  }
  return { PATH: binDir, PATHEXT: ".CMD" };
}

/** Records every command and answers with `respond`. */
function fakeRunner(respond: (command: string, args: string[]) => { status: number; output?: string } = () => ({ status: 0 })) {
  const calls: string[] = [];
  const run: CommandRunner = (command, args) => {
    calls.push([command, ...args].join(" "));
    const { status, output = "" } = respond(command, args);
    return { status, output };
  };
  return { run, calls };
}

describe("nodeVersionWarning", () => {
  it("is silent on the required major version", () => {
    expect(nodeVersionWarning(`${REQUIRED_NODE_MAJOR}.3.1`)).toBeUndefined();
  });

  it.each(["22.11.0", "25.0.0", "18.20.4"])("warns on Node %s and says how to fix it", (version) => {
    const warning = nodeVersionWarning(version);
    expect(warning).toContain(`need Node ${REQUIRED_NODE_MAJOR}`);
    expect(warning).toContain(version);
    expect(warning).toContain(`nvm install ${REQUIRED_NODE_MAJOR}`);
  });

  it("matches the Node version the templates require", async () => {
    const templates = new URL("../templates/base/", import.meta.url);
    const pkg = JSON.parse(await readFile(new URL("package.json", templates), "utf8")) as { engines: { node: string } };
    const nvmrc = (await readFile(new URL(".nvmrc", templates), "utf8")).trim();

    expect(pkg.engines.node).toBe(`>=${REQUIRED_NODE_MAJOR} <${REQUIRED_NODE_MAJOR + 1}`);
    expect(nvmrc).toBe(String(REQUIRED_NODE_MAJOR));
  });
});

describe("findExecutable", () => {
  it("finds a program on PATH and returns undefined when it isn't there", async () => {
    const env = await envWith("pnpm");
    expect(findExecutable("pnpm", env)).toBeDefined();
    expect(findExecutable("git", env)).toBeUndefined();
    expect(findExecutable("pnpm", { PATH: "" })).toBeUndefined();
  });
});

describe("installDependencies", () => {
  it("creates .env from .env.example and runs a frozen install in the project", async () => {
    const { run, calls } = fakeRunner();

    const result = await installDependencies(projectDir, { run, env: await envWith("pnpm") });

    expect(result).toEqual({ ok: true });
    expect(calls).toEqual(["pnpm install --frozen-lockfile"]);
    expect(await readFile(path.join(projectDir, ".env"), "utf8")).toBe("PORT=3000\n");
  });

  it("never overwrites an existing .env", async () => {
    await writeFile(path.join(projectDir, ".env"), "ANTHROPIC_API_KEY=secret\n");

    await installDependencies(projectDir, { run: fakeRunner().run, env: await envWith("pnpm") });

    expect(await readFile(path.join(projectDir, ".env"), "utf8")).toBe("ANTHROPIC_API_KEY=secret\n");
  });

  it("explains how to get pnpm when it isn't installed", async () => {
    const { run, calls } = fakeRunner();

    const result = await installDependencies(projectDir, { run, env: { PATH: "" } });

    expect(result.ok).toBe(false);
    expect(result.message).toContain("corepack enable pnpm");
    expect(calls).toEqual([]);
  });

  it("reports a failed install with the command to retry", async () => {
    const { run } = fakeRunner(() => ({ status: 1 }));

    const result = await installDependencies(projectDir, { run, env: await envWith("pnpm") });

    expect(result).toEqual({ ok: false, message: expect.stringContaining("pnpm install --frozen-lockfile") });
  });
});

describe("initGitRepository", () => {
  const notARepo = (_command: string, args: string[]) =>
    args[0] === "rev-parse" ? { status: 128, output: "fatal: not a git repository" } : { status: 0 };

  it("runs init, add and commit", async () => {
    const { run, calls } = fakeRunner(notARepo);

    const result = await initGitRepository(projectDir, { run, env: await envWith("git") });

    expect(result).toEqual({ ok: true });
    expect(calls).toEqual([
      "git rev-parse --is-inside-work-tree",
      "git init --quiet",
      "git add --all",
      `git commit --quiet --message ${INITIAL_COMMIT_MESSAGE}`,
    ]);
  });

  it("skips when git isn't installed", async () => {
    const { run, calls } = fakeRunner();

    const result = await initGitRepository(projectDir, { run, env: { PATH: "" } });

    expect(result).toEqual({ ok: false, message: expect.stringContaining("git was not found") });
    expect(calls).toEqual([]);
  });

  it("doesn't nest a repository inside another one", async () => {
    const { run, calls } = fakeRunner(() => ({ status: 0, output: "true\n" }));

    const result = await initGitRepository(projectDir, { run, env: await envWith("git") });

    expect(result).toEqual({ ok: true, message: expect.stringContaining("Already inside a git repository") });
    expect(calls).toEqual(["git rev-parse --is-inside-work-tree"]);
  });

  it("removes the half-made repository and hints at the identity when the commit fails", async () => {
    const { run } = fakeRunner((command, args) => {
      if (args[0] === "init") mkdirSync(path.join(projectDir, ".git"));
      if (args[0] === "commit") return { status: 128, output: "Author identity unknown\nfatal: unable to auto-detect email address" };
      return notARepo(command, args);
    });

    const result = await initGitRepository(projectDir, { run, env: await envWith("git") });

    expect(result.ok).toBe(false);
    expect(result.message).toContain("unable to auto-detect email address");
    expect(result.message).toContain("git config --global user.name");
    expect(existsSync(path.join(projectDir, ".git"))).toBe(false);
  });

  it.skipIf(!findExecutable("git"))("creates a real repository with every file committed", async () => {
    await writeFile(path.join(projectDir, "README.md"), "# my-app\n");
    const identity = { GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.com", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.com" };
    Object.assign(process.env, identity);
    try {
      const result = await initGitRepository(projectDir);
      expect(result).toEqual({ ok: true });
    } finally {
      for (const key of Object.keys(identity)) delete process.env[key];
    }

    const log = spawnSync("git", ["log", "--format=%s"], { cwd: projectDir, encoding: "utf8" });
    const files = spawnSync("git", ["ls-files"], { cwd: projectDir, encoding: "utf8" });
    expect(log.stdout.trim()).toBe(INITIAL_COMMIT_MESSAGE);
    expect(files.stdout.trim().split("\n").sort()).toEqual([".env.example", "README.md"]);
  });
});
