"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, ChevronRight, ClipboardCopy, Download, ExternalLink, Link2, Loader2, Sparkles, TriangleAlert, Wand2 } from "lucide-react";
import { originalScoresHigher, type ApplicationDto, type ConnectorClient, type ConnectorStatusDto, type KitDto, type KitProgressDto, type KitStep } from "@hirelens/shared";
import { scoreTone } from "@/components/score";
import { ErrorState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { ApiError, api, openDocumentFile } from "@/lib/api";
import { detectDevice, type DeviceKind } from "@/lib/device";
import { whenOnline } from "@/lib/network";
import { chatGptPlusPrice } from "@/lib/plus-price";
import { useSession } from "@/lib/session";
import { cn, copyText } from "@/lib/utils";

/** The real steps the server runs; finished ones are saved, so a retry continues from the first unfinished one. */
const STEPS: { id: KitStep; label: string }[] = [
  { id: "job", label: "Reading the job" },
  { id: "resume", label: "Tailoring your resume" },
  { id: "note", label: "Writing your cover note and answers" },
  { id: "fit", label: "Checking your fit" },
];
const CLAUDE_ASK = "Use the HireLens connector to open my application queue and help me apply to those jobs, one at a time.";
const CHATGPT_ASK = "Use the HireLens app to open my application queue and help me apply to those jobs, one at a time.";

/**
 * Apply with AI, inside HireLens: HireLens writes the application kit (tailored resume, cover note, answers)
 * from the user's real resume. Then the user applies with ChatGPT or Claude (through the HireLens connector, which can
 * fill the form and mark it applied), with ChatGPT, or themselves.
 */
export function ApplyWithAi({
  postingId,
  resumeId,
  applicationId,
  onNeedResume,
  onOpenTracker,
  onOpenReport,
}: {
  postingId: string;
  resumeId: string | null;
  applicationId?: string;
  onNeedResume: () => void;
  onOpenTracker: () => void;
  onOpenReport: (id: string) => void;
}) {
  const { auth } = useSession();
  const [device, setDevice] = useState<DeviceKind>("computer");
  useEffect(() => setDevice(detectDevice()), []);
  const [app, setApp] = useState<ApplicationDto | null>(null);
  const [kit, setKit] = useState<KitDto | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [progress, setProgress] = useState<KitProgressDto>({ done: [], next: "job" });
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!applicationId && !resumeId) return;
    let cancelled = false;
    setError(null);
    setKit(null);
    void (async () => {
      try {
        if (applicationId) {
          const r = await api<{ application: ApplicationDto; kit: KitDto }>(auth, `/v1/applications/${applicationId}/kit`);
          if (!cancelled) {
            setApp(r.application);
            setKit(r.kit);
          }
          return;
        }
        // One step per request; the server saves each finished step, so after a failure "Try again"
        // (or the connection coming back) continues from the step that didn't finish.
        for (let i = 0; i < STEPS.length + 1 && !cancelled; i++) {
          const r = await api<{ application: ApplicationDto; kit?: KitDto; progress: KitProgressDto }>(auth, "/v1/apply-ai/kit", {
            body: { postingId, resumeId, step: true },
          });
          if (cancelled) return;
          setApp(r.application);
          setProgress(r.progress);
          if (r.kit) return setKit(r.kit);
        }
      } catch (e) {
        if (!cancelled) setError(e as ApiError);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [auth, postingId, resumeId, applicationId, nonce]);

  // Lost the connection while preparing: pick up again by itself once it's back (the kit is saved server-side).
  // Only for a dropped connection (no response at all), a few times, with a pause; server errors wait for "Try again".
  const autoRetries = useRef(0);
  useEffect(() => {
    if (error?.code !== "NETWORK" || error.status !== 0 || autoRetries.current >= 5) return;
    let live = true;
    void whenOnline(10 * 60_000).then((ok) => {
      if (!ok || !live) return;
      setTimeout(() => live && (autoRetries.current++, setNonce((n) => n + 1)), 3000);
    });
    return () => {
      live = false;
    };
  }, [error]);

  // Poll while HireLens scores the tailored resume.
  useEffect(() => {
    if (!app?.rescoring) return;
    const t = setTimeout(() => api<{ application: ApplicationDto }>(auth, `/v1/applications/${app.id}`).then((r) => setApp(r.application)).catch(() => undefined), 2500);
    return () => clearTimeout(t);
  }, [app, auth]);

  if (!resumeId && !applicationId) {
    return (
      <Section title="Apply with AI">
        <p className="text-sm text-muted-foreground">Apply with AI tailors your resume to this job, so it needs your resume first.</p>
        <Button onClick={onNeedResume}>Attach your resume</Button>
      </Section>
    );
  }
  if (!kit || !app) {
    const current = progress.next ?? "fit";
    const doneCount = progress.done.length;
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-12 text-center" role="status" aria-live="polite">
        {error ? (
          <TriangleAlert className="size-8 text-amber-300" aria-hidden="true" />
        ) : (
          <Loader2 className="size-8 animate-spin text-zinc-300" aria-hidden="true" />
        )}
        <p className="text-lg font-medium">{error ? "Paused" : `${STEPS.find((s) => s.id === current)!.label}…`}</p>
        <ol className="space-y-1 text-sm text-muted-foreground" aria-label="Steps">
          {STEPS.map((s) => {
            const done = progress.done.includes(s.id);
            const now = s.id === current && !done;
            return (
              <li key={s.id} className={cn("flex items-center justify-center gap-2", done && "text-emerald-300", now && !error && "text-zinc-100")}>
                {done ? (
                  <Check className="size-3.5" aria-label="Done" />
                ) : now && error ? (
                  <TriangleAlert className="size-3.5 text-amber-300" aria-label="Stopped here" />
                ) : now ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <span className="size-3.5" />
                )}{" "}
                {s.label}
              </li>
            );
          })}
        </ol>
        {error ? (
          <div className="w-full space-y-3 text-left">
            <ErrorState error={error} onRetry={() => setNonce((n) => n + 1)} />
            {doneCount > 0 && <p className="text-center text-xs text-muted-foreground">Finished steps are saved. Trying again continues from where it stopped.</p>}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">HireLens uses only what&apos;s in your resume. This takes about half a minute.</p>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <header className="space-y-1">
        <p className="flex items-center gap-2 text-sm text-emerald-300">
          <Check className="size-4" aria-hidden="true" /> Your application is ready
        </p>
        <h3 className="text-xl font-semibold">
          {app.role} · {app.company}
        </h3>
      </header>

      <div className="grid grid-cols-2 gap-2 text-center">
        <Stat label="Your resume" value={app.score} busy={app.rescoring && app.score === null} />
        <Stat label="Tailored resume" value={app.tailoredScore} busy={app.rescoring} />
      </div>
      {app.tailoredReportId && (
        <button className="text-sm underline underline-offset-2" onClick={() => onOpenReport(app.tailoredReportId!)}>
          See how the tailored resume matches
        </button>
      )}

      {originalScoresHigher(app) && (
        <div className="flex gap-2 rounded-xl border border-sky-500/30 bg-sky-500/10 p-3 text-sm text-sky-100" role="note">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p>
            Your own resume fits this job better ({app.score} vs {app.tailoredScore} for the tailored one). We suggest applying with your original resume.
            The tailored version is still below if you want it.
          </p>
        </div>
      )}

      {kit.warnings.length > 0 && (
        <div className="flex gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-100">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <ul className="space-y-1">
            {kit.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      <ApplyChoices app={app} kit={kit} device={device} onChange={setApp} onOpenTracker={onOpenTracker} />

      <h4 className="pt-2 text-xs font-medium tracking-wide text-zinc-400 uppercase">Your application kit</h4>
      <KitPart title="Tailored resume">
        <pre className="max-h-72 overflow-y-auto rounded-lg bg-zinc-950 p-3 font-sans text-sm leading-relaxed whitespace-pre-wrap">{kit.resume}</pre>
        <div className="flex flex-wrap gap-2">
          <CopyBtn text={kit.resume} label="Copy resume" />
          <Button size="sm" variant="outline" onClick={() => downloadPdf(kit.resume, `${app.role} ${app.company}`)}>
            <Download aria-hidden="true" /> Download PDF
          </Button>
        </div>
        {(kit.changes.length > 0 || kit.gaps.length > 0) && (
          <div className="grid gap-3 text-sm sm:grid-cols-2">
            {kit.changes.length > 0 && <List title="What changed" items={kit.changes} />}
            {kit.gaps.length > 0 && <List title="Not in your resume (left out)" items={kit.gaps} />}
          </div>
        )}
      </KitPart>
      <KitPart title="Cover note">
        <p className="text-sm leading-relaxed whitespace-pre-wrap">{kit.coverNote}</p>
        <CopyBtn text={kit.coverNote} label="Copy note" />
      </KitPart>
      {kit.answers.length > 0 && (
        <KitPart title={`Answers to likely questions (${kit.answers.length})`}>
          <ul className="space-y-3">
            {kit.answers.map((a) => (
              <li key={a.question} className="space-y-1 text-sm">
                <p className="font-medium">{a.question}</p>
                <p className="text-zinc-300">{a.answer}</p>
                <CopyBtn text={a.answer} label="Copy" />
              </li>
            ))}
          </ul>
        </KitPart>
      )}

    </div>
  );
}

function ApplyChoices({ app, kit, device, onChange, onOpenTracker }: { app: ApplicationDto; kit: KitDto; device: DeviceKind; onChange: (a: ApplicationDto) => void; onOpenTracker: () => void }) {
  const { auth } = useSession();
  const [connector, setConnector] = useState<ConnectorStatusDto | null>(null);
  const [setup, setSetup] = useState(false);
  const [setupGpt, setSetupGpt] = useState(false);
  const [gptQueued, setGptQueued] = useState(Boolean(app.queuedAt) && app.provider === "openai");
  const [asked, setAsked] = useState<"anthropic" | "openai" | "self" | null>(app.queuedAt ? (app.provider === "openai" ? "openai" : "anthropic") : null);
  const gptLinked = Boolean(connector?.clients?.chatgpt.connected);
  const claudeLinked = connector ? (connector.clients?.claude.connected ?? connector.connected) : false;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  useEffect(() => {
    api<ConnectorStatusDto>(auth, "/v1/connector").then(setConnector).catch(() => setConnector({ connected: false, createdAt: null, lastUsedAt: null }));
  }, [auth]);

  if (app.status !== "preparing") {
    return (
      <Section title="Applied">
        <p className="text-sm text-emerald-300">In your tracker as applied{app.provider ? ` (with ${app.provider === "anthropic" ? "Claude" : "ChatGPT"})` : ""}.</p>
        <Button variant="outline" onClick={onOpenTracker}>
          Open tracker
        </Button>
      </Section>
    );
  }

  async function applyWithClaude() {
    setError(null);
    setBusy(true);
    try {
      const r = await api<{ application: ApplicationDto }>(auth, `/v1/applications/${app.id}/queue`, { body: { provider: "anthropic" } });
      onChange(r.application);
      setAsked("anthropic");
      setGptQueued(false);

    } catch (e) {
      setError(e as ApiError);
    } finally {
      setBusy(false);
    }
  }
  // ChatGPT Plus/Pro with the HireLens app (developer mode): queue it, ChatGPT reads it through the connector.
  async function queueForChatGpt() {
    setError(null);
    setBusy(true);
    try {
      const r = await api<{ application: ApplicationDto }>(auth, `/v1/applications/${app.id}/queue`, { body: { provider: "openai" } });
      onChange(r.application);
      setAsked("openai");
      setGptQueued(true);
    } catch (e) {
      setError(e as ApiError);
    } finally {
      setBusy(false);
    }
  }
  async function applyWithChatGpt() {
    const original = originalScoresHigher(app);
    const text = [
      original
        ? `Help me apply for this job with my original resume (I'll attach it). Use only facts from it. Don't invent anything.`
        : `Help me apply for this job using ONLY the facts in my tailored resume below. Don't invent anything.`,
      `Job: ${app.role} at ${app.company}`,
      `Apply link: ${app.jobUrl ?? ""}`,
      ...(original ? [] : ["", "My tailored resume:", kit.resume]),
      "",
      "My cover note:",
      kit.coverNote,
    ].join("\n");
    await copyText(text);
    window.open("https://chatgpt.com/", "_blank", "noopener");
    setAsked("openai");
  }
  async function markApplied(provider?: "anthropic" | "openai") {
    setError(null);
    setBusy(true);
    try {
      const r = await api<{ application: ApplicationDto } | undefined>(auth, `/v1/applications/${app.id}/applied`, { body: provider ? { provider } : {}, queue: true });
      // Offline: saved on this device and sent when the connection is back.
      onChange(r?.application ?? { ...app, status: "applied", appliedAt: new Date().toISOString(), queuedAt: null, provider: provider ?? app.provider });
    } catch (e) {
      setError(e as ApiError);
    } finally {
      setBusy(false);
    }
  }

  const spin = <Loader2 className="size-4 animate-spin text-zinc-400" aria-label="Checking" />;
  const link = "text-xs text-zinc-400 transition-colors hover:text-zinc-100";
  const claude = (
    <Choice
      key="claude"
      title="Apply with Claude"
      body={
        device === "computer"
          ? "Claude reads this job from HireLens, helps you through the employer's form, and marks it applied here. Form filling in your browser needs a paid Claude plan."
          : "Claude reads this job from HireLens and helps you apply. Easiest on a computer."
      }
      action={
        !connector ? spin : claudeLinked && !setup ? (
          <Button size="sm" variant="outline" onClick={() => void applyWithClaude()} disabled={busy} aria-busy={busy}>
            {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Wand2 aria-hidden="true" />} Apply with Claude
          </Button>
        ) : null
      }
      links={claudeLinked && !setup ? <button className={link} onClick={() => setSetup(true)}>Connector settings</button> : null}
    >
      {connector && claudeLinked && !setup && asked === "anthropic" && !gptQueued && (
        <div className="space-y-2 rounded-lg bg-white/[0.04] p-3 text-[13px] text-zinc-300">
          <p>Added to your Claude queue. Open Claude, then press Enter: the request is already typed in.</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" asChild>
              <a href={`claude://claude.ai/new?q=${encodeURIComponent(CLAUDE_ASK)}`}>Open Claude app</a>
            </Button>
            <Button size="sm" variant="outline" asChild>
              <a href={`https://claude.ai/new?q=${encodeURIComponent(CLAUDE_ASK)}`} target="_blank" rel="noopener">
                Claude on the web <ExternalLink aria-hidden="true" />
              </a>
            </Button>
          </div>
        </div>
      )}
      {connector && (!claudeLinked || setup) && (
        <ConnectorSetup client="claude" connected={claudeLinked} onDone={() => (setConnector((c) => linked(c, "claude")), setSetup(false))} />
      )}
    </Choice>
  );
  const chatgpt = (
    <Choice
      key="chatgpt"
      title="Apply with ChatGPT"
      featured
      badge={gptLinked ? "Now recommended · Connected" : "Now recommended"}
      body={
        gptLinked
          ? "ChatGPT reads this job from HireLens, helps you through the employer's form, and marks it applied here. It asks before every change."
          : "Copies the job, link and your resume, then opens ChatGPT: paste and ask for help. Plus or Pro? Connect ChatGPT to skip the copying."
      }
      action={
        !connector ? spin : gptLinked && !setupGpt ? (
          <Button size="sm" onClick={() => void queueForChatGpt()} disabled={busy} aria-busy={busy}>
            {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Wand2 aria-hidden="true" />} Apply with ChatGPT
          </Button>
        ) : !setupGpt ? (
          <Button size="sm" onClick={() => void applyWithChatGpt()}>
            <ClipboardCopy aria-hidden="true" /> Copy &amp; open ChatGPT
          </Button>
        ) : null
      }
      links={
        !connector || setupGpt ? null : gptLinked ? (
          <>
            <button className={link} onClick={() => void applyWithChatGpt()}>Copy &amp; paste instead</button>
            <button className={link} onClick={() => setSetupGpt(true)}>Connector settings</button>
          </>
        ) : (
          <button className={link} onClick={() => setSetupGpt(true)}>Have ChatGPT Plus or Pro? Connect ChatGPT</button>
        )
      }
    >
      {!gptLinked && (
        <div className="text-xs leading-5 text-zinc-500">
          Already have ChatGPT Plus or Pro? You&apos;re set: just connect it. If not and you&apos;re applying to a lot of jobs, Plus ({chatGptPlusPrice()}, paid to OpenAI) lets ChatGPT read your applications from HireLens and help fill in the forms. Cancel anytime.{" "}
          <PlusGuide />
        </div>
      )}
      {connector && gptLinked && !setupGpt && gptQueued && (
        <div className="space-y-2 rounded-lg bg-white/[0.04] p-3 text-[13px] text-zinc-300">
          <p>Added to your ChatGPT queue. Open ChatGPT and send the message. If ChatGPT doesn&apos;t use HireLens, type @ and pick HireLens.</p>
          <Button size="sm" asChild>
            <a href={`https://chatgpt.com/?q=${encodeURIComponent(CHATGPT_ASK)}`} target="_blank" rel="noopener">
              Open ChatGPT <ExternalLink aria-hidden="true" />
            </a>
          </Button>
        </div>
      )}
      {connector && setupGpt && (
        <ConnectorSetup client="chatgpt" connected={gptLinked} onDone={() => (setConnector((c) => linked(c, "chatgpt")), setSetupGpt(false))} />
      )}
    </Choice>
  );
  const useOriginal = originalScoresHigher(app) && Boolean(app.resumeId);
  const openOriginal = () => app.resumeId && void openDocumentFile(auth, app.resumeId).catch((e: ApiError) => setError(e));
  const self = (
    <Choice
      key="self"
      title="Apply myself"
      body={
        useOriginal
          ? "Open the employer's page and use your own resume (it fits this job better), with the cover note and answers."
          : "Open the employer's page and use your tailored resume, cover note and answers."
      }
      action={
        app.jobUrl ? (
          <Button size="sm" variant="outline" asChild>
            <a href={app.jobUrl} target="_blank" rel="noopener noreferrer" onClick={() => setAsked("self")}>
              Open the job <ExternalLink aria-hidden="true" />
            </a>
          </Button>
        ) : null
      }
      links={
        useOriginal ? (
          <>
            <button className={link} onClick={openOriginal}>Your resume</button>
            <button className={link} onClick={() => downloadPdf(kit.resume, `${app.role} ${app.company}`)}>Tailored PDF</button>
          </>
        ) : (
          <button className={link} onClick={() => downloadPdf(kit.resume, `${app.role} ${app.company}`)}>Resume PDF</button>
        )
      }
    />
  );
  return (
    <Section title="How do you want to apply?">
      <p className="-mt-2 text-[11px] leading-snug text-zinc-500">Applying through ChatGPT or Claude works best on their paid plans.</p>
      <div className="space-y-2">{device === "computer" ? [chatgpt, claude, self] : [self, chatgpt, claude]}</div>
      {asked && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-background/40 p-3">
          <span className="text-sm">Did you apply?</span>
          <Button size="sm" onClick={() => void markApplied(asked === "self" ? undefined : asked)} disabled={busy}>
            Yes, add to tracker
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setAsked(null)}>
            Not yet
          </Button>
        </div>
      )}
      {error && <ErrorState error={error} />}
    </Section>
  );
}

/** Small pop-up: why ChatGPT Plus helps, and how to get it, come back and connect. */
function PlusGuide() {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const click = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    // Escape closes just this pop-up, not the Apply with AI window around it.
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    };
    document.addEventListener("mousedown", click);
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("mousedown", click);
      document.removeEventListener("keydown", key, true);
    };
  }, [open]);
  return (
    <span ref={box} className="relative inline-block align-baseline">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="plus-guide"
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-0.5 text-zinc-300 underline-offset-2 hover:underline"
      >
        How it works <ChevronRight className="size-3" aria-hidden="true" />
      </button>
      {open && (
        <span
          id="plus-guide"
          role="dialog"
          aria-label="Using HireLens with ChatGPT"
          className="absolute top-full left-0 z-30 mt-2 block w-[min(20rem,80vw)] space-y-2 rounded-xl border border-white/10 bg-zinc-900 p-3 text-left text-xs leading-relaxed text-zinc-300 shadow-xl"
        >
          <span className="block font-medium text-zinc-100">Why connect ChatGPT</span>
          <span className="block">
            HireLens writes your application. ChatGPT reads it from HireLens, helps fill in the employer&apos;s form, and marks it applied here. You approve every step.
          </span>
          <span className="block font-medium text-zinc-100">How</span>
          <ol className="list-decimal space-y-1 pl-4">
            <li>
              Get ChatGPT Plus at{" "}
              <a className="underline" href="https://chatgpt.com/#pricing" target="_blank" rel="noopener noreferrer">
                chatgpt.com
              </a>{" "}
              ({chatGptPlusPrice()}, paid to OpenAI). Skip this if you already have Plus or Pro.
            </li>
            <li>Come back here. HireLens is free during early access.</li>
            <li>Choose “Connect ChatGPT” on this card (or in Account) and follow the steps.</li>
          </ol>
          <a className="inline-flex items-center gap-1 text-zinc-100 underline" href="/docs/#8-the-hirelens-connector-mcp" target="_blank" rel="noopener">
            Full guide in the docs <ExternalLink className="size-3" aria-hidden="true" />
          </a>
        </span>
      )}
    </span>
  );
}

/** Marks one AI app's link as connected in a status we already hold (after the user finishes setup). */
function linked(s: ConnectorStatusDto | null, client: ConnectorClient): ConnectorStatusDto {
  const now = { connected: true, createdAt: new Date().toISOString(), lastUsedAt: null };
  const off = { connected: false, createdAt: null, lastUsedAt: null };
  const base = s ?? { ...off };
  const clients = { claude: base.clients?.claude ?? { connected: base.connected, createdAt: base.createdAt, lastUsedAt: base.lastUsedAt }, chatgpt: base.clients?.chatgpt ?? off, [client]: now };
  return { ...clients.claude, clients };
}

const SETUP_STEPS: Record<ConnectorClient, React.ReactNode[]> = {
  claude: ["In Claude, open Settings → Connectors.", "Choose “Add custom connector”.", "Name it HireLens, paste the link, then Add."],
  chatgpt: [
    "On ChatGPT on the web (Plus or Pro), turn on Developer mode in Settings if it isn't on.",
    "Open chatgpt.com/plugins, press +, then “Add custom MCP server”.",
    "Name it HireLens, paste the link as Server URL, Authentication: No authentication.",
    "Confirm the warning, create it, then install it.",
  ],
};

/** One-time setup: a personal connector link the user adds to Claude or ChatGPT (one link per app). */
export function ConnectorSetup({ connected, onDone, client = "claude" }: { connected: boolean; onDone: (s: ConnectorStatusDto) => void; client?: ConnectorClient }) {
  const { auth } = useSession();
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  async function create() {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ url: string }>(auth, "/v1/connector", { body: { client } });
      setUrl(r.url);
    } catch (e) {
      setError(e as ApiError);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2 text-[13px]">
      {!url ? (
        <>
          <p className="text-muted-foreground">
            {connected
              ? "Replacing the link stops the old one from working."
              : `One-time setup: connect ${client === "chatgpt" ? "ChatGPT" : "Claude"} to your HireLens account.`}
          </p>
          <Button size="sm" onClick={() => void create()} disabled={busy} aria-busy={busy}>
            {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Link2 aria-hidden="true" />} {connected ? "Create a new connector link" : client === "chatgpt" ? "Connect ChatGPT" : "Connect Claude"}
          </Button>
        </>
      ) : (
        <>
          <p className="font-medium">Your private connector link (shown once):</p>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-md bg-white/5 px-2 py-1.5 text-xs">{url}</code>
            <CopyBtn text={url} label="Copy link" />
          </div>
          <ol className="list-decimal space-y-0.5 pl-5 text-muted-foreground">
            {SETUP_STEPS[client].map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
          <p className="text-xs text-muted-foreground">Keep the link private: anyone with it can read your queued applications.</p>
          <Button size="sm" onClick={() => onDone(linked(null, client))}>
            I&apos;ve added it
          </Button>
        </>
      )}
      {error && <ErrorState error={error} />}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h4 className="flex items-center gap-2 font-semibold">
        <Sparkles className="size-4" aria-hidden="true" /> {title}
      </h4>
      {children}
    </section>
  );
}

/** One way to apply, laid out like a settings row: name and note on the left, the action on the right. */
function Choice({
  title,
  badge,
  featured = false,
  body,
  action,
  links,
  children,
}: {
  title: string;
  badge?: string;
  /** The option we recommend: lifted card, accent hairline, brighter text. */
  featured?: boolean;
  body: string;
  action?: React.ReactNode;
  links?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "relative space-y-3 rounded-xl border px-4 py-3.5",
        featured
          ? "border-white/15 bg-gradient-to-b from-white/[0.07] to-white/[0.02] py-4 shadow-[0_8px_30px_-12px_rgba(99,102,241,0.45)]"
          : "border-white/[0.07] bg-white/[0.015]",
      )}
    >
      {featured && <span aria-hidden="true" className="absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-indigo-300/70 to-transparent" />}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
        <div className="min-w-0 space-y-1">
          <p className={cn("flex flex-wrap items-center gap-2 font-medium", featured ? "text-[15px] text-white" : "text-sm text-zinc-200")}>
            {title}
            {badge && (
              <span
                className={cn(
                  "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium",
                  featured ? "bg-indigo-400/15 text-indigo-200 ring-1 ring-indigo-300/25" : "bg-white/[0.08] text-zinc-300",
                )}
              >
                {featured && <span aria-hidden="true" className="size-1.5 rounded-full bg-indigo-300" />}
                {badge}
              </span>
            )}
          </p>
          <p className={cn("text-[13px] leading-5", featured ? "text-zinc-300" : "text-zinc-500")}>{body}</p>
          {links && <div className="flex flex-wrap gap-x-4 gap-y-1 pt-1">{links}</div>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      {children}
    </div>
  );
}

function KitPart({ title, open, children }: { title: string; open?: boolean; children: React.ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  return (
    <details ref={ref} open={open} className="group rounded-xl border bg-background/40 p-4 [&_summary::-webkit-details-marker]:hidden">
      <summary className="flex cursor-pointer list-none items-center justify-between font-medium">
        {title} <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="mt-3 space-y-3">{children}</div>
    </details>
  );
}

function List({ title, items }: { title: string; items: string[] }) {
  return (
    <div>
      <p className="mb-1 text-xs font-medium tracking-wide text-zinc-400 uppercase">{title}</p>
      <ul className="list-disc space-y-0.5 pl-5 text-zinc-300">
        {items.map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ul>
    </div>
  );
}

function CopyBtn({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      size="sm"
      variant="outline"
      onClick={() =>
        void copyText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        })
      }
    >
      {done ? <Check aria-hidden="true" /> : <ClipboardCopy aria-hidden="true" />} {done ? "Copied" : label}
    </Button>
  );
}

function Stat({ label, value, busy }: { label: string; value: number | null; busy?: boolean }) {
  return (
    <div className="rounded-xl border bg-background/40 p-3">
      <div className={cn("text-2xl font-bold", value !== null && scoreTone(value))}>
        {busy && value === null ? <Loader2 className="mx-auto size-6 animate-spin" aria-label="Scoring" /> : (value ?? "—")}
      </div>
      <div className="mt-1 text-xs text-muted-foreground">{label}</div>
    </div>
  );
}

/** Printable page → "Save as PDF" (works on phones too, through the share/print sheet). */
function downloadPdf(resume: string, name: string) {
  const w = window.open("", "_blank");
  if (!w) return;
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const lines = resume.split("\n").map((l) => {
    const t = l.trim();
    if (!t) return "<br>";
    if (/^[-•*]\s+/.test(t)) return `<li>${esc(t.replace(/^[-•*]\s+/, ""))}</li>`;
    if (t.length < 40 && t === t.toUpperCase() && /[A-Z]/.test(t)) return `<h2>${esc(t)}</h2>`;
    return `<p>${esc(t)}</p>`;
  });
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(name)} – resume</title>
<style>@page{margin:16mm}body{font:11pt/1.45 -apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#111;max-width:180mm;margin:0 auto}
h2{font-size:11pt;letter-spacing:.06em;margin:14px 0 4px;border-bottom:1px solid #ccc}p{margin:2px 0}li{margin:2px 0 2px 18px}</style></head>
<body>${lines.join("\n")}<script>window.onload=()=>setTimeout(()=>window.print(),200)</script></body></html>`);
  w.document.close();
}
