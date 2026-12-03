import { once } from "node:events";
import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

/**
 * A local stand-in for the Anthropic Messages API, for tests that use the real SDK.
 * Point the SDK at `baseUrl` (ANTHROPIC_BASE_URL or `new Anthropic({ baseURL })`).
 */
export interface FakeClaudeApi {
  baseUrl: string;
  /** Bodies of the requests received. */
  requests: Record<string, unknown>[];
  close(): Promise<void>;
}

export type FakeReply = { stream: string[] } | { status: number; type: string; message: string };

export async function startFakeClaudeApi(reply: FakeReply): Promise<FakeClaudeApi> {
  const requests: Record<string, unknown>[] = [];
  const server: Server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      requests.push(JSON.parse(body) as Record<string, unknown>);
      if ("stream" in reply) {
        writeTextStream(res, reply.stream);
      } else {
        res.writeHead(reply.status, { "content-type": "application/json" });
        res.end(JSON.stringify({ type: "error", error: { type: reply.type, message: reply.message } }));
      }
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  return {
    baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    requests,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

/** The server-sent events of one streamed text answer, as the real API sends them. */
function writeTextStream(res: ServerResponse, pieces: string[]): void {
  const send = (event: { type: string } & Record<string, unknown>) =>
    res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);

  res.writeHead(200, { "content-type": "text/event-stream" });
  send({
    type: "message_start",
    message: {
      id: "msg_test",
      type: "message",
      role: "assistant",
      model: "claude-test-model",
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: { input_tokens: 10, output_tokens: 1 },
    },
  });
  send({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
  for (const text of pieces) send({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text } });
  send({ type: "content_block_stop", index: 0 });
  send({ type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 5 } });
  send({ type: "message_stop" });
  res.end();
}
