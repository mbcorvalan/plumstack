import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import {
  APPEND_SUFFIX,
  applyConditionalBlocks,
  DEFAULT_TEMPLATES_DIR,
  fragmentsFor,
  lockfileFor,
  MERGE_SUFFIX,
  placeholdersFor,
  RENAMED_FILES,
  type ProjectOptions,
} from "./templates.ts";

export interface GenerateOptions extends ProjectOptions {
  projectName: string;
  /** Folder where the project folder is created. */
  parentDir: string;
  templatesDir?: string;
  /** Skip copying the lockfile (used only by scripts/update-lockfiles.ts). */
  withoutLockfile?: boolean;
  /** Test seam: runs after files are written to the staging folder, before it becomes the project. */
  beforeCommit?: (stagingDir: string) => Promise<void>;
}

export class DestinationExistsError extends Error {
  readonly projectDir: string;
  constructor(projectDir: string) {
    super(`"${projectDir}" already exists. Nothing was changed.`);
    this.name = "DestinationExistsError";
    this.projectDir = projectDir;
  }
}

/**
 * Generates a project without ever leaving a half-written folder behind:
 *
 * 1. Refuse if the destination already exists.
 * 2. Write everything into a hidden staging folder next to the destination.
 * 3. Rename the staging folder to the final name (a rename never overwrites a non-empty folder).
 * 4. On any failure, delete only the staging folder this run created.
 */
export async function generateProject(options: GenerateOptions): Promise<{ projectDir: string }> {
  const templatesDir = options.templatesDir ?? DEFAULT_TEMPLATES_DIR;
  const projectDir = path.join(options.parentDir, options.projectName);

  if (existsSync(projectDir)) throw new DestinationExistsError(projectDir);

  // Same parent folder → same disk, so the final rename is instant and atomic.
  const stagingDir = await mkdtemp(path.join(options.parentDir, `.${options.projectName}-tmp-`));

  try {
    for (const fragment of fragmentsFor(options)) {
      const fragmentDir = path.join(templatesDir, fragment);
      if (!existsSync(fragmentDir)) throw new Error(`Template fragment not found: ${fragment}`);
      await copyTemplate(fragmentDir, stagingDir, (text) => renderText(text, options));
    }

    if (!options.withoutLockfile) {
      const lockfile = path.join(templatesDir, lockfileFor(options));
      if (!existsSync(lockfile)) throw new Error(`Lockfile not found: ${lockfileFor(options)}`);
      await copyFile(lockfile, path.join(stagingDir, "pnpm-lock.yaml"));
    }

    await options.beforeCommit?.(stagingDir);
    await commit(stagingDir, projectDir);
    return { projectDir };
  } catch (error) {
    await rm(stagingDir, { recursive: true, force: true });
    throw error;
  }
}

export class TemplateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TemplateError";
  }
}

/**
 * Recursively copies a template fragment into the project: renames files, replaces
 * placeholders, and applies `.merge` / `.append` files to what earlier fragments wrote.
 */
async function copyTemplate(
  sourceDir: string,
  targetDir: string,
  render: (text: string) => string,
  projectRoot = targetDir,
): Promise<void> {
  await mkdir(targetDir, { recursive: true });

  for (const entry of await readdir(sourceDir, { withFileTypes: true })) {
    const source = path.join(sourceDir, entry.name);
    const name = RENAMED_FILES[entry.name] ?? entry.name;

    if (entry.isDirectory()) {
      await copyTemplate(source, path.join(targetDir, name), render, projectRoot);
      continue;
    }
    if (!entry.isFile()) continue;

    const content = await readFile(source);
    // Binary files (images, icons) contain zero bytes: copy them untouched.
    if (content.includes(0)) {
      await writeNew(path.join(targetDir, name), content, projectRoot);
      continue;
    }

    const text = render(content.toString("utf8"));

    if (name.endsWith(MERGE_SUFFIX)) {
      const target = path.join(targetDir, name.slice(0, -MERGE_SUFFIX.length));
      const current = await readExisting(target, projectRoot);
      const merged = deepMerge(JSON.parse(current), JSON.parse(text));
      await writeFile(target, `${JSON.stringify(merged, null, 2)}\n`);
    } else if (name.endsWith(APPEND_SUFFIX)) {
      const target = path.join(targetDir, name.slice(0, -APPEND_SUFFIX.length));
      const current = await readExisting(target, projectRoot);
      const separator = current.endsWith("\n") ? "\n" : "\n\n";
      await writeFile(target, current + separator + text);
    } else {
      await writeNew(path.join(targetDir, name), text, projectRoot);
    }
  }
}

/** Text of a template file for this project: conditional blocks first, then placeholders. */
function renderText(text: string, options: GenerateOptions): string {
  let rendered = applyConditionalBlocks(text, options);
  for (const [placeholder, value] of Object.entries(placeholdersFor(options.projectName, options))) {
    rendered = rendered.replaceAll(placeholder, value);
  }
  return rendered;
}

const relative = (file: string, root: string) => path.relative(root, file).split(path.sep).join("/");

/** Writes a file that no earlier fragment created (two fragments owning one file is a bug). */
async function writeNew(file: string, content: string | Buffer, projectRoot: string): Promise<void> {
  if (existsSync(file)) {
    throw new TemplateError(`Template conflict: ${relative(file, projectRoot)} is provided by two fragments`);
  }
  await writeFile(file, content);
}

/** Reads the file a `.merge` / `.append` file extends; it must come from an earlier fragment. */
async function readExisting(file: string, projectRoot: string): Promise<string> {
  if (!existsSync(file)) {
    throw new TemplateError(`Template error: nothing to extend at ${relative(file, projectRoot)}`);
  }
  return readFile(file, "utf8");
}

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
const isObject = (value: Json): value is { [key: string]: Json } =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Merges `extra` into `base`: nested objects merge key by key, anything else is replaced. */
export function deepMerge(base: Json, extra: Json): Json {
  if (!isObject(base) || !isObject(extra)) return extra;
  const result = { ...base };
  for (const [key, value] of Object.entries(extra)) {
    result[key] = key in result ? deepMerge(result[key] as Json, value) : value;
  }
  return result;
}

/** Moves the staging folder into place without ever overwriting an existing project. */
async function commit(stagingDir: string, projectDir: string): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    // Someone created the destination while we were writing: give up, touch nothing.
    if (existsSync(projectDir)) throw new DestinationExistsError(projectDir);
    try {
      await rename(stagingDir, projectDir);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      // Windows briefly locks fresh files (antivirus, indexer): retry a few times.
      const transient = code === "EPERM" || code === "EBUSY" || code === "EACCES";
      if (!transient || attempt >= 5 || existsSync(projectDir)) {
        if (existsSync(projectDir)) throw new DestinationExistsError(projectDir);
        throw error;
      }
      await sleep(200 * attempt);
    }
  }
}
