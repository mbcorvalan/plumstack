import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { deepMerge, DestinationExistsError, generateProject } from "../src/generate-project.ts";
import {
  allVariants,
  API_FRAMEWORK_PLACEHOLDER,
  APPEND_SUFFIX,
  DEFAULT_TEMPLATES_DIR,
  lockfileFor,
  MERGE_SUFFIX,
  PROJECT_NAME_PLACEHOLDER,
  STACK_NAMES,
  variantName,
  type ProjectOptions,
} from "../src/templates.ts";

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

const generate = (variant: ProjectOptions, projectName = "my-app") =>
  generateProject({ ...variant, projectName, parentDir });

const readJson = async (file: string) => JSON.parse(await readFile(file, "utf8"));

describe.each(allVariants().map((variant) => ({ ...variant, name: variantName(variant) })))("$name project", (variant) => {
  const { stack, includeClaude, includeExample } = variant;
  const generateVariant = (projectName = "my-app") => generate(variant, projectName);

  it("generates the expected files", async () => {
    const { projectDir } = await generateVariant();

    // The snapshot is the reviewed list of files each variant must contain.
    expect(await listFiles(projectDir)).toMatchSnapshot();
  });

  it("has no empty folders", async () => {
    // A leftover empty folder can break tools: Prisma, for one, fails on a migration folder without migration.sql.
    const { projectDir } = await generateVariant();
    const folders = (await readdir(projectDir, { recursive: true, withFileTypes: true })).filter((e) => e.isDirectory());
    const empty = [];
    for (const folder of folders) {
      const dir = path.join(folder.parentPath, folder.name);
      if ((await readdir(dir)).length === 0) empty.push(path.relative(projectDir, dir));
    }
    expect(empty).toEqual([]);
  });

  it("replaces every placeholder", async () => {
    const { projectDir } = await generateVariant("shop-api");

    const pkg = await readJson(path.join(projectDir, "package.json"));
    expect(pkg.name).toBe("shop-api");
    expect(await readFile(path.join(projectDir, "compose.yaml"), "utf8")).toMatch(/^name: shop-api$/m);
    expect(await readFile(path.join(projectDir, "README.md"), "utf8")).toMatch(/^# shop-api$/m);

    for (const file of await listFiles(projectDir)) {
      const content = await readFile(path.join(projectDir, file));
      for (const placeholder of [PROJECT_NAME_PLACEHOLDER, API_FRAMEWORK_PLACEHOLDER]) {
        expect(content.includes(placeholder), `${placeholder} in ${file}`).toBe(false);
      }
    }
  });

  it("uses the API implementation of the chosen stack", async () => {
    const { projectDir } = await generateVariant();
    const apiPkg = await readJson(path.join(projectDir, "apps/api/package.json"));
    const other = stack === "fastify" ? "express" : "fastify";

    expect(apiPkg.name).toBe("@app/api");
    expect(Object.keys(apiPkg.dependencies)).toContain(stack);
    expect(Object.keys(apiPkg.dependencies)).not.toContain(other);
    for (const doc of ["README.md", "AGENTS.md"]) {
      const text = await readFile(path.join(projectDir, doc), "utf8");
      expect(text, doc).toContain(STACK_NAMES[stack]);
      expect(text, doc).not.toContain(STACK_NAMES[other]);
    }
  });

  it("includes the Claude integration only when chosen", async () => {
    const { projectDir } = await generateVariant();
    const rootPkg = await readJson(path.join(projectDir, "package.json"));
    const apiPkg = await readJson(path.join(projectDir, "apps/api/package.json"));
    const envExample = await readFile(path.join(projectDir, ".env.example"), "utf8");
    const readme = await readFile(path.join(projectDir, "README.md"), "utf8");
    const files = await listFiles(projectDir);

    expect("ai:check" in rootPkg.scripts).toBe(includeClaude);
    expect("ai:check" in apiPkg.scripts).toBe(includeClaude);
    expect("@anthropic-ai/sdk" in apiPkg.dependencies).toBe(includeClaude);
    expect(envExample.includes("ANTHROPIC_API_KEY=")).toBe(includeClaude);
    expect(readme.includes("## Claude integration")).toBe(includeClaude);
    expect(files.includes("docs/claude.md")).toBe(includeClaude);
    expect(files.some((file) => file.endsWith(MERGE_SUFFIX) || file.endsWith(APPEND_SUFFIX))).toBe(false);
    // Merged files keep everything the base provided.
    expect(rootPkg.scripts.dev).toBeDefined();
    expect(envExample).toContain("DATABASE_URL=");
  });

  it("includes the contacts example only when chosen", async () => {
    const { projectDir } = await generateVariant();
    const files = await listFiles(projectDir);
    const schema = await readFile(path.join(projectDir, "packages/database/prisma/schema.prisma"), "utf8");

    expect(files.includes("packages/api-core/src/contacts.ts")).toBe(includeExample);
    expect(files.includes("apps/web/e2e/contacts.spec.ts")).toBe(includeExample);
    expect(schema.includes("model Contact")).toBe(includeExample);
    expect(files.some((file) => file.startsWith("packages/database/prisma/migrations/2"))).toBe(includeExample);
    expect(files.includes("apps/api/src/ai/summary.ts")).toBe(includeExample && includeClaude);
    // The generic parts are always there.
    expect(files).toContain("apps/web/src/components/getting-started.tsx");
    expect(files).toContain("apps/web/e2e/home.spec.ts");
  });

  it.runIf(!includeExample)("leaves no trace of the example in a minimal project", async () => {
    const { projectDir } = await generateVariant();

    for (const file of await listFiles(projectDir)) {
      if (file === "pnpm-lock.yaml") continue;
      const text = await readFile(path.join(projectDir, file), "utf8");
      expect(/contact/i.test(text), file).toBe(false);
    }
  });

  it("removes every conditional-block marker", async () => {
    const { projectDir } = await generateVariant();

    for (const file of await listFiles(projectDir)) {
      const text = await readFile(path.join(projectDir, file), "utf8");
      expect(/(?:<!--|\/\/) (?:if|end):[\w-]/.test(text), file).toBe(false);
    }
  });

  it("never mentions the Anthropic key or SDK in web app code", async () => {
    const { projectDir } = await generateVariant();
    // Code that runs in Next.js (and may reach the browser). The E2E setup in apps/web/e2e
    // only points the API at a fake Claude server, so it's checked separately below.
    const appCode = (await listFiles(projectDir)).filter(
      (f) => f.startsWith("apps/web/src/") || f === "apps/web/next.config.ts" || f === "apps/web/package.json",
    );

    expect(appCode.length).toBeGreaterThan(4);
    for (const file of appCode) {
      const text = await readFile(path.join(projectDir, file), "utf8");
      expect(/ANTHROPIC|anthropic-ai/.test(text), file).toBe(false);
    }
  });

  it("never gives E2E tests a real Claude key or the real API", async () => {
    const { projectDir } = await generateVariant();

    for (const file of (await listFiles(projectDir)).filter((f) => f.startsWith("apps/web/e2e/"))) {
      const text = await readFile(path.join(projectDir, file), "utf8");
      expect(text, file).not.toMatch(/sk-ant-|api\.anthropic\.com/);
      // Whatever sets a key for the E2E API must also point it at the fake server.
      if (/ANTHROPIC_API_KEY\s*:/.test(text)) expect(text, file).toMatch(/ANTHROPIC_BASE_URL\s*:/);
    }
  });

  it("documents only commands that exist", async () => {
    const { projectDir } = await generateVariant();
    const { scripts } = await readJson(path.join(projectDir, "package.json"));

    for (const doc of ["README.md", "AGENTS.md", "CLAUDE.md"]) {
      const text = await readFile(path.join(projectDir, doc), "utf8");
      // Commands in inline code (`pnpm x`), at the start of a code line, or chained with &&.
      for (const [, command] of text.matchAll(/(?:^|`|&& )pnpm ([a-z][\w:-]*)/gm)) {
        const builtIn = ["install", "add", "exec"].includes(command!);
        expect(builtIn || command! in scripts, `pnpm ${command} in ${doc}`).toBe(true);
      }
    }
  });

  it("documents only files that exist", async () => {
    const { projectDir } = await generateVariant();
    const docs = ["README.md", "AGENTS.md", "CLAUDE.md", "docs/deploy.md", ...(includeClaude ? ["docs/claude.md"] : [])];
    const missing: string[] = [];

    for (const doc of docs) {
      // Inline code outside fenced blocks that looks like a path: `apps/web/...`, `AGENTS.md`.
      const prose = (await readFile(path.join(projectDir, doc), "utf8")).replace(/```[\s\S]*?```/g, "");
      const paths = [...prose.matchAll(/`([\w[\]-][\w.[\]-]*(?:\/[\w.[\]-]+)+\/?|[\w-]+\.(?:md|ts|json|yaml))`/g)].map(
        ([, match]) => match!.replace(/\/$/, ""),
      );
      // Links to other docs, relative to the document: [text](AGENTS.md), [text](deploy.md)
      const links = [...prose.matchAll(/\]\(([\w./-]+)\)/g)].map(([, link]) => path.join(path.dirname(doc), link!));

      missing.push(...[...paths, ...links].filter((file) => !existsSync(path.join(projectDir, file))).map((f) => `${doc}: ${f}`));
    }
    expect(missing).toEqual([]);
  });

  it("includes the lockfile of its variant", async () => {
    const { projectDir } = await generateVariant();
    const lockfile = await readFile(path.join(projectDir, "pnpm-lock.yaml"), "utf8");
    const expected = await readFile(path.join(DEFAULT_TEMPLATES_DIR, lockfileFor({ stack, includeClaude })), "utf8");

    expect(lockfile).toBe(expected);
  });
});

describe("fragment merging", () => {
  /** Builds a tiny templates folder (base + api-fastify + claude) with the given files. */
  async function fakeTemplates(files: Record<string, string>) {
    const dir = path.join(parentDir, "templates");
    for (const fragment of ["base", "api-fastify", "claude"]) {
      await mkdir(path.join(dir, fragment), { recursive: true });
    }
    for (const [file, content] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(dir, file)), { recursive: true });
      await writeFile(path.join(dir, file), content);
    }
    return dir;
  }

  const generateFrom = (templatesDir: string) =>
    generateProject({
      projectName: "my-app",
      stack: "fastify",
      includeClaude: true,
      includeExample: false,
      parentDir,
      templatesDir,
      withoutLockfile: true,
    });

  it("deep-merges .merge files into JSON and appends .append files", async () => {
    const templatesDir = await fakeTemplates({
      "base/package.json": JSON.stringify({ name: "__PROJECT_NAME__", scripts: { dev: "a" }, private: true }),
      "base/.env.example": "A=1\n",
      "claude/package.json.merge": JSON.stringify({ scripts: { "ai:check": "b" } }),
      "claude/.env.example.append": "B=2\n",
    });

    const { projectDir } = await generateFrom(templatesDir);

    expect(await readJson(path.join(projectDir, "package.json"))).toEqual({
      name: "my-app",
      scripts: { dev: "a", "ai:check": "b" },
      private: true,
    });
    expect(await readFile(path.join(projectDir, ".env.example"), "utf8")).toBe("A=1\n\nB=2\n");
    expect(await listFiles(projectDir)).toEqual([".env.example", "package.json"]);
  });

  it("refuses a file provided by two fragments, leaving nothing behind", async () => {
    const templatesDir = await fakeTemplates({ "base/a.txt": "1", "claude/a.txt": "2" });

    await expect(generateFrom(templatesDir)).rejects.toThrow("Template conflict: a.txt is provided by two fragments");
    expect(await readdir(parentDir)).toEqual(["templates"]);
  });

  it("refuses to extend a file no earlier fragment created", async () => {
    const templatesDir = await fakeTemplates({ "claude/docs/x.md.append": "text" });

    await expect(generateFrom(templatesDir)).rejects.toThrow("nothing to extend at docs/x.md");
  });

  it("merges nested objects and replaces everything else", () => {
    expect(deepMerge({ a: { b: 1, c: [1] }, d: 1 }, { a: { c: [2], e: 3 }, d: "x" })).toEqual({
      a: { b: 1, c: [2], e: 3 },
      d: "x",
    });
  });
});

describe("safe generation", () => {
  it("renames _gitignore files to .gitignore", async () => {
    const files = await listFiles((await generate({ stack: "fastify", includeClaude: false, includeExample: true })).projectDir);

    expect(files).toContain(".gitignore");
    expect(files.some((file) => file.endsWith("_gitignore"))).toBe(false);
  });

  it("leaves an existing folder untouched", async () => {
    const existing = path.join(parentDir, "my-app");
    await mkdir(existing);
    await writeFile(path.join(existing, "important.txt"), "keep me");

    await expect(generate({ stack: "fastify", includeClaude: false, includeExample: true })).rejects.toBeInstanceOf(DestinationExistsError);

    expect(await readdir(existing)).toEqual(["important.txt"]);
    expect(await readFile(path.join(existing, "important.txt"), "utf8")).toBe("keep me");
    expect(await readdir(parentDir)).toEqual(["my-app"]); // no staging folder left
  });

  it("leaves an existing file untouched", async () => {
    await writeFile(path.join(parentDir, "my-app"), "a file, not a folder");

    await expect(generate({ stack: "express", includeClaude: false, includeExample: true })).rejects.toBeInstanceOf(DestinationExistsError);

    expect(await readFile(path.join(parentDir, "my-app"), "utf8")).toBe("a file, not a folder");
  });

  it("cleans up everything it created when generation fails", async () => {
    const failure = generateProject({
      projectName: "my-app",
      stack: "fastify",
      includeClaude: false,
      includeExample: true,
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
      includeExample: true,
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
      includeExample: true,
      parentDir,
      templatesDir: path.join(parentDir, "no-templates-here"),
    });

    await expect(result).rejects.toThrow(/Template fragment not found: base/);
    expect(existsSync(path.join(parentDir, "my-app"))).toBe(false);
    expect((await readdir(parentDir)).filter((name) => name.startsWith("."))).toEqual([]);
  });
});
