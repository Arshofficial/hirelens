"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, ExternalLink, Loader2, Send, Smartphone, Sparkles, Wand2 } from "lucide-react";
import { useApplyDetails } from "@/components/apply-details";
import { applyNowInApp } from "@/lib/direct-apply";
import { JobSiteSignIns } from "@/components/job-site-signins";
import { appIntentUrl, isAndroidBrowser, nativeApplyBrowser } from "@/lib/native";
import type { JobDto, PostingDetailDto } from "@hirelens/shared";
import { ErrorState, LoadingState } from "@/components/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ApiError, api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { cn, copyText } from "@/lib/utils";
import { scoreTone } from "@/components/score";
import { useApi } from "@/lib/use-api";
import { ago } from "./job-card";


// Only "Apply with AI" for now; matching and the employer link are hidden (not removed).
// Tests that cover matching turn them back on with localStorage "hirelens.jobActions" = "all".
function showExtraActions(): boolean {
  try {
    return typeof window !== "undefined" && window.localStorage.getItem("hirelens.jobActions") === "all";
  } catch {
    return false;
  }
}

export function PostingDetail({
  id,
  score,
  resumeId,
  onReport,
  onNeedResume,
  onApplyAi,
}: {
  id: string;
  /** Opened from a saved job: the score it already has against the user's resume. */
  score?: { value: number; reportId: string };
  resumeId: string | null;
  onReport: (reportId: string) => void;
  onNeedResume: () => void;
  onApplyAi?: () => void;
}) {
  const { auth } = useSession();
  const { data, error, loading, reload } = useApi<{ posting: PostingDetailDto }>(`/v1/postings/${id}`);
  const [job, setJob] = useState<JobDto | null>(null);
  const [matchError, setMatchError] = useState<ApiError | null>(null);
  const [copied, setCopied] = useState(false);
  // Flip to a busy state the instant the button is pressed, before the API answers.
  const [starting, setStarting] = useState(false);
  const fired = useRef(false);
  // Where this runs: the Android app (Apply now opens the form in the app), an Android browser (send them to the app), or elsewhere.
  const [where, setWhere] = useState<"app" | "android-browser" | "other">("other");
  useEffect(() => setWhere(nativeApplyBrowser() ? "app" : isAndroidBrowser() ? "android-browser" : "other"), []);
  const [details] = useApplyDetails();
  const [direct, setDirect] = useState<"idle" | "busy" | "done">("idle");
  const [directError, setDirectError] = useState<string | null>(null);
  async function applyNow() {
    if (!resumeId) return onNeedResume();
    setDirect("busy");
    setDirectError(null);
    try {
      setDirect((await applyNowInApp(auth, id, resumeId, details ?? {})) ? "done" : "idle");
    } catch (e) {
      setDirectError(e instanceof ApiError ? e.message : "Couldn't open the application page.");
      setDirect("idle");
    }
  }

  useEffect(() => {
    if (!job) return;
    if (job.status === "succeeded" && job.result?.reportId && !fired.current) {
      fired.current = true;
      onReport(String(job.result.reportId));
      return;
    }
    if (job.status !== "queued" && job.status !== "running") return;
    const t = setTimeout(() => api<{ job: JobDto }>(auth, `/v1/jobs/${job.id}`).then((r) => setJob(r.job)).catch(setMatchError), 1200);
    return () => clearTimeout(t);
  }, [job, auth, onReport]);

  if (loading && !data) return <LoadingState label="Loading posting…" rows={4} />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  const p = data.posting;
  function startMatch() {
    if (!resumeId) return onNeedResume();
    setMatchError(null);
    setJob(null);
    setStarting(true);
    fired.current = false;
    api<{ job: JobDto }>(auth, `/v1/postings/${p.id}/match`, { body: { resumeId } })
      .then((r) => setJob(r.job))
      .catch((e: ApiError) => setMatchError(e))
      .finally(() => setStarting(false));
  }
  const running = starting || Boolean(job && (job.status === "queued" || job.status === "running"));
  const phase = starting ? "Starting match…" : job?.status === "queued" ? "Preparing job description…" : "Scoring against your resume…";

  return (
    <article className="space-y-5">
      <header className="space-y-2">
        <h3 className="text-2xl font-semibold tracking-tight">{p.title}</h3>
        <p className="text-muted-foreground">
          {p.company} · {p.location || "Location not listed"} {p.remote && "· Remote"} · posted {ago(p.postedAt)}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <button
            className="flex items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-xs hover:bg-accent"
            onClick={() => copyText(p.jobCode).then(() => setCopied(true))}
            aria-label={`Copy Job ID ${p.jobCode}`}
          >
            {copied ? <Check className="size-3" aria-hidden="true" /> : <Copy className="size-3" aria-hidden="true" />} {p.jobCode}
          </button>
          {p.tags.slice(0, 6).map((t) => (
            <Badge key={t} variant="outline">
              {t}
            </Badge>
          ))}
          <SourceCredit source={p.source} url={p.url} />
        </div>
        {score && (
          <button
            onClick={() => onReport(score.reportId)}
            className="flex w-full items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-left hover:bg-white/[0.06] sm:w-auto"
            aria-label={`Your resume scores ${score.value} for this job. Open the match report`}
          >
            <span className={cn("text-2xl font-bold tabular-nums", scoreTone(score.value))}>{score.value}</span>
            <span className="text-sm">
              <span className="block font-medium">Your resume score</span>
              <span className="block text-xs text-zinc-400">See what matches and what&apos;s missing</span>
            </span>
          </button>
        )}
      </header>

      {where === "app" && onApplyAi && (
        <div className="space-y-1.5">
          <Button size="lg" className="w-full" onClick={() => void applyNow()} disabled={direct === "busy"} aria-busy={direct === "busy"}>
            {direct === "busy" ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Send aria-hidden="true" />} Apply now
          </Button>
          <p className="text-xs text-zinc-400">
            {direct === "done" ? "In your tracker as applied." : "Opens the employer's form here with your resume attached and your details filled in. You check it and submit."}
          </p>
          <JobSiteSignIns compact />
          {directError && (
            <p role="alert" className="text-xs text-red-300">
              {directError}
            </p>
          )}
        </div>
      )}
      {where === "android-browser" && onApplyAi && (
        <a href={appIntentUrl(`/?job=${p.id}`)} className="flex w-full items-center justify-center gap-2 rounded-full bg-white px-4 py-2.5 text-sm font-medium text-zinc-900">
          <Smartphone className="size-4" aria-hidden="true" /> Apply in the Hirelens AI app
        </a>
      )}
      <div className="flex flex-wrap gap-2">
        {onApplyAi && (
          <Button
            variant={where === "app" ? "outline" : "default"}
            className={where === "app" ? "" : "hl-rim rounded-md [--hl-r:6px] bg-white text-zinc-900 hover:bg-zinc-200"}
            onClick={() => (resumeId ? onApplyAi() : onNeedResume())}
          >
            <Wand2 aria-hidden="true" /> Apply with AI
          </Button>
        )}
        {showExtraActions() && (
          <>
        <Button
          variant="outline"
          className={running ? "hl-rim is-busy rounded-md [--hl-r:6px]" : undefined}
          disabled={running}
          aria-busy={running}
          onClick={startMatch}
        >
          {running ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Sparkles aria-hidden="true" />}
          {running ? phase : resumeId ? "Match with my resume" : "Attach a resume to match"}
        </Button>
        {resumeId ? (
          <Button variant="outline" asChild>
            <a href={p.url} target="_blank" rel="noopener noreferrer">
              Apply on employer site <ExternalLink aria-hidden="true" />
            </a>
          </Button>
        ) : (
          // Every action needs the resume first: it takes the user to the start screen to add it.
          <Button variant="outline" onClick={onNeedResume}>
            Apply on employer site <ExternalLink aria-hidden="true" />
          </Button>
        )}
          </>
        )}
      </div>
      <div aria-live="polite">
        {matchError && <ErrorState error={matchError} onRetry={startMatch} />}
        {(job?.status === "failed" || job?.status === "dead") && <ErrorState error={new Error(job.lastError ?? "The match didn't finish.")} onRetry={startMatch} />}
      </div>

      <section aria-label="Job description" className="whitespace-pre-wrap rounded-xl border bg-background/50 p-4 text-sm leading-relaxed text-zinc-200">
        {p.description || "No description provided by the source."}
      </section>
    </article>
  );
}

/** Where the job came from. Some free feeds require a visible credit with a link back (Himalayas, Remote OK). */
function SourceCredit({ source, url }: { source: string; url: string }) {
  const credit = source.startsWith("himalayas")
    ? { name: "Himalayas", href: "https://himalayas.app" }
    : source === "remoteok"
      ? { name: "Remote OK", href: url }
      : null;
  if (!credit) return <span className="text-xs text-muted-foreground">via {source}</span>;
  return (
    <span className="text-xs text-muted-foreground">
      Job from{" "}
      <a href={credit.href} target="_blank" rel="noopener" className="underline underline-offset-2 hover:text-white">
        {credit.name}
      </a>
    </span>
  );
}
