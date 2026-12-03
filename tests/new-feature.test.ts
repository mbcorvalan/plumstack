import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { generateProject } from "../src/generate-project.ts";
import { featureNames, pluralize } from "../templates/base/scripts/new-feature.ts";

describe("featureNames", () => {
  it("derives every spelling from a kebab-case name", () => {
    expect(featureNames("blog-post")).toEqual({
      kebab: "blog-post",
      kebabPlural: "blog-posts",
      camel: "blogPost",
      camelPlural: "blogPosts",
      pascal: "BlogPost",
      pascalPlural: "BlogPosts",
      snakePlural: "blog_posts",
      label: "Blog post",
      labelPlural: "Blog posts",
    });
  });

  it.each([
    ["task", "tasks"],
    ["category", "categories"],
    ["day", "days"],
    ["box", "boxes"],
    ["address", "addresses"],
    ["match", "matches"],
  ])("pluralizes %s as %s", (word, plural) => {
    expect(pluralize(word)).toBe(plural);
  });

  it("takes an explicit plural", () => {
    expect(featureNames("person", "people")).toMatchObject({ pascalPlural: "People", snakePlural: "people" });
  });

  it.each(["", "Task", "blog_post", "2fast", "task-", "a--b", "tâche"])("rejects the name %j", (name) => {
    expect(featureNames(name)).toEqual(expect.stringContaining("is not a valid name"));
  });

  it("rejects names the project already uses and plurals equal to the name", () => {
    expect(featureNames("health")).toEqual(expect.stringContaining("already used"));
    expect(featureNames("sheep", "sheep")).toEqual(expect.stringContaining("must differ"));
  });
});

describe("pnpm new:feature in a generated project", () => {
  let parentDir: string;

  beforeEach(async () => {
    parentDir = await mkdtemp(path.join(tmpdir(), "plumstack-feature-"));
  });
  afterEach(async () => {
    await rm(parentDir, { recursive: true, force: true });
  });

  async function generate(includeExample: boolean): Promise<string> {
    const { projectDir } = await generateProject({
      projectName: "app",
      parentDir,
      stack: "fastify",
      includeClaude: false,
      includeExample,
      withoutLockfile: true,
    });
    return projectDir;
  }

  /** Runs the script like `pnpm new:feature` does; returns the exit code and output. */
  function run(projectDir: string, ...args: string[]): { code: number; output: string } {
    try {
      const output = execFileSync(process.execPath, ["scripts/new-feature.ts", ...args], {
        cwd: projectDir,
        encoding: "utf8",
        stdio: "pipe",
      });
      return { code: 0, output };
    } catch (error) {
      const failure = error as { status: number; stdout: string; stderr: string };
      return { code: failure.status, output: failure.stdout + failure.stderr };
    }
  }

  const read = (projectDir: string, file: string) => readFile(path.join(projectDir, file), "utf8");

  it("creates every part of the feature and registers it", async () => {
    const projectDir = await generate(false);

    const { code, output } = run(projectDir, "blog-post");

    expect(code).toBe(0);
    expect(output).toContain("pnpm db:migrate:dev --name add_blog_posts");
    for (const file of [
      "packages/database/src/blog-posts.ts",
      "packages/contracts/src/blog-posts.ts",
      "packages/api-core/src/blog-posts.ts",
      "apps/api/src/blog-posts.test.ts",
      "apps/web/src/components/blog-posts.tsx",
      "apps/web/e2e/blog-posts.spec.ts",
    ]) {
      expect(existsSync(path.join(projectDir, file)), file).toBe(true);
    }
    expect(await read(projectDir, "packages/database/prisma/schema.prisma")).toMatch(/model BlogPost \{[\s\S]*@@map\("blog_posts"\)/);
    expect(await read(projectDir, "packages/database/src/index.ts")).toContain('from "./blog-posts.js"');
    expect(await read(projectDir, "packages/contracts/src/index.ts")).toContain('export * from "./blog-posts.ts";');
    expect(await read(projectDir, "packages/api-core/src/index.ts")).toContain('export { blogPostRoutes } from "./blog-posts.ts";');
    expect(await read(projectDir, "apps/api/src/features.ts")).toContain("featureRoutes.push(...blogPostRoutes);");
    expect(await read(projectDir, "apps/web/src/features.tsx")).toContain("featurePanels.push(BlogPosts);");
  });

  it("changes nothing when the feature already exists", async () => {
    const projectDir = await generate(false);
    run(projectDir, "task");
    const schemaBefore = await read(projectDir, "packages/database/prisma/schema.prisma");

    const { code, output } = run(projectDir, "task");

    expect(code).toBe(1);
    expect(output).toContain("Nothing was changed");
    expect(await read(projectDir, "packages/database/prisma/schema.prisma")).toBe(schemaBefore);
  });

  it("refuses a name that clashes with the contacts example", async () => {
    const projectDir = await generate(true);

    const { code, output } = run(projectDir, "contact");

    expect(code).toBe(1);
    expect(output).toContain("packages/api-core/src/contacts.ts already exists");
  });

  it("explains how to use it when the arguments are wrong", async () => {
    const projectDir = await generate(false);

    expect(run(projectDir).output).toContain("Usage: pnpm new:feature <name>");
    expect(run(projectDir, "Bad Name").output).toContain("is not a valid name");
  });
});
