"use client";

import { useEffect, useId, useRef, useState } from "react";
import { SUMMARY_MAX_CONTACTS } from "@app/contracts";
import { streamContactsSummary } from "@/lib/ai";

type State =
  | { status: "idle" }
  | { status: "streaming"; text: string }
  | { status: "done"; text: string }
  | { status: "stopped"; text: string }
  | { status: "error"; text: string; message: string };

/** Asks Claude (through the API) for an overview of the contacts and shows it as it's written. */
export function ContactsSummary() {
  const id = useId();
  const [state, setState] = useState<State>({ status: "idle" });
  const controller = useRef<AbortController | null>(null);

  // Stop the request if the panel goes away mid-summary.
  useEffect(() => () => controller.current?.abort(), []);

  async function summarize() {
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    let text = "";
    setState({ status: "streaming", text });

    const outcome = await streamContactsSummary((piece) => {
      text += piece;
      setState({ status: "streaming", text });
    }, current.signal);

    if (controller.current !== current) return; // a newer summary started
    controller.current = null;
    setState(outcome.status === "error" ? { status: "error", text, message: outcome.message } : { status: outcome.status, text });
  }

  const streaming = state.status === "streaming";
  const text = state.status === "idle" ? "" : state.text;

  return (
    <section aria-labelledby={`${id}-title`} className="rounded-2xl border border-lavender/20 bg-plum-soft p-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id={`${id}-title`} className="text-lg font-semibold">
            Summary by Claude
          </h2>
          <p className="text-sm text-warm/60">
            Claude reads up to {SUMMARY_MAX_CONTACTS} of your newest contacts and writes a short overview.
          </p>
        </div>
        {streaming ? (
          <button
            type="button"
            onClick={() => controller.current?.abort()}
            className="rounded-lg border border-lavender/40 px-3 py-1.5 text-sm hover:bg-lavender/10"
          >
            Stop
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void summarize()}
            className="rounded-lg bg-lavender px-3 py-1.5 text-sm font-semibold text-plum hover:bg-lavender/90"
          >
            {state.status === "idle" ? "Summarize contacts" : "Summarize again"}
          </button>
        )}
      </div>

      <div aria-live="polite" aria-busy={streaming}>
        {streaming && text === "" && <p className="text-warm/60">Claude is reading your contacts…</p>}
        {text !== "" && (
          <p data-testid="contacts-summary" className="whitespace-pre-wrap">
            {text}
          </p>
        )}
        {state.status === "stopped" && <p className="mt-2 text-sm text-warm/60">Stopped.</p>}
      </div>
      {state.status === "error" && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {state.message}
        </p>
      )}
    </section>
  );
}
