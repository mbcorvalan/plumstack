/**
 * Logic behind `pnpm ai:check`: one short, fixed request that proves the key and
 * model work. Every message goes through `report`, which removes the key, so the
 * key can never be printed even if an error message contained it.
 */
import Anthropic from "@anthropic-ai/sdk";
import {
  askClaude,
  ClaudeConfigError,
  ClaudeResponseError,
  ClaudeTimeoutError,
  createClaudeClient,
  loadClaudeConfig,
  type ClaudeConfig,
  type MessagesClient,
} from "./claude.js";

export const CHECK_PROMPT = "Reply with exactly one word: pong";
export const CHECK_TIMEOUT_MS = 20_000;

export interface CheckOptions {
  env?: NodeJS.ProcessEnv;
  /** Builds the client; tests replace it with a fake. */
  createClient?: (config: ClaudeConfig) => MessagesClient;
  timeoutMs?: number;
  log?: (line: string) => void;
}

/** Runs the check and returns the process exit code (0 = working). */
export async function runAiCheck(options: CheckOptions = {}): Promise<number> {
  const env = options.env ?? process.env;
  const createClient = options.createClient ?? createClaudeClient;
  const timeoutMs = options.timeoutMs ?? CHECK_TIMEOUT_MS;
  const log = options.log ?? console.log;

  let secret = "";
  const report = (line: string) => log(secret ? line.replaceAll(secret, "[redacted]") : line);

  let config: ClaudeConfig;
  try {
    config = loadClaudeConfig(env);
    secret = config.apiKey;
  } catch (error) {
    if (error instanceof ClaudeConfigError) {
      report(`✖ Claude is not configured. ${error.message}`);
      report("  Get a key at https://platform.claude.com/settings/keys, then run `pnpm ai:check` again.");
      return 1;
    }
    throw error;
  }

  report(`Asking ${config.model} for a short reply…`);
  try {
    const answer = await askClaude(createClient(config), CHECK_PROMPT, {
      model: config.model,
      maxTokens: 1024,
      timeoutMs,
    });
    report(`✔ Claude answered: ${answer.slice(0, 200)}`);
    return 0;
  } catch (error) {
    report(`✖ ${describeError(error, config)}`);
    return 1;
  }
}

/** Turns an error into a message that says what to fix. */
function describeError(error: unknown, config: ClaudeConfig): string {
  if (error instanceof ClaudeTimeoutError || error instanceof ClaudeResponseError) return error.message;
  // Most specific first: every SDK error class extends Anthropic.APIError.
  if (error instanceof Anthropic.AuthenticationError) {
    return "The API key was rejected (401). Check ANTHROPIC_API_KEY in .env.";
  }
  if (error instanceof Anthropic.PermissionDeniedError) {
    return "The API key is not allowed to use this model or feature (403).";
  }
  if (error instanceof Anthropic.NotFoundError) {
    return `Model "${config.model}" was not found or is not available to your account (404). Check ANTHROPIC_MODEL in .env.`;
  }
  if (error instanceof Anthropic.RateLimitError) {
    return "Rate limit or spend limit reached (429). Wait a moment, or check your plan's limits.";
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return "Could not reach the Anthropic API. Check your internet connection or proxy.";
  }
  if (error instanceof Anthropic.APIError) {
    return `The Anthropic API returned an error (${error.status ?? "no status"}): ${error.message}`;
  }
  return `Unexpected error: ${error instanceof Error ? error.message : String(error)}`;
}
