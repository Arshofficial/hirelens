"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Loader2, Search } from "lucide-react";
import type { HomeDto, PoolStatsDto, PostingDto } from "@hirelens/shared";
import { EmptyState, ErrorState, LoadingState } from "@/components/states";
import { Input } from "@/components/ui/input";
import { ApiError, api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { cn } from "@/lib/utils";
import { JobCard, ago } from "./job-card";

const SHOW_SOURCES = false;

export function PoolView({ onOpen, initialQuery = "" }: { onOpen: (id: string) => void; initialQuery?: string }) {
  const stats = useApi<{ stats: PoolStatsDto }>("/v1/postings/stats");
  const [q, setQ] = useState(initialQuery);
  const [query, setQuery] = useState(initialQuery);
  const [remote, setRemote] = useState(false);
  const list = usePagedPostings(query, remote);
  const home = list.home;
  const s = stats.data?.stats;
  // Search as you type (debounced); Enter or the button searches immediately.
  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 400);
    return () => clearTimeout(t);
  }, [q]);
  const pending = q.trim() !== query;
  const searching = (list.loading && list.items.length === 0) || pending;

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
          if (q.trim() === query) list.reset();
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
      </form>
      {/* Hidden for now (kept for later): feed sources and refresh status. Set SHOW_SOURCES to true to bring it back. */}
      {SHOW_SOURCES && s && s.sources.length > 0 && (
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
      {list.items.length === 0 && list.loading ? (
        <LoadingState label="Searching the pool…" />
      ) : list.items.length === 0 && list.error ? (
        <ErrorState error={list.error} onRetry={list.reset} />
      ) : list.items.length === 0 ? (
        <EmptyState title="No postings match" body="The pool refreshes every 2 minutes. Try broader keywords." />
      ) : (
        <>
          <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground" aria-live="polite">
            {searching && list.items.length === 0 ? (
              <>
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> Searching…
              </>
            ) : (
              <>
                {`${list.total.toLocaleString()} matching postings${query ? ` for “${query}”` : ""}`}
                <span className="text-zinc-500">· showing {list.items.length.toLocaleString()}</span>
                {home && (
                  <span className="w-full text-xs text-zinc-500">
                    Jobs you can&apos;t take from {home.name.replace(/^the /, "")} without relocating are tagged{" "}
                    <span className="rounded-full border border-amber-400/30 bg-amber-400/10 px-1.5 text-amber-200">outside {home.name.replace(/^the /, "")}</span>.
                  </span>
                )}
              </>
            )}
          </p>
          <div className={cn("grid gap-3 transition-opacity sm:grid-cols-2 lg:grid-cols-3", pending && "opacity-50")} aria-busy={list.loading}>
            {list.items.map((p) => (
              <JobCard key={p.id} p={p} home={home?.name} onOpen={() => onOpen(p.id)} />
            ))}
          </div>
          {/* Sentinel: when it nears the bottom of the modal, the next batch loads. */}
          <div ref={list.sentinel} aria-hidden="true" className="h-px" />
          {list.loading && (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="Loading more postings">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-28 animate-pulse rounded-xl border bg-white/[0.03]" />
              ))}
            </div>
          )}
          {list.error && <ErrorState error={list.error} onRetry={list.loadMore} />}
          {list.done && list.items.length > 0 && (
            <p className="py-4 text-center text-xs text-zinc-500">You&apos;ve reached the end · all {list.total.toLocaleString()} postings shown</p>
          )}
        </>
      )}
    </div>
  );
}

const PAGE = 30;

/**
 * Infinite list of pool postings: 30 at a time, the next batch requested as the sentinel comes
 * within ~800px of the scroll container's bottom, so the user rarely sees it load.
 * Pages follow one stable order (relevance or recency, tie-broken by id), so nothing repeats or is skipped.
 */
function usePagedPostings(query: string, remote: boolean) {
  const { auth, ready } = useSession();
  const [items, setItems] = useState<PostingDto[]>([]);
  const [total, setTotal] = useState(0);
  const [home, setHome] = useState<HomeDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [done, setDone] = useState(false);
  const [gen, setGen] = useState(0); // bumps on every new search: stale responses are dropped
  const state = useRef({ offset: 0, loading: false, done: false, gen: 0 });

  const fetchPage = useCallback(async () => {
    const st = state.current;
    if (st.loading || st.done || !ready) return;
    st.loading = true;
    setLoading(true);
    setError(null);
    const myGen = st.gen;
    try {
      // abroad=true keeps one global order across pages; location still shows as a pill on each job.
      const r = await api<{ postings: PostingDto[]; total: number; home: HomeDto | null }>(
        auth,
        `/v1/postings?limit=${PAGE}&offset=${st.offset}&abroad=true&q=${encodeURIComponent(query)}${remote ? "&remote=true" : ""}`,
      );
      if (myGen !== state.current.gen) return;
      st.offset += r.postings.length;
      st.done = r.postings.length < PAGE || st.offset >= r.total;
      setItems((all) => {
        const seen = new Set(all.map((x) => x.id));
        return [...all, ...r.postings.filter((x) => !seen.has(x.id))];
      });
      setTotal(r.total);
      setHome(r.home);
      setDone(st.done);
    } catch (e) {
      if (myGen === state.current.gen) setError(e as ApiError);
    } finally {
      if (myGen === state.current.gen) {
        st.loading = false;
        setLoading(false);
      }
    }
  }, [auth, ready, query, remote]);

  const reset = useCallback(() => {
    state.current = { offset: 0, loading: false, done: false, gen: state.current.gen + 1 };
    setItems([]);
    setDone(false);
    setError(null);
    setGen((g) => g + 1);
  }, []);

  // New search or filter → start over.
  useEffect(() => {
    reset();
  }, [query, remote, reset]);
  useEffect(() => {
    void fetchPage();
  }, [gen, fetchPage]);

  // Observe the sentinel inside the modal's scroll area; prefetch well before the end.
  const observer = useRef<IntersectionObserver | null>(null);
  const sentinelEl = useRef<HTMLDivElement | null>(null);
  const sentinel = useCallback(
    (el: HTMLDivElement | null) => {
      observer.current?.disconnect();
      sentinelEl.current = el;
      if (!el) return;
      let root: HTMLElement | null = el.parentElement;
      while (root && !/(auto|scroll)/.test(getComputedStyle(root).overflowY)) root = root.parentElement;
      observer.current = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && void fetchPage(), {
        root,
        rootMargin: "0px 0px 800px 0px",
      });
      observer.current.observe(el);
    },
    [fetchPage],
  );
  useEffect(() => () => observer.current?.disconnect(), []);
  // After each batch: re-observe, so a short page that leaves the sentinel in view loads the next one.
  useEffect(() => {
    const el = sentinelEl.current;
    if (!el || !observer.current || loading || done) return;
    observer.current.unobserve(el);
    observer.current.observe(el);
  }, [items.length, loading, done]);

  return { items, total, home, loading, error, done, sentinel, loadMore: fetchPage, reset };
}
