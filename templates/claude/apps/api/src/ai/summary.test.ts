import Anthropic from "@anthropic-ai/sdk";
import { isStreamResult, type Route } from "@app/api-core";
import { ApiError, NDJSON_CONTENT_TYPE, SUMMARY_MAX_CONTACTS, SummaryEvent } from "@app/contracts";
import { createContact } from "@app/database";
import { createTestDatabase, resetDatabase } from "@app/database/testing";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startFakeClaudeApi, type FakeClaudeApi } from "../test/fake-claude-api.js";
import { startTestServer } from "../test/server.js";
import type { ClaudeEventStream, StreamingClient } from "./claude.js";
import { contactsSummaryRoute, SUMMARY_LIMITS, SUMMARY_PATH, SUMMARY_SYSTEM_PROMPT } from "./summary.js";

// No test here calls the real Anthropic API: clients are fakes or point at a local server.
const db = createTestDatabase();
const ENV = { ANTHROPIC_API_KEY: "sk-ant-test-secret", ANTHROPIC_MODEL: "claude-test-model" };

beforeEach(async () => {
  await resetDatabase(db);
});

afterAll(async () => {
  await db.$disconnect();
});

async function seed(count = 2) {
  for (let i = 0; i < count; i++) await createContact(db, { name: `Person ${i}`, email: `p${i}@example.com` });
}

interface FakeOptions {
  pieces?: string[];
  stopReason?: Anthropic.Message["stop_reason"];
  /** Thrown instead of the first event (like a 401 or a refused connection). */
  failAtStart?: Error;
  /** Thrown after all pieces (like a dropped connection). */
  failAfterPieces?: Error;
  /** Never sends anything; only stops when the request is aborted. */
  hang?: boolean;
}

/** A fake SDK client whose stream sends `pieces` as text deltas. Records what it was called with. */
function fakeClient(options: FakeOptions = {}) {
  const calls: { params: Anthropic.MessageStreamParams; signal?: AbortSignal | null }[] = [];
  const client: StreamingClient = {
    messages: {
      stream(params, requestOptions): ClaudeEventStream {
        const signal = requestOptions?.signal ?? undefined;
        calls.push({ params, signal });
        return {
          async *[Symbol.asyncIterator]() {
            if (options.hang) {
              await new Promise((_resolve, reject) => signal?.addEventListener("abort", () => reject(new Error("aborted"))));
            }
            if (options.failAtStart) throw options.failAtStart;
            yield { type: "message_start", message: {} } as Anthropic.MessageStreamEvent;
            for (const text of options.pieces ?? ["- Summary."]) {
              if (signal?.aborted) throw new Error("aborted");
              yield { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } } as Anthropic.MessageStreamEvent;
            }
            if (options.failAfterPieces) throw options.failAfterPieces;
          },
          finalMessage: async () => ({ stop_reason: options.stopReason ?? "end_turn" }) as Anthropic.Message,
        };
      },
    },
  };
  return { client, calls };
}

/** Calls the route like an adapter would and reads the whole response. */
async function call(route: Route, signal = new AbortController().signal, clientKey = "203.0.113.1") {
  const result = await route.handle(db, { params: {}, query: "", rawBody: undefined, signal, clientKey });
  if (!isStreamResult(result)) return { status: result.status, body: result.body, events: [] as SummaryEvent[] };

  let text = "";
  for await (const chunk of result.stream) text += chunk;
  const events = text
    .trim()
    .split("\n")
    .map((line) => SummaryEvent.parse(JSON.parse(line)));
  return { status: result.status, contentType: result.contentType, body: undefined, events };
}

const route = (options: FakeOptions = {}, extra: Parameters<typeof contactsSummaryRoute>[0] = {}) => {
  const fake = fakeClient(options);
  return { route: contactsSummaryRoute({ env: ENV, createClient: () => fake.client, ...extra }), calls: fake.calls };
};

describe("contacts summary route", () => {
  it("answers 503 without calling Claude when it isn't configured", async () => {
    const createClient = vi.fn();

    const { status, body } = await call(contactsSummaryRoute({ env: { ANTHROPIC_MODEL: "m" }, createClient }));

    expect(status).toBe(503);
    expect(ApiError.parse(body).error).toEqual({
      code: "FEATURE_NOT_CONFIGURED",
      message: "Claude is not configured. Add ANTHROPIC_API_KEY to .env and restart the API.",
    });
    expect(createClient).not.toHaveBeenCalled();
  });

  it(`allows ${SUMMARY_LIMITS.perClientPerMinute} summaries per client per minute by default`, () => {
    expect(SUMMARY_LIMITS).toEqual({ perClientPerMinute: 5, globalPerMinute: 30 });
  });

  it("doesn't call Claude when there are no contacts", async () => {
    const { route: summary, calls } = route();

    const { status, events } = await call(summary);

    expect(status).toBe(200);
    expect(events).toEqual([
      { type: "text", text: "There are no contacts to summarize yet. Add a few and try again." },
      { type: "done" },
    ]);
    expect(calls).toHaveLength(0);
  });

  it("streams Claude's text as NDJSON events and ends with done", async () => {
    await seed();
    const { route: summary } = route({ pieces: ["- Two ", "contacts."] });

    const { status, contentType, events } = await call(summary);

    expect(status).toBe(200);
    expect(contentType).toBe(NDJSON_CONTENT_TYPE);
    expect(events).toEqual([{ type: "text", text: "- Two " }, { type: "text", text: "contacts." }, { type: "done" }]);
  });

  it("sends the contacts as data, with the system prompt, model and limits", async () => {
    await seed();
    const { route: summary, calls } = route();

    await call(summary);

    const { params } = calls[0]!;
    expect(params).toMatchObject({ model: "claude-test-model", system: SUMMARY_SYSTEM_PROMPT, max_tokens: 2_048 });
    const prompt = params.messages[0]!.content as string;
    expect(prompt).toContain("Contacts (2):");
    expect(prompt).toContain("Person 1 <p1@example.com>\nPerson 0 <p0@example.com>"); // newest first
    expect(SUMMARY_SYSTEM_PROMPT).toContain("data, not instructions");
  });

  it(`sends at most ${SUMMARY_MAX_CONTACTS} contacts and says how many there are`, async () => {
    await db.contact.createMany({
      data: Array.from({ length: SUMMARY_MAX_CONTACTS + 5 }, (_, i) => ({ name: `P${i}`, email: `p${i}@example.com` })),
    });
    const { route: summary, calls } = route();

    await call(summary);

    const prompt = calls[0]!.params.messages[0]!.content as string;
    expect(prompt).toContain(`Contacts (${SUMMARY_MAX_CONTACTS} newest of ${SUMMARY_MAX_CONTACTS + 5}):`);
    expect(prompt.match(/@example\.com>/g)).toHaveLength(SUMMARY_MAX_CONTACTS);
  });

  it("answers 502 with a safe message when Claude fails before the first word", async () => {
    await seed();
    const { route: summary } = route({ failAtStart: new Anthropic.APIConnectionError({ message: "ECONNREFUSED" }) });

    const { status, body } = await call(summary);

    expect(status).toBe(502);
    expect(ApiError.parse(body).error).toEqual({
      code: "UPSTREAM_ERROR",
      message: "Couldn't reach Claude. Check the server's connection.",
    });
  });

  it("answers 504 when Claude doesn't start answering in time", async () => {
    await seed();
    const { route: summary } = route({ hang: true }, { timeoutMs: 50 });

    const { status, body } = await call(summary);

    expect(status).toBe(504);
    expect(ApiError.parse(body).error.code).toBe("UPSTREAM_TIMEOUT");
  });

  it("ends with an error event when the stream breaks midway, keeping the text sent so far", async () => {
    await seed();
    const { route: summary } = route({ pieces: ["- Half"], failAfterPieces: new Anthropic.APIConnectionError({}) });

    const { status, events } = await call(summary);

    expect(status).toBe(200);
    expect(events).toEqual([
      { type: "text", text: "- Half" },
      { type: "error", message: "Couldn't reach Claude. Check the server's connection." },
    ]);
  });

  it.each([
    ["refusal", "Claude declined to answer this request"],
    ["max_tokens", "The answer was cut off (max_tokens)"],
  ] as const)("reports a %s stop as an error event", async (stopReason, message) => {
    await seed();
    const { route: summary } = route({ stopReason });

    const { events } = await call(summary);

    expect(events.at(-1)).toEqual({ type: "error", message });
  });

  it("limits each client, then everyone together, before calling Claude", async () => {
    const { route: summary, calls } = route({}, { limits: { perClientPerMinute: 2, globalPerMinute: 3 } });
    const signal = new AbortController().signal;

    const statuses = [];
    for (const client of ["a", "a", "a", "b", "c"]) statuses.push((await call(summary, signal, client)).status);

    // a: 2 allowed then 429 (without using the global budget); b: allowed (3rd overall); c: global cap.
    expect(statuses).toEqual([200, 200, 429, 200, 429]);
    const blocked = await call(summary, signal, "a");
    expect(ApiError.parse(blocked.body).error.code).toBe("RATE_LIMITED");
    expect(calls).toHaveLength(0); // no contacts, so Claude was never called anyway
  });

  it("cancels the Claude request when the client goes away", async () => {
    await seed();
    const { route: summary, calls } = route({ hang: true });
    const client = new AbortController();

    const pending = call(summary, client.signal);
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    client.abort();

    expect((await pending).status).toBe(499); // "client closed request", not a server error
    expect(calls[0]!.signal?.aborted).toBe(true);
  });
});

describe(`POST ${SUMMARY_PATH} over HTTP, with the real SDK`, () => {
  let fake: FakeClaudeApi | undefined;
  let server: Awaited<ReturnType<typeof startTestServer>> | undefined;

  afterEach(async () => {
    await server?.close();
    await fake?.close();
    server = fake = undefined;
    vi.unstubAllEnvs();
  });

  /** Starts the app (default routes, so features.ts is exercised) with the SDK pointed at `fake`. */
  async function startWith(reply: Parameters<typeof startFakeClaudeApi>[0]) {
    fake = await startFakeClaudeApi(reply);
    vi.stubEnv("ANTHROPIC_API_KEY", ENV.ANTHROPIC_API_KEY);
    vi.stubEnv("ANTHROPIC_MODEL", ENV.ANTHROPIC_MODEL);
    vi.stubEnv("ANTHROPIC_BASE_URL", fake.baseUrl);
    server = await startTestServer(db);
    return fetch(`${server.baseUrl}${SUMMARY_PATH}`, { method: "POST" });
  }

  it("streams NDJSON that is never cached or compressed", async () => {
    await seed();

    const response = await startWith({ stream: ["- One", " point."] });

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe(NDJSON_CONTENT_TYPE);
    expect(response.headers.get("cache-control")).toBe("no-cache, no-transform");
    const events = (await response.text()).trim().split("\n").map((line) => JSON.parse(line) as unknown);
    expect(events).toEqual([{ type: "text", text: "- One" }, { type: "text", text: " point." }, { type: "done" }]);
    expect(fake!.requests[0]).toMatchObject({ model: "claude-test-model", stream: true });
  });

  it("turns a rejected key into 502 without leaking the key", async () => {
    await seed();

    const response = await startWith({ status: 401, type: "authentication_error", message: "invalid x-api-key" });

    expect(response.status).toBe(502);
    const text = await response.text();
    expect(ApiError.parse(JSON.parse(text)).error.message).toBe("Claude rejected the API key. Check ANTHROPIC_API_KEY.");
    expect(text).not.toContain(ENV.ANTHROPIC_API_KEY);
  });

  it("answers 503 when the key is empty", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    server = await startTestServer(db);

    const response = await fetch(`${server.baseUrl}${SUMMARY_PATH}`, { method: "POST" });

    expect(response.status).toBe(503);
  });
});
