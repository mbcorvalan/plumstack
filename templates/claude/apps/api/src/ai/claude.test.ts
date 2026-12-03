import { once } from "node:events";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import Anthropic from "@anthropic-ai/sdk";
import { loadConfig } from "@app/api-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runAiCheck, CHECK_PROMPT } from "./check.js";
import {
  askClaude,
  ClaudeConfigError,
  ClaudeResponseError,
  ClaudeTimeoutError,
  loadClaudeConfig,
  type MessagesClient,
} from "./claude.js";

// No test here calls the real Anthropic API: every client is a fake or points at a local server.
const KEY = "sk-ant-test-0123456789-secret";
const ENV = { ANTHROPIC_API_KEY: KEY, ANTHROPIC_MODEL: "claude-test-model" };

function message(overrides: Partial<Anthropic.Message> = {}): Anthropic.Message {
  return {
    id: "msg_test",
    type: "message",
    role: "assistant",
    model: "claude-test-model",
    content: [{ type: "text", text: "pong", citations: null }],
    stop_reason: "end_turn",
    stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 2 },
    ...overrides,
  } as Anthropic.Message;
}

/** A fake client whose `messages.create` is the given function. */
const fakeClient = (create: MessagesClient["messages"]["create"]): MessagesClient => ({ messages: { create } });

/** Runs the check and returns its exit code and everything it printed. */
async function check(options: Parameters<typeof runAiCheck>[0] = {}) {
  const lines: string[] = [];
  const code = await runAiCheck({ env: ENV, ...options, log: (line) => lines.push(line) });
  return { code, output: lines.join("\n") };
}

describe("loadClaudeConfig", () => {
  it("returns the trimmed key and model", () => {
    expect(loadClaudeConfig({ ANTHROPIC_API_KEY: ` ${KEY} `, ANTHROPIC_MODEL: " m " })).toEqual({
      apiKey: KEY,
      model: "m",
    });
  });

  it.each([
    [{}, "Missing ANTHROPIC_API_KEY and ANTHROPIC_MODEL"],
    [{ ANTHROPIC_MODEL: "m", ANTHROPIC_API_KEY: "  " }, "Missing ANTHROPIC_API_KEY."],
    [{ ANTHROPIC_API_KEY: KEY }, "Missing ANTHROPIC_MODEL."],
  ])("names what is missing in %o", (env, message) => {
    expect(() => loadClaudeConfig(env)).toThrow(ClaudeConfigError);
    expect(() => loadClaudeConfig(env)).toThrow(message);
  });
});

describe("askClaude", () => {
  it("sends the prompt to the configured model and returns the text", async () => {
    const create = vi.fn(async () => message());

    await expect(askClaude(fakeClient(create), "hi", { model: "claude-test-model" })).resolves.toBe("pong");
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ model: "claude-test-model", messages: [{ role: "user", content: "hi" }] }),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it("turns a refusal into a ClaudeResponseError", async () => {
    const client = fakeClient(async () => message({ stop_reason: "refusal", content: [] }));

    await expect(askClaude(client, "hi", { model: "m" })).rejects.toBeInstanceOf(ClaudeResponseError);
  });

  it("turns an answer without text into a ClaudeResponseError", async () => {
    const client = fakeClient(async () => message({ stop_reason: "max_tokens", content: [] }));

    await expect(askClaude(client, "hi", { model: "m" })).rejects.toThrow("no text (stop reason: max_tokens)");
  });

  it("gives up after the timeout", async () => {
    // Never answers; only stops when the request is aborted, like the real SDK.
    const client = fakeClient(
      (_params, options) =>
        new Promise((_resolve, reject) => {
          options?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    );

    await expect(askClaude(client, "hi", { model: "m", timeoutMs: 50 })).rejects.toBeInstanceOf(ClaudeTimeoutError);
  });
});

describe("pnpm ai:check", () => {
  it("fails with a clear message when the key is missing, without calling the API", async () => {
    const createClient = vi.fn();

    const { code, output } = await check({ env: { ANTHROPIC_MODEL: "m" }, createClient });

    expect(code).toBe(1);
    expect(output).toContain("Claude is not configured. Missing ANTHROPIC_API_KEY");
    expect(createClient).not.toHaveBeenCalled();
  });

  it("passes when Claude answers", async () => {
    const create = vi.fn(async () => message());

    const { code, output } = await check({ createClient: () => fakeClient(create) });

    expect(code).toBe(0);
    expect(output).toContain("✔ Claude answered: pong");
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ messages: [{ role: "user", content: CHECK_PROMPT }] }),
      expect.anything(),
    );
  });

  it("reports a timeout as a handled error", async () => {
    const neverAnswers = fakeClient(
      (_params, options) =>
        new Promise((_resolve, reject) => options?.signal?.addEventListener("abort", () => reject(new Error("x")))),
    );

    const { code, output } = await check({ createClient: () => neverAnswers, timeoutMs: 50 });

    expect(code).toBe(1);
    expect(output).toContain("did not answer within");
  });

  it("never prints the key, even when an error message contains it", async () => {
    const leaky = fakeClient(async () => {
      throw new Error(`proxy rejected key ${KEY}`);
    });

    const failure = await check({ createClient: () => leaky });
    const success = await check({ createClient: () => fakeClient(async () => message()) });

    expect(failure.output).toContain("[redacted]");
    expect(failure.output).not.toContain(KEY);
    expect(success.output).not.toContain(KEY);
  });

  describe("with the real SDK against a local fake API", () => {
    let server: Server | undefined;

    afterEach(async () => {
      server?.close();
      server = undefined;
    });

    /** Starts a local server that answers every request with `status` and `body`. */
    async function fakeApi(status: number, body: unknown) {
      server = createServer((_req, res) => {
        res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
      });
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      const baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      return () => new Anthropic({ apiKey: KEY, baseURL, maxRetries: 0 });
    }

    const apiError = (type: string, msg: string) => ({ type: "error", error: { type, message: msg } });

    it("passes on a valid response", async () => {
      const { code, output } = await check({ createClient: await fakeApi(200, message()) });

      expect(code).toBe(0);
      expect(output).toContain("pong");
    });

    it("explains a rejected key", async () => {
      const createClient = await fakeApi(401, apiError("authentication_error", "invalid x-api-key"));

      const { code, output } = await check({ createClient });

      expect(code).toBe(1);
      expect(output).toContain("The API key was rejected (401)");
      expect(output).not.toContain(KEY);
    });

    it("explains an unknown model", async () => {
      const createClient = await fakeApi(404, apiError("not_found_error", "model: claude-test-model"));

      const { code, output } = await check({ createClient });

      expect(code).toBe(1);
      expect(output).toContain('Model "claude-test-model" was not found');
    });
  });
});

describe("the rest of the API without Claude", () => {
  it("starts with no Anthropic variables at all", () => {
    // The rest of the API only needs the database: Claude settings are read on use, not at startup.
    expect(() => loadConfig({ DATABASE_URL: "postgresql://localhost/app" })).not.toThrow();
  });
});
