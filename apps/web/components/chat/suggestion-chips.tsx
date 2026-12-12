"use client";

import { useEffect, useState } from "react";
import { Clock, Globe2, Lightbulb, Paperclip, Sparkles, Wifi } from "lucide-react";
import type { SuggestionActionDto } from "@hirelens/shared";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";

type Suggestion = { key: string; label: string; skills: string[]; query: string; count: number; remoteCount: number };

const FALLBACK: SuggestionActionDto[] = [
  { key: "f1", label: "Remote developer jobs", query: "remote developer jobs", kind: "search" },
  { key: "f2", label: "Data engineer roles", query: "data engineer jobs", kind: "search" },
];

const TONE: Record<string, { cls: string; icon: typeof Sparkles }> = {
  primary: { cls: "border-violet-400/30 text-violet-100", icon: Sparkles },
  abroad: { cls: "border-amber-400/30 text-amber-100", icon: Globe2 },
  remote: { cls: "border-emerald-400/25 text-emerald-100", icon: Wifi },
  improve: { cls: "border-sky-400/25 text-sky-100", icon: Lightbulb },
  recent: { cls: "text-zinc-300", icon: Clock },
};

/**
 * Personalised chips under the message box: quick actions from the API (resume, location, how
 * strong the local matches are, recent searches) followed by resume-based job categories with
 * live counts. Refreshes when the resume, the pool size or the user's chats change.
 */
export function SuggestionChips({
  resumeId,
  poolCount,
  refreshKey,
  onPick,
  onAttach,
  compact,
}: {
  resumeId: string | null;
  poolCount: number | null;
  refreshKey?: string | number;
  onPick: (q: string) => void;
  onAttach: () => void;
  compact?: boolean;
}) {
  const { auth, ready } = useSession();
  const [actions, setActions] = useState<SuggestionActionDto[] | null>(null);
  const [items, setItems] = useState<Suggestion[]>([]);

  useEffect(() => {
    if (!ready || !auth.token) return;
    let alive = true;
    const t = setTimeout(() => {
      api<{ suggestions: Suggestion[]; actions: SuggestionActionDto[] }>(auth, `/v1/postings/suggestions${resumeId ? `?resumeId=${resumeId}` : ""}`)
        .then((r) => {
          if (!alive) return;
          setActions(r.actions);
          setItems(r.suggestions);
        })
        .catch(() => alive && (setActions((a) => a ?? FALLBACK), setItems([])));
    }, 400); // debounce bursts of pool updates
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [auth, ready, resumeId, poolCount, refreshKey]);

  const chip = "flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-white/10 bg-white/5 px-3.5 py-1.5 text-sm text-zinc-300 hover:bg-white/10 hover:text-white";

  return (
    <div
      className={cn("mt-3", compact ? "flex gap-2 overflow-x-auto pb-1" : "flex gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:justify-center sm:overflow-visible")}
      aria-label="Suggested searches"
      role="group"
    >
      {actions === null
        ? [0, 1, 2].map((i) => <span key={i} className="h-8 w-36 shrink-0 animate-pulse rounded-full bg-white/5" aria-hidden="true" />)
        : actions.map((a) => {
            const tone = TONE[a.tone ?? ""];
            const Icon = a.kind === "upload" ? Paperclip : tone?.icon;
            return (
              <button key={a.key} className={cn(chip, tone?.cls)} title={a.hint} onClick={() => (a.kind === "upload" ? onAttach() : onPick(a.query))}>
                {Icon && <Icon className="size-3.5" aria-hidden="true" />} {a.label}
              </button>
            );
          })}
      {items.map((s) => (
        <button
          key={s.key}
          className={chip}
          onClick={() => onPick(s.query)}
          title={`${s.count} postings match your ${s.skills.join(", ")} experience (${s.remoteCount} remote)`}
        >
          {s.label} <span className="text-zinc-500">·</span> {s.skills.slice(0, 2).join(", ")}{" "}
          <span className="ml-1 rounded-full bg-white/10 px-1.5 text-xs tabular-nums text-zinc-200">{s.count}</span>
        </button>
      ))}
    </div>
  );
}
