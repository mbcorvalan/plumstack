import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DestinationExistsError, generateProject } from "../src/generate-project.ts";
import { DEFAULT_TEMPLATES_DIR, PROJECT_NAME_PLACEHOLDER, type Stack } from "../src/templates.ts";

let parentDir: string;

beforeEach(async () => {
  parentDir = await mkdtemp(path.join(tmpdir(), "plumstack-gen-"));
});

afterEach(async () => {
  await rm(parentDir, { recursive: true, force: true });
});

/** All files under `dir`, as sorted forward-slash paths (same on every OS). */
async function listFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join("/"))
    .sort();
}

const generate = (stack: Stack, projectName = "my-app") =>
  generateProject({ projectName, stack, includeClaude: false, parentDir });

describe.each(["fastify", "express"] as const)("%s project", (stack) => {
  it("generates the expected files", async () => {
    const { projectDir } = await generate(stack);

    // The snapshot is the reviewed list of files each variant must contain.
    expect(await listFiles(projectDir)).toMatchSnapshot();
  });

  it("replaces every placeholder with the project name", async () => {
    const { projectDir } = await generate(stack, "shop-api");

    const pkg = JSON.parse(await readFile(path.join(projectDir, "package.json"), "utf8"));
    expect(pkg.name).toBe("shop-api");
    expect(await readFile(path.join(projectDir, "compose.yaml"), "utf8")).toMatch(/^name: shop-api$/m);

    for (const file of await listFiles(projectDir)) {
      const content = await readFile(path.join(projectDir, file));
      expect(content.includes(PROJECT_NAME_PLACEHOLDER), file).toBe(false);
    }
  });

  it("uses the API implementation of the chosen stack", async () => {
    const { projectDir } = await generate(stack);
    const apiPkg = JSON.parse(await readFile(path.join(projectDir, "apps/api/package.json"), "utf8"));

    expect(apiPkg.name).toBe("@app/api");
    expect(Object.keys(apiPkg.dependencies)).toContain(stack);
    expect(Object.keys(apiPkg.dependencies)).not.toContain(stack === "fastify" ? "express" : "fastify");
  });

  it("includes the lockfile of its variant", async () => {
    const { projectDir } = await generate(stack);
    const lockfile = await readFile(path.join(projectDir, "pnpm-lock.yaml"), "utf8");
    const expected = await readFile(path.join(DEFAULT_TEMPLATES_DIR, `lockfiles/${stack}.yaml`), "utf8");

    expect(lockfile).toBe(expected);
  });
});

describe("safe generation", () => {
  it("renames _gitignore files to .gitignore", async () => {
    const files = await listFiles((await generate("fastify")).projectDir);

    expect(files).toContain(".gitignore");
    expect(files.some((file) => file.endsWith("_gitignore"))).toBe(false);
  });

  it("leaves an existing folder untouched", async () => {
    const existing = path.join(parentDir, "my-app");
    await mkdir(existing);
    await writeFile(path.join(existing, "important.txt"), "keep me");

    await expect(generate("fastify")).rejects.toBeInstanceOf(DestinationExistsError);

    expect(await readdir(existing)).toEqual(["important.txt"]);
    expect(await readFile(path.join(existing, "important.txt"), "utf8")).toBe("keep me");
    expect(await readdir(parentDir)).toEqual(["my-app"]); // no staging folder left
  });

  it("leaves an existing file untouched", async () => {
    await writeFile(path.join(parentDir, "my-app"), "a file, not a folder");

    await expect(generate("express")).rejects.toBeInstanceOf(DestinationExistsError);

    expect(await readFile(path.join(parentDir, "my-app"), "utf8")).toBe("a file, not a folder");
  });

  it("cleans up everything it created when generation fails", async () => {
    const failure = generateProject({
      projectName: "my-app",
      stack: "fastify",
      includeClaude: false,
      parentDir,
      beforeCommit: async () => {
        throw new Error("simulated failure (e.g. disk full)");
      },
    });

    await expect(failure).rejects.toThrow("simulated failure");
    expect(await readdir(parentDir)).toEqual([]); // no project, no staging folder
  });

  it("does not overwrite a folder created by someone else during generation", async () => {
    const result = generateProject({
      projectName: "my-app",
      stack: "fastify",
      includeClaude: false,
      parentDir,
      beforeCommit: async () => {
        // Another process creates the destination while we're still writing.
        await mkdir(path.join(parentDir, "my-app"));
        await writeFile(path.join(parentDir, "my-app", "theirs.txt"), "not ours");
      },
    });

    await expect(result).rejects.toBeInstanceOf(DestinationExistsError);
    expect(await readdir(path.join(parentDir, "my-app"))).toEqual(["theirs.txt"]);
    expect(await readdir(parentDir)).toEqual(["my-app"]);
  });

  it("fails clearly when a template fragment is missing, leaving nothing behind", async () => {
    const result = generateProject({
      projectName: "my-app",
      stack: "fastify",
      includeClaude: false,
      parentDir,
      templatesDir: path.join(parentDir, "no-templates-here"),
    });

    await expect(result).rejects.toThrow(/Template fragment not found: base/);
    expect(existsSync(path.join(parentDir, "my-app"))).toBe(false);
    expect((await readdir(parentDir)).filter((name) => name.startsWith("."))).toEqual([]);
  });
});
