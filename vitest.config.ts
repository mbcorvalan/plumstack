import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Only the generator's own tests. Tests inside templates/ run in generated projects.
    include: ["tests/**/*.test.ts"],
    environment: "node",
    testTimeout: 30_000,
  },
});
