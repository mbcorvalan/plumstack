import { describe, expect, it } from "vitest";
import { allVariants, applyConditionalBlocks, fragmentsFor, variantName, type ProjectOptions } from "../src/templates.ts";

const withExample: ProjectOptions = { stack: "fastify", includeClaude: false, includeExample: true };
const minimal: ProjectOptions = { ...withExample, includeExample: false };

describe("fragmentsFor", () => {
  it.each([
    [{ stack: "fastify", includeClaude: false, includeExample: true }, ["base", "api-fastify", "example"]],
    [{ stack: "express", includeClaude: true, includeExample: true }, ["base", "api-express", "example", "claude", "claude-example"]],
    [{ stack: "fastify", includeClaude: true, includeExample: false }, ["base", "api-fastify", "claude"]],
    [{ stack: "express", includeClaude: false, includeExample: false }, ["base", "api-express"]],
  ] as const)("%j → %j", (options, fragments) => {
    expect(fragmentsFor(options)).toEqual(fragments);
  });
});

describe("variantName", () => {
  it("names all eight variants uniquely", () => {
    const names = allVariants().map(variantName);

    expect(names).toHaveLength(8);
    expect(new Set(names).size).toBe(8);
    expect(names).toContain("fastify");
    expect(names).toContain("express-claude-minimal");
  });
});

describe("applyConditionalBlocks", () => {
  const markdown = ["A", "<!-- if:example -->", "B", "<!-- end:example -->", "<!-- if:minimal -->", "C", "<!-- end:minimal -->", "D", ""].join("\n");

  it("keeps the blocks whose condition holds and drops the marker lines", () => {
    expect(applyConditionalBlocks(markdown, withExample)).toBe("A\nB\nD\n");
    expect(applyConditionalBlocks(markdown, minimal)).toBe("A\nC\nD\n");
  });

  it("supports // markers in code and Windows line endings", () => {
    const code = "const a = 1;\r\n  // if:claude\r\n  claude();\r\n  // end:claude\r\nconst b = 2;\r\n";

    expect(applyConditionalBlocks(code, withExample)).toBe("const a = 1;\r\nconst b = 2;\r\n");
    expect(applyConditionalBlocks(code, { ...withExample, includeClaude: true })).toBe(
      "const a = 1;\r\n  claude();\r\nconst b = 2;\r\n",
    );
  });

  it("leaves text without markers untouched", () => {
    const text = "// a normal comment about if: statements\n<!-- a comment -->\n";
    expect(applyConditionalBlocks(text, withExample)).toBe(text);
  });

  it("rejects an unknown condition", () => {
    expect(() => applyConditionalBlocks("<!-- if:nope -->\nx\n<!-- end:nope -->\n", withExample)).toThrow(
      "Unknown template condition: nope",
    );
  });
});
