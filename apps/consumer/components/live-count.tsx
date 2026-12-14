"use client";

import { useEffect, useState } from "react";
import { API_URL } from "@/lib/links";

/**
 * The real number of live postings, from the API's public feed health. Shows nothing at all if the
 * API is asleep, blocked or down: the page never shows a made-up number.
 */
export function LiveCount() {
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 12_000);
    fetch(`${API_URL}/health/feed`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { total?: number } | null) => typeof j?.total === "number" && j.total > 0 && setN(j.total))
      .catch(() => undefined)
      .finally(() => clearTimeout(t));
    return () => ctrl.abort();
  }, []);
  if (n === null) return null;
  return (
    <p className="label-in inline-flex items-center gap-2 rounded-full border border-border bg-[var(--glass)] px-3 py-1 text-xs text-muted-foreground backdrop-blur">
      <span className="relative flex size-2">
        <span className="marker-ping absolute inline-flex size-full rounded-full bg-success" />
        <span className="relative inline-flex size-2 rounded-full bg-success" />
      </span>
      <span className="tabular-nums text-foreground">{n.toLocaleString("en")}</span> live job postings right now
    </p>
  );
}
