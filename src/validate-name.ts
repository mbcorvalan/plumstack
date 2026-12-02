import { existsSync } from "node:fs";
import path from "node:path";

export const MAX_NAME_LENGTH = 50;

// Device names Windows reserves in every folder (also with an extension, e.g. "con.txt").
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$/i;

// Lowercase words separated by single hyphens: valid as a folder name on every OS,
// as an npm package name and as a Docker Compose project name.
const SIMPLE_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/**
 * Checks that `name` is a simple folder name we can safely create.
 * Returns an error message for the user, or `undefined` when the name is valid.
 */
export function validateProjectName(name: string): string | undefined {
  if (name.trim() === "") return "Enter a project name.";
  if (name !== name.trim()) return "Remove the spaces at the start or end of the name.";
  if (path.isAbsolute(name) || /^[a-zA-Z]:/.test(name)) {
    return "Use a folder name, not a path (e.g. my-app).";
  }
  if (/[\\/]/.test(name)) return "Use a folder name without / or \\ (e.g. my-app).";
  if (name === "." || name === "..") return "Use a new folder name (e.g. my-app).";
  if (WINDOWS_RESERVED.test(name)) return `"${name}" is a reserved name on Windows. Pick another one.`;
  if (name.length > MAX_NAME_LENGTH) return `Use at most ${MAX_NAME_LENGTH} characters.`;
  if (!SIMPLE_NAME.test(name)) {
    return "Use lowercase letters, numbers and single hyphens, starting and ending with a letter or number (e.g. my-app).";
  }
  return undefined;
}

/** Returns an error message if something already exists at the destination. */
export function checkDestination(parentDir: string, name: string): string | undefined {
  return existsSync(path.join(parentDir, name))
    ? `A file or folder named "${name}" already exists here. Pick another name or remove it first.`
    : undefined;
}
