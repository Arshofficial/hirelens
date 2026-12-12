"use client";

import { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";

type Suggestion = { key: string; label: string; skills: string[]; query: string; count: number; remoteCount: number };

const GENERIC = ["React developer jobs in Bengaluru", "Remote data engineer roles", "Cloud engineer jobs"];

/**
 * Job categories derived from the user's resume (role families × live pool counts),
 * shown under the message box. Refreshes when the resume or the pool size changes.
 */
export function SuggestionChips({ resumeId, poolCount, onPick, compact }: { resumeId: string | null; poolCount: number | null; onPick: (q: string) => void; compact?: boolean }) {
  const { auth } = useSession();
  const [items, setItems] = useState<Suggestion[] | null>(null);

  useEffect(() => {
    if (!resumeId) return setItems(null);
    let alive = true;
    const t = setTimeout(() => {
      api<{ suggestions: Suggestion[] }>(auth, `/v1/postings/suggestions?resumeId=${resumeId}`)
        .then((r) => alive && setItems(r.suggestions))
        .catch(() => alive && setItems([]));
    }, 400); // debounce bursts of pool updates
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [auth, resumeId, poolCount]);

  const chip = "shrink-0 whitespace-nowrap rounded-full border border-white/10 bg-white/5 px-3.5 py-1.5 text-sm text-zinc-300 hover:bg-white/10 hover:text-white";

  return (
    <div className={cn("mt-3", compact ? "flex gap-2 overflow-x-auto pb-1" : "flex gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:justify-center sm:overflow-visible")} aria-label="Suggested searches" role="group">
      {resumeId ? (
        <>
          <button className={cn(chip, "flex items-center gap-1.5 border-violet-400/30 text-violet-100")} onClick={() => onPick("Jobs that match my resume")}>
            <Sparkles className="size-3.5" aria-hidden="true" /> Best matches for my resume
          </button>
          {items === null
            ? [0, 1, 2].map((i) => <span key={i} className="h-8 w-36 shrink-0 animate-pulse rounded-full bg-white/5" aria-hidden="true" />)
            : items.map((s) => (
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
        </>
      ) : (
        <>
          {GENERIC.map((g) => (
            <button key={g} className={chip} onClick={() => onPick(g)}>
              {g}
            </button>
          ))}
          {!compact && <span className="hidden w-full text-center text-xs text-zinc-500 sm:block">Attach your resume (+) for personalised picks</span>}
        </>
      )}
    </div>
  );
}
