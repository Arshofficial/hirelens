"use client";

import { useEffect, useRef, useState } from "react";
import { Briefcase, ExternalLink, FileText, Loader2, RefreshCw, Trash2, UploadCloud } from "lucide-react";
import type { DocumentDto } from "@hirelens/shared";
import { EmptyState, ErrorState, LoadingState } from "@/components/states";
import { scoreTone } from "@/components/score";
import { Button } from "@/components/ui/button";
import { ApiError, api, openDocumentFile } from "@/lib/api";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { cn, fmtDate } from "@/lib/utils";

type MatchSummary = { id: string; score: number; resumeTitle: string; jdTitle: string; jdId?: string; createdAt: string };

const ACCEPT = ".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const MAX_BYTES = 5 * 1024 * 1024;

/**
 * Resume (one active, drag-and-drop to add or replace), the jobs saved from the pool, and match reports.
 * Job descriptions come from the live pool, so there is no paste-a-JD form.
 */
export function DocumentsView({ onOpenReport, onChange }: { onOpenReport: (id: string) => void; onChange?: () => void }) {
  const docs = useApi<{ documents: DocumentDto[] }>("/v1/documents");
  const matches = useApi<{ matches: MatchSummary[] }>("/v1/matches");
  const pending = docs.data?.documents.some((d) => d.status === "pending");
  const reloadDocs = docs.reload;
  const changed = () => {
    docs.reload();
    onChange?.();
  };

  // Poll while ingestion runs in the background.
  useEffect(() => {
    if (!pending) return;
    const t = setInterval(() => {
      reloadDocs();
      onChange?.();
    }, 2500);
    return () => clearInterval(t);
  }, [pending, reloadDocs, onChange]);

  const all = docs.data?.documents ?? [];
  const resumes = all.filter((d) => d.kind === "resume");
  const jobs = all.filter((d) => d.kind === "jd");
  const [current, ...older] = resumes;

  return (
    <div className="space-y-8">
      <Section title="Resume" hint="Used to rank jobs, answer questions about your experience and score matches. Private to your account.">
        {docs.loading && !docs.data ? (
          <LoadingState label="Loading…" rows={1} />
        ) : docs.error ? (
          <ErrorState error={docs.error} onRetry={docs.reload} />
        ) : (
          <ResumeDrop current={current ?? null} onDone={changed} />
        )}
        {older.length > 0 && (
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer text-zinc-400 hover:text-zinc-200">Previous resumes ({older.length})</summary>
            <ul className="mt-2 divide-y divide-white/5 rounded-xl border border-white/10">
              {older.map((d) => (
                <DocRow key={d.id} d={d} icon={FileText} onChange={changed} />
              ))}
            </ul>
          </details>
        )}
      </Section>

      <Section title="Saved jobs" hint="Jobs you've matched from the pool. Open a report to see the score, evidence and bullets.">
        {!docs.data ? null : jobs.length === 0 ? (
          <EmptyState title="No saved jobs yet" body="Open any job from the chat or the Job pool and press Match — it appears here." />
        ) : (
          <ul className="divide-y divide-white/5 rounded-xl border border-white/10">
            {jobs.map((d) => {
              const report = matches.data?.matches.find((m) => m.jdTitle === d.title);
              return (
                <DocRow
                  key={d.id}
                  d={d}
                  icon={Briefcase}
                  onChange={changed}
                  trailing={
                    report ? (
                      <button
                        onClick={() => onOpenReport(report.id)}
                        className={cn("rounded-full bg-white/5 px-2.5 py-0.5 text-sm font-semibold tabular-nums hover:bg-white/10", scoreTone(report.score))}
                        aria-label={`Open match report, score ${report.score}`}
                      >
                        {report.score}
                      </button>
                    ) : null
                  }
                />
              );
            })}
          </ul>
        )}
      </Section>

      <Section title="Match reports">
        {matches.loading && !matches.data ? (
          <LoadingState label="Loading reports…" rows={2} />
        ) : matches.error ? (
          <ErrorState error={matches.error} onRetry={matches.reload} />
        ) : !matches.data?.matches.length ? (
          <EmptyState title="No reports yet" body="Run a match from any job posting to get a scored, cited report." />
        ) : (
          // minmax(0,1fr): a long job title must truncate, not stretch the column past the screen.
          <ul className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-[repeat(2,minmax(0,1fr))]">
            {matches.data.matches.map((m) => (
              <li key={m.id} className="min-w-0">
                <button
                  onClick={() => onOpenReport(m.id)}
                  className="hl-rim-hover flex w-full items-center gap-3 rounded-xl border border-white/10 bg-white/[0.02] p-3 text-left transition hover:bg-white/5 [--hl-r:12px]"
                >
                  <span className={cn("w-10 shrink-0 text-center text-xl font-bold tabular-nums", scoreTone(m.score))} aria-label={`Score ${m.score}`}>
                    {m.score}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{m.jdTitle}</span>
                    <span className="block truncate text-xs text-zinc-500">
                      {m.resumeTitle} · {fmtDate(m.createdAt)}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section aria-label={title}>
      <h3 className="text-sm font-medium tracking-wide text-zinc-300 uppercase">{title}</h3>
      {hint && <p className="mt-0.5 mb-3 text-sm text-zinc-500">{hint}</p>}
      {!hint && <div className="mb-3" />}
      {children}
    </section>
  );
}

function Status({ d }: { d: DocumentDto }) {
  if (d.status === "pending")
    return (
      <span className="inline-flex items-center gap-1 text-xs text-amber-300">
        <Loader2 className="size-3 animate-spin" aria-hidden="true" /> Processing
      </span>
    );
  if (d.status === "failed") return <span className="text-xs text-red-300">Couldn&apos;t read{d.error ? ` — ${d.error}` : ""}</span>;
  return <span className="text-xs text-emerald-300">Ready</span>;
}

function DocRow({ d, icon: Icon, onChange, trailing }: { d: DocumentDto; icon: typeof FileText; onChange: () => void; trailing?: React.ReactNode }) {
  const { auth } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  return (
    <li className="flex items-center gap-3 px-3 py-2.5">
      <Icon className="size-4 shrink-0 text-zinc-500" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{d.title}</p>
        <p className="flex flex-wrap items-center gap-x-2 text-xs text-zinc-500">
          <Status d={d} /> <span>· {fmtDate(d.createdAt)}</span>
        </p>
        {error && <p className="text-xs text-red-300">{error.message}</p>}
      </div>
      {trailing}
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Remove ${d.title}`}
        disabled={busy}
        onClick={() => {
          setBusy(true);
          api(auth, `/v1/documents/${d.id}`, { method: "DELETE" })
            .then(onChange)
            .catch((e: ApiError) => setError(e))
            .finally(() => setBusy(false));
        }}
      >
        {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Trash2 aria-hidden="true" />}
      </Button>
    </li>
  );
}

/** The active resume as a card, or a drop zone. Dropping or picking a file uploads it straight away. */
function ResumeDrop({ current, onDone }: { current: DocumentDto | null; onDone: () => void }) {
  const { auth } = useSession();
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState<"upload" | "remove" | null>(null);
  const [error, setError] = useState<ApiError | null>(null);

  async function upload(file: File) {
    setError(null);
    if (!/\.(pdf|docx)$/i.test(file.name)) return setError(new ApiError("UNSUPPORTED_MEDIA", "Use a PDF or DOCX file.", 415));
    if (file.size > MAX_BYTES) return setError(new ApiError("PAYLOAD_TOO_LARGE", "That file is over 5 MB.", 413));
    setBusy("upload");
    const form = new FormData();
    form.set("kind", "resume");
    form.set("title", file.name.replace(/\.(pdf|docx)$/i, "").slice(0, 200) || "Resume");
    form.set("file", file);
    try {
      await api(auth, "/v1/documents", { form });
      onDone();
    } catch (e) {
      setError(e as ApiError);
    } finally {
      setBusy(null);
      if (input.current) input.current.value = "";
    }
  }

  async function remove() {
    if (!current) return;
    setBusy("remove");
    setError(null);
    try {
      await api(auth, `/v1/documents/${current.id}`, { method: "DELETE" });
      onDone();
    } catch (e) {
      setError(e as ApiError);
    } finally {
      setBusy(null);
    }
  }

  const dropProps = {
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault();
      setDrag(true);
    },
    onDragLeave: () => setDrag(false),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setDrag(false);
      const f = e.dataTransfer.files?.[0];
      if (f) void upload(f);
    },
  };

  return (
    <div className="space-y-2">
      <input ref={input} type="file" accept={ACCEPT} className="sr-only" tabIndex={-1} aria-label="Choose a resume file" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
      {current ? (
        <div {...dropProps} className={cn("hl-rim rounded-2xl [--hl-r:16px]", drag && "is-busy")}>
          <div className="flex flex-wrap items-center gap-4 rounded-2xl bg-zinc-950 p-4">
            <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-white/5">
              <FileText className="size-5 text-zinc-300" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1 basis-40">
              <p className="truncate font-medium">{current.title}</p>
              <p className="flex flex-wrap items-center gap-x-2 text-xs text-zinc-500">
                <Status d={current} /> <span>· added {fmtDate(current.createdAt)}</span>
              </p>
              {current.injectionFlags > 0 && (
                <p className="mt-1 text-xs text-amber-300">Ignored {current.injectionFlags} instruction-like line(s) — treated as text, not commands.</p>
              )}
            </div>
            <div className="flex w-full gap-2 sm:w-auto">
              <Button size="sm" variant="ghost" onClick={() => openDocumentFile(auth, current.id).catch((e: ApiError) => setError(e))} aria-label={`View ${current.title} in a new tab`}>
                <ExternalLink aria-hidden="true" /> View
              </Button>
              <Button size="sm" variant="outline" onClick={() => input.current?.click()} disabled={busy !== null}>
                {busy === "upload" ? <Loader2 className="animate-spin" aria-hidden="true" /> : <RefreshCw aria-hidden="true" />} Replace
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void remove()} disabled={busy !== null} aria-label={`Remove ${current.title}`}>
                {busy === "remove" ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Trash2 aria-hidden="true" />} Remove
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <button
          type="button"
          {...dropProps}
          onClick={() => input.current?.click()}
          disabled={busy !== null}
          className={cn(
            "flex w-full flex-col items-center gap-2 rounded-2xl border border-dashed px-6 py-10 text-center transition",
            drag ? "border-violet-400/70 bg-violet-500/10" : "border-white/15 bg-white/[0.02] hover:border-white/30 hover:bg-white/[0.04]",
          )}
        >
          {busy === "upload" ? <Loader2 className="size-7 animate-spin text-zinc-300" aria-hidden="true" /> : <UploadCloud className="size-7 text-zinc-300" aria-hidden="true" />}
          <span className="font-medium">{busy === "upload" ? "Uploading…" : drag ? "Drop to upload" : "Drop your resume here, or click to browse"}</span>
          <span className="text-xs text-zinc-500">PDF or DOCX · up to 5 MB</span>
        </button>
      )}
      {current && <p className="text-xs text-zinc-500">Drop a new file on the card to replace it.</p>}
      {error && <ErrorState error={error} />}
    </div>
  );
}
