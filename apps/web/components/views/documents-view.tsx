"use client";

import { useEffect, useRef, useState } from "react";
import {
  Briefcase,
  ExternalLink,
  FileText,
  Loader2,
  RefreshCw,
  Trash2,
  UploadCloud,
} from "lucide-react";
import type { DocumentDto } from "@hirelens/shared";
import { EmptyState, ErrorState, LoadingState } from "@/components/states";
import { scoreTone } from "@/components/score";
import { Button } from "@/components/ui/button";
import { ApiError, api, openDocumentFile } from "@/lib/api";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { cn, fmtDate } from "@/lib/utils";

type MatchSummary = {
  id: string;
  score: number;
  resumeTitle: string;
  jdTitle: string;
  jdId?: string;
  createdAt: string;
};

const ACCEPT =
  ".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const MAX_BYTES = 5 * 1024 * 1024;

/**
 * Resume (one active, drag-and-drop to add or replace), the jobs saved from the pool, and match reports.
 * Job descriptions come from the live pool, so there is no paste-a-JD form.
 */
export function DocumentsView({
  onOpenReport,
  onOpenPosting,
  onChange,
  only,
}: {
  onOpenReport: (id: string) => void;
  onOpenPosting?: (
    id: string,
    score?: { value: number; reportId: string },
  ) => void;
  onChange?: () => void;
  /** "saved": only the saved jobs (their own view, above the Tracker); otherwise everything else. */
  only?: "saved";
}) {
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

  if (only === "saved")
    return (
      <div className="space-y-8">
        <Section
          title="Saved jobs"
          hint="Jobs you've matched or applied to. Open one to see the job and your resume score."
        >
          {!docs.data ? null : jobs.length === 0 ? (
            <EmptyState
              title="No saved jobs yet"
              body="Open any job from the chat or the Job pool and press Match — it appears here."
            />
          ) : (
            <ul className="divide-y divide-white/5 rounded-xl border border-white/10">
              {jobs.map((d) => {
                // The newest report for this saved job (reports come newest first).
                const report =
                  matches.data?.matches.find((m) => m.jdId === d.id) ??
                  matches.data?.matches.find((m) => m.jdTitle === d.title);
                return (
                  <DocRow
                    key={d.id}
                    d={d}
                    icon={Briefcase}
                    onChange={changed}
                    onOpen={
                      d.postingId && onOpenPosting
                        ? () =>
                            onOpenPosting(
                              d.postingId!,
                              report
                                ? { value: report.score, reportId: report.id }
                                : undefined,
                            )
                        : report
                          ? () => onOpenReport(report.id)
                          : undefined
                    }
                    trailing={
                      report ? (
                        <span
                          className={cn(
                            "rounded-full bg-white/5 px-2.5 py-0.5 text-sm font-semibold tabular-nums",
                            scoreTone(report.score),
                          )}
                          aria-label={`Score ${report.score}`}
                        >
                          {report.score}
                        </span>
                      ) : null
                    }
                  />
                );
              })}
            </ul>
          )}
        </Section>
      </div>
    );

  return (
    <div className="space-y-8">
      <Section
        title="Resume"
        hint="Used to rank jobs, answer questions about your experience and score matches. Private to your account."
      >
        {docs.loading && !docs.data ? (
          <LoadingState label="Loading…" rows={1} />
        ) : docs.error ? (
          <ErrorState error={docs.error} onRetry={docs.reload} />
        ) : (
          <ResumeDrop current={current ?? null} onDone={changed} />
        )}
        {older.length > 0 && (
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer text-zinc-400 hover:text-zinc-200">
              Previous resumes ({older.length})
            </summary>
            <ul className="mt-2 divide-y divide-white/5 rounded-xl border border-white/10">
              {older.map((d) => (
                <DocRow key={d.id} d={d} icon={FileText} onChange={changed} />
              ))}
            </ul>
          </details>
        )}
      </Section>

      <Section title="Match reports">
        {matches.loading && !matches.data ? (
          <LoadingState label="Loading reports…" rows={2} />
        ) : matches.error ? (
          <ErrorState error={matches.error} onRetry={matches.reload} />
        ) : !matches.data?.matches.length ? (
          <EmptyState
            title="No reports yet"
            body="Run a match from any job posting to get a scored, cited report."
          />
        ) : (
          // minmax(0,1fr): a long job title must truncate, not stretch the column past the screen.
          <ul className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-[repeat(2,minmax(0,1fr))]">
            {matches.data.matches.map((m) => (
              <li key={m.id} className="min-w-0">
                <button
                  onClick={() => onOpenReport(m.id)}
                  className="hl-rim-hover flex w-full items-center gap-3 rounded-xl border border-white/10 bg-white/[0.02] p-3 text-left transition hover:bg-white/5 [--hl-r:12px]"
                >
                  <span
                    className={cn(
                      "w-10 shrink-0 text-center text-xl font-bold tabular-nums",
                      scoreTone(m.score),
                    )}
                    aria-label={`Score ${m.score}`}
                  >
                    {m.score}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">
                      {m.jdTitle}
                    </span>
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

function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-label={title}>
      <h3 className="text-sm font-medium tracking-wide text-zinc-300 uppercase">
        {title}
      </h3>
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
        <Loader2 className="size-3 animate-spin" aria-hidden="true" />{" "}
        Processing
      </span>
    );
  if (d.status === "failed")
    return (
      <span className="text-xs text-red-300">
        Couldn&apos;t read{d.error ? ` — ${d.error}` : ""}
      </span>
    );
  return <span className="text-xs text-emerald-300">Ready</span>;
}

function DocRow({
  d,
  icon: Icon,
  onChange,
  onOpen,
  trailing,
}: {
  d: DocumentDto;
  icon: typeof FileText;
  onChange: () => void;
  onOpen?: () => void;
  trailing?: React.ReactNode;
}) {
  const { auth } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const body = (
    <>
      <Icon className="size-4 shrink-0 text-zinc-500" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{d.title}</span>
        <span className="flex flex-wrap items-center gap-x-2 text-xs text-zinc-500">
          <Status d={d} /> <span>· {fmtDate(d.createdAt)}</span>
        </span>
        {error && (
          <span className="block text-xs text-red-300">{error.message}</span>
        )}
      </span>
      {trailing}
    </>
  );
  return (
    <li className="flex items-center gap-1 px-1.5 py-1">
      {onOpen ? (
        <button
          onClick={onOpen}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-1.5 py-1.5 text-left hover:bg-white/[0.04]"
          aria-label={`Open ${d.title}`}
        >
          {body}
        </button>
      ) : (
        <div className="flex min-w-0 flex-1 items-center gap-3 px-1.5 py-1.5">
          {body}
        </div>
      )}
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
        {busy ? (
          <Loader2 className="animate-spin" aria-hidden="true" />
        ) : (
          <Trash2 aria-hidden="true" />
        )}
      </Button>
    </li>
  );
}

/** The active resume as a card, or a drop zone. Dropping or picking a file uploads it straight away. */
function ResumeDrop({
  current,
  onDone,
}: {
  current: DocumentDto | null;
  onDone: () => void;
}) {
  const { auth } = useSession();
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState<"upload" | "remove" | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  async function upload(file: File) {
    setError(null);
    if (!/\.(pdf|docx)$/i.test(file.name))
      return setError(
        new ApiError("UNSUPPORTED_MEDIA", "Use a PDF or DOCX file.", 415),
      );
    if (file.size > MAX_BYTES)
      return setError(
        new ApiError("PAYLOAD_TOO_LARGE", "That file is over 5 MB.", 413),
      );
    setBusy("upload");
    const form = new FormData();
    form.set("kind", "resume");
    form.set(
      "title",
      file.name.replace(/\.(pdf|docx)$/i, "").slice(0, 200) || "Resume",
    );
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
      setConfirmRemove(false);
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
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-label="Choose a resume file"
        onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
      />
      {current ? (
        <div
          {...dropProps}
          className={cn(
            "relative rounded-2xl border bg-white/[0.02] p-4 transition",
            drag ? "border-violet-400/70 bg-violet-500/10" : "border-white/10",
          )}
        >
          <div className="sm:flex sm:items-center sm:gap-4">
            <div className="flex min-w-0 flex-1 items-start gap-3 sm:items-center">
              <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-white/5">
                {busy === "upload" || current.status === "pending" ? (
                  <Loader2
                    className="size-5 animate-spin text-zinc-300"
                    aria-hidden="true"
                  />
                ) : (
                  <FileText
                    className="size-5 text-zinc-300"
                    aria-hidden="true"
                  />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium" title={current.title}>
                  {current.title}
                </p>
                <p
                  className="flex flex-wrap items-center gap-x-2 text-xs text-zinc-500"
                  aria-live="polite"
                >
                  {busy === "upload" ? (
                    <span className="text-amber-300">
                      Uploading your new resume…
                    </span>
                  ) : (
                    <>
                      <Status d={current} />{" "}
                      <span>· added {fmtDate(current.createdAt)}</span>
                    </>
                  )}
                </p>
                {current.injectionFlags > 0 && (
                  <p className="mt-1 text-xs text-amber-300">
                    Ignored {current.injectionFlags} instruction-like line(s) —
                    treated as text, not commands.
                  </p>
                )}
              </div>
            </div>

            {confirmRemove ? (
              <div
                className="mt-3 space-y-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3"
                role="alert"
              >
                <p className="text-sm text-red-100">
                  Remove this resume? Jobs won&apos;t be ranked for you and
                  Apply with AI won&apos;t work until you add one again.
                </p>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => void remove()}
                    disabled={busy !== null}
                  >
                    {busy === "remove" ? (
                      <Loader2 className="animate-spin" aria-hidden="true" />
                    ) : (
                      <Trash2 aria-hidden="true" />
                    )}{" "}
                    Remove
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setConfirmRemove(false)}
                    disabled={busy !== null}
                  >
                    Keep it
                  </Button>
                </div>
              </div>
            ) : (
              <div className="mt-3 grid grid-cols-3 gap-2 sm:mt-0 sm:flex sm:shrink-0">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    openDocumentFile(auth, current.id).catch((e: ApiError) =>
                      setError(e),
                    )
                  }
                  disabled={busy !== null}
                  aria-label={`View ${current.title}`}
                >
                  <ExternalLink aria-hidden="true" /> View
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => input.current?.click()}
                  disabled={busy !== null}
                >
                  <RefreshCw aria-hidden="true" /> Replace
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-red-300 hover:text-red-200"
                  onClick={() => setConfirmRemove(true)}
                  disabled={busy !== null}
                  aria-label={`Remove ${current.title}`}
                >
                  <Trash2 aria-hidden="true" /> Remove
                </Button>
              </div>
            )}
          </div>
          {drag && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-2xl bg-zinc-950/80 text-sm font-medium">
              Drop to replace your resume
            </div>
          )}
        </div>
      ) : (
        <button
          type="button"
          {...dropProps}
          onClick={() => input.current?.click()}
          disabled={busy !== null}
          className={cn(
            "flex w-full flex-col items-center gap-2 rounded-2xl border border-dashed px-6 py-10 text-center transition",
            drag
              ? "border-violet-400/70 bg-violet-500/10"
              : "border-white/15 bg-white/[0.02] hover:border-white/30 hover:bg-white/[0.04]",
          )}
        >
          {busy === "upload" ? (
            <Loader2
              className="size-7 animate-spin text-zinc-300"
              aria-hidden="true"
            />
          ) : (
            <UploadCloud className="size-7 text-zinc-300" aria-hidden="true" />
          )}
          <span className="font-medium">
            {busy === "upload"
              ? "Uploading…"
              : drag
                ? "Drop to upload"
                : "Drop your resume here, or click to browse"}
          </span>
          <span className="text-xs text-zinc-500">
            PDF or DOCX · up to 5 MB
          </span>
        </button>
      )}
      {current && (
        <p className="text-xs text-zinc-500">
          PDF or DOCX, up to 5 MB. Your previous resume stays under “Previous
          resumes”.
        </p>
      )}
      {error && <ErrorState error={error} />}
    </div>
  );
}
