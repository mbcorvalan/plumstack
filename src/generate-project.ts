import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import {
  DEFAULT_TEMPLATES_DIR,
  fragmentsFor,
  lockfileFor,
  PROJECT_NAME_PLACEHOLDER,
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
      await copyTemplate(fragmentDir, stagingDir, options.projectName);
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

/** Recursively copies a template fragment, renaming files and replacing placeholders. */
async function copyTemplate(sourceDir: string, targetDir: string, projectName: string): Promise<void> {
  await mkdir(targetDir, { recursive: true });

  for (const entry of await readdir(sourceDir, { withFileTypes: true })) {
    const source = path.join(sourceDir, entry.name);
    const target = path.join(targetDir, RENAMED_FILES[entry.name] ?? entry.name);

    if (entry.isDirectory()) {
      await copyTemplate(source, target, projectName);
    } else if (entry.isFile()) {
      const content = await readFile(source);
      // Binary files (images, icons) contain zero bytes: copy them untouched.
      const output = content.includes(0)
        ? content
        : content.toString("utf8").replaceAll(PROJECT_NAME_PLACEHOLDER, projectName);
      await writeFile(target, output);
    }
  }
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
