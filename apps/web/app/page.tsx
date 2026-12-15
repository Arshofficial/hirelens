"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Sparkles, ArrowUp, Briefcase, FileText, Gauge, Gift, UserRound, BookOpen, KanbanSquare, Bookmark, Loader2, Menu, Paperclip, Plus, SquarePen } from "lucide-react";
import type { AdminAlertDto, CitedChunk, DocumentDto, HomeDto, MeDto, PoolStatsDto, PostingDto, ReferralMeDto } from "@hirelens/shared";
import { ApiStatus } from "@/components/api-status";
import { AdminAlerts } from "@/components/admin-alerts";
import { NetworkBanner } from "@/components/network-banner";
import { isOnline, useNetwork } from "@/lib/network";
import { Citation } from "@/components/citation";
import { JobCard } from "@/components/chat/job-card";
import { PoolView } from "@/components/chat/pool-view";
import { MatchesView } from "@/components/chat/matches-view";
import { ApplyWithAi } from "@/components/chat/apply-ai";
import { PostingDetail } from "@/components/chat/posting-detail";
import { SuggestionChips } from "@/components/chat/suggestion-chips";
import { AssistantActions, UserMessage } from "@/components/chat/message-actions";
import { Modal, ModalPane } from "@/components/modal";
import { Sidebar } from "@/components/shell/sidebar";
import { deleteChat, fetchChat, isDeletedChat, listChats, pushChat, removeChat as removeRemoteChat, saveChat, syncChats, titleFrom } from "@/lib/chats";
import { ErrorState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { DocumentsView } from "@/components/views/documents-view";
import { MetricsView } from "@/components/views/metrics-view";
import { ReportView } from "@/components/views/report-view";
import { TrackerView } from "@/components/views/tracker-view";
import { ReferralsView } from "@/components/views/referrals-view";
import { AccountView } from "@/components/views/account-view";
import { DocsView } from "@/components/views/docs-view";
import { Greeting } from "@/components/chat/greeting";
import { MoleculeBackdrop } from "@/components/chat/molecule-backdrop";
import { useClaimPendingReferral, useClaimSignupSource } from "@/lib/referral";
import { ApiError, api, apiStream, openDocumentFile } from "@/lib/api";
import { getHomeChoice, setHomeChoice } from "@/lib/home";
import { ContextBar } from "@/components/chat/context-bar";
import { useBilling } from "@/components/plans";
import { LANDING_URL } from "@/lib/landing";
import { ApplyDetailsCard, useApplyDetails, useSuggestedDetails } from "@/components/apply-details";
import { RETURNING_KEY, safeGet, safeSet, useSession } from "@/lib/session";
import { useLivePoolCount } from "@/lib/use-live-count";
import { cn, uuid } from "@/lib/utils";

type Source = CitedChunk & { label: string };
type Msg = {
  role: "user" | "assistant";
  text: string;
  sources?: Source[];
  postings?: { title: string; postings: PostingDto[]; total: number; query?: string; kind?: "resume"; resumeId?: string; home?: HomeDto | null; abroad?: boolean };
  needResume?: boolean;
  error?: ApiError;
  /** When the message was sent (ms); older saved chats don't have it. */
  at?: number;
};

type ModalState =
  | { type: "posting"; id: string; score?: { value: number; reportId: string } }
  | { type: "report"; id: string }
  | { type: "matches"; resumeId: string }
  | { type: "documents" | "saved" | "tracker" | "metrics" | "referrals" | "account" | "docs" }
  | { type: "pool"; query?: string }
  | { type: "applyAi"; postingId: string; applicationId?: string }
  | null;

const PROFILE_ASKED_KEY = "hirelens.profileAsked";
const TITLES: Record<string, string> = { matches: "Your matches", posting: "Job posting", report: "Match report", documents: "Your documents", saved: "Saved jobs", tracker: "Application tracker", metrics: "LLM ops metrics", pool: "Job pool", applyAi: "Apply with AI", referrals: "Invite & earn", account: "Account", docs: "Docs & legal" };

export default function Home() {
  const { auth, ready, email, signOut } = useSession();
  const [billing] = useBilling();
  const leaving = useRef(false); // signing out: go to the landing page, not the sign-in screen
  useClaimPendingReferral(auth, ready);
  useClaimSignupSource(auth, ready);
  const router = useRouter();
  const signedIn = Boolean(auth.token);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  // Pop-ups form a stack: opening one from another keeps the earlier one (and its state) underneath,
  // so Back returns to it. Browser/phone back and Esc go back one step; ✕ closes them all.
  const [stack, setStack] = useState<NonNullable<ModalState>[]>([]);
  const stackRef = useRef(stack);
  stackRef.current = stack;
  const modal = stack[stack.length - 1] ?? null;
  // Chat / Jobs tabs: a quiet switch inside the page (no pop-up, no history entry).
  const [tab, setTab] = useState<"chat" | "jobs">("chat");
  const [poolQuery, setPoolQuery] = useState("");
  // Signed up without a referral code: the greeting mentions the free tries instead.
  const [missedReferral, setMissedReferral] = useState(false);
  useEffect(() => {
    if (!signedIn) return;
    api<ReferralMeDto>(auth, "/v1/referrals/me")
      .then((r) => setMissedReferral(!r.referredBy))
      .catch(() => undefined);
  }, [auth, signedIn]);
  const showJobs = useCallback((q: string) => {
    setPoolQuery(q);
    setTab("jobs");
  }, []);
  const pushModal = useCallback((m: NonNullable<ModalState>) => {
    const top = stackRef.current[stackRef.current.length - 1];
    if (top && JSON.stringify(top) === JSON.stringify(m)) return;
    const depth = stackRef.current.length + 1;
    setStack((s) => [...s, m]);
    try {
      window.history.pushState({ ...(window.history.state ?? {}), hlModalDepth: depth }, "");
    } catch {
      /* ignore */
    }
  }, []);
  const backModal = useCallback(() => window.history.back(), []);
  const closeAllModals = useCallback(() => {
    const n = stackRef.current.length;
    if (stackRef.current.some((m) => m.type === "documents")) loadResumeRef.current();
    if (n) window.history.go(-n);
  }, []);
  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      const depth = Number((e.state as { hlModalDepth?: number } | null)?.hlModalDepth ?? 0);
      setStack((s) => {
        if (s.slice(depth).some((m) => m.type === "documents")) loadResumeRef.current();
        return s.slice(0, depth);
      });
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const [resume, setResume] = useState<DocumentDto | null>(null);
  const [resumeChecked, setResumeChecked] = useState(false);
  const [home, setHome] = useState<HomeDto | null>(null);
  const [homeChoice, setHomeChoiceState] = useState<string | null>(null);
  const [skipResume, setSkipResume] = useState(false);
  const [resumeNudge, setResumeNudge] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<ApiError | null>(null);
  const [pool, setPool] = useState<PoolStatsDto | null>(null);
  const threadId = useRef<string | undefined>(undefined);
  const chatKey = email ?? "user";
  const net = useNetwork();
  const [offlineNote, setOfflineNote] = useState(false);
  useEffect(() => {
    if (net.online) setOfflineNote(false);
  }, [net.online]);
  // The message being typed survives a lost connection, a reload or a closed tab.
  const draftKey = `hirelens.draft:${chatKey}`;
  const draftLoaded = useRef(false);
  useEffect(() => {
    if (!ready || draftLoaded.current) return;
    draftLoaded.current = true;
    try {
      const d = window.localStorage.getItem(draftKey);
      if (d) setInput((cur) => cur || d);
    } catch {
      /* ignore */
    }
  }, [ready, draftKey]);
  useEffect(() => {
    if (!draftLoaded.current) return;
    try {
      if (input) window.localStorage.setItem(draftKey, input);
      else window.localStorage.removeItem(draftKey);
    } catch {
      /* ignore */
    }
  }, [input, draftKey]);
  const [chatId, setChatId] = useState(() => uuid());
  const [chats, setChats] = useState<{ id: string; title: string }[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const liveCount = useLivePoolCount();
  const fileRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const loadResume = useCallback(async () => {
    if (!signedIn) return null;
    const { documents } = await api<{ documents: DocumentDto[] }>(auth, "/v1/documents");
    const r = documents.find((d) => d.kind === "resume") ?? null;
    setResume(r);
    setResumeChecked(true);
    return r;
  }, [auth, signedIn]);

  const [adminAlerts, setAdminAlerts] = useState<AdminAlertDto[]>([]);
  const loadHome = useCallback(() => {
    if (!signedIn) return;
    api<MeDto>(auth, "/v1/me")
      .then((me) => {
        setHome(me.home);
        setAdminAlerts(me.adminAlerts ?? []);
      })
      .catch(() => undefined);
  }, [auth, signedIn]);
  useEffect(() => setHomeChoiceState(getHomeChoice()), []);
  // Where the user works from can change with their resume.
  useEffect(() => {
    if (resume?.status !== "pending") loadHome();
  }, [loadHome, resume?.id, resume?.status]);

  const loadResumeRef = useRef<() => void>(() => undefined);
  loadResumeRef.current = () => void loadResume().catch(() => undefined);

  const reloadResume = useCallback(() => {
    loadResume().catch(() => undefined);
  }, [loadResume]);

  useEffect(() => {
    if (!ready || !signedIn) return;
    loadResume().catch(() => undefined);
    api<{ stats: PoolStatsDto }>(auth, "/v1/postings/stats")
      .then((r) => setPool(r.stats))
      .catch(() => undefined);
  }, [ready, signedIn, auth, loadResume]);

  useEffect(() => {
    try {
      setSkipResume(window.localStorage.getItem(`hirelens.skipResume:${chatKey}`) === "1");
    } catch {
      /* ignore */
    }
  }, [chatKey]);
  // Hirelens AI needs a resume to work: actions that need one bring the user back to the start screen,
  // with the "Start with your resume" card showing (even if they chose "Just chat for now" earlier).
  const needResume = () => {
    closeAllModals();
    newChat();
    setSkipResume(false);
    try {
      window.localStorage.removeItem(`hirelens.skipResume:${chatKey}`);
    } catch {
      /* ignore */
    }
    setResumeNudge((n) => n + 1);
  };
  const dismissResumePrompt = () => {
    setSkipResume(true);
    try {
      window.localStorage.setItem(`hirelens.skipResume:${chatKey}`, "1");
    } catch {
      /* ignore */
    }
  };

  const refreshChats = useCallback(() => setChats(listChats<Msg>(chatKey).map((c) => ({ id: c.id, title: c.title }))), [chatKey]);
  // True once the user has sent something in the open chat, so merely opening a chat doesn't re-save it.
  const dirty = useRef(false);

  // History lives on the account. Re-sync whenever the app comes back into view (and every minute while
  // it's open), so a chat deleted on another device disappears here too.
  const newChatRef = useRef<() => void>(() => undefined);
  const chatIdRef = useRef(chatId);
  chatIdRef.current = chatId;
  const resync = useCallback(() => {
    if (!ready || !signedIn) return;
    syncChats<Msg>(auth, chatKey)
      .then(({ chats: list, deleted }) => {
        setChats(list);
        if (deleted.includes(chatIdRef.current)) newChatRef.current();
      })
      .catch(() => undefined);
  }, [ready, signedIn, auth, chatKey]);
  useEffect(() => {
    resync();
    const onVisible = () => document.visibilityState === "visible" && resync();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", resync);
    const t = setInterval(() => document.visibilityState === "visible" && resync(), 60_000);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", resync);
      clearInterval(t);
    };
  }, [resync]);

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
    setTab("chat");
    setMessages([]);
    threadId.current = undefined;
    setChatId(uuid());
  }, []);
  newChatRef.current = newChat;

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
    dirty.current = false;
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
    if (!ready || busy || !messages.length || !dirty.current) return;
    dirty.current = false;
    const first = messages.find((m) => m.role === "user");
    // Named after the first message, unless the user renamed it.
    const existing = listChats<Msg>(chatKey).find((x) => x.id === chatId);
    const named = existing?.named === true;
    const chat = { id: chatId, title: named ? existing!.title : titleFrom(first?.text ?? "New chat"), updatedAt: Date.now(), messages: messages.map((m) => ({ ...m, error: undefined })), ...(named ? { named } : {}) };
    saveChat(chatKey, chat);
    setChats((all) => [{ id: chat.id, title: chat.title }, ...all.filter((c) => c.id !== chat.id)]);
    if (signedIn)
      pushChat(auth, chat).catch((e) => {
        // Deleted on another device meanwhile: don't bring it back.
        if (!isDeletedChat(e)) return;
        deleteChat(chatKey, chat.id);
        setChats((all) => all.filter((c) => c.id !== chat.id));
      });
  }, [messages, busy, ready, chatKey, chatId, signedIn, auth]);

  const openChat = async (id: string) => {
    setTab("chat");
    if (window.innerWidth < 768) setSidebarOpen(false);
    let c = listChats<Msg>(chatKey).find((x) => x.id === id);
    if (!c) {
      // Saved from another device: fetch it from the account, then cache it here.
      try {
        c = await fetchChat<Msg>(auth, id);
        saveChat(chatKey, c);
      } catch {
        return;
      }
    }
    dirty.current = false;
    setChatId(c.id);
    setMessages(c.messages);
    threadId.current = undefined;
  };
  const renameChat = async (id: string, title: string) => {
    setChats((all) => all.map((c) => (c.id === id ? { ...c, title } : c)));
    let c = listChats<Msg>(chatKey).find((x) => x.id === id);
    if (!c) {
      try {
        c = await fetchChat<Msg>(auth, id); // saved from another device
      } catch {
        return;
      }
    }
    const renamed = { ...c, title, named: true };
    saveChat(chatKey, renamed);
    if (signedIn) pushChat(auth, renamed).catch(() => undefined); // offline: sent when the connection is back
  };

  const removeChat = (id: string) => {
    deleteChat(chatKey, id);
    setChats((all) => all.filter((c) => c.id !== id));
    if (id === chatId) {
      dirty.current = false; // don't re-save the chat being deleted
      newChat();
    }
    // Offline or a server hiccup: the deletion waits on this device and is sent when the connection is back.
    removeRemoteChat(auth, id).catch(() => undefined);
  };

  // Accounts only: send anyone without a session to sign-up.
  useEffect(() => {
    if (ready && !signedIn && !leaving.current) router.replace(`/login/?mode=${safeGet(window.localStorage, RETURNING_KEY) ? "signin" : "signup"}`);
  }, [ready, signedIn, router]);

  // Links into the app (e.g. from an Android browser to the Android app): /?job=<postingId> opens the job,
  // &apply=ai goes straight to Apply with AI. Handled once, after sign-in, then removed from the address.
  const deepLinked = useRef(false);
  useEffect(() => {
    if (!ready || !signedIn || deepLinked.current) return;
    deepLinked.current = true;
    const q = new URLSearchParams(window.location.search);
    const job = q.get("job");
    if (!job || !/^[0-9a-f-]{36}$/i.test(job)) return;
    window.history.replaceState(null, "", window.location.pathname);
    pushModal(q.get("apply") === "ai" ? { type: "applyAi", postingId: job } : { type: "posting", id: job });
  }, [ready, signedIn, pushModal]);

  // Sign-up step: once the first resume is read, ask (on the start screen) for the details forms always need,
  // pre-filled from the resume. Shown until saved or skipped.
  const [details, setDetails] = useApplyDetails();
  const resumeReady = resume?.status === "ready";
  const suggested = useSuggestedDetails(resumeReady);
  const [profileSkipped, setProfileSkipped] = useState(true);
  useEffect(() => setProfileSkipped(Boolean(safeGet(window.localStorage, PROFILE_ASKED_KEY))), []);
  const askProfile = resumeReady && details !== null && !Object.values(details).some(Boolean) && !profileSkipped;
  const closeProfile = () => {
    safeSet(window.localStorage, PROFILE_ASKED_KEY, "1");
    setProfileSkipped(true);
  };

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

  /** Edit a sent message: everything after it is replaced by the new answer. */
  function editFrom(index: number, text: string) {
    if (busy) return;
    const before = messages.slice(0, index);
    setMessages(before);
    void send(text, before);
  }

  /** Re-send the last message after a failed reply. */
  function retryLast() {
    const lastUser = [...messages].reverse().find((m) => m.role === "user");
    if (!lastUser || busy) return;
    setMessages((all) => all.slice(0, all.lastIndexOf(lastUser)));
    void send(lastUser.text, messages.slice(0, messages.lastIndexOf(lastUser)));
  }

  async function send(text: string, before: Msg[] = messages) {
    if (!text.trim() || busy) return;
    if (!signedIn) return;
    // Offline: keep the message in the box (and on this device) instead of losing it.
    if (!isOnline()) {
      setInput(text);
      setOfflineNote(true);
      return;
    }
    setOfflineNote(false);
    setInput("");
    setBusy(true);
    dirty.current = true;
    const history = before
      .filter((m) => m.text.trim() && !m.error)
      .slice(-6)
      .map((m) => ({ role: m.role, text: m.text.slice(0, 2000) }));
    const at = Date.now();
    setMessages((m) => [...m, { role: "user", text, at }, { role: "assistant", text: "", at }]);
    const patch = (fn: (m: Msg) => Msg) => setMessages((all) => [...all.slice(0, -1), fn(all[all.length - 1]!)]);
    try {
      await apiStream(auth, "/v1/chat", { message: text, threadId: threadId.current, resumeId: resume?.status === "ready" ? resume.id : undefined, history }, (event, data) => {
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
    {
      icon: Sparkles,
      label: "My matches",
      onClick: () => (resume?.status === "ready" ? pushModal({ type: "matches", resumeId: resume.id }) : pushModal({ type: "documents" })),
    },
    { icon: FileText, label: "Documents", onClick: () => pushModal({ type: "documents" }) },
    { icon: Bookmark, label: "Saved jobs", onClick: () => pushModal({ type: "saved" }) },
    { icon: KanbanSquare, label: "Tracker", onClick: () => pushModal({ type: "tracker" }) },
    { icon: Gauge, label: "Metrics", onClick: () => pushModal({ type: "metrics" }) },
    { icon: Gift, label: "Invite & earn", onClick: () => pushModal({ type: "referrals" }) },
    { icon: UserRound, label: "Account", onClick: () => pushModal({ type: "account" }) },
    { icon: BookOpen, label: "Docs & legal", onClick: () => pushModal({ type: "docs" }) },
  ];

  const openPosting = (id: string, score?: { value: number; reportId: string }) => pushModal({ type: "posting", id, score });
  const openReport = (id: string) => pushModal({ type: "report", id });
  const empty = messages.length === 0;

  if (!ready || !signedIn)
    return (
      <div className="flex h-dvh items-center justify-center bg-background">
        <Loader2 className="size-6 animate-spin text-zinc-500" aria-label="Loading" />
      </div>
    );

  // Plan shown under the account: the pass (and until when), or how many free kits are left.
  const planLabel = billing?.pass
    ? `${billing.pass.plan === "year" ? "Yearly" : "Monthly"} pass · until ${new Date(billing.pass.validUntil).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`
    : billing?.paywall
      ? `Free · ${Math.max(0, billing.freeKits - billing.kitsUsed)} of ${billing.freeKits} kits left`
      : "Free plan";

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
        onRenameChat={(id, title) => void renameChat(id, title)}
        account={{
          initial: (email?.[0] ?? "U").toUpperCase(),
          name: email ?? "Signed in",
          subtitle: planLabel,
          onSignOut: () => {
            leaving.current = true;
            void signOut().finally(() => window.location.replace(LANDING_URL));
          },
        }}
      />

      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        <ApiStatus />
        {signedIn && <NetworkBanner auth={auth} />}
        <AdminAlerts alerts={adminAlerts} />
        <header className="relative flex items-center justify-center gap-3 px-4 pt-3">
          {/* Phones: the sidebar is a drawer, opened from here. */}
          <button
            onClick={toggleSidebar}
            aria-label="Open menu"
            className="absolute top-3 left-3 rounded-lg p-2 text-zinc-300 hover:bg-white/10 md:hidden"
          >
            <Menu className="size-5" aria-hidden="true" />
          </button>
          <button onClick={newChat} aria-label="New chat" className="absolute top-3 right-3 rounded-lg p-2 text-zinc-300 hover:bg-white/10 md:hidden">
            <SquarePen className="size-5" aria-hidden="true" />
          </button>
          <div className="relative grid grid-cols-2 rounded-full bg-white/5 p-1 text-sm backdrop-blur" role="tablist" aria-label="View">
            {/* sliding highlight under the active tab */}
            <span
              aria-hidden="true"
              className="absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-full bg-white/10 transition-transform duration-300 ease-out"
              style={{ transform: tab === "jobs" ? "translateX(100%)" : "none" }}
            />
            {(["chat", "jobs"] as const).map((t) => (
              <button
                key={t}
                role="tab"
                aria-selected={tab === t}
                aria-controls={`panel-${t}`}
                onClick={() => setTab(t)}
                className={cn("relative z-10 rounded-full px-5 py-1.5 transition-colors duration-300", tab === t ? "font-medium text-white" : "text-zinc-400 hover:text-white")}
              >
                {t === "chat" ? "Chat" : "Jobs"}
              </button>
            ))}
          </div>
        </header>

        <main id="main" className={cn("relative isolate flex min-h-0 flex-1 flex-col", empty && tab === "chat" && "md:justify-center")}>
          {(empty || tab === "jobs") && <MoleculeBackdrop />}
          {tab === "jobs" ? (
            <div id="panel-jobs" role="tabpanel" aria-label="Jobs" className="hl-fade min-h-0 flex-1 overflow-y-auto">
              <div className="mx-auto w-full max-w-5xl px-4 pt-4 pb-10">
                <PoolView key={poolQuery} onOpen={openPosting} initialQuery={poolQuery} />
              </div>
            </div>
          ) : (
          <div id="panel-chat" role="tabpanel" aria-label="Chat" className={cn("hl-fade flex min-h-0 flex-1 flex-col", empty && "md:flex-none")}>
          {empty ? (
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto md:flex-none md:overflow-visible">
            <div className="hl-rise mx-auto my-auto w-full max-w-3xl px-4 py-6 text-center md:mb-6 md:py-0">
              <Greeting email={email} liveCount={liveCount ?? pool?.total ?? null} missedReferral={missedReferral} />
              <p className="mt-2 text-sm text-zinc-500">Search by role, skill, city or Job ID, or just ask.</p>
              <p className="mt-1 text-sm text-zinc-400">
                {liveCount !== null ? (
                  <span aria-live="polite">{liveCount.toLocaleString()} live postings</span>
                ) : pool ? (
                  `${pool.total.toLocaleString()} live postings`
                ) : (
                  "Search jobs, drop in a Job ID, or attach your resume."
                )}
              </p>
              {resumeChecked && !resume && !skipResume && (
                <div key={resumeNudge} className={cn("hl-rim mx-auto mt-6 max-w-md rounded-2xl [--hl-r:16px]", resumeNudge > 0 && "hl-nudge")} role="region" aria-label="Add your resume">
                  <div className="rounded-2xl bg-zinc-950 p-5 text-left">
                    <p className="flex items-center gap-2 font-medium">
                      <FileText className="size-4 text-zinc-400" aria-hidden="true" /> Start with your resume
                    </p>
                    <p className="mt-1 text-sm text-zinc-400">
                      Jobs get ranked by how well they fit you, and I can answer questions about your experience. PDF or DOCX; it stays private to your account.
                    </p>
                    <div className="mt-4 flex flex-wrap gap-2">
                      <Button size="sm" onClick={() => fileRef.current?.click()} disabled={uploading}>
                        {uploading ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Paperclip aria-hidden="true" />} Upload resume
                      </Button>
                      <Button size="sm" variant="ghost" onClick={dismissResumePrompt}>
                        Just chat for now
                      </Button>
                    </div>
                  </div>
                </div>
              )}
              {askProfile && (
                <div className="mx-auto mt-6 max-w-2xl text-left" role="region" aria-label="Your details">
                  <ApplyDetailsCard
                    details={details}
                    suggested={suggested}
                    onboarding
                    onSaved={(d) => {
                      setDetails(d);
                      closeProfile();
                    }}
                    onSkip={closeProfile}
                  />
                </div>
              )}
            </div>
            </div>
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto">
            <div role="log" aria-live="polite" aria-label="Conversation" className="mx-auto w-full max-w-3xl space-y-6 px-4 pt-6 pb-6">
              {messages.map((m, i) => (
                <div key={i} className="hl-rise">
                  {m.role === "user" ? (
                    <UserMessage
                      text={m.text}
                      at={m.at}
                      disabled={busy}
                      failed={Boolean(messages[i + 1]?.error)}
                      onEdit={(t) => editFrom(i, t)}
                      onRetry={i === messages.length - 2 ? retryLast : undefined}
                    />
                  ) : (
                    <AssistantMessage
                      m={m}
                      streaming={busy && i === messages.length - 1}
                      onOpen={openPosting}
                      currentResumeId={resume?.status === "ready" ? resume.id : null}
                      onViewAll={(rid) => pushModal({ type: "matches", resumeId: rid })}
                      onViewResults={(q) => showJobs(q)}
                      onAttach={() => fileRef.current?.click()}
                      onRetry={i === messages.length - 1 ? retryLast : undefined}
                      isLast={i === messages.length - 1}
                    />
                  )}
                </div>
              ))}
              <div ref={endRef} />
            </div>
            </div>
          )}

          {/* composer */}
          <div className={cn("mx-auto w-full max-w-3xl shrink-0 px-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-4 sm:pb-5", !empty && "pt-2")}>
            <ContextBar
              resume={resume}
              home={home}
              homeChoice={homeChoice}
              onView={() => openDocumentFile(auth, resume!.id)}
              onReplace={() => fileRef.current?.click()}
              onManage={() => pushModal({ type: "documents" })}
              onChooseHome={(code) => {
                setHomeChoice(code);
                setHomeChoiceState(code);
                loadHome();
              }}
            />
            {uploadError && <ErrorState error={uploadError} />}
            <form
              id="composer"
              className={cn("hl-rim rounded-[28px] [--hl-r:28px]", busy && "is-busy")}
              onSubmit={(e) => {
                e.preventDefault();
                void send(input);
              }}
            >
              <div className="flex items-end gap-2 rounded-[28px] bg-zinc-950 p-2 pl-3">
              <input ref={fileRef} type="file" className="sr-only" accept=".pdf,.docx" aria-label="Attach resume (PDF or DOCX)" tabIndex={-1} onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="mb-0.5 rounded-full p-2 text-zinc-300 hover:bg-white/10"
                aria-label="Attach resume"
                title="Attach resume (PDF or DOCX)"
              >
                {uploading ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : <Plus className="size-5" aria-hidden="true" />}
              </button>
              <label htmlFor="chat-input" className="sr-only">
                Message Hirelens AI
              </label>
              <textarea
                id="chat-input"
                rows={1}
                maxLength={2000}
                placeholder="Role, skill, city, Job ID… e.g. react developer remote"
                className="max-h-40 min-h-10 min-w-0 flex-1 resize-none overflow-hidden bg-transparent py-2.5 text-base md:text-[15px] placeholder:truncate placeholder:text-zinc-500 focus:outline-none"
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
            {offlineNote && !net.online && (
              <p role="status" className="mt-2 text-center text-xs text-amber-200">You&apos;re offline. Your message is kept here; send it when you&apos;re back online.</p>
            )}
            <SuggestionChips
              resumeId={resume?.status === "ready" ? resume.id : null}
              poolCount={liveCount}
              compact={!empty}
              refreshKey={`${chats.length}:${chats[0]?.id ?? ""}:${home?.code ?? ""}`}
              onPick={(q) => void send(q)}
              onAttach={() => fileRef.current?.click()}
            />
          </div>
          </div>
          )}
        </main>
      </div>

      <Modal
        open={modal !== null}
        title={modal ? TITLES[modal.type]! : ""}
        onClose={closeAllModals}
        onBack={stack.length > 1 ? backModal : undefined}
        backLabel={stack.length > 1 ? TITLES[stack[stack.length - 2]!.type] : undefined}
        scroll={false}
      >
        {stack.map((m, i) => (
          <ModalPane key={`${i}:${m.type}`} active={i === stack.length - 1}>
            {m.type === "posting" && (
              <PostingDetail
                id={m.id}
                score={m.score}
                resumeId={resume?.status === "ready" ? resume.id : null}
                onReport={openReport}
                onApplyAi={() => pushModal({ type: "applyAi", postingId: m.id })}
                onNeedResume={needResume}
              />
            )}
            {m.type === "applyAi" && (
              <ApplyWithAi
                postingId={m.postingId}
                applicationId={m.applicationId}
                resumeId={resume?.status === "ready" ? resume.id : null}
                onOpenTracker={() => pushModal({ type: "tracker" })}
                onOpenReport={openReport}
                onNeedResume={needResume}
              />
            )}
            {m.type === "matches" && <MatchesView resumeId={m.resumeId} onOpenPosting={openPosting} onOpenReport={openReport} />}
            {m.type === "report" && <ReportView id={m.id} onOpenTracker={() => pushModal({ type: "tracker" })} />}
            {m.type === "documents" && <DocumentsView onOpenReport={openReport} onOpenPosting={openPosting} onChange={reloadResume} />}
            {m.type === "saved" && <DocumentsView only="saved" onOpenReport={openReport} onOpenPosting={openPosting} onChange={reloadResume} />}
            {m.type === "tracker" && <TrackerView
                onOpenReport={openReport}
                onFindJobs={() => {
                  closeAllModals();
                  showJobs("");
                }}
                onOpenApplyAi={(a) => a.postingId && pushModal({ type: "applyAi", postingId: a.postingId, applicationId: a.id })}
              />}
            {m.type === "metrics" && <MetricsView />}
            {m.type === "referrals" && <ReferralsView />}
            {m.type === "account" && <AccountView hasResume={resume?.status === "ready"} onNeedResume={needResume} />}
            {m.type === "docs" && <DocsView />}
            {m.type === "pool" && <PoolView onOpen={openPosting} initialQuery={m.query} />}
          </ModalPane>
        ))}
      </Modal>
    </div>
  );
}

function AssistantMessage({
  m,
  streaming,
  onOpen,
  onAttach,
  onViewAll,
  onViewResults,
  currentResumeId,
  onRetry,
  isLast,
}: {
  m: Msg;
  onRetry?: () => void;
  isLast?: boolean;
  streaming: boolean;
  onOpen: (id: string) => void;
  onAttach: () => void;
  onViewAll: (resumeId: string) => void;
  onViewResults: (query: string) => void;
  currentResumeId: string | null;
}) {
  // Older saved chats predate the "kind" flag: recognise them by title and use the current resume.
  const isResumeList = m.postings?.kind === "resume" || m.postings?.title === "Closest to your resume";
  // Always the CURRENT resume: an older message may point at one the user has since removed.
  const viewAllId = currentResumeId;
  const byLabel = new Map((m.sources ?? []).map((s) => [s.label, s]));
  const parts = m.text.split(/(\[S\d+\])/g);
  const [open, setOpen] = useState(false);
  return (
    <div className="group space-y-3" data-open={open} onClick={() => setOpen((o) => !o)}>
      <span className="sr-only">Hirelens AI answered: </span>
      {m.postings && m.postings.postings.length > 0 && (
        <section aria-label={m.postings.title} className="space-y-2">
          <h2 className="text-xs font-medium tracking-wide text-zinc-400 uppercase">{m.postings.title}</h2>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {m.postings.postings.map((p) => (
              <JobCard key={p.id} p={p} home={m.postings!.home?.name} onOpen={() => onOpen(p.id)} />
            ))}
          </div>
          {!isResumeList && m.postings.total > m.postings.postings.length && m.postings.query && (
            <Button variant="outline" onClick={() => onViewResults(m.postings!.query === "latest" ? "" : m.postings!.query!)}>
              <Briefcase aria-hidden="true" /> View all {m.postings.total} results
            </Button>
          )}
          {isResumeList && !viewAllId && (
            <Button size="sm" variant="outline" onClick={onAttach}>
              <Paperclip aria-hidden="true" /> Attach a resume to see your matches
            </Button>
          )}
          {isResumeList && viewAllId && (
            <Button className="hl-rim [--hl-r:6px]" variant="outline" onClick={() => onViewAll(viewAllId)}>
              <Sparkles aria-hidden="true" /> View all {m.postings.kind === "resume" && m.postings.total > m.postings.postings.length ? `${m.postings.total} ` : ""}matches · get
              bullets or apply
            </Button>
          )}
        </section>
      )}
      {m.text ? (
        <p className="leading-relaxed whitespace-pre-line text-zinc-100" data-testid="answer">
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
      {m.error && <ErrorState error={m.error} onRetry={onRetry} />}
      {!streaming && (m.text || m.postings) && <AssistantActions text={m.text} at={m.at} alwaysVisible={isLast} />}
    </div>
  );
}
