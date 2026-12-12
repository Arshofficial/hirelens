"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUp, Briefcase, FileText, Gauge, KanbanSquare, Loader2, Paperclip, Plus, SquarePen } from "lucide-react";
import type { CitedChunk, DocumentDto, PoolStatsDto, PostingDto } from "@hirelens/shared";
import { ApiStatus } from "@/components/api-status";
import { Citation } from "@/components/citation";
import { JobCard } from "@/components/chat/job-card";
import { PoolView } from "@/components/chat/pool-view";
import { PostingDetail } from "@/components/chat/posting-detail";
import { Modal } from "@/components/modal";
import { Sidebar } from "@/components/shell/sidebar";
import { deleteChat, listChats, saveChat, titleFrom } from "@/lib/chats";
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
  needResume?: boolean;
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
  const pending = useRef<string | null>(null);
  const chatKey = auth.token ? (email ?? "user") : auth.demo ? "demo" : "guest";
  const [chatId, setChatId] = useState(() => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Date.now())));
  const [chats, setChats] = useState<{ id: string; title: string }[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const loadResume = useCallback(async () => {
    if (!signedIn) return null;
    const { documents } = await api<{ documents: DocumentDto[] }>(auth, "/v1/documents");
    const r = documents.find((d) => d.kind === "resume") ?? null;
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

  const refreshChats = useCallback(() => setChats(listChats<Msg>(chatKey).map((c) => ({ id: c.id, title: c.title }))), [chatKey]);

  // Sidebar: remember the user's choice; default open on wide screens. Shift+Cmd/Ctrl+S toggles.
  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = window.localStorage.getItem("hirelens.sidebar");
    } catch {
      /* ignore */
    }
    setSidebarOpen(saved ? saved === "open" : window.innerWidth >= 1024);
  }, []);
  const toggleSidebar = useCallback(() => {
    setSidebarOpen((o) => {
      try {
        window.localStorage.setItem("hirelens.sidebar", o ? "closed" : "open");
      } catch {
        /* ignore */
      }
      return !o;
    });
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.shiftKey && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        toggleSidebar();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleSidebar]);

  const newChat = useCallback(() => {
    setMessages([]);
    threadId.current = undefined;
    setChatId(crypto.randomUUID());
  }, []);

  // Each identity (guest, demo, account) has its own history; switching identity starts fresh.
  // A refresh reopens the chat that was open in this tab.
  useEffect(() => {
    if (!ready) return;
    let last: string | null = null;
    try {
      last = window.sessionStorage.getItem(`hirelens.activeChat:${chatKey}`);
    } catch {
      /* ignore */
    }
    const c = last ? listChats<Msg>(chatKey).find((x) => x.id === last) : undefined;
    if (c) {
      setChatId(c.id);
      setMessages(c.messages);
      threadId.current = undefined;
    } else newChat();
    refreshChats();
    if (!signedIn) setResume(null);
  }, [ready, chatKey, signedIn, newChat, refreshChats]);
  useEffect(() => {
    if (!ready) return;
    try {
      window.sessionStorage.setItem(`hirelens.activeChat:${chatKey}`, chatId);
    } catch {
      /* ignore */
    }
  }, [ready, chatKey, chatId]);

  // Persist the current conversation once a reply has finished.
  useEffect(() => {
    if (!ready || busy || !messages.length) return;
    const first = messages.find((m) => m.role === "user");
    saveChat(chatKey, { id: chatId, title: titleFrom(first?.text ?? "New chat"), updatedAt: Date.now(), messages: messages.map((m) => ({ ...m, error: undefined })) });
    refreshChats();
  }, [messages, busy, ready, chatKey, chatId, refreshChats]);

  const openChat = (id: string) => {
    const c = listChats<Msg>(chatKey).find((x) => x.id === id);
    if (!c) return;
    setChatId(c.id);
    setMessages(c.messages);
    threadId.current = undefined;
    if (window.innerWidth < 768) setSidebarOpen(false);
  };
  const removeChat = (id: string) => {
    deleteChat(chatKey, id);
    refreshChats();
    if (id === chatId) newChat();
  };

  // A message typed before choosing demo/sign-in is sent once a session exists.
  useEffect(() => {
    if (signedIn && pending.current) {
      const text = pending.current;
      pending.current = null;
      void send(text);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedIn]);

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
    if (!signedIn) {
      pending.current = text;
      return setModal({ type: "signin" });
    }
    setInput("");
    setBusy(true);
    setMessages((m) => [...m, { role: "user", text }, { role: "assistant", text: "" }]);
    const patch = (fn: (m: Msg) => Msg) => setMessages((all) => [...all.slice(0, -1), fn(all[all.length - 1]!)]);
    try {
      await apiStream(auth, "/v1/chat", { message: text, threadId: threadId.current, resumeId: resume?.status === "ready" ? resume.id : undefined }, (event, data) => {
        if (event === "meta") threadId.current = (data as { threadId: string }).threadId;
        if (event === "sources") patch((m) => ({ ...m, sources: data as Source[] }));
        if (event === "postings") patch((m) => ({ ...m, postings: data as Msg["postings"] }));
        if (event === "action" && (data as { type: string }).type === "need_resume") patch((m) => ({ ...m, needResume: true }));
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
    { icon: SquarePen, label: "New chat", onClick: newChat },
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

      <Sidebar
        open={sidebarOpen}
        onToggle={toggleSidebar}
        items={rail}
        chats={chats}
        activeChatId={chatId}
        onSelectChat={openChat}
        onDeleteChat={removeChat}
        account={
          auth.token
            ? {
                initial: (email?.[0] ?? "U").toUpperCase(),
                name: email ?? "Signed in",
                subtitle: "Free plan",
                onSignOut: () => {
                  void signOut();
                },
              }
            : auth.demo
              ? { initial: "D", name: "Demo visitor", subtitle: "Test data · read-only", onSignIn: () => setModal({ type: "signin" }) }
              : { initial: "?", name: "Guest", subtitle: "Not signed in", onSignIn: () => setModal({ type: "signin" }) }
        }
      />

      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        <ApiStatus />
        <header className="flex items-center justify-center gap-3 px-4 pt-3">
          <div className="flex rounded-full bg-white/5 p-1 text-sm backdrop-blur" role="group" aria-label="View">
            <span className="rounded-full bg-white/10 px-4 py-1.5 font-medium">Chat</span>
            <button className="rounded-full px-4 py-1.5 text-zinc-400 hover:text-white" onClick={() => setModal(signedIn ? { type: "pool" } : { type: "signin" })}>
              Jobs
            </button>
          </div>
          {auth.demo && (
            <button onClick={() => setModal({ type: "signin" })} className="rounded-full bg-amber-400/15 px-3 py-1 text-xs text-amber-200 hover:bg-amber-400/25">
              Demo · Test data · read-only — sign in
            </button>
          )}
        </header>

        <main id="main" className={cn("flex min-h-0 flex-1 flex-col", empty && "justify-center")}>
          {empty ? (
            <div className="hl-rise mx-auto mb-6 w-full max-w-3xl px-4 text-center">
              <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Which job are we chasing today?</h1>
              <p className="mt-2 text-sm text-zinc-400">
                {pool ? `${pool.total.toLocaleString()} live postings` : "Search jobs, drop in a Job ID, or attach your resume."}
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
                    <AssistantMessage
                      m={m}
                      streaming={busy && i === messages.length - 1}
                      onOpen={openPosting}
                      onAttach={() => (auth.token ? fileRef.current?.click() : setModal({ type: "signin" }))}
                    />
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
              <div className="mb-2 flex items-center gap-2 text-xs text-zinc-400" aria-live="polite">
                <Paperclip className="size-3" aria-hidden="true" />
                <span>
                  Resume: <span className="text-zinc-200">{resume.title}</span> ·{" "}
                  {resume.status === "pending" ? (
                    "processing…"
                  ) : resume.status === "failed" ? (
                    <span className="text-red-300">couldn&apos;t be read{resume.error ? ` (${resume.error})` : ""} — attach another with +</span>
                  ) : (
                    "ready"
                  )}
                </span>
              </div>
            )}
            {uploadError && <ErrorState error={uploadError} />}
            <form
              id="composer"
              className={cn("hl-rim rounded-[28px]", busy && "is-busy")}
              onSubmit={(e) => {
                e.preventDefault();
                void send(input);
              }}
            >
              <div className="flex items-end gap-2 rounded-[28px] bg-zinc-950 p-2 pl-3">
              <input ref={fileRef} type="file" className="sr-only" accept=".pdf,.docx" aria-label="Attach resume (PDF or DOCX)" tabIndex={-1} onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
              <button
                type="button"
                onClick={() => (auth.token ? fileRef.current?.click() : setModal({ type: "signin" }))}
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
                placeholder="Search jobs, a Job ID, or ask about your resume…"
                className="max-h-40 min-h-10 min-w-0 flex-1 resize-none overflow-hidden bg-transparent py-2.5 text-[15px] placeholder:truncate placeholder:text-zinc-500 focus:outline-none"
                value={input}
                onChange={(e) => {
                  setInput(e.target.value);
                  e.target.style.height = "auto";
                  e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`;
                  e.target.style.overflowY = e.target.scrollHeight > 160 ? "auto" : "hidden";
                }}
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
                className="flex size-10 shrink-0 items-center justify-center rounded-full bg-white text-black transition disabled:bg-zinc-700 disabled:text-zinc-400"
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
          <PostingDetail id={modal.id} resumeId={resume?.status === "ready" ? resume.id : null} onReport={openReport} onNeedResume={() => {
              if (!auth.token) return setModal({ type: "signin" });
              setModal(null);
              fileRef.current?.click();
            }} />
        )}
        {modal?.type === "report" && <ReportView id={modal.id} onOpenTracker={() => setModal({ type: "tracker" })} />}
        {modal?.type === "documents" && <DocumentsView onOpenReport={openReport} />}
        {modal?.type === "tracker" && <TrackerView onOpenReport={openReport} />}
        {modal?.type === "metrics" && <MetricsView />}
        {modal?.type === "pool" && <PoolView onOpen={openPosting} />}
        {modal?.type === "signin" && (
          <div className="space-y-4">
            <p className="text-zinc-300">
              {auth.demo
                ? "You're in the read-only demo. Sign in to attach your own resume, run matches and track applications."
                : "Sign in to match jobs against your own resume, or explore with seeded Test data first."}
            </p>
            <div className="flex flex-wrap gap-2">
              {!auth.demo && (
                <Button
                  onClick={() => {
                    setDemo(true);
                    setModal(null);
                  }}
                >
                  Try the demo
                </Button>
              )}
              <Button variant={auth.demo ? "default" : "outline"} asChild>
                <Link href="/login/">Sign in</Link>
              </Button>
              {auth.demo && (
                <Button
                  variant="outline"
                  onClick={() => {
                    setDemo(false);
                    setModal(null);
                  }}
                >
                  Exit demo
                </Button>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

function AssistantMessage({ m, streaming, onOpen, onAttach }: { m: Msg; streaming: boolean; onOpen: (id: string) => void; onAttach: () => void }) {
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
      {m.needResume && (
        <Button size="sm" variant="outline" onClick={onAttach}>
          <Paperclip aria-hidden="true" /> Attach resume
        </Button>
      )}
      {m.error && <ErrorState error={m.error} />}
    </div>
  );
}
