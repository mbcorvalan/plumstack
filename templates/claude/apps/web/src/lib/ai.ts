import { ApiError, SummaryEvent } from "@app/contracts";

export type SummaryOutcome = { status: "done" } | { status: "stopped" } | { status: "error"; message: string };

const UNREACHABLE = "Could not reach the server. Check your connection and try again.";

/**
 * Asks the API for the contacts summary and calls `onText` with each piece as Claude writes it.
 * The body is NDJSON (one SummaryEvent per line); see packages/contracts/src/ai.ts.
 */
export async function streamContactsSummary(
  onText: (text: string) => void,
  signal: AbortSignal,
): Promise<SummaryOutcome> {
  let response: Response;
  try {
    response = await fetch("/api/ai/contacts-summary", { method: "POST", signal });
  } catch {
    return signal.aborted ? { status: "stopped" } : { status: "error", message: UNREACHABLE };
  }

  if (!response.ok || !response.body) {
    const body = ApiError.safeParse(await response.json().catch(() => null));
    return {
      status: "error",
      message: body.success ? body.data.error.message : `Unexpected response (${response.status})`,
    };
  }

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffered = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffered += value;
      // Events are complete lines; keep a trailing partial line for the next chunk.
      const lines = buffered.split("\n");
      buffered = lines.pop() ?? "";
      for (const line of lines) {
        const outcome = handleLine(line, onText);
        if (outcome) return outcome;
      }
    }
  } catch {
    return signal.aborted ? { status: "stopped" } : { status: "error", message: UNREACHABLE };
  }
  return { status: "error", message: "The summary ended unexpectedly. Try again." };
}

/** Applies one event; returns the outcome when the stream is over. */
function handleLine(line: string, onText: (text: string) => void): SummaryOutcome | undefined {
  if (line.trim() === "") return undefined;
  let json: unknown;
  try {
    json = JSON.parse(line);
  } catch {
    return { status: "error", message: "The server sent an invalid summary." };
  }
  const event = SummaryEvent.safeParse(json);
  if (!event.success) return { status: "error", message: "The server sent an invalid summary." };

  switch (event.data.type) {
    case "text":
      onText(event.data.text);
      return undefined;
    case "done":
      return { status: "done" };
    case "error":
      return { status: "error", message: event.data.message };
  }
}
