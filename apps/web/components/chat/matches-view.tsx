"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy, ExternalLink, FileText, Loader2, MapPin, ShieldCheck, Sparkles, Wifi } from "lucide-react";
import type { HomeDto, JobDto, PostingDto, TailorResultDto } from "@hirelens/shared";
import { EmptyState, ErrorState, LoadingState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { ApiError, api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { cn, copyText } from "@/lib/utils";
import { ago } from "./job-card";
import { EligibilityPill } from "./eligibility-pill";

type Phase = "idle" | "starting" | "preparing" | "scoring" | "writing" | "done" | "error";
type RowState = { phase: Phase; reportId?: string; score?: number; tailor?: TailorResultDto; error?: ApiError | Error };

const PHASE_LABEL: Record<Phase, string> = {
  idle: "",
  starting: "Starting…",
  preparing: "Preparing job description…",
  scoring: "Scoring against your resume…",
  writing: "Writing grounded bullets…",
  done: "",
  error: "",
};

/**
 * Every pooled job ranked against the user's resume. Per job: generate grounded resume bullets
 * (match → tailor, reusing the queue) or go straight to the employer's application page.
 */
export function MatchesView({ resumeId, onOpenPosting, onOpenReport }: { resumeId: string; onOpenPosting: (id: string) => void; onOpenReport: (id: string) => void }) {
  const { auth } = useSession();
  const [list, setList] = useState<PostingDto[] | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [rows, setRows] = useState<Record<string, RowState>>({});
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

  const set = (id: string, patch: Partial<RowState>) => alive.current && setRows((r) => ({ ...r, [id]: { ...(r[id] ?? { phase: "idle" }), ...patch } }));

  const suggest = useCallback(
    async (p: PostingDto) => {
      set(p.id, { phase: "starting", error: undefined });
      try {
        let { job } = await api<{ job: JobDto }>(auth, `/v1/postings/${p.id}/match`, { body: { resumeId } });
        while (job.status === "queued" || job.status === "running") {
          set(p.id, { phase: job.status === "queued" ? "preparing" : "scoring" });
          await new Promise((r) => setTimeout(r, 1000));
          if (!alive.current) return;
          job = (await api<{ job: JobDto }>(auth, `/v1/jobs/${job.id}`)).job;
        }
        if (job.status !== "succeeded" || !job.result?.reportId) throw new Error(job.lastError ?? "Matching failed");
        const reportId = String(job.result.reportId);
        set(p.id, { phase: "writing", reportId, score: Number(job.result.score ?? NaN) });
        const { tailoring } = await api<{ tailoring: TailorResultDto }>(auth, `/v1/matches/${reportId}/tailor`, { method: "POST" });
        set(p.id, { phase: "done", tailor: tailoring });
      } catch (e) {
        set(p.id, { phase: "error", error: e as Error });
      }
    },
    [auth, resumeId],
  );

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
            const st = rows[p.id] ?? { phase: "idle" as Phase };
            const busy = st.phase !== "idle" && st.phase !== "done" && st.phase !== "error";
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

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Button size="sm" variant="outline" disabled={busy} aria-busy={busy} onClick={() => void suggest(p)} className={cn(busy && "hl-rim is-busy [--hl-r:6px]")}>
                    {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Sparkles aria-hidden="true" />}
                    {busy ? PHASE_LABEL[st.phase] : st.phase === "done" ? "Regenerate bullets" : "Suggest resume bullets"}
                  </Button>
                  <Button size="sm" asChild>
                    <a href={p.url} target="_blank" rel="noopener noreferrer">
                      Apply <ExternalLink aria-hidden="true" />
                      <span className="sr-only"> on the employer&apos;s site (opens in a new tab)</span>
                    </a>
                  </Button>
                  {st.reportId && (
                    <Button size="sm" variant="ghost" onClick={() => onOpenReport(st.reportId!)}>
                      <FileText aria-hidden="true" /> Full report{Number.isFinite(st.score) ? ` · ${st.score}/100` : ""}
                    </Button>
                  )}
                </div>

                <div aria-live="polite">
                  {st.phase === "error" && st.error && <div className="mt-3"><ErrorState error={st.error} onRetry={() => void suggest(p)} /></div>}
                  {st.phase === "done" && st.tailor && <Bullets t={st.tailor} />}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function Bullets({ t }: { t: TailorResultDto }) {
  const [copied, setCopied] = useState<number | "all" | null>(null);
  const copy = (text: string, key: number | "all") => copyText(text).then(() => setCopied(key));
  if (!t.bullets.length)
    return (
      <p className="mt-3 text-sm text-zinc-400">
        Your resume has no evidence for this job&apos;s requirements, so no bullets were suggested
        {t.refused.length ? ` (${t.refused.length} unsupported suggestion${t.refused.length === 1 ? "" : "s"} refused)` : ""}.
      </p>
    );
  return (
    <div className="mt-3 space-y-2 rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium tracking-wide text-emerald-200 uppercase">Grounded in your resume</span>
        <button className="flex items-center gap-1 text-xs text-zinc-300 hover:text-white" onClick={() => copy(t.bullets.map((b) => `• ${b.text}`).join("\n"), "all")}>
          {copied === "all" ? <Check className="size-3" aria-hidden="true" /> : <Copy className="size-3" aria-hidden="true" />} Copy all
        </button>
      </div>
      <ul className="space-y-1.5">
        {t.bullets.map((b, i) => (
          <li key={i} className="group flex gap-2 text-sm">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-300" aria-label="Grounded" />
            <span className="flex-1">{b.text}</span>
            <button onClick={() => copy(b.text, i)} aria-label="Copy bullet" className="h-fit rounded p-1 text-zinc-400 opacity-60 hover:text-white group-hover:opacity-100">
              {copied === i ? <Check className="size-3.5" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
            </button>
          </li>
        ))}
      </ul>
      {t.refused.length > 0 && <p className="text-xs text-zinc-500">{t.refused.length} suggestion(s) refused: not supported by your resume.</p>}
    </div>
  );
}
