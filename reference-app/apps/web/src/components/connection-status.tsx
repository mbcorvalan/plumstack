"use client";

import { useEffect, useState } from "react";
import { fetchHealth } from "@/lib/api";

type Status = "checking" | "up" | "down" | "unknown";

const LABELS: Record<Status, string> = {
  checking: "Checking…",
  up: "Connected",
  down: "Offline",
  unknown: "Unknown",
};

// Color is never the only signal: every state also has a text label and a distinct icon.
const ICONS: Record<Status, string> = { checking: "◌", up: "●", down: "✕", unknown: "?" };
const COLORS: Record<Status, string> = {
  checking: "text-warm/60",
  up: "text-ok",
  down: "text-danger",
  unknown: "text-warm/60",
};

const REFRESH_MS = 10_000;

/** Compact row showing whether the API and PostgreSQL answer, based on the real /api/health. */
export function ConnectionStatus() {
  const [api, setApi] = useState<Status>("checking");
  const [database, setDatabase] = useState<Status>("checking");

  useEffect(() => {
    let cancelled = false;

    async function check() {
      const health = await fetchHealth();
      if (cancelled) return;
      setApi(health.api);
      setDatabase(health.database);
    }

    void check();
    const interval = setInterval(check, REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, []);

  return (
    <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm" aria-live="polite" data-testid="connection-status">
      <StatusItem name="API" status={api} />
      <StatusItem name="PostgreSQL" status={database} />
    </dl>
  );
}

function StatusItem({ name, status }: { name: string; status: Status }) {
  return (
    <div className="flex items-center gap-2">
      <dt className="text-warm/70">{name}</dt>
      <dd className={`flex items-center gap-1.5 font-medium ${COLORS[status]}`}>
        <span aria-hidden="true">{ICONS[status]}</span>
        {LABELS[status]}
      </dd>
    </div>
  );
}
