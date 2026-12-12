"use client";

import { useState } from "react";
import { Search } from "lucide-react";
import type { PoolStatsDto, PostingDto } from "@hirelens/shared";
import { EmptyState, ErrorState, LoadingState } from "@/components/states";
import { Input } from "@/components/ui/input";
import { useApi } from "@/lib/use-api";
import { JobCard, ago } from "./job-card";

export function PoolView({ onOpen, initialQuery = "" }: { onOpen: (id: string) => void; initialQuery?: string }) {
  const stats = useApi<{ stats: PoolStatsDto }>("/v1/postings/stats");
  const [q, setQ] = useState(initialQuery);
  const [query, setQuery] = useState(initialQuery);
  const [remote, setRemote] = useState(false);
  const list = useApi<{ postings: PostingDto[]; total: number }>(`/v1/postings?limit=50&q=${encodeURIComponent(query)}${remote ? "&remote=true" : ""}`);
  const s = stats.data?.stats;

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
          setQuery(q);
        }}
      >
        <label htmlFor="pool-q" className="sr-only">
          Search the job pool
        </label>
        <div className="relative min-w-60 flex-1">
          <Search className="absolute top-2.5 left-3 size-4 text-muted-foreground" aria-hidden="true" />
          <Input id="pool-q" className="pl-9" placeholder="Keywords, city or Job ID (HL-…)" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={remote} onChange={(e) => setRemote(e.target.checked)} /> Remote only
        </label>
      </form>
      {list.loading && !list.data ? (
        <LoadingState label="Searching the pool…" />
      ) : list.error ? (
        <ErrorState error={list.error} onRetry={list.reload} />
      ) : !list.data?.postings.length ? (
        <EmptyState title="No postings match" body="The pool refreshes every 2 minutes. Try broader keywords." />
      ) : (
        <>
          <p className="text-sm text-muted-foreground">{list.data.total.toLocaleString()} matching postings</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {list.data.postings.map((p) => (
              <JobCard key={p.id} p={p} onOpen={() => onOpen(p.id)} />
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
