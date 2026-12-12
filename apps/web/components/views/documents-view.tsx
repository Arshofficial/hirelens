"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Trash2 } from "lucide-react";
import type { DocumentDto, JobDto } from "@hirelens/shared";
import { EmptyState, ErrorState, LoadingState } from "@/components/states";
import { scoreTone } from "@/components/score";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { ApiError, api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";
import { cn, fmtDate } from "@/lib/utils";

type MatchSummary = { id: string; score: number; resumeTitle: string; jdTitle: string; createdAt: string };

export function DocumentsView({ onOpenReport }: { onOpenReport?: (id: string) => void }) {
  const router = useRouter();
  const openReport = onOpenReport ?? ((id: string) => router.push(`/report/?id=${id}`));
  const { auth } = useSession();
  const docs = useApi<{ documents: DocumentDto[] }>("/v1/documents");
  const matches = useApi<{ matches: MatchSummary[] }>("/v1/matches");
  const pending = docs.data?.documents.some((d) => d.status === "pending");

  // Poll while ingestion jobs run in the background.
  useEffect(() => {
    if (!pending) return;
    const t = setInterval(docs.reload, 2500);
    return () => clearInterval(t);
  }, [pending, docs.reload]);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold tracking-tight">Documents</h2>
        <p className="text-muted-foreground">Upload a resume, add job descriptions, then run a match.</p>
      </div>
      {!auth.demo && (
        <div className="grid gap-4 md:grid-cols-2">
          <UploadResume onDone={docs.reload} />
          <AddJd onDone={docs.reload} />
        </div>
      )}
      <Card>
        <CardHeader>
          <CardTitle>Your documents</CardTitle>
          <CardDescription>Each file is parsed, cleaned of prompt injections, chunked and embedded by a background job.</CardDescription>
        </CardHeader>
        <CardContent>
          {docs.loading && !docs.data ? (
            <LoadingState label="Loading documents…" />
          ) : docs.error ? (
            <ErrorState error={docs.error} onRetry={docs.reload} />
          ) : !docs.data?.documents.length ? (
            <EmptyState title="No documents yet" body="Upload your resume (PDF or DOCX) and paste a job description to get started." />
          ) : (
            <DocumentTable docs={docs.data.documents} onChange={docs.reload} />
          )}
        </CardContent>
      </Card>
      {docs.data && <RunMatch docs={docs.data.documents} onReport={openReport} />}
      <Card>
        <CardHeader>
          <CardTitle>Match reports</CardTitle>
        </CardHeader>
        <CardContent>
          {matches.loading && !matches.data ? (
            <LoadingState label="Loading reports…" rows={2} />
          ) : matches.error ? (
            <ErrorState error={matches.error} onRetry={matches.reload} />
          ) : !matches.data?.matches.length ? (
            <EmptyState title="No reports yet" body="Pick a resume and a job description above and run a match." />
          ) : (
            <ul className="divide-y">
              {matches.data.matches.map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-4 py-3">
                  <div>
                    <button onClick={() => openReport(m.id)} className="text-left font-medium underline-offset-2 hover:underline">
                      {m.jdTitle}
                    </button>
                    <p className="text-sm text-muted-foreground">
                      {m.resumeTitle} · {fmtDate(m.createdAt)}
                    </p>
                  </div>
                  <span className={cn("text-xl font-bold", scoreTone(m.score))} aria-label={`Score ${m.score}`}>
                    {m.score}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function StatusBadge({ d }: { d: DocumentDto }) {
  if (d.status === "pending")
    return (
      <Badge variant="secondary" className="gap-1">
        <Loader2 className="size-3 animate-spin" aria-hidden="true" /> Processing
      </Badge>
    );
  if (d.status === "failed") return <Badge variant="destructive">Failed</Badge>;
  return <Badge variant="success">Ready</Badge>;
}

function DocumentTable({ docs, onChange }: { docs: DocumentDto[]; onChange: () => void }) {
  const { auth } = useSession();
  const [error, setError] = useState<ApiError | null>(null);
  return (
    <>
      {error && <ErrorState error={error} />}
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Title</TableHead>
            <TableHead>Type</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Added</TableHead>
            {!auth.demo && <TableHead><span className="sr-only">Actions</span></TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {docs.map((d) => (
            <TableRow key={d.id}>
              <TableCell className="font-medium">
                {d.title}
                {d.error && <p className="text-xs text-destructive">{d.error}</p>}
                {d.injectionFlags > 0 && (
                  <p className="text-xs text-warning">Removed {d.injectionFlags} instruction-like line(s) — treated as data, not commands.</p>
                )}
              </TableCell>
              <TableCell>
                <Badge variant="outline">{d.kind === "jd" ? "Job description" : "Resume"}</Badge>
              </TableCell>
              <TableCell>
                <StatusBadge d={d} />
              </TableCell>
              <TableCell className="text-muted-foreground">{fmtDate(d.createdAt)}</TableCell>
              {!auth.demo && (
                <TableCell className="text-right">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Delete ${d.title}`}
                    onClick={() =>
                      api(auth, `/v1/documents/${d.id}`, { method: "DELETE" })
                        .then(onChange)
                        .catch((e: ApiError) => setError(e))
                    }
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </>
  );
}

function UploadResume({ onDone }: { onDone: () => void }) {
  const { auth } = useSession();
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.set("kind", "resume");
    form.set("title", title || file.name.replace(/\.(pdf|docx)$/i, ""));
    form.set("file", file);
    try {
      await api(auth, "/v1/documents", { form });
      setTitle("");
      setFile(null);
      (e.target as HTMLFormElement).reset();
      onDone();
    } catch (err) {
      setError(err as ApiError);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>Upload resume</CardTitle>
        <CardDescription>PDF or DOCX, up to 5 MB.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="resume-title">Title</Label>
            <Input id="resume-title" placeholder="e.g. Resume – 2026" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="resume-file">File</Label>
            <Input
              id="resume-file"
              type="file"
              required
              accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </div>
          {error && <ErrorState error={error} />}
          <Button type="submit" disabled={busy || !file}>
            {busy ? "Uploading…" : "Upload"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function AddJd({ onDone }: { onDone: () => void }) {
  const { auth } = useSession();
  const [mode, setMode] = useState<"text" | "url">("text");
  const [title, setTitle] = useState("");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(auth, "/v1/documents", { body: { kind: "jd", title, [mode]: value } });
      setTitle("");
      setValue("");
      onDone();
    } catch (err) {
      setError(err as ApiError);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>Add job description</CardTitle>
        <CardDescription>Paste the text, or give a public URL to fetch.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="space-y-3">
          <fieldset className="flex gap-4 text-sm">
            <legend className="sr-only">Job description source</legend>
            {(["text", "url"] as const).map((m) => (
              <label key={m} className="flex items-center gap-1.5">
                <input type="radio" name="jd-mode" value={m} checked={mode === m} onChange={() => setMode(m)} />
                {m === "text" ? "Paste text" : "From URL"}
              </label>
            ))}
          </fieldset>
          <div className="space-y-1.5">
            <Label htmlFor="jd-title">Title</Label>
            <Input id="jd-title" required maxLength={200} placeholder="e.g. Acme – Frontend Engineer" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="jd-value">{mode === "text" ? "Job description" : "Job posting URL"}</Label>
            {mode === "text" ? (
              <Textarea id="jd-value" required minLength={40} rows={5} value={value} onChange={(e) => setValue(e.target.value)} />
            ) : (
              <Input id="jd-value" type="url" required placeholder="https://…" value={value} onChange={(e) => setValue(e.target.value)} />
            )}
          </div>
          {error && <ErrorState error={error} />}
          <Button type="submit" disabled={busy}>
            {busy ? "Adding…" : "Add"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function RunMatch({ docs, onReport }: { docs: DocumentDto[]; onReport: (id: string) => void }) {
  const { auth } = useSession();
  const resumes = useMemo(() => docs.filter((d) => d.kind === "resume" && d.status === "ready"), [docs]);
  const jds = useMemo(() => docs.filter((d) => d.kind === "jd" && d.status === "ready"), [docs]);
  const [resumeId, setResumeId] = useState("");
  const [jdId, setJdId] = useState("");
  const [job, setJob] = useState<JobDto | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const fired = useRef<string | null>(null);

  useEffect(() => {
    if (!job || job.status === "succeeded" || job.status === "failed" || job.status === "dead") return;
    const t = setTimeout(
      () =>
        api<{ job: JobDto }>(auth, `/v1/jobs/${job.id}`)
          .then((r) => setJob(r.job))
          .catch((e: ApiError) => setError(e)),
      1500,
    );
    return () => clearTimeout(t);
  }, [job, auth]);

  useEffect(() => {
    if (job?.status === "succeeded" && job.result?.reportId && fired.current !== job.id) {
      fired.current = job.id;
      onReport(String(job.result.reportId));
    }
  }, [job, onReport]);

  if (auth.demo) return null;
  if (!resumes.length || !jds.length) return null;

  const running = job && (job.status === "queued" || job.status === "running");
  return (
    <Card>
      <CardHeader>
        <CardTitle>Run a match</CardTitle>
        <CardDescription>Runs as a background job: retrieval, structured LLM output, then every citation is verified.</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            api<{ job: JobDto }>(auth, "/v1/matches", { body: { resumeId: resumeId || resumes[0]!.id, jdId: jdId || jds[0]!.id } })
              .then((r) => setJob(r.job))
              .catch((err: ApiError) => setError(err));
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="pick-resume">Resume</Label>
            <select id="pick-resume" className="h-9 rounded-md border bg-background px-2 text-sm" value={resumeId} onChange={(e) => setResumeId(e.target.value)}>
              {resumes.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pick-jd">Job description</Label>
            <select id="pick-jd" className="h-9 rounded-md border bg-background px-2 text-sm" value={jdId} onChange={(e) => setJdId(e.target.value)}>
              {jds.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title}
                </option>
              ))}
            </select>
          </div>
          <Button type="submit" disabled={Boolean(running)}>
            {running ? (
              <>
                <Loader2 className="animate-spin" aria-hidden="true" /> Analysing…
              </>
            ) : (
              "Analyse match"
            )}
          </Button>
        </form>
        <div aria-live="polite" className="mt-3 text-sm">
          {job?.status === "queued" && job.attempts > 0 && <p className="text-muted-foreground">Retrying (attempt {job.attempts + 1})…</p>}
          {(job?.status === "failed" || job?.status === "dead") && <ErrorState error={new Error(job.lastError ?? "Match failed")} />}
          {error && <ErrorState error={error} />}
        </div>
      </CardContent>
    </Card>
  );
}
