import { z } from "zod";

/**
 * `POST /api/ai/contacts-summary` answers with NDJSON: one JSON event per line, sent as
 * Claude writes. `text` events carry the next piece of the summary; the stream ends
 * with exactly one `done` or `error` event.
 *
 * Errors found before streaming starts (not configured, Claude unreachable, timeout)
 * are normal JSON error responses (503 / 502 / 504) with the usual ApiError shape.
 */
export const SummaryEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text"), text: z.string() }),
  z.object({ type: z.literal("done") }),
  z.object({ type: z.literal("error"), message: z.string() }),
]);
export type SummaryEvent = z.infer<typeof SummaryEvent>;

export const NDJSON_CONTENT_TYPE = "application/x-ndjson; charset=utf-8";

/** Claude reads at most this many contacts (the newest ones). */
export const SUMMARY_MAX_CONTACTS = 200;
