import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, rm } from "node:fs/promises";
import path from "node:path";

/** Node major version the generated projects require (`engines` in templates/base/package.json). */
export const REQUIRED_NODE_MAJOR = 24;

export const INSTALL_COMMAND = "pnpm install --frozen-lockfile";
export const INITIAL_COMMIT_MESSAGE = "Initial commit from create-plumstack";

/** Outcome of an optional step: `ok: false` carries a message the user can act on. */
export type StepResult = { ok: true; message?: string } | { ok: false; message: string };

export interface CommandResult {
  status: number | null;
  output: string;
}

/**
 * Runs a command. `inherit` streams its output to the user (pnpm install);
 * otherwise the output is captured for error messages (git).
 */
export type CommandRunner = (
  command: string,
  args: string[],
  options: { cwd: string; inherit?: boolean },
) => CommandResult;

export const runCommand: CommandRunner = (command, args, { cwd, inherit }) => {
  // pnpm is a .cmd shim on Windows, which Node only starts through a shell.
  const shell = process.platform === "win32" && command !== "git";
  const result = spawnSync(shell ? [command, ...args].join(" ") : command, shell ? [] : args, {
    cwd,
    shell,
    encoding: "utf8",
    stdio: inherit ? "inherit" : "pipe",
  });
  return { status: result.error ? null : result.status, output: `${result.stdout ?? ""}${result.stderr ?? ""}` };
};

/** Finds an executable on PATH without running it (running pnpm could trigger a Corepack download). */
export function findExecutable(name: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  const pathValue = env.PATH ?? env.Path ?? "";
  const extensions =
    process.platform === "win32" ? (env.PATHEXT ?? ".EXE;.CMD;.BAT").split(";").filter(Boolean) : [""];
  for (const dir of pathValue.split(path.delimiter).filter(Boolean)) {
    for (const extension of extensions) {
      const candidate = path.join(dir, name + extension);
      if (existsSync(candidate)) return candidate;
    }
  }
  return undefined;
}

/** A warning when the running Node can't run the generated project, or `undefined`. */
export function nodeVersionWarning(version: string = process.versions.node): string | undefined {
  const major = Number(version.split(".")[0]);
  if (major === REQUIRED_NODE_MAJOR) return undefined;
  return (
    `Plumstack projects need Node ${REQUIRED_NODE_MAJOR}, you are running ${version}. ` +
    `Install Node ${REQUIRED_NODE_MAJOR} (https://nodejs.org, or \`nvm install ${REQUIRED_NODE_MAJOR}\`) before running the project.`
  );
}

export const PNPM_MISSING =
  "pnpm was not found. Enable it with `corepack enable pnpm` (or `npm install --global pnpm@10`).";

export const DOCKER_MISSING =
  "Docker was not found. `pnpm db:up` uses it to start PostgreSQL. Install Docker Desktop, use a PostgreSQL you already have (\"Without Docker\" in README.md), or open the project in GitHub Codespaces.";

/** Copies `.env.example` to `.env` (never overwriting) and installs dependencies from the lockfile. */
export async function installDependencies(
  projectDir: string,
  { run = runCommand, env = process.env }: { run?: CommandRunner; env?: NodeJS.ProcessEnv } = {},
): Promise<StepResult> {
  const envFile = path.join(projectDir, ".env");
  if (!existsSync(envFile)) await copyFile(path.join(projectDir, ".env.example"), envFile);

  if (!findExecutable("pnpm", env)) {
    return { ok: false, message: `${PNPM_MISSING} Then run \`${INSTALL_COMMAND}\` in the project.` };
  }
  const result = run("pnpm", ["install", "--frozen-lockfile"], { cwd: projectDir, inherit: true });
  if (result.status !== 0) {
    return { ok: false, message: `\`${INSTALL_COMMAND}\` failed (see the output above). Fix it and run it again in the project.` };
  }
  return { ok: true };
}

/**
 * Creates a git repository with one commit containing the generated files.
 * Skips (without failing) when git is missing or the project is inside another repository.
 */
export async function initGitRepository(
  projectDir: string,
  { run = runCommand, env = process.env }: { run?: CommandRunner; env?: NodeJS.ProcessEnv } = {},
): Promise<StepResult> {
  if (!findExecutable("git", env)) {
    return { ok: false, message: "git was not found, so no repository was created. Install git and run `git init` yourself." };
  }
  const insideRepo = run("git", ["rev-parse", "--is-inside-work-tree"], { cwd: projectDir });
  if (insideRepo.status === 0 && insideRepo.output.trim() === "true") {
    return { ok: true, message: "Already inside a git repository, so no new one was created." };
  }

  const steps: string[][] = [
    ["init", "--quiet"],
    ["add", "--all"],
    ["commit", "--quiet", "--message", INITIAL_COMMIT_MESSAGE],
  ];
  for (const args of steps) {
    const result = run("git", args, { cwd: projectDir });
    if (result.status !== 0) {
      // Don't leave a half-initialized repository behind.
      await rm(path.join(projectDir, ".git"), { recursive: true, force: true });
      const detail = lastLine(result.output);
      const hint = args[0] === "commit" ? " Is your git identity set (`git config --global user.name` / `user.email`)?" : "";
      return { ok: false, message: `\`git ${args[0]}\` failed${detail ? `: ${detail}` : ""}.${hint} No repository was created.` };
    }
  }
  return { ok: true };
}

const lastLine = (text: string) => text.trim().split(/\r?\n/).pop()?.trim() ?? "";
