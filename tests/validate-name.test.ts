import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { checkDestination, MAX_NAME_LENGTH, validateProjectName } from "../src/validate-name.ts";

describe("validateProjectName", () => {
  it.each(["my-app", "app", "app2", "my-cool-app-3", "a", "a".repeat(MAX_NAME_LENGTH)])("accepts %j", (name) => {
    expect(validateProjectName(name)).toBeUndefined();
  });

  it.each([
    ["empty", "", /Enter a project name/],
    ["only spaces", "   ", /Enter a project name/],
    ["surrounding spaces", " my-app ", /spaces/],
    ["relative path", "../my-app", /without \/ or \\/],
    ["nested path", "apps/my-app", /without \/ or \\/],
    ["Windows separator", "apps\\my-app", /without \/ or \\/],
    ["POSIX absolute path", "/tmp/my-app", /not a path/],
    ["Windows absolute path", "C:\\my-app", /not a path/],
    ["drive-relative path", "C:my-app", /not a path/],
    ["dot", ".", /new folder name/],
    ["dot dot", "..", /new folder name/],
    ["uppercase", "My-App", /lowercase/],
    ["underscore", "my_app", /lowercase/],
    ["space inside", "my app", /lowercase/],
    ["leading hyphen", "-my-app", /lowercase/],
    ["trailing hyphen", "my-app-", /lowercase/],
    ["double hyphen", "my--app", /lowercase/],
    ["dot inside", "my.app", /lowercase/],
    ["too long", "a".repeat(MAX_NAME_LENGTH + 1), /at most/],
  ])("rejects %s (%j)", (_label, name, message) => {
    expect(validateProjectName(name)).toMatch(message);
  });

  it.each(["con", "CON", "prn", "aux", "nul", "com1", "com9", "lpt1", "lpt9", "nul.txt"])(
    "rejects the Windows reserved name %j",
    (name) => {
      expect(validateProjectName(name)).toMatch(/reserved name on Windows/);
    },
  );

  it.each(["console", "connect", "auxiliary", "com10"])("accepts %j (only looks like a reserved name)", (name) => {
    expect(validateProjectName(name)).toBeUndefined();
  });
});

describe("checkDestination", () => {
  const parent = mkdtempSync(path.join(tmpdir(), "plumstack-dest-"));
  mkdirSync(path.join(parent, "existing-folder"));
  writeFileSync(path.join(parent, "existing-file"), "");

  afterAll(() => rmSync(parent, { recursive: true, force: true }));

  it("accepts a name that doesn't exist yet", () => {
    expect(checkDestination(parent, "new-app")).toBeUndefined();
  });

  it.each(["existing-folder", "existing-file"])("rejects %j because it already exists", (name) => {
    expect(checkDestination(parent, name)).toMatch(/already exists/);
  });
});
