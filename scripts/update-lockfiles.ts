/**
 * Regenerates templates/lockfiles/<variant>.yaml for every stack/Claude combination.
 * Run after changing any dependency in templates/: `pnpm lockfiles`
 *
 * Each variant has different dependencies (Fastify vs Express, Anthropic SDK or not),
 * so each needs its own lockfile for `pnpm install --frozen-lockfile` to work.
 */
import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { generateProject } from "../src/generate-project.ts";
import { allVariants, DEFAULT_TEMPLATES_DIR, fragmentsFor, lockfileFor } from "../src/templates.ts";

const workDir = await mkdtemp(path.join(tmpdir(), "plumstack-lockfiles-"));

try {
  for (const variant of allVariants()) {
    const name = lockfileFor(variant);
    const missing = fragmentsFor(variant).filter((f) => !existsSync(path.join(DEFAULT_TEMPLATES_DIR, f)));
    if (missing.length > 0) {
      console.log(`- ${name}: skipped (missing fragment: ${missing.join(", ")})`);
      continue;
    }

    const projectName = path.basename(name, ".yaml");
    const { projectDir } = await generateProject({
      ...variant,
      projectName,
      parentDir: workDir,
      withoutLockfile: true,
    });

    // Resolve versions and write pnpm-lock.yaml without downloading packages or running scripts.
    execSync("pnpm install --lockfile-only --ignore-scripts", { cwd: projectDir, stdio: "pipe" });

    await copyFile(path.join(projectDir, "pnpm-lock.yaml"), path.join(DEFAULT_TEMPLATES_DIR, name));
    console.log(`✔ ${name}`);
  }
} finally {
  await rm(workDir, { recursive: true, force: true });
}
