import { once } from "node:events";
import { createServer, type ServerResponse } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";

/**
 * A stand-in for the Anthropic Messages API, so E2E tests never call (or pay for) the real one.
 * The API under test reaches it through ANTHROPIC_BASE_URL (see servers.ts).
 */
export const FAKE_CLAUDE_PORT = 4300;
export const FAKE_CLAUDE_URL = `http://127.0.0.1:${FAKE_CLAUDE_PORT}`;

type Reply =
  | { kind: "stream"; pieces: string[]; delayMs: number }
  | { kind: "error"; status: number; type: string; message: string };

export interface FakeClaude {
  /** Request bodies received, oldest first. */
  requests: { model: string; system?: string; messages: { content: string }[] }[];
  /** Streams these pieces of text, waiting `delayMs` before each one. */
  streams(pieces: string[], delayMs?: number): void;
  /** Answers with an API error, e.g. 401 authentication_error. */
  fails(status: number, type: string, message: string): void;
  reset(): void;
  close(): Promise<void>;
}

export async function startFakeClaude(): Promise<FakeClaude> {
  let reply: Reply = { kind: "stream", pieces: ["ok"], delayMs: 0 };
  const requests: FakeClaude["requests"] = [];

  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      requests.push(JSON.parse(body));
      if (reply.kind === "error") {
        res.writeHead(reply.status, { "content-type": "application/json" });
        res.end(JSON.stringify({ type: "error", error: { type: reply.type, message: reply.message } }));
        return;
      }
      void streamText(res, reply.pieces, reply.delayMs);
    });
  });
  server.listen(FAKE_CLAUDE_PORT, "127.0.0.1");
  await once(server, "listening");

  return {
    requests,
    streams: (pieces, delayMs = 0) => (reply = { kind: "stream", pieces, delayMs }),
    fails: (status, type, message) => (reply = { kind: "error", status, type, message }),
    reset: () => {
      requests.length = 0;
      reply = { kind: "stream", pieces: ["ok"], delayMs: 0 };
    },
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

/** Writes the server-sent events of one streamed text answer, as the real API does. */
async function streamText(res: ServerResponse, pieces: string[], delayMs: number): Promise<void> {
  const send = (event: { type: string } & Record<string, unknown>) =>
    res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);

  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
  send({
    type: "message_start",
    message: {
      id: "msg_e2e",
      type: "message",
      role: "assistant",
      model: "claude-e2e",
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: { input_tokens: 10, output_tokens: 1 },
    },
  });
  send({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
  for (const text of pieces) {
    await sleep(delayMs);
    if (res.destroyed) return; // the API hung up (the user pressed Stop)
    send({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text } });
  }
  send({ type: "content_block_stop", index: 0 });
  send({ type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 5 } });
  send({ type: "message_stop" });
  res.end();
}
