import { MapPin, Wifi } from "lucide-react";
import type { PostingDto } from "@hirelens/shared";

export function ago(iso: string | null): string {
  if (!iso) return "date n/a";
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

export function JobCard({ p, onOpen }: { p: PostingDto; onOpen: () => void }) {
  return (
    <button
      onClick={onOpen}
      className="group flex w-full flex-col gap-1.5 rounded-xl border bg-card/70 p-3.5 text-left transition hover:border-violet-400/60 hover:bg-accent/60 focus-visible:border-violet-400"
      aria-label={`${p.title} at ${p.company}, ${p.location}. Job ID ${p.jobCode}. Open details`}
    >
      <span className="flex items-start justify-between gap-2">
        <span className="font-medium leading-snug">{p.title}</span>
        {p.similarity !== undefined && (
          <span className="shrink-0 rounded-full bg-violet-500/20 px-2 py-0.5 text-xs text-violet-200" title="Semantic similarity to your resume (not the match score)">
            {Math.round(p.similarity * 100)}% similar
          </span>
        )}
      </span>
      <span className="text-sm text-muted-foreground">{p.company}</span>
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span className="flex items-center gap-1">
          <MapPin className="size-3" aria-hidden="true" />
          {p.location || "—"}
        </span>
        {p.remote && (
          <span className="flex items-center gap-1 text-emerald-300">
            <Wifi className="size-3" aria-hidden="true" /> Remote
          </span>
        )}
        <span>{ago(p.postedAt)}</span>
        <span className="font-mono text-[11px] text-zinc-400">{p.jobCode}</span>
      </span>
    </button>
  );
}
