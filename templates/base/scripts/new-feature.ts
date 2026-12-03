/**
 * Generates a complete feature in this project: database model and functions, contract,
 * API routes, API tests, a web panel and a browser test, and registers each part.
 *
 *   pnpm new:feature task
 *   pnpm new:feature blog-post
 *   pnpm new:feature person --plural people
 *
 * Then: pnpm db:migrate:dev --name add_<plural> && pnpm check && pnpm test:e2e
 *
 * The code it writes is the same as "Build your first feature" in AGENTS.md: a list you
 * can add items to, each with a title. Edit the generated files to shape the feature;
 * this script only gives you a working, tested starting point.
 * Nothing is written if the name is invalid or any file it needs already exists.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export interface FeatureNames {
  /** blog-post */ kebab: string;
  /** blog-posts */ kebabPlural: string;
  /** blogPost */ camel: string;
  /** blogPosts */ camelPlural: string;
  /** BlogPost */ pascal: string;
  /** BlogPosts */ pascalPlural: string;
  /** blog_posts (table name) */ snakePlural: string;
  /** Blog post */ label: string;
  /** Blog posts */ labelPlural: string;
}

const NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
/** Names whose routes or files already exist in every project. */
const RESERVED = new Set(["health", "feature", "features", "probe", "test", "testing", "generated"]);

export function pluralize(word: string): string {
  if (/[^aeiou]y$/.test(word)) return `${word.slice(0, -1)}ies`;
  if (/(s|x|z|ch|sh)$/.test(word)) return `${word}es`;
  return `${word}s`;
}

/** Returns the names, or an error message for an unusable name. */
export function featureNames(name: string, plural?: string): FeatureNames | string {
  if (!NAME.test(name)) {
    return `"${name}" is not a valid name: use lowercase letters, digits and dashes, starting with a letter (e.g. task, blog-post).`;
  }
  const kebabPlural = plural ?? pluralize(name);
  if (!NAME.test(kebabPlural)) return `"${kebabPlural}" is not a valid plural: same rules as the name.`;
  if (kebabPlural === name) return `The plural must differ from the name (got "${name}" for both); pass another one with --plural.`;
  if (RESERVED.has(name) || RESERVED.has(kebabPlural)) return `"${name}" is already used by the project; pick another name.`;

  const words = (kebab: string) => kebab.split("-");
  const cap = (word: string) => word[0]!.toUpperCase() + word.slice(1);
  const pascalOf = (kebab: string) => words(kebab).map(cap).join("");
  const camelOf = (kebab: string) => {
    const pascal = pascalOf(kebab);
    return pascal[0]!.toLowerCase() + pascal.slice(1);
  };
  const labelOf = (kebab: string) => cap(words(kebab).join(" "));

  return {
    kebab: name,
    kebabPlural,
    camel: camelOf(name),
    camelPlural: camelOf(kebabPlural),
    pascal: pascalOf(name),
    pascalPlural: pascalOf(kebabPlural),
    snakePlural: words(kebabPlural).join("_"),
    label: labelOf(name),
    labelPlural: labelOf(kebabPlural),
  };
}

/** Every file the feature creates, and the lines it adds to existing files. */
export function featureFiles(n: FeatureNames): { create: Record<string, string>; append: Record<string, string> } {
  const create: Record<string, string> = {
    [`packages/database/src/${n.kebabPlural}.ts`]: `import type { Database } from "./client.js";
import type { ${n.pascal} } from "./generated/prisma/client.js";

export type { ${n.pascal} };

export function create${n.pascal}(db: Database, data: { title: string }): Promise<${n.pascal}> {
  return db.${n.camel}.create({ data });
}

export function list${n.pascalPlural}(db: Database): Promise<${n.pascal}[]> {
  return db.${n.camel}.findMany({ orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 100 });
}
`,

    [`packages/contracts/src/${n.kebabPlural}.ts`]: `import { z } from "zod";

export const Create${n.pascal}Input = z.object(
  { title: z.string().trim().min(1, { error: "Title is required" }).max(200, { error: "Title is too long" }) },
  { error: "Request body must be a JSON object with a title" },
);
export type Create${n.pascal}Input = z.infer<typeof Create${n.pascal}Input>;

export const ${n.pascal} = z.object({ id: z.uuid(), title: z.string(), createdAt: z.iso.datetime() });
export type ${n.pascal} = z.infer<typeof ${n.pascal}>;

export const ${n.pascal}List = z.object({ ${n.camelPlural}: z.array(${n.pascal}) });
export type ${n.pascal}List = z.infer<typeof ${n.pascal}List>;
`,

    [`packages/api-core/src/${n.kebabPlural}.ts`]: `import { Create${n.pascal}Input, ${n.pascal}, ${n.pascal}List, toValidationError } from "@app/contracts";
import { create${n.pascal}, list${n.pascalPlural}, type ${n.pascal} as ${n.pascal}Record } from "@app/database";
import { parseJsonBody } from "./body.ts";
import { handleInvalidBody } from "./handlers.ts";
import type { Route } from "./routes.ts";

const to${n.pascal} = (${n.camel}: ${n.pascal}Record): ${n.pascal} => ({
  id: ${n.camel}.id,
  title: ${n.camel}.title,
  createdAt: ${n.camel}.createdAt.toISOString(),
});

export const ${n.camel}Routes: Route[] = [
  {
    method: "GET",
    path: "/api/${n.kebabPlural}",
    handle: async (db) => ({ status: 200, body: { ${n.camelPlural}: (await list${n.pascalPlural}(db)).map(to${n.pascal}) } }),
    docs: {
      summary: "List ${n.labelPlural.toLowerCase()}, newest first",
      tag: "${n.labelPlural}",
      responses: { 200: { description: "The newest ${n.labelPlural.toLowerCase()}", schema: ${n.pascal}List } },
    },
  },
  {
    method: "POST",
    path: "/api/${n.kebabPlural}",
    handle: async (db, request) => {
      const json = parseJsonBody(request.rawBody);
      if (!json.ok) return handleInvalidBody();
      const parsed = Create${n.pascal}Input.safeParse(json.value);
      if (!parsed.success) return { status: 400, body: toValidationError(parsed.error) };
      return { status: 201, body: to${n.pascal}(await create${n.pascal}(db, parsed.data)) };
    },
    docs: {
      summary: "Create a ${n.label.toLowerCase()}",
      tag: "${n.labelPlural}",
      body: Create${n.pascal}Input,
      responses: {
        201: { description: "The new ${n.label.toLowerCase()}", schema: ${n.pascal} },
        400: { description: "Invalid body (see error.fields)" },
      },
    },
  },
];
`,

    [`apps/api/src/${n.kebabPlural}.test.ts`]: `import { ${n.camel}Routes } from "@app/api-core";
import { createTestDatabase, resetDatabase } from "@app/database/testing";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startTestServer } from "./test/server.js";

describe("${n.kebabPlural} API", () => {
  const db = createTestDatabase();
  let server: Awaited<ReturnType<typeof startTestServer>>;

  beforeAll(async () => {
    server = await startTestServer(db, { routes: ${n.camel}Routes });
  });
  beforeEach(() => resetDatabase(db));
  afterAll(async () => {
    await server.close();
    await db.$disconnect();
  });

  const post = (body: unknown) =>
    fetch(\`\${server.baseUrl}/api/${n.kebabPlural}\`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  it("creates a ${n.label.toLowerCase()} and lists it", async () => {
    expect((await post({ title: "  First one " })).status).toBe(201);

    const list = (await (await fetch(\`\${server.baseUrl}/api/${n.kebabPlural}\`)).json()) as { ${n.camelPlural}: { title: string }[] };
    expect(list.${n.camelPlural}.map((${n.camel}) => ${n.camel}.title)).toEqual(["First one"]);
  });

  it("rejects an empty title with 400", async () => {
    const response = await post({ title: "" });

    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: { fields?: Record<string, string[]> } };
    expect(body.error.fields).toEqual({ title: ["Title is required"] });
  });
});
`,

    [`apps/web/src/components/${n.kebabPlural}.tsx`]: `"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ${n.pascal}, ${n.pascal}List } from "@app/contracts";
import { request } from "@/lib/api";

export function ${n.pascalPlural}() {
  const [${n.camelPlural}, set${n.pascalPlural}] = useState<${n.pascal}[]>([]);
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string>();

  // Load once. The request runs inside the effect and state is only set when it answers.
  useEffect(() => {
    let cancelled = false;
    async function load() {
      const result = await request("/api/${n.kebabPlural}", ${n.pascal}List, { cache: "no-store" });
      if (cancelled) return;
      if (result.ok) set${n.pascalPlural}(result.data.${n.camelPlural});
      else setError(result.error.message);
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  async function add(event: FormEvent) {
    event.preventDefault();
    const result = await request("/api/${n.kebabPlural}", ${n.pascal}, { method: "POST", body: JSON.stringify({ title }) });
    if (!result.ok) return setError(result.error.fields?.title?.[0] ?? result.error.message);
    setTitle("");
    setError(undefined);
    set${n.pascalPlural}((current) => [result.data, ...current]); // newest first, like the API
  }

  return (
    <section aria-labelledby="${n.kebabPlural}-title" className="flex flex-col gap-4">
      <h2 id="${n.kebabPlural}-title" className="text-lg font-semibold">
        ${n.labelPlural}
      </h2>
      <form onSubmit={add} className="flex gap-2">
        <label htmlFor="${n.kebab}-title" className="sr-only">
          Title
        </label>
        <input
          id="${n.kebab}-title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          className="flex-1 rounded-lg border border-lavender/30 bg-transparent px-3 py-2"
        />
        <button type="submit" className="rounded-lg bg-lavender px-4 py-2 font-medium text-plum">
          Add ${n.label.toLowerCase()}
        </button>
      </form>
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      <ul data-testid="${n.kebab}-list">
        {${n.camelPlural}.map((${n.camel}) => (
          <li key={${n.camel}.id}>{${n.camel}.title}</li>
        ))}
      </ul>
    </section>
  );
}
`,

    [`apps/web/e2e/${n.kebabPlural}.spec.ts`]: `import { expect, test } from "@playwright/test";
import { resetTestDatabase } from "./db";

test.beforeEach(() => {
  resetTestDatabase();
});

test("adds a ${n.label.toLowerCase()} that is still there after reloading", async ({ page }) => {
  await page.goto("/");
  // Scoped to this feature's panel, so other panels with a "Title" field don't get in the way.
  const panel = page.getByRole("region", { name: "${n.labelPlural}" });
  await panel.getByLabel("Title").fill("First one");
  await panel.getByRole("button", { name: "Add ${n.label.toLowerCase()}" }).click();

  await expect(panel.getByTestId("${n.kebab}-list")).toContainText("First one");
  await page.reload();
  await expect(panel.getByTestId("${n.kebab}-list")).toContainText("First one");
});
`,
  };

  const append: Record<string, string> = {
    "packages/database/prisma/schema.prisma": `
model ${n.pascal} {
  id        String   @id @default(uuid(7)) @db.Uuid
  title     String   @db.VarChar(200)
  createdAt DateTime @default(now()) @map("created_at") @db.Timestamptz(3)

  @@map("${n.snakePlural}")
}
`,
    "packages/database/src/index.ts": `export { create${n.pascal}, list${n.pascalPlural}, type ${n.pascal} } from "./${n.kebabPlural}.js";\n`,
    "packages/contracts/src/index.ts": `export * from "./${n.kebabPlural}.ts";\n`,
    "packages/api-core/src/index.ts": `export { ${n.camel}Routes } from "./${n.kebabPlural}.ts";\n`,
    "apps/api/src/features.ts": `\n// ${n.labelPlural} (pnpm new:feature ${n.kebab})\nimport { ${n.camel}Routes } from "@app/api-core";\nfeatureRoutes.push(...${n.camel}Routes);\n`,
    "apps/web/src/features.tsx": `\n// ${n.labelPlural} (pnpm new:feature ${n.kebab})\nimport { ${n.pascalPlural} } from "./components/${n.kebabPlural}";\nfeaturePanels.push(${n.pascalPlural});\n`,
  };

  return { create, append };
}

/** Problems that would make the generated code clash with what's already in the project. */
export function conflicts(root: string, n: FeatureNames, files: ReturnType<typeof featureFiles>): string[] {
  const problems = Object.keys(files.create)
    .filter((file) => existsSync(path.join(root, file)))
    .map((file) => `${file} already exists`);
  for (const file of Object.keys(files.append)) {
    if (!existsSync(path.join(root, file))) problems.push(`${file} is missing (is this a Plumstack project?)`);
  }
  const schemaFile = path.join(root, "packages/database/prisma/schema.prisma");
  if (existsSync(schemaFile)) {
    const schema = readFileSync(schemaFile, "utf8");
    if (new RegExp(`^model ${n.pascal}\\s*\\{`, "m").test(schema)) problems.push(`schema.prisma already has a model ${n.pascal}`);
    if (new RegExp(`@@map\\("${n.snakePlural}"\\)`).test(schema)) problems.push(`schema.prisma already maps a table "${n.snakePlural}"`);
  }
  return problems;
}

export function writeFeature(root: string, files: ReturnType<typeof featureFiles>): void {
  for (const [file, content] of Object.entries(files.create)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  for (const [file, content] of Object.entries(files.append)) {
    const target = path.join(root, file);
    const current = readFileSync(target, "utf8");
    appendFileSync(target, current.endsWith("\n") ? content : `\n${content}`);
  }
}

function main(argv: string[]): number {
  const args = [...argv];
  const pluralIndex = args.indexOf("--plural");
  const plural = pluralIndex === -1 ? undefined : args.splice(pluralIndex, 2)[1];
  const [name, ...extra] = args;
  if (!name || extra.length > 0 || (pluralIndex !== -1 && !plural)) {
    console.error("Usage: pnpm new:feature <name> [--plural <plural>]   e.g. pnpm new:feature task");
    return 1;
  }

  const names = featureNames(name, plural);
  if (typeof names === "string") {
    console.error(names);
    return 1;
  }

  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const files = featureFiles(names);
  const problems = conflicts(root, names, files);
  if (problems.length > 0) {
    console.error(`Nothing was changed:\n${problems.map((problem) => `  - ${problem}`).join("\n")}`);
    return 1;
  }

  writeFeature(root, files);
  console.log(`Created the "${names.labelPlural}" feature:\n`);
  for (const file of Object.keys(files.create)) console.log(`  + ${file}`);
  for (const file of Object.keys(files.append)) console.log(`  ~ ${file}`);
  console.log(`
Next:
  pnpm db:migrate:dev --name add_${names.snakePlural}   # create the table and regenerate the Prisma client
  pnpm check && pnpm test:e2e                  # everything still passes, including the new tests
  pnpm dev                                     # the panel is on the home page

Then shape it: fields in schema.prisma and the contract, routes in packages/api-core/src/${names.kebabPlural}.ts,
the screen in apps/web/src/components/${names.kebabPlural}.tsx.`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
