"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, ClipboardCopy, Download, ExternalLink, FileText, Link2, Loader2, Sparkles, TriangleAlert, Wand2 } from "lucide-react";
import type { ApplicationDto, ConnectorClient, ConnectorStatusDto, KitDto } from "@hirelens/shared";
import { scoreTone } from "@/components/score";
import { ErrorState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { ApiError, api } from "@/lib/api";
import { detectDevice, type DeviceKind } from "@/lib/device";
import { whenOnline } from "@/lib/network";
import { chatGptPlusPrice } from "@/lib/plus-price";
import { useSession } from "@/lib/session";
import { cn, copyText } from "@/lib/utils";

const STEPS = ["Reading the job…", "Tailoring your resume…", "Writing your cover note…", "Preparing answers…", "Checking your fit…"];
const CLAUDE_ASK = "Use the HireLens connector to open my application queue and help me apply to those jobs, one at a time.";
const CHATGPT_ASK = "Use the HireLens app to open my application queue and help me apply to those jobs, one at a time.";

/**
 * Apply with AI, inside HireLens: HireLens writes the application kit (tailored resume, cover note, answers)
 * from the user's real resume. Then the user applies with Claude (through the HireLens connector, which can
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
  const [step, setStep] = useState(0);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!applicationId && !resumeId) return;
    let cancelled = false;
    setError(null);
    setKit(null);
    setStep(0);
    const tick = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), 4500);
    const req = applicationId
      ? api<{ application: ApplicationDto; kit: KitDto }>(auth, `/v1/applications/${applicationId}/kit`)
      : api<{ application: ApplicationDto; kit: KitDto }>(auth, "/v1/apply-ai/kit", { body: { postingId, resumeId } });
    req
      .then((r) => {
        if (cancelled) return;
        setApp(r.application);
        setKit(r.kit);
      })
      .catch((e: ApiError) => !cancelled && setError(e))
      .finally(() => clearInterval(tick));
    return () => {
      cancelled = true;
      clearInterval(tick);
    };
  }, [auth, postingId, resumeId, applicationId, nonce]);

  // Lost the connection while preparing: pick up again by itself once it's back (the kit is saved server-side).
  useEffect(() => {
    if (error?.code !== "NETWORK") return;
    let live = true;
    void whenOnline(10 * 60_000).then((ok) => live && ok && setNonce((n) => n + 1));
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
  if (error) return <ErrorState error={error} onRetry={() => setNonce((n) => n + 1)} />;
  if (!kit || !app) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-12 text-center" role="status" aria-live="polite">
        <Loader2 className="size-8 animate-spin text-zinc-300" aria-hidden="true" />
        <p className="text-lg font-medium">{STEPS[step]}</p>
        <ol className="space-y-1 text-sm text-muted-foreground">
          {STEPS.map((s, i) => (
            <li key={s} className={cn("flex items-center justify-center gap-2", i < step && "text-emerald-300")}>
              {i < step ? <Check className="size-3.5" aria-hidden="true" /> : <span className="size-3.5" />} {s.replace("…", "")}
            </li>
          ))}
        </ol>
        <p className="text-xs text-muted-foreground">HireLens uses only what&apos;s in your resume. This takes about half a minute.</p>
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
    const text = [
      `Help me apply for this job using ONLY the facts in my tailored resume below. Don't invent anything.`,
      `Job: ${app.role} at ${app.company}`,
      `Apply link: ${app.jobUrl ?? ""}`,
      "",
      "My tailored resume:",
      kit.resume,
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

  const claude = (
    <Choice
      key="claude"
      title="Apply with Claude"
      body={
        device === "computer"
          ? "Claude fills in the employer's form for you and marks it applied here. Form filling needs a paid Claude plan; on the free plan Claude guides you step by step."
          : "Best on a computer: Claude can fill in the form there."
      }
    >
      {!connector ? (
        <Loader2 className="size-4 animate-spin" aria-label="Checking" />
      ) : claudeLinked && !setup ? (
        <div className="space-y-2">
          <Button onClick={() => void applyWithClaude()} disabled={busy} aria-busy={busy}>
            {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Wand2 aria-hidden="true" />} Apply with Claude
          </Button>
          {asked === "anthropic" && !gptQueued && (
            <div className="space-y-2 rounded-lg bg-white/5 p-3 text-sm">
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
          <button className="block text-xs text-muted-foreground underline underline-offset-2" onClick={() => setSetup(true)}>
            Connector settings
          </button>
        </div>
      ) : (
        <ConnectorSetup client="claude" connected={claudeLinked} onDone={() => (setConnector((c) => linked(c, "claude")), setSetup(false))} />
      )}
    </Choice>
  );
  const chatgpt = (
    <Choice
      key="chatgpt"
      title="Apply with ChatGPT"
      badge={device === "computer" ? "Now recommended" : gptLinked ? "Connected" : undefined}
      body={
        gptLinked
          ? "ChatGPT reads this job from HireLens, helps you apply, and marks it applied here."
          : "Copies the job, link and your tailored resume, then opens ChatGPT: paste and ask for help. Plus or Pro? Connect ChatGPT to skip the copying."
      }
    >
      {!gptLinked && (
        <p className="text-xs text-muted-foreground">
          Applying to a lot of jobs? ChatGPT Plus ({chatGptPlusPrice()}) lets ChatGPT read your applications from HireLens and help fill in the forms. Worth it while you&apos;re job hunting; cancel anytime.
        </p>
      )}
      {!connector ? (
        <Loader2 className="size-4 animate-spin" aria-label="Checking" />
      ) : gptLinked && !setupGpt ? (
        <div className="space-y-2">
          <Button onClick={() => void queueForChatGpt()} disabled={busy} aria-busy={busy}>
            {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Wand2 aria-hidden="true" />} Apply with ChatGPT
          </Button>
          {gptQueued && (
            <div className="space-y-2 rounded-lg bg-white/5 p-3 text-sm">
              <p>Added to your ChatGPT queue. Open ChatGPT and send the message. If ChatGPT doesn&apos;t use HireLens, type @ and pick HireLens.</p>
              <Button size="sm" asChild>
                <a href={`https://chatgpt.com/?q=${encodeURIComponent(CHATGPT_ASK)}`} target="_blank" rel="noopener">
                  Open ChatGPT <ExternalLink aria-hidden="true" />
                </a>
              </Button>
            </div>
          )}
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            <button className="text-xs text-muted-foreground underline underline-offset-2" onClick={() => void applyWithChatGpt()}>
              Copy &amp; paste instead
            </button>
            <button className="text-xs text-muted-foreground underline underline-offset-2" onClick={() => setSetupGpt(true)}>
              Connector settings
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {!setupGpt && (
            <Button variant="outline" onClick={() => void applyWithChatGpt()}>
              <ClipboardCopy aria-hidden="true" /> Copy &amp; open ChatGPT
            </Button>
          )}
          {setupGpt ? (
            <ConnectorSetup client="chatgpt" connected={gptLinked} onDone={() => (setConnector((c) => linked(c, "chatgpt")), setSetupGpt(false))} />
          ) : (
            <button className="block text-xs text-muted-foreground underline underline-offset-2" onClick={() => setSetupGpt(true)}>
              Have ChatGPT Plus or Pro? Connect ChatGPT
            </button>
          )}
        </div>
      )}
    </Choice>
  );
  const self = (
    <Choice key="self" title="Apply myself" body="Open the employer's page and use your tailored resume, cover note and answers.">
      <div className="flex flex-wrap gap-2">
        {app.jobUrl && (
          <Button variant="outline" asChild>
            <a href={app.jobUrl} target="_blank" rel="noopener noreferrer" onClick={() => setAsked("self")}>
              Open the job <ExternalLink aria-hidden="true" />
            </a>
          </Button>
        )}
        <Button variant="outline" onClick={() => downloadPdf(kit.resume, `${app.role} ${app.company}`)}>
          <FileText aria-hidden="true" /> Resume PDF
        </Button>
      </div>
    </Choice>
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
    <div className="space-y-2 text-sm">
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

function Choice({ title, badge, body, children }: { title: string; badge?: string; body: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2 rounded-xl border bg-background/40 p-4">
      <p className="flex items-center gap-2 font-medium">
        {title}
        {badge && <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] text-emerald-300">{badge}</span>}
      </p>
      <p className="text-sm text-muted-foreground">{body}</p>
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
