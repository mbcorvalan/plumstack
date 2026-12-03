/**
 * Server-side Claude client. Only the API process imports this module: the key
 * never reaches the browser, and it is never put in a NEXT_PUBLIC_* variable.
 *
 * Configuration is read when a function runs, not when the API starts, so the
 * rest of the app (contacts, health) works with an empty ANTHROPIC_API_KEY.
 */
import Anthropic from "@anthropic-ai/sdk";

export const DEFAULT_TIMEOUT_MS = 30_000;

export interface ClaudeConfig {
  apiKey: string;
  model: string;
}

/** ANTHROPIC_API_KEY or ANTHROPIC_MODEL is missing. */
export class ClaudeConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ClaudeConfigError";
  }
}

/** The request took longer than the allowed time. */
export class ClaudeTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`Claude did not answer within ${timeoutMs / 1000} s`);
    this.name = "ClaudeTimeoutError";
  }
}

/** Claude answered, but not with usable text (refusal, empty or cut-off answer). */
export class ClaudeResponseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ClaudeResponseError";
  }
}

/** Reads the configuration from the environment. Throws ClaudeConfigError if incomplete. */
export function loadClaudeConfig(env: NodeJS.ProcessEnv = process.env): ClaudeConfig {
  const apiKey = env.ANTHROPIC_API_KEY?.trim() ?? "";
  const model = env.ANTHROPIC_MODEL?.trim() ?? "";
  const missing = [!apiKey && "ANTHROPIC_API_KEY", !model && "ANTHROPIC_MODEL"].filter(Boolean);

  if (missing.length > 0) {
    throw new ClaudeConfigError(
      `Missing ${missing.join(" and ")}. Set ${missing.length > 1 ? "them" : "it"} in the .env file at the project root.`,
    );
  }
  return { apiKey, model };
}

/** The part of the SDK client this module uses. Tests pass a fake with the same shape. */
export interface MessagesClient {
  messages: {
    create(
      params: Anthropic.MessageCreateParamsNonStreaming,
      options?: Anthropic.RequestOptions,
    ): Promise<Anthropic.Message>;
  };
}

/** The part of the SDK's streaming API this module uses. Tests pass a fake with the same shape. */
export interface StreamingClient {
  messages: {
    stream(params: Anthropic.MessageStreamParams, options?: Anthropic.RequestOptions): ClaudeEventStream;
  };
}

/** What `client.messages.stream()` returns: the events as they arrive, then the whole message. */
export interface ClaudeEventStream extends AsyncIterable<Anthropic.MessageStreamEvent> {
  finalMessage(): Promise<Anthropic.Message>;
}

/** The full SDK client (also usable for tools, streaming and structured outputs; see docs/claude.md). */
export function createClaudeClient(config: ClaudeConfig): Anthropic {
  // Retries (429, 5xx, network errors) are handled by the SDK.
  return new Anthropic({ apiKey: config.apiKey, maxRetries: 2 });
}

export interface AskOptions {
  model: string;
  system?: string;
  maxTokens?: number;
  timeoutMs?: number;
}

/**
 * Sends one prompt and returns the text of the answer.
 * Throws ClaudeTimeoutError, ClaudeResponseError, or the SDK's typed API errors.
 */
export async function askClaude(client: MessagesClient, prompt: string, options: AskOptions): Promise<string> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  // One deadline for the whole call, including the SDK's retries.
  const signal = AbortSignal.timeout(timeoutMs);

  let response: Anthropic.Message;
  try {
    response = await client.messages.create(
      {
        model: options.model,
        max_tokens: options.maxTokens ?? 16_000,
        ...(options.system ? { system: options.system } : {}),
        messages: [{ role: "user", content: prompt }],
      },
      { signal, timeout: timeoutMs },
    );
  } catch (error) {
    if (signal.aborted || error instanceof Anthropic.APIConnectionTimeoutError) {
      throw new ClaudeTimeoutError(timeoutMs);
    }
    throw error;
  }

  if (response.stop_reason === "refusal") {
    throw new ClaudeResponseError("Claude declined to answer this request");
  }
  const text = response.content
    .flatMap((block) => (block.type === "text" ? [block.text] : []))
    .join("")
    .trim();
  if (!text) {
    throw new ClaudeResponseError(`Claude returned no text (stop reason: ${response.stop_reason ?? "unknown"})`);
  }
  return text;
}

export interface StreamOptions extends AskOptions {
  /** Stops the request early, e.g. when the browser that asked goes away. */
  signal?: AbortSignal;
}

/**
 * Streams an answer. Resolves once Claude has started answering, so connection, key and
 * model errors are thrown here, before anything is sent to the browser. The returned
 * generator yields the text as it arrives; it throws ClaudeResponseError if the answer
 * ends in a refusal or is cut off, and ClaudeTimeoutError when `timeoutMs` (for the
 * whole answer) runs out.
 */
export async function streamClaude(
  client: StreamingClient,
  prompt: string,
  options: StreamOptions,
): Promise<AsyncGenerator<string, void, undefined>> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  const normalize = (error: unknown) =>
    timeout.aborted || error instanceof Anthropic.APIConnectionTimeoutError ? new ClaudeTimeoutError(timeoutMs) : error;

  const stream = client.messages.stream(
    {
      model: options.model,
      max_tokens: options.maxTokens ?? 16_000,
      ...(options.system ? { system: options.system } : {}),
      messages: [{ role: "user", content: prompt }],
    },
    { signal, timeout: timeoutMs },
  );
  const events = stream[Symbol.asyncIterator]();

  let first: IteratorResult<Anthropic.MessageStreamEvent>;
  try {
    first = await events.next();
  } catch (error) {
    throw normalize(error);
  }

  return (async function* () {
    try {
      for (let result = first; !result.done; result = await events.next()) {
        const event = result.value;
        if (event.type === "content_block_delta" && event.delta.type === "text_delta") yield event.delta.text;
      }
      const message = await stream.finalMessage();
      if (message.stop_reason === "refusal") throw new ClaudeResponseError("Claude declined to answer this request");
      if (message.stop_reason === "max_tokens") throw new ClaudeResponseError("The answer was cut off (max_tokens)");
    } catch (error) {
      throw normalize(error);
    }
  })();
}
