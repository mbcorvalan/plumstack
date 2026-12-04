#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import * as p from "@clack/prompts";
import pc from "picocolors";
import { DestinationExistsError, generateProject } from "./generate-project.ts";
import {
  findExecutable,
  initGitRepository,
  installDependencies,
  INSTALL_COMMAND,
  nodeVersionWarning,
  PNPM_MISSING,
  DOCKER_MISSING,
} from "./post-setup.ts";
import { STACK_LABELS, STACKS, type Stack } from "./templates.ts";
import { checkDestination, validateProjectName } from "./validate-name.ts";

const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
  version: string;
};

/** Values `--yes` uses for anything not given as an argument. */
const DEFAULTS = { projectName: "my-app", stack: "fastify" as Stack, includeClaude: false, includeExample: true };

const HELP = `
Usage: create-plumstack [project-name] [options]

Generates a full-stack app: Next.js + PostgreSQL + a Node.js API.

Options:
  --stack <fastify|express>   API framework
  --claude / --no-claude      Include the optional Claude integration
  --minimal                   Start without the contacts example (an empty app to build on)
  -y, --yes                   Use defaults for anything not given (${DEFAULTS.projectName}, ${DEFAULTS.stack}, no Claude, with the example)
  --install                   Create .env and run "${INSTALL_COMMAND}"
  --git                       Create a git repository with a first commit
  -h, --help                  Show this help
  -v, --version               Show the version

Examples:
  pnpm create plumstack my-app
  pnpm create plumstack my-app --stack express --no-claude
  pnpm create plumstack my-app --yes --install --git
  pnpm create plumstack my-app --stack fastify --claude --minimal
`;

/** Thrown for problems the user can fix: printed without a stack trace. */
class UserError extends Error {}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    allowNegative: true, // enables --no-claude
    options: {
      stack: { type: "string" },
      claude: { type: "boolean" },
      minimal: { type: "boolean" },
      yes: { type: "boolean", short: "y" },
      install: { type: "boolean" },
      git: { type: "boolean" },
      help: { type: "boolean", short: "h" },
      version: { type: "boolean", short: "v" },
    },
  });

  if (values.help) return void console.log(HELP.trim());
  if (values.version) return void console.log(version);
  if (positionals.length > 1) throw new UserError("Pass a single project name (e.g. my-app).");

  // PLUMSTACK_FORCE_INTERACTIVE lets tests drive the prompts through a pipe.
  const interactive =
    !values.yes &&
    (process.env.PLUMSTACK_FORCE_INTERACTIVE === "1" || (process.stdin.isTTY && process.stdout.isTTY));
  const parentDir = process.cwd();

  p.intro(`${pc.bgMagenta(pc.black(" plumstack "))} ${pc.dim(`v${version}`)}`);

  const nodeWarning = nodeVersionWarning();
  if (nodeWarning) p.log.warn(nodeWarning);

  // 1. Project name: argument, default (--yes) or prompt.
  let projectName = positionals[0] ?? (values.yes ? DEFAULTS.projectName : undefined);
  if (projectName === undefined) {
    if (!interactive) throw new UserError("Pass a project name, e.g. create-plumstack my-app");
    projectName = await ask(
      p.text({
        message: "Project name",
        placeholder: "my-app",
        validate: (value) => validateProjectName(value ?? "") ?? checkDestination(parentDir, value ?? ""),
      }),
    );
  }
  const nameError = validateProjectName(projectName) ?? checkDestination(parentDir, projectName);
  if (nameError) throw new UserError(nameError);

  // 2. Stack: --stack, default (--yes) or prompt.
  let stack = (values.stack ?? (values.yes ? DEFAULTS.stack : undefined)) as Stack | undefined;
  if (stack !== undefined && !STACKS.includes(stack)) {
    throw new UserError(`Unknown stack "${stack}". Use one of: ${STACKS.join(", ")}.`);
  }
  if (stack === undefined) {
    if (!interactive) throw new UserError(`Pass --stack (${STACKS.join(" or ")}).`);
    stack = await ask(
      p.select<Stack>({
        message: "Stack",
        options: STACKS.map((value) => ({ value, label: STACK_LABELS[value] })),
      }),
    );
  }

  // 3. Claude: --claude / --no-claude, default (--yes) or prompt.
  let includeClaude = values.claude ?? (values.yes ? DEFAULTS.includeClaude : undefined);
  if (includeClaude === undefined) {
    if (!interactive) throw new UserError("Pass --claude or --no-claude.");
    includeClaude = await ask(p.confirm({ message: "Include the Claude integration?", initialValue: false }));
  }

  // 4. Example: --minimal, else the default (--yes, or no terminal to ask in), else prompt.
  let includeExample: boolean;
  if (values.minimal !== undefined) includeExample = !values.minimal;
  else if (!interactive) includeExample = DEFAULTS.includeExample;
  else {
    includeExample = await ask(
      p.confirm({
        message: "Include the contacts example? (a complete feature to learn from; No = an empty app)",
        initialValue: DEFAULTS.includeExample,
      }),
    );
  }

  // 5. Generate.
  const spinner = p.spinner();
  spinner.start(`Creating ${projectName}`);
  let projectDir: string;
  try {
    ({ projectDir } = await generateProject({ projectName, stack, includeClaude, includeExample, parentDir }));
  } catch (error) {
    spinner.error("Nothing was created.");
    if (error instanceof DestinationExistsError) throw new UserError(error.message);
    throw error;
  }
  spinner.stop(`Project created in ./${projectName}`);

  // 6. Optional steps. The project already exists, so a failure here is reported, not undone.
  let failed = false;
  let installed = false;
  try {
    if (values.git) {
      const result = await initGitRepository(projectDir);
      if (!result.ok) p.log.warn(result.message);
      else p.log.success(result.message ?? "Created a git repository with a first commit.");
    }

    if (values.install) {
      p.log.step(`Installing dependencies (${INSTALL_COMMAND})`);
      const result = await installDependencies(projectDir);
      if (result.ok) {
        installed = true;
        p.log.success("Dependencies installed and .env created.");
      } else {
        failed = true;
        p.log.error(result.message);
      }
    } else if (!findExecutable("pnpm")) {
      p.log.warn(PNPM_MISSING);
    }
    // Only a warning: the project works with any PostgreSQL, and Codespaces brings its own Docker.
    if (!findExecutable("docker")) p.log.warn(DOCKER_MISSING);
  } catch (error) {
    failed = true;
    p.log.error(`The project was created, but a setup step failed: ${(error as Error).message}`);
  }

  // 7. Next steps (plain text, readable without colors).
  p.note(
    [
      `cd ${projectName}`,
      ...(installed
        ? []
        : [`Copy-Item .env.example .env   ${pc.dim("# bash: cp .env.example .env")}`, INSTALL_COMMAND]),
      "pnpm db:up",
      "pnpm db:migrate",
      "pnpm dev",
      ...(includeClaude ? [`pnpm ai:check   ${pc.dim("# after adding ANTHROPIC_API_KEY to .env")}`] : []),
      "",
      `More in ${projectName}/README.md`,
    ].join("\n"),
    "Next steps",
  );
  p.outro(
    `Stack: ${STACK_LABELS[stack]} · Claude: ${includeClaude ? "yes" : "no"} · Example: ${includeExample ? "contacts" : "none (--minimal)"}`,
  );
  if (failed) process.exitCode = 1;
}

/** Awaits a prompt; Ctrl+C / Esc cancels the whole run cleanly. */
async function ask<T>(prompt: Promise<T | symbol>): Promise<Exclude<T, symbol>> {
  const answer = await prompt;
  if (p.isCancel(answer)) {
    p.cancel("Cancelled. Nothing was created.");
    process.exit(1);
  }
  return answer as Exclude<T, symbol>;
}

main().catch((error: unknown) => {
  if (error instanceof UserError || (error as { code?: string }).code?.startsWith("ERR_PARSE_ARGS")) {
    p.cancel((error as Error).message);
  } else {
    p.cancel("Something went wrong. Nothing was created.");
    console.error(error);
  }
  process.exit(1);
});
