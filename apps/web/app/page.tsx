"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUp, Briefcase, FileText, Gauge, KanbanSquare, Loader2, LogOut, Paperclip, Plus, SquarePen } from "lucide-react";
import type { CitedChunk, DocumentDto, PoolStatsDto, PostingDto } from "@hirelens/shared";
import { ApiStatus } from "@/components/api-status";
import { Citation } from "@/components/citation";
import { JobCard, ago } from "@/components/chat/job-card";
import { PoolView } from "@/components/chat/pool-view";
import { PostingDetail } from "@/components/chat/posting-detail";
import { Modal } from "@/components/modal";
import { ErrorState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { DocumentsView } from "@/components/views/documents-view";
import { MetricsView } from "@/components/views/metrics-view";
import { ReportView } from "@/components/views/report-view";
import { TrackerView } from "@/components/views/tracker-view";
import { ApiError, api, apiStream } from "@/lib/api";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";

type Source = CitedChunk & { label: string };
type Msg = {
  role: "user" | "assistant";
  text: string;
  sources?: Source[];
  postings?: { title: string; postings: PostingDto[]; total: number };
  error?: ApiError;
};
type ModalState =
  | { type: "posting"; id: string }
  | { type: "report"; id: string }
  | { type: "documents" | "tracker" | "metrics" | "pool" | "signin" }
  | null;

const SUGGESTIONS = ["React developer jobs in Bengaluru", "Remote data engineer roles", "Jobs that match my resume", "What testing experience do I have?"];
const TITLES: Record<string, string> = { posting: "Job posting", report: "Match report", documents: "Your documents", tracker: "Application tracker", metrics: "LLM ops metrics", pool: "Job pool", signin: "Get started" };

export default function Home() {
  const { auth, ready, email, setDemo, signOut } = useSession();
  const signedIn = Boolean(auth.token) || auth.demo;
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState<ModalState>(null);
  const [resume, setResume] = useState<DocumentDto | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<ApiError | null>(null);
  const [pool, setPool] = useState<PoolStatsDto | null>(null);
  const threadId = useRef<string | undefined>(undefined);
  const fileRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const loadResume = useCallback(async () => {
    if (!signedIn) return null;
    const { documents } = await api<{ documents: DocumentDto[] }>(auth, "/v1/documents");
    const r = documents.find((d) => d.kind === "resume" && d.status !== "failed") ?? null;
    setResume(r);
    return r;
  }, [auth, signedIn]);

  useEffect(() => {
    if (!ready || !signedIn) return;
    loadResume().catch(() => undefined);
    api<{ stats: PoolStatsDto }>(auth, "/v1/postings/stats")
      .then((r) => setPool(r.stats))
      .catch(() => undefined);
  }, [ready, signedIn, auth, loadResume]);

  // Poll while the attached resume is still being ingested.
  useEffect(() => {
    if (resume?.status !== "pending") return;
    const t = setTimeout(() => loadResume().catch(() => undefined), 2000);
    return () => clearTimeout(t);
  }, [resume, loadResume]);

  // Braces matter: newer Chrome returns a Promise from scrollIntoView, and React would call it as a cleanup.
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages]);

  async function upload(file: File) {
    setUploading(true);
    setUploadError(null);
    const form = new FormData();
    form.set("kind", "resume");
    form.set("title", file.name.replace(/\.(pdf|docx)$/i, "").slice(0, 200) || "Resume");
    form.set("file", file);
    try {
      const r = await api<{ document: DocumentDto }>(auth, "/v1/documents", { form });
      setResume(r.document);
    } catch (e) {
      setUploadError(e as ApiError);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function send(text: string) {
    if (!text.trim() || busy) return;
    if (!signedIn) return setModal({ type: "signin" });
    setInput("");
    setBusy(true);
    setMessages((m) => [...m, { role: "user", text }, { role: "assistant", text: "" }]);
    const patch = (fn: (m: Msg) => Msg) => setMessages((all) => [...all.slice(0, -1), fn(all[all.length - 1]!)]);
    try {
      await apiStream(auth, "/v1/chat", { message: text, threadId: threadId.current, resumeId: resume?.status === "ready" ? resume.id : undefined }, (event, data) => {
        if (event === "meta") threadId.current = (data as { threadId: string }).threadId;
        if (event === "sources") patch((m) => ({ ...m, sources: data as Source[] }));
        if (event === "postings") patch((m) => ({ ...m, postings: data as Msg["postings"] }));
        if (event === "action" && (data as { type: string }).type === "need_resume") fileRef.current?.click();
        if (event === "delta") patch((m) => ({ ...m, text: m.text + (data as { text: string }).text }));
        if (event === "error") {
          const e = data as { code: "UPSTREAM_ERROR"; message: string; requestId: string };
          patch((m) => ({ ...m, error: new ApiError(e.code, e.message, 0, e.requestId) }));
        }
      });
    } catch (e) {
      patch((m) => ({ ...m, error: e as ApiError }));
    } finally {
      setBusy(false);
    }
  }

  const rail = [
    { icon: SquarePen, label: "New chat", onClick: () => { setMessages([]); threadId.current = undefined; } },
    { icon: Briefcase, label: "Job pool", onClick: () => setModal(signedIn ? { type: "pool" } : { type: "signin" }) },
    { icon: FileText, label: "Documents", onClick: () => setModal(signedIn ? { type: "documents" } : { type: "signin" }) },
    { icon: KanbanSquare, label: "Tracker", onClick: () => setModal(signedIn ? { type: "tracker" } : { type: "signin" }) },
    { icon: Gauge, label: "Metrics", onClick: () => setModal(signedIn ? { type: "metrics" } : { type: "signin" }) },
  ];

  const openPosting = (id: string) => setModal({ type: "posting", id });
  const openReport = (id: string) => setModal({ type: "report", id });
  const empty = messages.length === 0;

  return (
    <div className="relative flex h-dvh overflow-hidden bg-background">
      <div className={cn("hl-ambient", busy && "is-busy")} aria-hidden="true" />
      <a href="#composer" className="skip-link">
        Skip to message box
      </a>

      {/* icon rail */}
      <nav aria-label="Main" className="relative z-10 flex w-14 shrink-0 flex-col items-center gap-1 border-r border-white/5 bg-black/60 py-3 backdrop-blur">
        <span className="mb-3 flex size-8 items-center justify-center rounded-lg bg-gradient-to-br from-violet-500 via-cyan-400 to-emerald-400 text-sm font-bold text-black" aria-label="HireLens">
          H
        </span>
        {rail.map((r) => (
          <button key={r.label} onClick={r.onClick} title={r.label} aria-label={r.label} className="rounded-lg p-2.5 text-zinc-400 hover:bg-white/10 hover:text-white">
            <r.icon className="size-5" aria-hidden="true" />
          </button>
        ))}
        <div className="mt-auto flex flex-col items-center gap-2">
          {auth.token && (
            <button onClick={() => signOut()} title="Sign out" aria-label="Sign out" className="rounded-lg p-2.5 text-zinc-400 hover:bg-white/10 hover:text-white">
              <LogOut className="size-5" aria-hidden="true" />
            </button>
          )}
          <span className="flex size-8 items-center justify-center rounded-full bg-zinc-800 text-xs font-medium text-zinc-200" title={email ?? (auth.demo ? "Demo" : "Guest")}>
            {auth.demo ? "D" : (email?.[0] ?? "?").toUpperCase()}
          </span>
        </div>
      </nav>

      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        <ApiStatus />
        <header className="flex items-center justify-center gap-3 px-4 pt-3">
          <div className="flex rounded-full bg-white/5 p-1 text-sm backdrop-blur" role="group" aria-label="View">
            <span className="rounded-full bg-white/10 px-4 py-1.5 font-medium">Chat</span>
            <button className="rounded-full px-4 py-1.5 text-zinc-400 hover:text-white" onClick={() => setModal(signedIn ? { type: "pool" } : { type: "signin" })}>
              Jobs
            </button>
          </div>
          {auth.demo && <span className="rounded-full bg-amber-400/15 px-3 py-1 text-xs text-amber-200">Demo · Test data · read-only</span>}
        </header>

        <main id="main" className={cn("flex min-h-0 flex-1 flex-col", empty && "justify-center")}>
          {empty ? (
            <div className="hl-rise mx-auto mb-6 w-full max-w-3xl px-4 text-center">
              <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Which job are we chasing today?</h1>
              <p className="mt-2 text-sm text-zinc-400">
                {pool ? `${pool.total.toLocaleString()} live postings · refreshed every 2 min · newest ${ago(pool.newestPostedAt)}` : "Search jobs, drop in a Job ID, or attach your resume."}
              </p>
            </div>
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto">
            <div role="log" aria-live="polite" aria-label="Conversation" className="mx-auto w-full max-w-3xl space-y-6 px-4 pt-6 pb-6">
              {messages.map((m, i) => (
                <div key={i} className="hl-rise">
                  {m.role === "user" ? (
                    <div className="ml-auto w-fit max-w-[85%] rounded-2xl bg-white/10 px-4 py-2.5">
                      <span className="sr-only">You said: </span>
                      {m.text}
                    </div>
                  ) : (
                    <AssistantMessage m={m} streaming={busy && i === messages.length - 1} onOpen={openPosting} />
                  )}
                </div>
              ))}
              <div ref={endRef} />
            </div>
            </div>
          )}

          {/* composer */}
          <div className={cn("mx-auto w-full max-w-3xl shrink-0 px-4 pb-5", !empty && "pt-2")}>
            {resume && (
              <div className="mb-2 flex items-center gap-2 text-xs text-zinc-400">
                <Paperclip className="size-3" aria-hidden="true" />
                <span>
                  Resume: <span className="text-zinc-200">{resume.title}</span> · {resume.status === "pending" ? "processing…" : resume.status}
                </span>
              </div>
            )}
            {uploadError && <ErrorState error={uploadError} />}
            <form
              id="composer"
              className="hl-rim rounded-[28px]"
              onSubmit={(e) => {
                e.preventDefault();
                void send(input);
              }}
            >
              <div className="flex items-end gap-2 rounded-[28px] bg-zinc-950 p-2 pl-3">
              <input ref={fileRef} type="file" className="sr-only" accept=".pdf,.docx" aria-label="Attach resume (PDF or DOCX)" tabIndex={-1} onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
              <button
                type="button"
                onClick={() => (signedIn && !auth.demo ? fileRef.current?.click() : setModal({ type: "signin" }))}
                className="mb-0.5 rounded-full p-2 text-zinc-300 hover:bg-white/10"
                aria-label="Attach resume"
                title="Attach resume (PDF or DOCX)"
              >
                {uploading ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : <Plus className="size-5" aria-hidden="true" />}
              </button>
              <label htmlFor="chat-input" className="sr-only">
                Message HireLens
              </label>
              <textarea
                id="chat-input"
                rows={1}
                maxLength={2000}
                placeholder="Search jobs, paste a Job ID, or ask about your resume…"
                className="max-h-40 min-h-10 flex-1 resize-none bg-transparent py-2.5 text-[15px] placeholder:text-zinc-500 focus:outline-none"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void send(input);
                  }
                }}
              />
              <button
                type="submit"
                disabled={busy || !input.trim()}
                aria-label="Send"
                className="flex size-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-violet-500 via-blue-500 to-cyan-400 text-white transition disabled:opacity-40"
              >
                {busy ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : <ArrowUp className="size-5" aria-hidden="true" />}
              </button>
              </div>
            </form>
            {empty && (
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {SUGGESTIONS.map((s) => (
                  <button key={s} onClick={() => send(s)} className="rounded-full border border-white/10 bg-white/5 px-3.5 py-1.5 text-sm text-zinc-300 hover:bg-white/10 hover:text-white">
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>
        </main>
      </div>

      <Modal open={modal !== null} title={modal ? TITLES[modal.type]! : ""} wide={modal?.type !== "signin"} onClose={() => setModal(null)}>
        {modal?.type === "posting" && (
          <PostingDetail id={modal.id} resumeId={resume?.status === "ready" ? resume.id : null} onReport={openReport} onNeedResume={() => (auth.demo ? setModal({ type: "signin" }) : fileRef.current?.click())} />
        )}
        {modal?.type === "report" && <ReportView id={modal.id} onOpenTracker={() => setModal({ type: "tracker" })} />}
        {modal?.type === "documents" && <DocumentsView onOpenReport={openReport} />}
        {modal?.type === "tracker" && <TrackerView onOpenReport={openReport} />}
        {modal?.type === "metrics" && <MetricsView />}
        {modal?.type === "pool" && <PoolView onOpen={openPosting} />}
        {modal?.type === "signin" && (
          <div className="space-y-4">
            <p className="text-zinc-300">Sign in to search jobs against your own resume, or explore with seeded Test data first.</p>
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={() => {
                  setDemo(true);
                  setModal(null);
                }}
              >
                Try the demo
              </Button>
              <Button variant="outline" asChild>
                <Link href="/login/">Sign in</Link>
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

function AssistantMessage({ m, streaming, onOpen }: { m: Msg; streaming: boolean; onOpen: (id: string) => void }) {
  const byLabel = new Map((m.sources ?? []).map((s) => [s.label, s]));
  const parts = m.text.split(/(\[S\d+\])/g);
  return (
    <div className="space-y-3">
      <span className="sr-only">HireLens answered: </span>
      {m.postings && m.postings.postings.length > 0 && (
        <section aria-label={m.postings.title} className="space-y-2">
          <h2 className="text-xs font-medium tracking-wide text-zinc-400 uppercase">{m.postings.title}</h2>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {m.postings.postings.map((p) => (
              <JobCard key={p.id} p={p} onOpen={() => onOpen(p.id)} />
            ))}
          </div>
        </section>
      )}
      {m.text ? (
        <p className="leading-relaxed text-zinc-100" data-testid="answer">
          {parts.map((p, i) => {
            const c = p.match(/^\[(S\d+)\]$/);
            return c ? <Citation key={i} label={c[1]!} chunk={byLabel.get(c[1]!)} /> : <span key={i}>{p}</span>;
          })}
        </p>
      ) : streaming && !m.error ? (
        <p className="flex items-center gap-2 text-sm text-zinc-400">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Thinking…
        </p>
      ) : null}
      {m.error && <ErrorState error={m.error} />}
    </div>
  );
}
