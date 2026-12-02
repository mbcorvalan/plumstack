import { z } from "zod";

const EnvSchema = z.object({
  DATABASE_URL: z.string().min(1, { error: "DATABASE_URL is required (copy .env.example to .env)" }),
  API_HOST: z.string().default("127.0.0.1"),
  API_PORT: z.coerce.number().int().min(1).max(65_535).default(4000),
});

export type Config = z.infer<typeof EnvSchema>;

/**
 * Reads and validates environment variables once at startup.
 * Failing fast here gives a clear message instead of a confusing error on the first request.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const result = EnvSchema.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues.map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`);
    throw new Error(`Invalid API configuration:\n${problems.join("\n")}`);
  }
  return result.data;
}
