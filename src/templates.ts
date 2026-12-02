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

/** Placeholder replaced with the project name in every text file. */
export const PROJECT_NAME_PLACEHOLDER = "__PROJECT_NAME__";

/**
 * Files stored under a different name in templates/:
 * npm never publishes files named `.gitignore`, so they're kept as `_gitignore`.
 */
export const RENAMED_FILES: Record<string, string> = {
  _gitignore: ".gitignore",
};

/** Template fragments to copy, in order (later fragments may add files). */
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
