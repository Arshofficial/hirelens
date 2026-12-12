"use client";

import { useEffect, useState } from "react";
import { ArrowRight, Loader2, Search } from "lucide-react";
import type { HomeDto, PoolStatsDto, PostingDto } from "@hirelens/shared";
import { EmptyState, ErrorState, LoadingState } from "@/components/states";
import { Input } from "@/components/ui/input";
import { useApi } from "@/lib/use-api";
import { cn } from "@/lib/utils";
import { JobCard, ago } from "./job-card";

export function PoolView({ onOpen, initialQuery = "" }: { onOpen: (id: string) => void; initialQuery?: string }) {
  const stats = useApi<{ stats: PoolStatsDto }>("/v1/postings/stats");
  const [q, setQ] = useState(initialQuery);
  const [query, setQuery] = useState(initialQuery);
  const [remote, setRemote] = useState(false);
  const [abroad, setAbroad] = useState(false);
  const list = useApi<{ postings: PostingDto[]; total: number; home: HomeDto | null }>(
    `/v1/postings?limit=50&q=${encodeURIComponent(query)}${remote ? "&remote=true" : ""}${abroad ? "&abroad=true" : ""}`,
  );
  const home = list.data?.home ?? null;
  const s = stats.data?.stats;
  // Search as you type (debounced); Enter or the button searches immediately.
  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 400);
    return () => clearTimeout(t);
  }, [q]);
  const pending = q.trim() !== query;
  const searching = list.loading || pending;

  return (
    <div className="space-y-5">
      {s && (
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ["Live postings", s.total.toLocaleString()],
            ["Added in 24h", s.addedLast24h.toLocaleString()],
            ["Embedded for resume search", `${s.embedded.toLocaleString()}`],
            ["Newest posting", ago(s.newestPostedAt)],
          ].map(([k, v]) => (
            <div key={k} className="rounded-xl border bg-background/50 p-3">
              <dt className="text-xs text-muted-foreground">{k}</dt>
              <dd className="text-xl font-semibold">{v}</dd>
            </div>
          ))}
        </dl>
      )}
      <form
        className="flex flex-wrap items-center gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(q.trim());
          if (q.trim() === query) list.reload();
        }}
      >
        <label htmlFor="pool-q" className="sr-only">
          Search the job pool
        </label>
        <div className="relative min-w-60 flex-1">
          <Search className="absolute top-2.5 left-3 size-4 text-muted-foreground" aria-hidden="true" />
          <Input id="pool-q" className="pr-12 pl-9" placeholder="Keywords, city or Job ID (HL-…)" value={q} onChange={(e) => setQ(e.target.value)} />
          <button
            type="submit"
            aria-label={searching ? "Searching" : "Search"}
            title="Search (Enter)"
            className="absolute top-1/2 right-1.5 flex size-7 -translate-y-1/2 items-center justify-center rounded-md bg-white text-black transition hover:bg-zinc-200"
          >
            {searching ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <ArrowRight className="size-4" aria-hidden="true" />}
          </button>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={remote} onChange={(e) => setRemote(e.target.checked)} /> Remote only
        </label>
        {home && (
          <label className="flex items-center gap-2 text-sm" title={`Off: jobs you can take from ${home.name} come first`}>
            <input type="checkbox" checked={abroad} onChange={(e) => setAbroad(e.target.checked)} /> Include jobs abroad equally
          </label>
        )}
      </form>
      {list.loading && !list.data ? (
        <LoadingState label="Searching the pool…" />
      ) : list.error ? (
        <ErrorState error={list.error} onRetry={list.reload} />
      ) : !list.data?.postings.length ? (
        <EmptyState title="No postings match" body="The pool refreshes every 2 minutes. Try broader keywords." />
      ) : (
        <>
          <p className="flex items-center gap-2 text-sm text-muted-foreground" aria-live="polite">
            {searching ? (
              <>
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> Searching…
              </>
            ) : (
              `${list.data.total.toLocaleString()} matching postings${query ? ` for “${query}”` : ""}`
            )}
          </p>
          <div className={cn("grid gap-3 transition-opacity sm:grid-cols-2 lg:grid-cols-3", searching && "opacity-50")} aria-busy={searching}>
            {list.data.postings.map((p) => (
              <JobCard key={p.id} p={p} home={home?.name} onOpen={() => onOpen(p.id)} />
            ))}
          </div>
        </>
      )}
      {s && s.sources.length > 0 && (
        <details className="rounded-xl border p-3 text-sm">
          <summary className="cursor-pointer text-muted-foreground">Sources and refresh status</summary>
          <ul className="mt-2 space-y-1">
            {s.sources.map((src) => (
              <li key={src.source} className="flex flex-wrap justify-between gap-2">
                <span className="font-mono">{src.source}</span>
                <span className="text-muted-foreground">
                  {src.postings} postings · last run {ago(src.lastRunAt)} · {src.backfillDone ? "backfill complete" : `backfilled to page ${src.backfillPage}`}
                  {src.lastError && <span className="text-destructive"> · error: {src.lastError}</span>}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
