import { fileURLToPath } from "node:url";

export const STACKS = ["fastify", "express"] as const;
export type Stack = (typeof STACKS)[number];

export const STACK_LABELS: Record<Stack, string> = {
  fastify: "Next.js + Fastify + PostgreSQL",
  express: "Next.js + Express + PostgreSQL",
};

export interface ProjectOptions {
  stack: Stack;
  includeClaude: boolean;
}

/** `templates/` next to `src/` (development) or `dist/` (published package). */
export const DEFAULT_TEMPLATES_DIR = fileURLToPath(new URL("../templates/", import.meta.url));

export const STACK_NAMES: Record<Stack, string> = {
  fastify: "Fastify",
  express: "Express",
};

/** Placeholder replaced with the project name in every text file. */
export const PROJECT_NAME_PLACEHOLDER = "__PROJECT_NAME__";
/** Placeholder replaced with the API framework name ("Fastify" or "Express"). */
export const API_FRAMEWORK_PLACEHOLDER = "__API_FRAMEWORK__";

/** Every placeholder and the text that replaces it, for one project. */
export function placeholdersFor(projectName: string, { stack }: ProjectOptions): Record<string, string> {
  return {
    [PROJECT_NAME_PLACEHOLDER]: projectName,
    [API_FRAMEWORK_PLACEHOLDER]: STACK_NAMES[stack],
  };
}

/**
 * A later fragment can extend a file an earlier fragment created:
 * - `package.json.merge` is deep-merged into `package.json` (JSON objects only);
 * - `.env.example.append` is appended to `.env.example` (any text file).
 * Any other file that two fragments both provide is a template bug.
 */
export const MERGE_SUFFIX = ".merge";
export const APPEND_SUFFIX = ".append";

/**
 * Files stored under a different name in templates/:
 * npm never publishes files named `.gitignore`, so they're kept as `_gitignore`.
 */
export const RENAMED_FILES: Record<string, string> = {
  _gitignore: ".gitignore",
};

/** Template fragments to copy, in order (later fragments may add or extend files). */
export function fragmentsFor({ stack, includeClaude }: ProjectOptions): string[] {
  const fragments = ["base", `api-${stack}`];
  if (includeClaude) fragments.push("claude");
  return fragments;
}

/** Each combination has its own lockfile, e.g. `templates/lockfiles/fastify-claude.yaml`. */
export function lockfileFor({ stack, includeClaude }: ProjectOptions): string {
  return `lockfiles/${stack}${includeClaude ? "-claude" : ""}.yaml`;
}

export function allVariants(): ProjectOptions[] {
  return STACKS.flatMap((stack) => [false, true].map((includeClaude) => ({ stack, includeClaude })));
}
