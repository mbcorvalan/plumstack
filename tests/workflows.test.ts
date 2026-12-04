import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.join(import.meta.dirname, "..");

/** Every `uses: owner/action@ref # comment` in the workflows of a folder. */
async function actionsIn(dir: string): Promise<{ file: string; action: string; ref: string }[]> {
  const found = [];
  for (const file of await readdir(dir)) {
    const text = await readFile(path.join(dir, file), "utf8");
    for (const match of text.matchAll(/uses:\s*([\w.-]+\/[\w./-]+)@(\S+)/g)) {
      found.push({ file, action: match[1]!, ref: match[2]! });
    }
  }
  return found;
}

describe("GitHub Actions in the generated project", () => {
  it("are pinned to the same commits as the generator's workflows, which Dependabot keeps up to date", async () => {
    const generator = await actionsIn(path.join(ROOT, ".github/workflows"));
    const pinned = new Map(generator.map(({ action, ref }) => [action, ref]));
    const template = await actionsIn(path.join(ROOT, "templates/base/.github/workflows"));

    expect(template.length).toBeGreaterThan(0);
    for (const { file, action, ref } of template) {
      expect(ref, `${file}: ${action} must be pinned to a full commit SHA`).toMatch(/^[0-9a-f]{40}$/);
      expect(ref, `${file}: ${action} must use the same commit as the generator's workflows`).toBe(pinned.get(action));
    }
  });

  it("are pinned to full commit SHAs in the generator's workflows too", async () => {
    for (const { file, action, ref } of await actionsIn(path.join(ROOT, ".github/workflows"))) {
      expect(ref, `${file}: ${action}`).toMatch(/^[0-9a-f]{40}$/);
    }
  });
});

describe("Node.js version of the generated project", () => {
  it("is the same major version in .nvmrc, engines, the Dockerfile and the Dev Container", async () => {
    const base = path.join(ROOT, "templates/base");
    const read = (file: string) => readFile(path.join(base, file), "utf8");
    const nvmrc = (await read(".nvmrc")).trim();
    const engines = JSON.parse(await read("package.json")).engines.node as string;
    const dockerfile = (await read("Dockerfile")).match(/NODE_IMAGE=node:(\d+)\./)?.[1];
    const devcontainer = (await read(".devcontainer/devcontainer.json")).match(/javascript-node:\d+-(\d+)-/)?.[1];

    expect(engines).toBe(`>=${nvmrc} <${Number(nvmrc) + 1}`);
    expect(dockerfile).toBe(nvmrc);
    expect(devcontainer).toBe(nvmrc);
  });
});
