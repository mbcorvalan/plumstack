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
  /** The contacts example (and, with Claude, its summary feature). `--minimal` turns it off. */
  includeExample: boolean;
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
export function fragmentsFor({ stack, includeClaude, includeExample }: ProjectOptions): string[] {
  const fragments = ["base", `api-${stack}`];
  if (includeExample) fragments.push("example");
  if (includeClaude) fragments.push("claude");
  if (includeClaude && includeExample) fragments.push("claude-example");
  return fragments;
}

/**
 * Each stack/Claude combination has its own lockfile, e.g. `templates/lockfiles/fastify-claude.yaml`.
 * The example adds no dependencies, so minimal projects share their variant's lockfile.
 */
export function lockfileFor({ stack, includeClaude }: Pick<ProjectOptions, "stack" | "includeClaude">): string {
  return `lockfiles/${stack}${includeClaude ? "-claude" : ""}.yaml`;
}

/** Short name of a variant, e.g. "fastify-claude" or "express-minimal". */
export function variantName({ stack, includeClaude, includeExample }: ProjectOptions): string {
  return [stack, includeClaude && "claude", !includeExample && "minimal"].filter(Boolean).join("-");
}

export function allVariants(): ProjectOptions[] {
  return STACKS.flatMap((stack) =>
    [true, false].flatMap((includeExample) =>
      [false, true].map((includeClaude) => ({ stack, includeClaude, includeExample })),
    ),
  );
}

/** Matches one conditional block: marker line, content, closing marker line (see applyConditionalBlocks). */
const CONDITIONAL_BLOCK =
  /^[ \t]*(?:<!--|\/\/) if:([\w-]+)(?: -->)?[ \t]*\r?\n([\s\S]*?)^[ \t]*(?:<!--|\/\/) end:\1(?: -->)?[ \t]*(?:\r?\n|$)/gm;

/**
 * Text that only applies to some projects is wrapped in marker lines, in Markdown or code:
 *
 *   <!-- if:example -->              // if:example
 *   ...only with the example...      ...only with the example...
 *   <!-- end:example -->             // end:example
 *
 * Conditions: `example`, `minimal` (no example), `claude`, `no-claude`, `claude-example` (both).
 * Marker lines are always removed; the text between them is kept only when the condition holds.
 * Blocks don't nest.
 */
export function applyConditionalBlocks(text: string, options: ProjectOptions): string {
  const conditions: Record<string, boolean> = {
    example: options.includeExample,
    minimal: !options.includeExample,
    claude: options.includeClaude,
    "no-claude": !options.includeClaude,
    "claude-example": options.includeClaude && options.includeExample,
  };
  return text.replace(CONDITIONAL_BLOCK, (_block, condition: string, content: string) => {
    if (!(condition in conditions)) throw new Error(`Unknown template condition: ${condition}`);
    return conditions[condition] ? content : "";
  });
}
