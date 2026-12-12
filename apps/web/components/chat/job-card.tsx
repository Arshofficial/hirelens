import { MapPin, Wifi } from "lucide-react";
import type { PostingDto } from "@hirelens/shared";
import { EligibilityPill } from "./eligibility-pill";

export function ago(iso: string | null): string {
  if (!iso) return "date n/a";
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

export function JobCard({ p, onOpen, home }: { p: PostingDto; onOpen: () => void; home?: string | null }) {
  return (
    <button
      onClick={onOpen}
      className="hl-rim hl-rim-hover [--hl-r:12px] group flex w-full flex-col gap-1.5 rounded-xl border bg-card p-3.5 text-left transition hover:bg-accent focus-visible:outline-none"
      aria-label={`${p.title} at ${p.company}, ${p.location}${p.eligibility && !p.eligibility.eligible ? ", outside your region" : ""}. Job ID ${p.jobCode}. Open details`}
    >
      <span className="flex items-start justify-between gap-2">
        <span className="font-medium leading-snug">{p.title}</span>
        {p.fit !== undefined && (
          <span
            className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${p.fit >= 60 ? "bg-emerald-500/20 text-emerald-200" : p.fit >= 35 ? "bg-amber-500/20 text-amber-200" : "bg-white/10 text-zinc-300"}`}
            title="Resume fit for ranking (skill overlap + semantic similarity). Run Match for the scored report."
          >
            {p.fit}% fit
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
        <EligibilityPill e={p.eligibility} home={home} />
        <span className="font-mono text-[11px] text-zinc-400">{p.jobCode}</span>
      </span>
      {p.matchedSkills && p.matchedSkills.length > 0 && (
        <span className="text-xs text-emerald-300/90">Matches your {p.matchedSkills.slice(0, 4).join(", ")}</span>
      )}
    </button>
  );
}
