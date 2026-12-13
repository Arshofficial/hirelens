"use client";

import { useEffect, useRef, useState } from "react";
import { MapPin, Wifi } from "lucide-react";
import type { HomeDto, PostingDto } from "@hirelens/shared";
import { EmptyState, ErrorState, LoadingState } from "@/components/states";
import { ApiError, api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";
import { ago } from "./job-card";
import { EligibilityPill } from "./eligibility-pill";

/**
 * Every pooled job ranked against the user's resume. A list to browse: actions (match report, Apply with AI,
 * the employer's link) live on the job's own page, one click in.
 */
export function MatchesView({ resumeId, onOpenPosting }: { resumeId: string; onOpenPosting: (id: string) => void; onOpenReport?: (id: string) => void }) {
  const { auth } = useSession();
  const [list, setList] = useState<PostingDto[] | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [minFit, setMinFit] = useState(30);
  const [home, setHome] = useState<HomeDto | null>(null);
  // Off: jobs the user can take from their country first, the rest after (marked). On: ranked on fit alone.
  const [abroad, setAbroad] = useState(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    setList(null);
    api<{ postings: PostingDto[]; home: HomeDto | null }>(auth, "/v1/postings/for-resume", { body: { resumeId, limit: 100, includeAbroad: abroad } })
      .then((r) => {
        setList(r.postings);
        setHome(r.home);
      })
      .catch((e: ApiError) => setError(e));
    return () => {
      alive.current = false;
    };
  }, [auth, resumeId, abroad]);

  if (error) return <ErrorState error={error} />;
  if (!list) return <LoadingState label="Ranking the job pool against your resume…" rows={5} />;
  const shown = list.filter((p) => (p.fit ?? 0) >= minFit);
  const outside = shown.filter((p) => p.eligibility && !p.eligibility.eligible).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-zinc-400">
          {shown.length} of {list.length} ranked jobs · ranked by skills you have that each job asks for, plus meaning similarity
          {home && (
            <span className="block text-zinc-500">
              {abroad
                ? `Ranked on fit alone, including ${outside} outside ${home.name}.`
                : `Jobs you can take from ${home.name} first${outside ? `; ${outside} outside ${home.name} follow, marked` : ""}.`}
            </span>
          )}
        </p>
        <div className="flex flex-wrap items-center gap-3">
        {home && (
          <label className="flex items-center gap-2 text-sm text-zinc-300">
            <input type="checkbox" checked={abroad} onChange={(e) => setAbroad(e.target.checked)} /> I can relocate (rank jobs abroad equally)
          </label>
        )}
        <label className="flex items-center gap-2 text-sm text-zinc-300">
          Minimum fit
          <select className="h-8 rounded-md border bg-background px-2" value={minFit} onChange={(e) => setMinFit(Number(e.target.value))}>
            {[0, 30, 50, 70].map((v) => (
              <option key={v} value={v}>
                {v === 0 ? "Any" : `${v}%+`}
              </option>
            ))}
          </select>
        </label>
        </div>
      </div>

      {shown.length === 0 ? (
        <EmptyState title="No jobs at this fit level" body="Lower the minimum fit, or wait — new postings arrive every couple of minutes." />
      ) : (
        <ul className="space-y-3">
          {shown.map((p) => {
            return (
              <li key={p.id} className="rounded-xl border bg-background/40 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <button className="min-w-0 flex-1 text-left" onClick={() => onOpenPosting(p.id)} aria-label={`${p.title} at ${p.company}: open details`}>
                    <span className="block font-medium hover:underline">{p.title}</span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-zinc-400">
                      <span>{p.company}</span>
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
                      <span className="font-mono text-xs">{p.jobCode}</span>
                      <EligibilityPill e={p.eligibility} home={home?.name} />
                    </span>
                    {p.matchedSkills && p.matchedSkills.length > 0 && (
                      <span className="mt-1 block text-xs text-emerald-300/90">Matches your {p.matchedSkills.join(", ")}</span>
                    )}
                  </button>
                  <span
                    className={cn(
                      "shrink-0 rounded-full px-2 py-0.5 text-xs",
                      (p.fit ?? 0) >= 60 ? "bg-emerald-500/20 text-emerald-200" : (p.fit ?? 0) >= 35 ? "bg-amber-500/20 text-amber-200" : "bg-white/10 text-zinc-300",
                    )}
                  >
                    {p.fit}% fit
                  </span>
                </div>

              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
